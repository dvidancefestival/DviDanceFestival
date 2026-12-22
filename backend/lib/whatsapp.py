"""WhatsApp Cloud API: job queue, sender with exponential backoff, and webhook status handling.
Core booking/ticketing never depends on this succeeding."""

import asyncio
import logging
import os
from datetime import datetime, timedelta, timezone

import httpx

from lib import pg
from lib.security import booking_token, whatsapp_recipient
from lib.tickets import app_url, load_ticket_bundle, render_pdf

log = logging.getLogger("whatsapp")

PAYMENT_TYPES = {"BOOKING_RECEIVED", "PAYMENT_SUBMITTED", "PAYMENT_APPROVED", "PAYMENT_REJECTED"}
TICKET_TYPES = {"TICKET_LINK", "TICKET_PDF"}
REQUIRED_ENV = ["WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_API_VERSION",
                "WHATSAPP_TICKET_TEMPLATE", "WHATSAPP_PAYMENT_TEMPLATE"]


def configured() -> bool:
    return all(os.environ.get(k) for k in REQUIRED_ENV)


def config_status() -> dict:
    keys = REQUIRED_ENV + ["WHATSAPP_BUSINESS_ACCOUNT_ID", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN"]
    return {k: bool(os.environ.get(k)) for k in keys}


async def enqueue(conn, booking_id, message_type: str, recipient: str, dedupe_key: str, admin=None) -> None:
    await conn.execute(
        "insert into outbound_message_jobs(booking_id, message_type, recipient, dedupe_key, created_by) "
        "values($1,$2,$3,$4,$5) on conflict (dedupe_key) do nothing",
        booking_id, message_type, whatsapp_recipient(recipient), dedupe_key, admin["id"] if admin else None)


class SendError(Exception):
    def __init__(self, msg: str, retryable: bool):
        super().__init__(msg)
        self.retryable = retryable


def _base() -> str:
    return f"https://graph.facebook.com/{os.environ['WHATSAPP_API_VERSION']}/{os.environ['WHATSAPP_PHONE_NUMBER_ID']}"


def _auth() -> dict:
    return {"Authorization": f"Bearer {os.environ['WHATSAPP_ACCESS_TOKEN']}"}


def _raise_for(r: httpx.Response) -> None:
    if r.status_code < 300:
        return
    try:
        err = r.json().get("error", {})
        msg = f"{r.status_code} {err.get('code')}: {err.get('message', '')[:300]}"
    except Exception:
        msg = f"{r.status_code}: {r.text[:300]}"
    # 429 / 5xx / expired token (190) are temporary; anything else (bad template, bad number) is permanent.
    retryable = r.status_code == 429 or r.status_code >= 500 or "190" in msg or r.status_code == 401
    raise SendError(msg, retryable)


def _template(name: str, params: list[str]) -> dict:
    lang = os.environ.get("WHATSAPP_TEMPLATE_LANG", "en_US")
    t: dict = {"name": name, "language": {"code": lang}}
    if params and os.environ.get("WHATSAPP_TEMPLATE_PARAMS", "on") != "off":
        t["components"] = [{"type": "body", "parameters": [{"type": "text", "text": p[:1000]} for p in params]}]
    return t


async def _send(job: dict, booking: dict, event: dict, conn) -> str:
    to = job["recipient"]
    ref = booking["reference"]
    ticket_url = f"{app_url()}/ticket/{booking_token(booking['id'])}"
    pay_url = f"{app_url()}/payment/{ref}?k={booking_token(booking['id'])}"
    mt = job["message_type"]
    text = {
        "BOOKING_RECEIVED": f"Booking received. Pay ₹{booking['total_amount']:.0f} via UPI and submit your UTR: {pay_url}",
        "PAYMENT_SUBMITTED": "Payment details received. Our team is verifying your transaction.",
        "PAYMENT_APPROVED": f"Payment verified. Your tickets: {ticket_url}",
        "PAYMENT_REJECTED": f"Payment could not be verified. Please resubmit: {pay_url}",
    }
    async with httpx.AsyncClient(timeout=45) as c:
        if mt == "TICKET_PDF":
            tickets = await load_ticket_bundle(conn, booking["id"])
            pdf = render_pdf(event, booking, [t for t in tickets if t["status"] == "VALID"])
            up = await c.post(f"{_base()}/media", headers=_auth(),
                              data={"messaging_product": "whatsapp", "type": "application/pdf"},
                              files={"file": (f"{ref}-tickets.pdf", pdf, "application/pdf")})
            _raise_for(up)
            payload = {"messaging_product": "whatsapp", "to": to, "type": "document",
                       "document": {"id": up.json()["id"], "filename": f"{ref}-tickets.pdf",
                                    "caption": f"{event.get('name')} — tickets for {ref}"}}
        elif mt in TICKET_TYPES:
            n = len(await load_ticket_bundle(conn, booking["id"]))
            payload = {"messaging_product": "whatsapp", "to": to, "type": "template",
                       "template": _template(os.environ["WHATSAPP_TICKET_TEMPLATE"],
                                             [booking["customer_name"], ref, str(n), ticket_url])}
        else:
            payload = {"messaging_product": "whatsapp", "to": to, "type": "template",
                       "template": _template(os.environ["WHATSAPP_PAYMENT_TEMPLATE"],
                                             [booking["customer_name"], ref, text.get(mt, mt)])}
        r = await c.post(f"{_base()}/messages", headers={**_auth(), "Content-Type": "application/json"}, json=payload)
        _raise_for(r)
        return r.json()["messages"][0]["id"]


async def process_job(job_id) -> None:
    async with pg.pool().acquire() as conn:
        job = pg.row(await conn.fetchrow(
            "update outbound_message_jobs set status='PROCESSING', attempts=attempts+1, updated_at=now() "
            "where id=$1 and status='QUEUED' returning *", job_id))
        if not job:
            return
        if not configured():
            await conn.execute("update outbound_message_jobs set status='NOT_CONFIGURED', last_error=$2, updated_at=now() where id=$1",
                               job_id, "WhatsApp credentials are not configured — use manual share or retry later")
            await conn.execute("insert into message_logs(job_id, booking_id, message_type, recipient, status, error) values($1,$2,$3,$4,'NOT_CONFIGURED',$5)",
                               job_id, job["booking_id"], job["message_type"], job["recipient"], "WhatsApp not configured")
            return
        booking = pg.row(await conn.fetchrow("select * from bookings where id=$1", job["booking_id"]))
        event = await pg.get_event(conn)
        try:
            mid = await _send(job, booking, event, conn)
        except Exception as e:  # noqa: BLE001
            retryable = getattr(e, "retryable", True)
            msg = str(e)[:500]
            if retryable and job["attempts"] < job["max_attempts"]:
                delay = 30 * (2 ** (job["attempts"] - 1))
                await conn.execute("update outbound_message_jobs set status='QUEUED', last_error=$2, next_attempt_at=$3, updated_at=now() where id=$1",
                                   job_id, msg, datetime.now(timezone.utc) + timedelta(seconds=delay))
            else:
                await conn.execute("update outbound_message_jobs set status='FAILED', last_error=$2, updated_at=now() where id=$1", job_id, msg)
            await conn.execute("insert into message_logs(job_id, booking_id, message_type, recipient, status, error) values($1,$2,$3,$4,'FAILED',$5)",
                               job_id, job["booking_id"], job["message_type"], job["recipient"], msg)
            log.warning("whatsapp job %s failed: %s", job_id, msg)
            return
        await conn.execute("update outbound_message_jobs set status='ACCEPTED', last_error=null, updated_at=now() where id=$1", job_id)
        await conn.execute("insert into message_logs(job_id, booking_id, message_type, recipient, provider_message_id, status) values($1,$2,$3,$4,$5,'ACCEPTED') on conflict (provider_message_id) do nothing",
                           job_id, job["booking_id"], job["message_type"], job["recipient"], mid)


async def worker_loop() -> None:
    while True:
        try:
            if pg._pool is not None:
                async with pg.pool().acquire() as conn:
                    ids = [r["id"] for r in await conn.fetch(
                        "select id from outbound_message_jobs where status='QUEUED' and next_attempt_at<=now() order by next_attempt_at limit 10")]
                for jid in ids:
                    await process_job(jid)
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001
            log.error("whatsapp worker error: %s", e)
        await asyncio.sleep(10)


STATUS_MAP = {"sent": "SENT", "delivered": "DELIVERED", "read": "READ", "failed": "FAILED"}
_RANK = {"ACCEPTED": 0, "SENT": 1, "DELIVERED": 2, "READ": 3, "FAILED": 4}


async def handle_webhook(payload: dict) -> int:
    handled = 0
    async with pg.pool().acquire() as conn:
        for entry in payload.get("entry", []):
            for change in entry.get("changes", []):
                for st in change.get("value", {}).get("statuses", []) or []:
                    key = f"{st.get('id')}:{st.get('status')}"
                    async with conn.transaction():
                        ins = await conn.execute("insert into whatsapp_webhook_events(event_key, payload) values($1,$2) on conflict (event_key) do nothing", key, st)
                        if not ins.endswith("1"):
                            continue  # duplicate webhook delivery
                        new = STATUS_MAP.get(st.get("status", ""))
                        if not new:
                            continue
                        cur = await conn.fetchrow("select id, status from message_logs where provider_message_id=$1 for update", st.get("id"))
                        if cur and _RANK.get(new, 0) >= _RANK.get(cur["status"], 0):
                            err = (st.get("errors") or [{}])[0].get("title") if new == "FAILED" else None
                            await conn.execute("update message_logs set status=$2, error=coalesce($3,error), updated_at=now() where id=$1", cur["id"], new, err)
                        handled += 1
    return handled
