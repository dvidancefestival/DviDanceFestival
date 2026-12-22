"""Core booking engine shared by website and walk-in flows: server-side pricing, transactional
payment approval (idempotent), and atomic check-in."""

from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID

from fastapi import HTTPException

from lib import pg
from lib.audit import audit, set_booking_status
from lib.security import QR_PREFIX, booking_token, hash_token, random_code
from lib.tickets import generate_tickets
from lib.whatsapp import enqueue

TWO = Decimal("0.01")


def _uuid(v: str) -> UUID:
    try:
        return UUID(str(v))
    except ValueError:
        raise HTTPException(404, "Not found")


async def price_cart(conn, event: dict, items) -> tuple[list[dict], Decimal, Decimal, Decimal, Decimal]:
    """Prices come from the database, never from the client."""
    merged: dict[str, int] = {}
    for it in items:
        merged[it.ticket_type_id] = merged.get(it.ticket_type_id, 0) + it.quantity
    if sum(merged.values()) > 50:
        raise HTTPException(422, "A single booking can contain at most 50 passes")
    lines, subtotal = [], Decimal(0)
    for tt_id, qty in merged.items():
        if qty > 50:
            raise HTTPException(422, "Quantity too large")
        tt = await conn.fetchrow("select id, name, price from ticket_types where id=$1 and event_id=$2 and is_active",
                                 _uuid(tt_id), UUID(event["id"]))
        if not tt:
            raise HTTPException(422, "One of the selected ticket categories is not available")
        line = (tt["price"] * qty).quantize(TWO)
        lines.append({"ticket_type_id": tt["id"], "name": tt["name"], "unit_price": tt["price"], "quantity": qty, "subtotal": line})
        subtotal += line
    tax = (subtotal * Decimal(str(event["tax_percent"])) / 100).quantize(TWO, ROUND_HALF_UP)
    fee = Decimal(str(event["convenience_fee"])) if subtotal > 0 else Decimal(0)
    return lines, subtotal, tax, fee, subtotal + tax + fee


async def create_booking(conn, event: dict, data, source: str, admin=None) -> dict:
    lines, subtotal, tax, fee, total = await price_cart(conn, event, data.items)
    bid = await conn.fetchval("select gen_random_uuid()")
    for _ in range(5):
        ref = f"{event['booking_prefix']}-{random_code(6)}"
        if not await conn.fetchval("select 1 from bookings where reference=$1", ref):
            break
    await conn.execute(
        "insert into bookings(id, event_id, reference, access_token_hash, customer_name, customer_mobile, customer_email, "
        "source, status, subtotal, tax_amount, fee_amount, total_amount, remarks, created_by) "
        "values($1,$2,$3,$4,$5,$6,$7,$8,'PENDING_PAYMENT',$9,$10,$11,$12,$13,$14)",
        bid, UUID(event["id"]), ref, hash_token(booking_token(bid)), data.customer_name, data.customer_mobile,
        data.customer_email, source, subtotal, tax, fee, total, getattr(data, "remarks", None), admin["id"] if admin else None)
    await conn.execute("insert into booking_status_history(booking_id, to_status, changed_by) values($1,'PENDING_PAYMENT',$2)",
                       bid, admin["id"] if admin else None)
    for ln in lines:
        await conn.execute(
            "insert into booking_items(booking_id, ticket_type_id, ticket_type_name, unit_price, quantity, subtotal) values($1,$2,$3,$4,$5,$6)",
            bid, ln["ticket_type_id"], ln["name"], ln["unit_price"], ln["quantity"], ln["subtotal"])
    return {"id": bid, "reference": ref, "total": total, "access_key": booking_token(bid)}


async def utr_in_use(conn, utr: str, booking_id) -> bool:
    return bool(await conn.fetchval(
        "select 1 from payments where upper(utr)=upper($1) and status <> 'REJECTED' and booking_id <> $2", utr, booking_id))


async def approve_payment(conn, payment_id, admin: dict, remarks: str | None = None) -> dict:
    """Transactional + idempotent: a second Approve returns the existing result, never new tickets."""
    async with conn.transaction():
        p = await conn.fetchrow("select * from payments where id=$1 for update", _uuid(payment_id))
        if not p:
            raise HTTPException(404, "Payment not found")
        b = await conn.fetchrow("select * from bookings where id=$1 for update", p["booking_id"])
        if p["status"] == "VERIFIED" and b["status"] == "CONFIRMED":
            n = await conn.fetchval("select count(*) from tickets where booking_id=$1", b["id"])
            return {"already_approved": True, "tickets": n, "booking_id": str(b["id"])}
        if p["status"] not in ("SUBMITTED", "PENDING"):
            raise HTTPException(409, f"Payment is {p['status']} and cannot be approved")
        if b["status"] in ("CANCELLED", "CONFIRMED"):
            raise HTTPException(409, f"Booking is {b['status']}")
        if p["method"] == "UPI" and not p["utr"]:
            raise HTTPException(409, "No UTR has been submitted for this payment")
        if p["utr"] and await utr_in_use(conn, p["utr"], b["id"]):
            raise HTTPException(409, "Duplicate UTR detected — this UTR is used by another booking")
        await conn.execute("update payments set status='VERIFIED', verified_at=now(), verified_by=$2, "
                           "remarks=coalesce($3, remarks), updated_at=now() where id=$1", p["id"], admin["id"], remarks)
        await set_booking_status(conn, b["id"], b["status"], "CONFIRMED", admin)
        prefix = await conn.fetchval("select booking_prefix from events where id=$1", b["event_id"])
        created = await generate_tickets(conn, b["id"], prefix)
        await enqueue(conn, b["id"], "TICKET_LINK", b["customer_mobile"], f"ticket_link:{b['id']}:initial", admin)
        await enqueue(conn, b["id"], "TICKET_PDF", b["customer_mobile"], f"ticket_pdf:{b['id']}:initial", admin)
        await audit(conn, admin, "PAYMENT_APPROVED", "payment", p["id"], {"status": p["status"]}, {"status": "VERIFIED"},
                    {"booking": b["reference"], "utr": p["utr"], "amount": p["amount"]})
        await audit(conn, admin, "TICKETS_GENERATED", "booking", b["id"], None, {"count": created}, {"booking": b["reference"]})
        return {"already_approved": False, "tickets": created, "booking_id": str(b["id"])}


async def checkin(conn, code: str, counter_id: str, admin: dict) -> dict:
    code = code.strip()
    if "/" in code:  # tolerate a URL-shaped scan
        code = code.rstrip("/").rsplit("/", 1)[-1]
    counter = await conn.fetchrow("select id, name from counters where id=$1 and is_active", _uuid(counter_id))
    if not counter:
        raise HTTPException(422, "Select a valid entry counter")
    async with conn.transaction():
        sel = ("select t.*, b.reference, b.customer_name, b.status as booking_status, bi.ticket_type_name from tickets t "
               "join bookings b on b.id=t.booking_id join booking_items bi on bi.id=t.booking_item_id ")
        if code.startswith(QR_PREFIX):
            t = await conn.fetchrow(sel + "where t.token_hash=$1 for update of t", hash_token(code[len(QR_PREFIX):]))
        else:
            t = await conn.fetchrow(sel + "where t.ticket_code=upper($1) for update of t", code)
        if not t:
            return {"result": "INVALID", "message": "Ticket does not exist"}
        b = {"reference": t["reference"], "customer_name": t["customer_name"], "status": t["booking_status"]}
        tt = t["ticket_type_name"]
        base = {"ticket_code": t["ticket_code"], "customer_name": b["customer_name"], "ticket_type_name": tt,
                "booking_reference": b["reference"], "counter_name": counter["name"]}

        async def log(status):
            await conn.execute("insert into checkins(ticket_id, counter_id, counter_name, admin_id, status) values($1,$2,$3,$4,$5)",
                               t["id"], counter["id"], counter["name"], admin["id"], status)

        if t["status"] == "REVOKED":
            await log("REVOKED")
            return {**base, "result": "REVOKED", "message": f"Ticket has been revoked: {t['revoke_reason'] or ''}".strip()}
        if b["status"] != "CONFIRMED":
            await log("NOT_CONFIRMED")
            return {**base, "result": "NOT_CONFIRMED", "message": f"Booking is not confirmed ({b['status']})"}
        # Conditional update: only one scanner can flip checked_in_at from NULL.
        stamp = await conn.fetchval("update tickets set checked_in_at=now() where id=$1 and checked_in_at is null returning checked_in_at", t["id"])
        if stamp is None:
            prev = await conn.fetchrow("select c.scanned_at, c.counter_name, a.email from checkins c left join admins a on a.id=c.admin_id "
                                       "where c.ticket_id=$1 and c.status='SUCCESS'", t["id"])
            await log("DUPLICATE")
            return {**base, "result": "DUPLICATE", "message": "Already checked in — do not admit again",
                    "previous_checked_in_at": prev["scanned_at"].isoformat() if prev else None,
                    "previous_counter_name": prev["counter_name"] if prev else None,
                    "previous_admin_email": prev["email"] if prev else None}
        await log("SUCCESS")
        await audit(conn, admin, "TICKET_CHECKED_IN", "ticket", t["id"], None, {"counter": counter["name"]}, {"ticket": t["ticket_code"]})
        return {**base, "result": "SUCCESS", "message": "Valid ticket — admit guest", "checked_in_at": stamp.isoformat()}


async def load_booking_by_ref(conn, ref: str, key: str):
    b = await conn.fetchrow("select * from bookings where reference=$1", ref.upper())
    if not b or not key or hash_token(key) != b["access_token_hash"]:
        raise HTTPException(404, "Booking not found — please use the link from your booking confirmation")
    return b


__all__ = ["pg", "create_booking", "approve_payment", "checkin", "price_cart", "utr_in_use", "load_booking_by_ref"]
