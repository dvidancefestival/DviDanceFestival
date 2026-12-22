"""Admin: auth, bookings, payments, tickets, walk-ins, check-in."""

from datetime import date
from typing import Optional
from uuid import UUID, uuid4

import asyncpg
from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile

from lib import pg, supa
from lib.audit import audit, set_booking_status
from lib.auth import AT, clear_session_cookies, forget_token, require_admin, set_session_cookies
from lib.booking import _uuid, approve_payment, checkin, create_booking, utr_in_use
from lib.security import booking_token, rate_limit
from lib.tickets import app_url, load_ticket_bundle, render_pdf
from lib.whatsapp import enqueue
from models.schemas import AdminMe, ApproveIn, CheckinIn, CheckinResult, LoginIn, ReasonIn, RefundIn, WalkinIn

router = APIRouter(prefix="/admin", tags=["admin"])
Admin = Depends(require_admin)


# ---------------- auth ----------------
@router.post("/auth/login", response_model=AdminMe)
async def login(body: LoginIn, request: Request, response: Response):
    rate_limit(request, "login", 8)
    email = body.email.lower()
    async with pg.pool().acquire() as conn:
        admin = await conn.fetchrow("select id, email, full_name from admins where email=$1 and is_active", email)
    session = await supa.password_sign_in(email, body.password)
    if not session or not admin:
        raise HTTPException(401, "Invalid email or password")
    set_session_cookies(response, session)
    async with pg.pool().acquire() as conn:
        await conn.execute("update admins set last_login_at=now(), auth_user_id=coalesce(auth_user_id,$2) where id=$1",
                           admin["id"], UUID(session["user"]["id"]))
        await audit(conn, pg.row(admin), "ADMIN_LOGIN", "admin", admin["id"])
    return AdminMe(**pg.row(admin))


@router.post("/auth/logout")
async def logout(request: Request, response: Response):
    tok = request.cookies.get(AT)
    forget_token(tok)
    if tok:
        try:
            await supa.sign_out(tok)
        except Exception:  # noqa: BLE001
            pass
    clear_session_cookies(response)
    return {"ok": True}


@router.get("/auth/me", response_model=AdminMe)
async def me(admin=Admin):
    return AdminMe(**admin)


# ---------------- bookings ----------------
@router.get("/bookings")
async def list_bookings(q: Optional[str] = None, status: Optional[str] = None, source: Optional[str] = None,
                        date_from: Optional[date] = None, date_to: Optional[date] = None, admin=Admin):
    sql = ("select b.id, b.reference, b.customer_name, b.customer_mobile, b.customer_email, b.source, b.status, b.total_amount, b.created_at, "
           "(select coalesce(sum(quantity),0) from booking_items where booking_id=b.id) as passes, "
           "(select status from payments where booking_id=b.id order by created_at desc limit 1) as payment_status, "
           "(select count(*) from tickets where booking_id=b.id and status='VALID') as valid_tickets, "
           "(select count(*) from tickets where booking_id=b.id and checked_in_at is not null) as checked_in, "
           "(select count(*) from outbound_message_jobs where booking_id=b.id and status in ('FAILED','NOT_CONFIGURED')) as msg_failures "
           "from bookings b where 1=1")
    args: list = []
    if q:
        args.append(f"%{q.strip().lower()}%")
        sql += f" and (lower(b.reference) like ${len(args)} or lower(b.customer_name) like ${len(args)} or b.customer_mobile like ${len(args)})"
    if status:
        args.append(status); sql += f" and b.status=${len(args)}"
    if source:
        args.append(source); sql += f" and b.source=${len(args)}"
    if date_from:
        args.append(date_from); sql += f" and (b.created_at at time zone 'Asia/Kolkata')::date >= ${len(args)}"
    if date_to:
        args.append(date_to); sql += f" and (b.created_at at time zone 'Asia/Kolkata')::date <= ${len(args)}"
    sql += " order by b.created_at desc limit 500"
    async with pg.pool().acquire() as conn:
        return pg.rows(await conn.fetch(sql, *args))


@router.get("/bookings/{booking_id}")
async def booking_detail(booking_id: str, admin=Admin):
    bid = _uuid(booking_id)
    async with pg.pool().acquire() as conn:
        b = pg.row(await conn.fetchrow("select * from bookings where id=$1", bid))
        if not b:
            raise HTTPException(404, "Booking not found")
        b.pop("access_token_hash", None)
        payments = pg.rows(await conn.fetch(
            "select p.*, a.email as verified_by_email from payments p left join admins a on a.id=p.verified_by where booking_id=$1 order by created_at", bid))
        for p in payments:
            p["has_screenshot"] = bool(p.pop("screenshot_path", None))
            p["refunds"] = pg.rows(await conn.fetch("select r.*, a.email as recorded_by_email from refunds r join admins a on a.id=r.recorded_by where payment_id=$1 order by created_at", UUID(p["id"])))
        data = {
            "booking": b,
            "items": pg.rows(await conn.fetch("select * from booking_items where booking_id=$1", bid)),
            "payments": payments,
            "tickets": await load_ticket_bundle(conn, bid),
            "messages": pg.rows(await conn.fetch("select * from outbound_message_jobs where booking_id=$1 order by created_at desc", bid)),
            "message_logs": pg.rows(await conn.fetch("select * from message_logs where booking_id=$1 order by created_at desc", bid)),
            "history": pg.rows(await conn.fetch("select h.*, a.email as admin_email from booking_status_history h left join admins a on a.id=h.changed_by where booking_id=$1 order by created_at", bid)),
            "audit": pg.rows(await conn.fetch("select * from audit_logs where entity_id=$1 or (metadata->>'booking')=$2 order by created_at desc limit 100", booking_id, b["reference"])),
        }
    tok = booking_token(bid)
    data["links"] = {"payment": f"{app_url()}/payment/{b['reference']}?k={tok}",
                     "ticket": f"{app_url()}/ticket/{tok}" if b["status"] == "CONFIRMED" else None}
    return data


@router.post("/bookings/{booking_id}/cancel")
async def cancel_booking(booking_id: str, body: ReasonIn, admin=Admin):
    async with pg.pool().acquire() as conn:
        async with conn.transaction():
            b = await conn.fetchrow("select * from bookings where id=$1 for update", _uuid(booking_id))
            if not b:
                raise HTTPException(404, "Booking not found")
            if b["status"] == "CANCELLED":
                return {"ok": True, "already": True}
            await conn.execute("update bookings set cancel_reason=$2 where id=$1", b["id"], body.reason)
            await set_booking_status(conn, b["id"], b["status"], "CANCELLED", admin, body.reason)
            n = await conn.execute("update tickets set status='REVOKED', revoked_at=now(), revoked_by=$2, revoke_reason=$3 "
                                   "where booking_id=$1 and status='VALID'", b["id"], admin["id"], f"Booking cancelled: {body.reason}")
            await conn.execute("update outbound_message_jobs set status='CANCELLED' where booking_id=$1 and status='QUEUED'", b["id"])
            await audit(conn, admin, "BOOKING_CANCELLED", "booking", b["id"], {"status": b["status"]}, {"status": "CANCELLED"},
                        {"booking": b["reference"], "reason": body.reason, "tickets_revoked": n})
    return {"ok": True}


@router.post("/bookings/{booking_id}/resend")
async def resend_tickets(booking_id: str, admin=Admin):
    """Re-queues delivery of the EXISTING tickets — never generates new ones."""
    async with pg.pool().acquire() as conn:
        async with conn.transaction():
            b = await conn.fetchrow("select * from bookings where id=$1 for update", _uuid(booking_id))
            if not b or b["status"] != "CONFIRMED":
                raise HTTPException(409, "Only confirmed bookings can have tickets resent")
            n = await conn.fetchval("select count(*) from outbound_message_jobs where booking_id=$1 and message_type='TICKET_LINK'", b["id"])
            await enqueue(conn, b["id"], "TICKET_LINK", b["customer_mobile"], f"ticket_link:{b['id']}:resend{n}", admin)
            await enqueue(conn, b["id"], "TICKET_PDF", b["customer_mobile"], f"ticket_pdf:{b['id']}:resend{n}", admin)
            await audit(conn, admin, "TICKET_RESEND", "booking", b["id"], None, None, {"booking": b["reference"], "round": n})
    return {"ok": True, "queued": 2}


@router.get("/bookings/{booking_id}/pdf")
async def booking_pdf(booking_id: str, admin=Admin):
    async with pg.pool().acquire() as conn:
        b = pg.row(await conn.fetchrow("select * from bookings where id=$1", _uuid(booking_id)))
        if not b or b["status"] != "CONFIRMED":
            raise HTTPException(409, "Tickets exist only for confirmed bookings")
        tickets = [t for t in await load_ticket_bundle(conn, _uuid(booking_id)) if t["status"] == "VALID"]
        ev = await pg.get_event(conn)
    return Response(render_pdf(ev, b, tickets), media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{b["reference"]}-tickets.pdf"'})


# ---------------- payments ----------------
@router.get("/payments")
async def list_payments(status: Optional[str] = None, q: Optional[str] = None, admin=Admin):
    sql = ("select p.id, p.booking_id, p.method, p.utr, p.amount, p.status, p.submitted_at, p.verified_at, p.rejection_reason, "
           "p.refunded_amount, p.remarks, (p.screenshot_path is not null) as has_screenshot, a.email as verified_by_email, "
           "b.reference, b.customer_name, b.customer_mobile, b.total_amount, b.source, b.status as booking_status, "
           "(select count(*) from payments p2 where upper(p2.utr)=upper(p.utr) and p2.id<>p.id) as utr_duplicates "
           "from payments p join bookings b on b.id=p.booking_id left join admins a on a.id=p.verified_by where 1=1")
    args: list = []
    if status:
        args.append(status); sql += f" and p.status=${len(args)}"
    if q:
        args.append(f"%{q.strip().lower()}%")
        sql += f" and (lower(p.utr) like ${len(args)} or lower(b.reference) like ${len(args)} or lower(b.customer_name) like ${len(args)})"
    sql += " order by coalesce(p.submitted_at, p.created_at) desc limit 500"
    async with pg.pool().acquire() as conn:
        return pg.rows(await conn.fetch(sql, *args))


@router.get("/payments/{payment_id}/screenshot")
async def payment_screenshot(payment_id: str, admin=Admin):
    async with pg.pool().acquire() as conn:
        path = await conn.fetchval("select screenshot_path from payments where id=$1", _uuid(payment_id))
        if not path:
            raise HTTPException(404, "No screenshot was uploaded for this payment")
        await audit(conn, admin, "SCREENSHOT_VIEWED", "payment", payment_id)
    return {"url": await supa.signed_url(supa.PRIVATE_BUCKET(), path, 300)}


@router.post("/payments/{payment_id}/screenshot")
async def attach_screenshot(payment_id: str, screenshot: UploadFile = File(...), admin=Admin):
    data = await screenshot.read(5 * 1024 * 1024 + 1)
    ext = supa.check_image(screenshot.content_type, data)
    async with pg.pool().acquire() as conn:
        p = await conn.fetchrow("select booking_id from payments where id=$1", _uuid(payment_id))
        if not p:
            raise HTTPException(404, "Payment not found")
        path = f"payments/{p['booking_id']}/{uuid4()}.{ext}"
        await supa.upload(supa.PRIVATE_BUCKET(), path, data, screenshot.content_type or "image/png")
        await conn.execute("update payments set screenshot_path=$2, updated_at=now() where id=$1", _uuid(payment_id), path)
        await audit(conn, admin, "SCREENSHOT_ATTACHED", "payment", payment_id)
    return {"ok": True}


@router.post("/payments/{payment_id}/approve")
async def approve(payment_id: str, body: ApproveIn, admin=Admin):
    async with pg.pool().acquire() as conn:
        try:
            return await approve_payment(conn, payment_id, admin, body.remarks)
        except asyncpg.UniqueViolationError:
            raise HTTPException(409, "Duplicate UTR detected — this UTR is used by another booking")


@router.post("/payments/{payment_id}/reject")
async def reject(payment_id: str, body: ReasonIn, admin=Admin):
    async with pg.pool().acquire() as conn:
        async with conn.transaction():
            p = await conn.fetchrow("select * from payments where id=$1 for update", _uuid(payment_id))
            if not p:
                raise HTTPException(404, "Payment not found")
            if p["status"] == "REJECTED":
                return {"ok": True, "already": True}
            if p["status"] != "SUBMITTED":
                raise HTTPException(409, f"Payment is {p['status']} and cannot be rejected")
            b = await conn.fetchrow("select * from bookings where id=$1 for update", p["booking_id"])
            await conn.execute("update payments set status='REJECTED', rejection_reason=$2, verified_at=now(), verified_by=$3, updated_at=now() where id=$1",
                               p["id"], body.reason, admin["id"])
            await set_booking_status(conn, b["id"], b["status"], "REJECTED", admin, body.reason)
            await enqueue(conn, b["id"], "PAYMENT_REJECTED", b["customer_mobile"], f"payment_rejected:{p['id']}", admin)
            await audit(conn, admin, "PAYMENT_REJECTED", "payment", p["id"], {"status": p["status"]}, {"status": "REJECTED"},
                        {"booking": b["reference"], "reason": body.reason, "utr": p["utr"]})
    return {"ok": True}


@router.post("/payments/{payment_id}/refunds")
async def record_refund(payment_id: str, body: RefundIn, admin=Admin):
    async with pg.pool().acquire() as conn:
        async with conn.transaction():
            p = await conn.fetchrow("select * from payments where id=$1 for update", _uuid(payment_id))
            if not p or p["status"] not in ("VERIFIED", "PARTIALLY_REFUNDED"):
                raise HTTPException(409, "Refunds can be recorded only against verified payments")
            remaining = float(p["amount"]) - float(p["refunded_amount"])
            if body.amount > remaining + 0.001:
                raise HTTPException(422, f"Refund exceeds the remaining refundable amount (₹{remaining:.2f})")
            await conn.execute("insert into refunds(payment_id, amount, refund_date, reference, remarks, recorded_by) values($1,$2,$3,$4,$5,$6)",
                               p["id"], body.amount, body.refund_date, body.reference, body.remarks, admin["id"])
            total = float(p["refunded_amount"]) + body.amount
            new_status = "REFUNDED" if total >= float(p["amount"]) - 0.001 else "PARTIALLY_REFUNDED"
            await conn.execute("update payments set refunded_amount=$2, status=$3, updated_at=now() where id=$1", p["id"], total, new_status)
            ref = await conn.fetchval("select reference from bookings where id=$1", p["booking_id"])
            await audit(conn, admin, "REFUND_RECORDED", "payment", p["id"], {"refunded": float(p["refunded_amount"])},
                        {"refunded": total, "status": new_status}, {"booking": ref, "amount": body.amount, "reference": body.reference})
    return {"ok": True, "status": new_status}


# ---------------- tickets ----------------
@router.get("/tickets")
async def list_tickets(q: Optional[str] = None, status: Optional[str] = None, admin=Admin):
    sql = ("select t.id, t.ticket_code, t.status, t.generated_at, t.checked_in_at, t.revoke_reason, bi.ticket_type_name, "
           "b.id as booking_id, b.reference, b.customer_name, b.customer_mobile, b.source, "
           "(select counter_name from checkins c where c.ticket_id=t.id and c.status='SUCCESS') as counter_name "
           "from tickets t join bookings b on b.id=t.booking_id join booking_items bi on bi.id=t.booking_item_id where 1=1")
    args: list = []
    if q:
        args.append(f"%{q.strip().lower()}%")
        sql += f" and (lower(t.ticket_code) like ${len(args)} or lower(b.reference) like ${len(args)} or lower(b.customer_name) like ${len(args)} or b.customer_mobile like ${len(args)})"
    if status == "CHECKED_IN":
        sql += " and t.checked_in_at is not null"
    elif status:
        args.append(status); sql += f" and t.status=${len(args)}"
    sql += " order by t.generated_at desc limit 500"
    async with pg.pool().acquire() as conn:
        return pg.rows(await conn.fetch(sql, *args))


@router.post("/tickets/{ticket_id}/revoke")
async def revoke_ticket(ticket_id: str, body: ReasonIn, admin=Admin):
    async with pg.pool().acquire() as conn:
        async with conn.transaction():
            t = await conn.fetchrow("select * from tickets where id=$1 for update", _uuid(ticket_id))
            if not t:
                raise HTTPException(404, "Ticket not found")
            if t["status"] == "REVOKED":
                return {"ok": True, "already": True}
            await conn.execute("update tickets set status='REVOKED', revoked_at=now(), revoked_by=$2, revoke_reason=$3 where id=$1",
                               t["id"], admin["id"], body.reason)
            await audit(conn, admin, "TICKET_REVOKED", "ticket", t["id"], {"status": "VALID"}, {"status": "REVOKED"},
                        {"ticket": t["ticket_code"], "reason": body.reason})
    return {"ok": True}


@router.get("/tickets/{ticket_id}/checkins")
async def ticket_checkins(ticket_id: str, admin=Admin):
    async with pg.pool().acquire() as conn:
        return pg.rows(await conn.fetch("select c.*, a.email as admin_email from checkins c left join admins a on a.id=c.admin_id "
                                        "where ticket_id=$1 order by scanned_at desc", _uuid(ticket_id)))


# ---------------- walk-ins ----------------
@router.post("/walkins")
async def create_walkin(body: WalkinIn, admin=Admin):
    utr = (body.utr or "").strip().upper() or None
    if body.payment_method == "UPI" and not utr:
        raise HTTPException(422, "UPI walk-ins need the UTR / transaction reference")
    async with pg.pool().acquire() as conn:
        try:
            async with conn.transaction():
                ev = await pg.get_event(conn)
                b = await create_booking(conn, ev, body, "WALKIN", admin)
                if body.payment_method == "CASH" and body.amount_received + 0.001 < float(b["total"]):
                    raise HTTPException(422, f"Cash received is less than the payable amount (₹{float(b['total']):.2f})")
                if utr and await utr_in_use(conn, utr, b["id"]):
                    raise HTTPException(409, "Duplicate UTR detected — this UTR is used by another booking")
                pid = await conn.fetchval(
                    "insert into payments(booking_id, method, utr, amount, remarks, status, submitted_at) values($1,$2,$3,$4,$5,$6,now()) returning id",
                    b["id"], body.payment_method, utr, body.amount_received if body.payment_method == "CASH" else b["total"],
                    body.remarks, "PENDING" if body.payment_method == "CASH" else "SUBMITTED")
                if body.payment_method == "UPI":
                    await set_booking_status(conn, b["id"], "PENDING_PAYMENT", "PAYMENT_SUBMITTED", admin)
                await audit(conn, admin, "WALKIN_CREATED", "booking", b["id"], None,
                            {"method": body.payment_method, "amount": body.amount_received}, {"booking": b["reference"]})
        except asyncpg.UniqueViolationError:
            raise HTTPException(409, "Duplicate UTR detected")
        result = {"booking_id": str(b["id"]), "reference": b["reference"], "payment_id": str(pid), "total_amount": float(b["total"]),
                  "confirmed": False, "tickets": []}
        if body.payment_method == "CASH" and body.confirm_now:
            await approve_payment(conn, pid, admin, "Cash collected at walk-in desk")
            await audit(conn, admin, "WALKIN_PAYMENT_CONFIRMED", "payment", pid, None, {"status": "VERIFIED"}, {"booking": b["reference"]})
            result["confirmed"] = True
            result["tickets"] = await load_ticket_bundle(conn, b["id"])
    return result


# ---------------- check-in ----------------
@router.get("/counters")
async def list_counters(admin=Admin):
    async with pg.pool().acquire() as conn:
        return pg.rows(await conn.fetch("select id, name, is_active from counters order by name"))


@router.post("/checkin", response_model=CheckinResult)
async def do_checkin(body: CheckinIn, request: Request, admin=Admin):
    rate_limit(request, "checkin", 240)
    async with pg.pool().acquire() as conn:
        return CheckinResult(**await checkin(conn, body.code, body.counter_id, admin))


@router.get("/checkin/search")
async def checkin_search(q: str, admin=Admin):
    if len(q.strip()) < 2:
        return []
    return await list_tickets(q=q, status=None, admin=admin)


@router.get("/checkin/contingency")
async def contingency(admin=Admin):
    """Read-only list for offline reference. It cannot admit anyone — check-in always needs the server."""
    async with pg.pool().acquire() as conn:
        rs = pg.rows(await conn.fetch(
            "select t.ticket_code, t.status, t.checked_in_at, bi.ticket_type_name, b.reference, b.customer_name, right(b.customer_mobile,4) as mobile_last4 "
            "from tickets t join bookings b on b.id=t.booking_id join booking_items bi on bi.id=t.booking_item_id where b.status='CONFIRMED' order by b.customer_name"))
        await audit(conn, admin, "CONTINGENCY_LIST_DOWNLOADED", "tickets", None, None, None, {"rows": len(rs)})
    return rs
