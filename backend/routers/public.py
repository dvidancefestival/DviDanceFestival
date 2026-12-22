"""Public (guest) endpoints: event info, booking creation, payment submission, private tickets."""

import hashlib
import json
from typing import Optional
from uuid import uuid4

import asyncpg
from fastapi import APIRouter, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.responses import Response

from lib import pg, supa
from lib.audit import set_booking_status
from lib.booking import create_booking, load_booking_by_ref, utr_in_use
from lib.security import booking_token, hash_token, qr_payload, rate_limit
from lib.tickets import load_ticket_bundle, render_pdf
from lib.whatsapp import enqueue
from models.schemas import BookingCreate, BookingCreated, PublicBooking, PublicItem, PublicTicket, TicketBundle

router = APIRouter(prefix="/public", tags=["public"])

REQUIRED_FIELDS = ["event_date", "start_time", "venue_name", "venue_address", "upi_id", "contact_phone"]


@router.get("/event")
async def public_event():
    async with pg.pool().acquire() as conn:
        ev = await pg.get_event(conn)
        content = await pg.get_settings(conn, ev["id"])
        tts = pg.rows(await conn.fetch("select id, name, description, price from ticket_types where event_id=$1 and is_active order by sort_order, price", ev["id"]))
    missing = [f for f in REQUIRED_FIELDS if not ev.get(f)] + ([] if tts else ["ticket_types"])
    ev.pop("created_at", None)
    return {"event": ev, "content": content, "ticket_types": tts, "missing": missing}


@router.post("/bookings", response_model=BookingCreated)
async def create_public_booking(body: BookingCreate, request: Request, idempotency_key: Optional[str] = Header(default=None)):
    rate_limit(request, "booking", 10)
    if not idempotency_key or not (8 <= len(idempotency_key) <= 80):
        raise HTTPException(400, "Missing Idempotency-Key header")
    req_hash = hashlib.sha256(body.model_dump_json().encode()).hexdigest()
    key = f"booking:{idempotency_key}"
    async with pg.pool().acquire() as conn:
        async with conn.transaction():
            prev = await conn.fetchrow("select request_hash, response from idempotency_keys where key=$1 for update", key)
            if prev:
                if prev["request_hash"] != req_hash:
                    raise HTTPException(409, "This checkout was already submitted with different details")
                return BookingCreated(**prev["response"])
            ev = await pg.get_event(conn)
            b = await create_booking(conn, ev, body, "WEBSITE")
            await conn.execute("insert into payments(booking_id, method, amount, status) values($1,'UPI',$2,'PENDING')", b["id"], b["total"])
            await enqueue(conn, b["id"], "BOOKING_RECEIVED", body.customer_mobile, f"booking_received:{b['id']}")
            out = BookingCreated(reference=b["reference"], access_key=b["access_key"], total_amount=float(b["total"]))
            await conn.execute("insert into idempotency_keys(key, scope, request_hash, response) values($1,'booking',$2,$3)",
                               key, req_hash, json.loads(out.model_dump_json()))
    return out


async def _public_booking(conn, b) -> PublicBooking:
    ev = await pg.get_event(conn)
    items = await conn.fetch("select ticket_type_name, unit_price, quantity, subtotal from booking_items where booking_id=$1", b["id"])
    p = await conn.fetchrow("select status, utr, rejection_reason from payments where booking_id=$1 order by created_at desc limit 1", b["id"])
    return PublicBooking(
        reference=b["reference"], customer_name=b["customer_name"], status=b["status"], source=b["source"],
        items=[PublicItem(**pg.row(i)) for i in items], subtotal=float(b["subtotal"]), tax_amount=float(b["tax_amount"]),
        fee_amount=float(b["fee_amount"]), total_amount=float(b["total_amount"]),
        payment_status=p["status"] if p else None, submitted_utr=p["utr"] if p else None,
        rejection_reason=p["rejection_reason"] if p else None, upi_id=ev.get("upi_id"), upi_payee_name=ev.get("upi_payee_name"),
        upi_qr_url=ev.get("upi_qr_url"), payment_instructions=ev.get("payment_instructions"), event_name=ev["name"],
        ticket_path=f"/ticket/{booking_token(b['id'])}" if b["status"] == "CONFIRMED" else None)


@router.get("/bookings/{reference}", response_model=PublicBooking)
async def get_public_booking(reference: str, k: str, request: Request):
    rate_limit(request, "booking_view", 60)
    async with pg.pool().acquire() as conn:
        b = await load_booking_by_ref(conn, reference, k)
        return await _public_booking(conn, b)


@router.post("/bookings/{reference}/payment", response_model=PublicBooking)
async def submit_payment(reference: str, request: Request, k: str = Form(...), utr: str = Form(...),
                         remarks: str = Form(default=""), screenshot: UploadFile = File(...)):
    rate_limit(request, "payment", 8)
    utr = utr.strip().upper()
    if not (6 <= len(utr) <= 30) or not utr.isalnum():
        raise HTTPException(422, "Enter the UTR / transaction reference exactly as shown in your UPI app (6–30 letters or digits)")
    data = await screenshot.read(5 * 1024 * 1024 + 1)
    ext = supa.check_image(screenshot.content_type, data)
    async with pg.pool().acquire() as conn:
        b = await load_booking_by_ref(conn, reference, k)
        if b["status"] not in ("PENDING_PAYMENT", "REJECTED"):
            raise HTTPException(409, f"Payment already submitted for this booking (status: {b['status']})")
        if await utr_in_use(conn, utr, b["id"]):
            raise HTTPException(409, "Duplicate UTR detected — this transaction reference has already been used")
        path = f"payments/{b['id']}/{uuid4()}.{ext}"
        await supa.upload(supa.PRIVATE_BUCKET(), path, data, screenshot.content_type or "image/png")
        try:
            async with conn.transaction():
                live = await conn.fetchrow("select id from payments where booking_id=$1 and status='PENDING' for update", b["id"])
                if live:
                    pid = live["id"]
                    await conn.execute("update payments set utr=$2, screenshot_path=$3, remarks=$4, status='SUBMITTED', submitted_at=now(), "
                                       "amount=$5, updated_at=now() where id=$1", pid, utr, path, remarks[:500] or None, b["total_amount"])
                else:
                    pid = await conn.fetchval("insert into payments(booking_id, method, utr, amount, screenshot_path, remarks, status, submitted_at) "
                                              "values($1,'UPI',$2,$3,$4,$5,'SUBMITTED',now()) returning id",
                                              b["id"], utr, b["total_amount"], path, remarks[:500] or None)
                await set_booking_status(conn, b["id"], b["status"], "PAYMENT_SUBMITTED")
                await enqueue(conn, b["id"], "PAYMENT_SUBMITTED", b["customer_mobile"], f"payment_submitted:{pid}")
        except asyncpg.UniqueViolationError:
            raise HTTPException(409, "Duplicate UTR detected — this transaction reference has already been used")
        b = await conn.fetchrow("select * from bookings where id=$1", b["id"])
        return await _public_booking(conn, b)


async def _bundle(conn, token: str):
    b = await conn.fetchrow("select * from bookings where access_token_hash=$1", hash_token(token))
    if not b:
        raise HTTPException(404, "Ticket link is invalid")
    if b["status"] != "CONFIRMED":
        raise HTTPException(409, f"Tickets are not available yet (booking status: {b['status']})")
    return b, await load_ticket_bundle(conn, b["id"])


@router.get("/tickets/{token}", response_model=TicketBundle)
async def ticket_bundle(token: str, request: Request):
    rate_limit(request, "ticket_view", 60)
    async with pg.pool().acquire() as conn:
        b, tickets = await _bundle(conn, token)
        ev = await pg.get_event(conn)
    return TicketBundle(
        reference=b["reference"], customer_name=b["customer_name"], event_name=ev["name"], event_date=ev.get("event_date"),
        start_time=ev.get("start_time"), venue_name=ev.get("venue_name"), venue_address=ev.get("venue_address"), logo_url=ev.get("logo_url"),
        tickets=[PublicTicket(ticket_code=t["ticket_code"], ticket_type_name=t["ticket_type_name"], status=t["status"],
                              qr_payload=qr_payload(t["id"]) if t["status"] == "VALID" else None, checked_in_at=t["checked_in_at"]) for t in tickets])


@router.get("/tickets/{token}/pdf")
async def ticket_pdf(token: str, request: Request, code: Optional[str] = None):
    rate_limit(request, "ticket_pdf", 30)
    async with pg.pool().acquire() as conn:
        b, tickets = await _bundle(conn, token)
        ev = await pg.get_event(conn)
    sel = [t for t in tickets if t["status"] == "VALID" and (not code or t["ticket_code"] == code)]
    if not sel:
        raise HTTPException(404, "Ticket not found")
    name = f"{b['reference']}-{code or 'all'}.pdf"
    return Response(render_pdf(ev, pg.row(b), sel), media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"})
