"""Admin: dashboard KPIs, WhatsApp messages, Excel report, settings, audit log."""

import asyncio
import io
from datetime import date, datetime, time
from uuid import UUID, uuid4

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import Response
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from lib import pg, supa, whatsapp
from lib.audit import audit
from lib.booking import _uuid
from models.schemas import CounterIn, EventSettingsIn, TicketTypeIn
from routers.admin_bookings import Admin

router = APIRouter(prefix="/admin", tags=["admin-ops"])
TZ = "Asia/Kolkata"


# ---------------- dashboard ----------------
@router.get("/dashboard")
async def dashboard(admin=Admin):
    qs = {
        "kpis": ("row", """select
            (select count(*) from bookings) total_bookings,
            (select count(*) from tickets t join bookings b on b.id=t.booking_id where b.status='CONFIRMED' and t.status='VALID') tickets_sold,
            (select count(*) from bookings where status='CONFIRMED') confirmed_bookings,
            (select count(*) from payments where status in ('PENDING','SUBMITTED')) pending_payments,
            (select count(*) from payments where status='SUBMITTED') awaiting_verification,
            (select count(*) from payments where status='REJECTED') rejected_payments,
            (select coalesce(sum(amount - refunded_amount),0) from payments where status in ('VERIFIED','PARTIALLY_REFUNDED','REFUNDED')) verified_collections,
            (select count(*) from bookings where source='WALKIN') walkins,
            (select count(*) from tickets where checked_in_at is not null) checked_in,
            (select count(*) from outbound_message_jobs where status in ('FAILED','NOT_CONFIGURED')) whatsapp_failures"""),
        "by_day": ("rows", f"""select (b.created_at at time zone '{TZ}')::date as day, count(*) bookings,
            coalesce(sum(case when b.status='CONFIRMED' then b.total_amount end),0) revenue from bookings b group by 1 order by 1"""),
        "source": ("rows", "select source, count(*) as count from bookings group by source"),
        "categories": ("rows", """select bi.ticket_type_name as name, sum(bi.quantity) as passes, sum(bi.subtotal) as value
            from booking_items bi join bookings b on b.id=bi.booking_id where b.status='CONFIRMED' group by 1 order by 2 desc"""),
        "payment_status": ("rows", "select status, count(*) as count from payments group by status"),
        "checkin_hours": ("rows", f"""select to_char(h,'DD Mon HH24:00') as hour, count from (select date_trunc('hour', checked_in_at at time zone '{TZ}') h, count(*) as count
            from tickets where checked_in_at is not null group by 1) x order by h"""),
    }

    async def run(kind, sql):
        async with pg.pool().acquire() as conn:
            return pg.row(await conn.fetchrow(sql)) if kind == "row" else pg.rows(await conn.fetch(sql))
    # Independent read-only queries run concurrently on separate pooled connections.
    res = await asyncio.gather(*[run(k, q) for k, q in qs.values()])
    return dict(zip(qs.keys(), res))


# ---------------- messages ----------------
@router.get("/messages")
async def messages(status: str | None = None, admin=Admin):
    sql = ("select j.*, b.reference, b.customer_name, "
           "(select status from message_logs l where l.job_id=j.id order by updated_at desc limit 1) as delivery_status, "
           "(select provider_message_id from message_logs l where l.job_id=j.id and provider_message_id is not null limit 1) as provider_message_id "
           "from outbound_message_jobs j left join bookings b on b.id=j.booking_id")
    args = []
    if status:
        args.append(status); sql += " where j.status=$1"
    sql += " order by j.created_at desc limit 300"
    async with pg.pool().acquire() as conn:
        jobs = pg.rows(await conn.fetch(sql, *args))
    return {"configured": whatsapp.configured(), "config": whatsapp.config_status(), "jobs": jobs}


@router.post("/messages/{job_id}/retry")
async def retry_message(job_id: str, admin=Admin):
    async with pg.pool().acquire() as conn:
        j = await conn.fetchrow("select * from outbound_message_jobs where id=$1", _uuid(job_id))
        if not j:
            raise HTTPException(404, "Message not found")
        if j["status"] not in ("FAILED", "NOT_CONFIGURED"):
            raise HTTPException(409, f"Message is {j['status']} — only failed messages can be retried")
        await conn.execute("update outbound_message_jobs set status='QUEUED', attempts=0, next_attempt_at=now(), updated_at=now() where id=$1", j["id"])
        await audit(conn, admin, "WHATSAPP_RETRY", "message_job", j["id"], {"status": j["status"]}, {"status": "QUEUED"})
    await whatsapp.process_job(j["id"])
    async with pg.pool().acquire() as conn:
        return pg.row(await conn.fetchrow("select id, status, last_error from outbound_message_jobs where id=$1", j["id"]))


# ---------------- settings ----------------
@router.get("/settings")
async def get_settings(admin=Admin):
    async with pg.pool().acquire() as conn:
        ev = await pg.get_event(conn)
        return {"event": ev, "content": await pg.get_settings(conn, ev["id"]),
                "ticket_types": pg.rows(await conn.fetch("select * from ticket_types where event_id=$1 order by sort_order, price", UUID(ev["id"]))),
                "counters": pg.rows(await conn.fetch("select * from counters where event_id=$1 order by name", UUID(ev["id"]))),
                "whatsapp": whatsapp.config_status(), "storage_configured": supa.configured()}


def _t(v: str | None):
    if not v:
        return None
    try:
        return time.fromisoformat(v)
    except ValueError:
        raise HTTPException(422, "Times must be HH:MM")


@router.put("/settings")
async def put_settings(body: EventSettingsIn, admin=Admin):
    fields = body.model_dump(exclude={"content"})
    fields["start_time"], fields["end_time"] = _t(body.start_time), _t(body.end_time)
    for k, v in fields.items():
        if isinstance(v, str):
            fields[k] = v.strip() or None
    async with pg.pool().acquire() as conn:
        async with conn.transaction():
            ev = await pg.get_event(conn)
            cols = list(fields.keys())
            sets = ", ".join(f"{c}=${i + 2}" for i, c in enumerate(cols))
            await conn.execute(f"update events set {sets}, updated_at=now() where id=$1", UUID(ev["id"]), *fields.values())
            for key, val in body.content.items():
                await conn.execute("insert into event_settings(event_id, key, value) values($1,$2,$3) on conflict (event_id,key) do update set value=excluded.value, updated_at=now()",
                                   UUID(ev["id"]), key[:60], val)
            changed = {c: fields[c] for c in cols if str(ev.get(c) or "") != str(fields[c] or "")}
            await audit(conn, admin, "EVENT_SETTINGS_CHANGED", "event", ev["id"], {c: ev.get(c) for c in changed}, changed,
                        {"content_keys": list(body.content.keys())})
    return {"ok": True}


@router.post("/settings/upload")
async def upload_asset(file: UploadFile = File(...), admin=Admin):
    data = await file.read(5 * 1024 * 1024 + 1)
    ext = supa.check_image(file.content_type, data)
    path = f"assets/{uuid4()}.{ext}"
    await supa.upload(supa.PUBLIC_BUCKET(), path, data, file.content_type or "image/png")
    return {"url": supa.public_url(path)}


@router.post("/ticket-types")
async def add_ticket_type(body: TicketTypeIn, admin=Admin):
    async with pg.pool().acquire() as conn:
        ev = await pg.get_event(conn)
        try:
            r = pg.row(await conn.fetchrow("insert into ticket_types(event_id, name, description, price, is_active, sort_order) values($1,$2,$3,$4,$5,$6) returning *",
                                           UUID(ev["id"]), body.name, body.description, body.price, body.is_active, body.sort_order))
        except Exception:
            raise HTTPException(409, "A ticket category with this name already exists")
        await audit(conn, admin, "TICKET_TYPE_CREATED", "ticket_type", r["id"], None, body.model_dump())
    return r


@router.put("/ticket-types/{tt_id}")
async def update_ticket_type(tt_id: str, body: TicketTypeIn, admin=Admin):
    async with pg.pool().acquire() as conn:
        prev = pg.row(await conn.fetchrow("select * from ticket_types where id=$1", _uuid(tt_id)))
        if not prev:
            raise HTTPException(404, "Ticket category not found")
        r = pg.row(await conn.fetchrow("update ticket_types set name=$2, description=$3, price=$4, is_active=$5, sort_order=$6, updated_at=now() where id=$1 returning *",
                                       _uuid(tt_id), body.name, body.description, body.price, body.is_active, body.sort_order))
        action = "TICKET_PRICE_CHANGED" if float(prev["price"]) != body.price else "TICKET_TYPE_UPDATED"
        await audit(conn, admin, action, "ticket_type", tt_id, {"price": prev["price"], "name": prev["name"], "is_active": prev["is_active"]}, body.model_dump())
    return r


@router.post("/counters")
async def add_counter(body: CounterIn, admin=Admin):
    async with pg.pool().acquire() as conn:
        ev = await pg.get_event(conn)
        try:
            r = pg.row(await conn.fetchrow("insert into counters(event_id, name, is_active) values($1,$2,$3) returning *", UUID(ev["id"]), body.name, body.is_active))
        except Exception:
            raise HTTPException(409, "A counter with this name already exists")
        await audit(conn, admin, "COUNTER_CREATED", "counter", r["id"], None, body.model_dump())
    return r


@router.put("/counters/{counter_id}")
async def update_counter(counter_id: str, body: CounterIn, admin=Admin):
    async with pg.pool().acquire() as conn:
        r = pg.row(await conn.fetchrow("update counters set name=$2, is_active=$3 where id=$1 returning *", _uuid(counter_id), body.name, body.is_active))
        if not r:
            raise HTTPException(404, "Counter not found")
        await audit(conn, admin, "COUNTER_UPDATED", "counter", counter_id, None, body.model_dump())
    return r


@router.get("/audit")
async def audit_log(admin=Admin):
    async with pg.pool().acquire() as conn:
        return pg.rows(await conn.fetch("select * from audit_logs order by created_at desc limit 300"))


# ---------------- Excel master report ----------------
HEAD_FILL = PatternFill("solid", fgColor="3D0A42")
TITLE_FILL = PatternFill("solid", fgColor="65011C")
HEAD_FONT = Font(bold=True, color="FFECD8")
INR = '"₹"#,##0.00'
DT = "dd-mmm-yyyy hh:mm"


def _naive(v):
    if isinstance(v, datetime) and v.tzinfo:
        from zoneinfo import ZoneInfo
        return v.astimezone(ZoneInfo(TZ)).replace(tzinfo=None)
    return v


def _sheet(wb, title, headers, data, money=(), dates=(), totals=()):
    ws = wb.create_sheet(title)
    ws.append([f"DVI Dance Festival — {title}"])
    ws["A1"].font = Font(bold=True, size=14, color="FFECD8"); ws["A1"].fill = TITLE_FILL
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=len(headers))
    ws.append(headers)
    for c in ws[2]:
        c.fill, c.font, c.alignment = HEAD_FILL, HEAD_FONT, Alignment(vertical="center")
    for r in data:
        ws.append([_naive(v) for v in r])
    n = len(data) + 2
    for i, h in enumerate(headers, 1):
        col = get_column_letter(i)
        width = max([len(str(h))] + [len(str(r[i - 1])) for r in data[:300] if r[i - 1] is not None]) + 2
        ws.column_dimensions[col].width = min(max(width, 10), 40)
        for cell in ws[col][2:n]:
            if h in money:
                cell.number_format = INR
            elif h in dates:
                cell.number_format = DT
    ws.freeze_panes = "A3"
    ws.auto_filter.ref = f"A2:{get_column_letter(len(headers))}{max(n, 2)}"
    if totals and data:
        row = ["TOTAL"] + [None] * (len(headers) - 1)
        ws.append(row)
        for h in totals:
            i = headers.index(h) + 1
            c = ws.cell(row=n + 1, column=i, value=f"=SUBTOTAL(9,{get_column_letter(i)}3:{get_column_letter(i)}{n})")
            c.number_format = INR
        for c in ws[n + 1]:
            c.font = Font(bold=True)
    return ws


@router.get("/reports/master.xlsx")
async def master_report(admin=Admin):
    async with pg.pool().acquire() as conn:
        ev = await pg.get_event(conn)
        s = await conn.fetchrow("""select
          (select count(*) from bookings) total_bookings,
          (select count(*) from tickets) total_tickets,
          (select count(*) from tickets where status='VALID') valid_tickets,
          (select count(*) from bookings where source='WEBSITE') online,
          (select count(*) from bookings where source='WALKIN') walkin,
          (select coalesce(sum(total_amount),0) from bookings where status<>'CANCELLED') booking_value,
          (select coalesce(sum(amount),0) from payments where status='SUBMITTED') submitted,
          (select coalesce(sum(amount),0) from payments where status in ('VERIFIED','PARTIALLY_REFUNDED','REFUNDED')) verified,
          (select coalesce(sum(b.total_amount),0) from bookings b where b.status in ('PENDING_PAYMENT','PAYMENT_SUBMITTED')) pending,
          (select coalesce(sum(amount),0) from payments where status='REJECTED') rejected,
          (select coalesce(sum(amount),0) from refunds) refunds,
          (select count(*) from tickets where checked_in_at is not null) checkins""")
        guests = await conn.fetch(f"""select b.reference, b.customer_name, b.customer_mobile, b.customer_email, b.source, bi.ticket_type_name, t.ticket_code, t.status,
          (select status from payments where booking_id=b.id order by created_at desc limit 1), b.created_at,
          case when t.checked_in_at is null then 'NO' else 'YES' end, t.checked_in_at
          from tickets t join bookings b on b.id=t.booking_id join booking_items bi on bi.id=t.booking_item_id order by b.created_at, t.ticket_code""")
        ledger = await conn.fetch("""select b.reference, b.customer_name, p.utr, p.method, p.amount, p.submitted_at, p.verified_at, p.status, p.refunded_amount,
          case when p.status in ('VERIFIED','PARTIALLY_REFUNDED','REFUNDED') then p.amount - p.refunded_amount else 0 end, a.email, coalesce(p.rejection_reason, p.remarks)
          from payments p join bookings b on b.id=p.booking_id left join admins a on a.id=p.verified_by order by p.created_at""")
        register = await conn.fetch("""select t.ticket_code, b.reference, b.customer_name, bi.ticket_type_name, t.status, t.generated_at,
          case when t.status='REVOKED' then 'REVOKED: '||coalesce(t.revoke_reason,'') else 'ACTIVE' end, case when t.checked_in_at is null then 'NO' else 'YES' end
          from tickets t join bookings b on b.id=t.booking_id join booking_items bi on bi.id=t.booking_item_id order by t.generated_at""")
        attendance = await conn.fetch(f"""select t.ticket_code, b.customer_name, b.reference, bi.ticket_type_name, case when t.checked_in_at is null then 'NOT CHECKED IN' else 'CHECKED IN' end,
          to_char(c.scanned_at at time zone '{TZ}','DD-Mon-YYYY'), to_char(c.scanned_at at time zone '{TZ}','HH24:MI:SS'), c.counter_name, a.email
          from tickets t join bookings b on b.id=t.booking_id join booking_items bi on bi.id=t.booking_item_id
          left join checkins c on c.ticket_id=t.id and c.status='SUCCESS' left join admins a on a.id=c.admin_id where b.status='CONFIRMED' order by c.scanned_at nulls last""")
        walkins = await conn.fetch("""select b.reference, b.customer_name, b.customer_mobile, bi.ticket_type_name, bi.quantity, p.method, p.amount, p.utr, p.status, b.created_at, a.email,
          (select count(*) from tickets t where t.booking_item_id=bi.id and t.checked_in_at is not null)||' of '||bi.quantity||' checked in'
          from bookings b join booking_items bi on bi.booking_id=b.id left join lateral (select * from payments where booking_id=b.id order by created_at desc limit 1) p on true
          left join admins a on a.id=b.created_by where b.source='WALKIN' order by b.created_at""")
        await conn.execute("insert into export_logs(admin_id, report_name, row_counts) values($1,'DVI_Festival_Master_Report.xlsx',$2)",
                           admin["id"], {"guests": len(guests), "payments": len(ledger), "walkins": len(walkins)})
        await audit(conn, admin, "REPORT_EXPORTED", "report", None, None, None, {"name": "DVI_Festival_Master_Report.xlsx"})

    wb = Workbook(); ws = wb.active; ws.title = "Event Summary"
    ws.append(["DVI Dance Festival — Master Report"]); ws["A1"].font = Font(bold=True, size=16, color="FFECD8"); ws["A1"].fill = TITLE_FILL
    ws.merge_cells("A1:B1")
    net = float(s["verified"]) - float(s["refunds"])
    valid = s["valid_tickets"] or 0
    rows_ = [("Event", ev["name"]), ("Edition / tagline", ev.get("tagline")), ("Event date", ev.get("event_date") or "Not configured"),
             ("Venue", ev.get("venue_name") or "Not configured"), ("Generated at", datetime.now().strftime("%d-%b-%Y %H:%M UTC")), ("", ""),
             ("Total bookings", s["total_bookings"]), ("Total tickets", s["total_tickets"]), ("Online bookings", s["online"]), ("Walk-in bookings", s["walkin"]),
             ("Total booking value (excl. cancelled)", float(s["booking_value"])), ("Amount submitted (awaiting verification)", float(s["submitted"])),
             ("Verified collections (gross)", float(s["verified"])), ("Pending payments (unpaid / unverified)", float(s["pending"])),
             ("Rejected payments", float(s["rejected"])), ("Refunds", float(s["refunds"])), ("Net collections (verified − refunds)", net),
             ("Total check-ins", s["checkins"]), ("Attendance % (of valid tickets)", (s["checkins"] / valid) if valid else 0)]
    money = {"Total booking value (excl. cancelled)", "Amount submitted (awaiting verification)", "Verified collections (gross)",
             "Pending payments (unpaid / unverified)", "Rejected payments", "Refunds", "Net collections (verified − refunds)"}
    for k_, v in rows_:
        ws.append([k_, v])
        if k_ in money:
            ws.cell(ws.max_row, 2).number_format = INR
        if k_.startswith("Attendance"):
            ws.cell(ws.max_row, 2).number_format = "0.0%"
        ws.cell(ws.max_row, 1).font = Font(bold=True)
    ws.column_dimensions["A"].width, ws.column_dimensions["B"].width = 44, 30
    ws.append([]); ws.append(["Note: submitted UPI payments are NOT counted as revenue until an administrator verifies the bank transaction."])

    _sheet(wb, "Master Guest Database", ["Booking reference", "Customer name", "Mobile", "Email", "Source", "Ticket category", "Ticket ID", "Ticket status",
           "Payment status", "Booking date", "Checked in", "Check-in time"], [list(r) for r in guests], dates={"Booking date", "Check-in time"})
    _sheet(wb, "Payment Ledger", ["Booking reference", "Customer name", "UTR", "Method", "Amount", "Submitted", "Verified", "Status", "Refunded",
           "Net amount", "Verified by", "Remarks"], [list(r) for r in ledger], money={"Amount", "Refunded", "Net amount"},
           dates={"Submitted", "Verified"}, totals=("Amount", "Refunded", "Net amount"))
    _sheet(wb, "Ticket Register", ["Ticket ID", "Booking reference", "Customer name", "Ticket category", "Ticket status", "Generated",
           "Revocation", "Checked in"], [list(r) for r in register], dates={"Generated"})
    _sheet(wb, "Attendance Register", ["Ticket ID", "Customer name", "Booking reference", "Ticket category", "Check-in status", "Check-in date",
           "Check-in time", "Counter", "Checked in by"], [list(r) for r in attendance])
    _sheet(wb, "Walk-in Register", ["Booking reference", "Customer name", "Mobile", "Ticket category", "Quantity", "Payment method", "Amount received",
           "UTR", "Payment status", "Registered", "Registered by", "Check-in"], [list(r) for r in walkins], money={"Amount received"},
           dates={"Registered"}, totals=("Amount received",))
    buf = io.BytesIO(); wb.save(buf)
    return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="DVI_Festival_Master_Report.xlsx"', "Cache-Control": "no-store"})


_ = date
