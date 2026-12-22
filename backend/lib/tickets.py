"""Ticket generation (idempotent) and branded PDF rendering."""

import io
import os
import secrets

from reportlab.graphics import renderPDF
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A5, landscape
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from lib.security import hash_token, qr_payload, random_code, ticket_qr_token

CREAM, SAFFRON, MAROON, PLUM, RED = (HexColor(c) for c in ("#ffecd8", "#ffad00", "#65011c", "#3d0a42", "#930000"))
DEFAULT_LOGO = "https://customer-assets-gfyr7b9c.emergentagent.net/job_441ba44b-0d12-4737-8734-cf7e34b8c7b3/artifacts/004cb92acdbc78e2_Dvi-Jan-logo.png"


async def generate_tickets(conn, booking_id, prefix: str) -> int:
    """Create one ticket per purchased pass. Safe to call repeatedly: (booking_item_id, seq) is unique."""
    items = await conn.fetch("select id, ticket_type_id, quantity from booking_items where booking_id=$1", booking_id)
    created = 0
    for it in items:
        for seq in range(1, it["quantity"] + 1):
            exists = await conn.fetchval("select 1 from tickets where booking_item_id=$1 and seq=$2", it["id"], seq)
            if exists:
                continue
            tid = await conn.fetchval("select gen_random_uuid()")
            code = f"{prefix}-T-{random_code(8)}"
            res = await conn.execute(
                "insert into tickets(id, ticket_code, booking_id, booking_item_id, ticket_type_id, seq, token_hash) "
                "values($1,$2,$3,$4,$5,$6,$7) on conflict (booking_item_id, seq) do nothing",
                tid, code, booking_id, it["id"], it["ticket_type_id"], seq, hash_token(ticket_qr_token(tid)))
            created += res.endswith("1")
    return created


_logo_cache: dict[str, bytes] = {}


def _logo(url: str | None) -> ImageReader | None:
    url = url or DEFAULT_LOGO
    try:
        if url not in _logo_cache:
            import httpx
            from PIL import Image
            im = Image.open(io.BytesIO(httpx.get(url, timeout=10).content)).convert("RGBA")
            box = im.getchannel("A").getbbox()  # trim transparent padding; proportions preserved
            out = io.BytesIO(); (im.crop(box) if box else im).save(out, "PNG")
            _logo_cache[url] = out.getvalue()
        return ImageReader(io.BytesIO(_logo_cache[url]))
    except Exception:
        return None


def render_pdf(event: dict, booking: dict, tickets: list[dict]) -> bytes:
    """One A5-landscape page per ticket, DVI brand colours."""
    buf = io.BytesIO()
    w, h = landscape(A5)
    c = canvas.Canvas(buf, pagesize=(w, h))
    c.setTitle(f"{event.get('name')} tickets {booking['reference']}")
    logo = _logo(event.get("logo_url"))
    for t in tickets:
        c.setFillColor(PLUM); c.rect(0, 0, w, h, fill=1, stroke=0)
        c.setFillColor(MAROON); c.rect(w - 210, 0, 210, h, fill=1, stroke=0)
        c.setStrokeColor(SAFFRON); c.setLineWidth(2); c.rect(12, 12, w - 24, h - 24, fill=0)
        if logo:
            c.drawImage(logo, 36, h - 140, width=150, height=100, mask="auto", preserveAspectRatio=True, anchor="sw")
        c.setFillColor(SAFFRON); c.setFont("Helvetica-Bold", 9)
        c.drawString(36, h - 165, "ADMIT ONE  ·  " + (t.get("ticket_type_name") or "").upper())
        c.setFillColor(CREAM); c.setFont("Times-Bold", 22)
        c.drawString(36, h - 195, (event.get("name") or "DVI Dance Festival")[:40])
        c.setFont("Helvetica", 10)
        lines = [
            ("Guest", booking["customer_name"]),
            ("Booking", booking["reference"]),
            ("Ticket ID", t["ticket_code"]),
            ("Date", event.get("event_date") or "To be announced"),
            ("Venue", (event.get("venue_name") or "To be announced")[:55]),
        ]
        y = h - 225
        for k, v in lines:
            c.setFillColor(SAFFRON); c.setFont("Helvetica-Bold", 8); c.drawString(36, y, k.upper())
            c.setFillColor(CREAM); c.setFont("Helvetica", 11); c.drawString(100, y, str(v))
            y -= 20
        if t.get("status") == "REVOKED":
            c.setFillColor(RED); c.setFont("Helvetica-Bold", 28); c.drawString(36, 40, "REVOKED")
        # QR on white plate
        c.setFillColor(HexColor("#ffffff")); c.roundRect(w - 190, h / 2 - 85, 170, 170, 8, fill=1, stroke=0)
        qr = QrCodeWidget(qr_payload(t["id"]))
        b = qr.getBounds(); size = 156
        d = Drawing(size, size, transform=[size / (b[2] - b[0]), 0, 0, size / (b[3] - b[1]), 0, 0])
        d.add(qr)
        renderPDF.draw(d, c, w - 183, h / 2 - 78)
        c.setFillColor(CREAM); c.setFont("Helvetica", 7)
        c.drawCentredString(w - 105, h / 2 - 100, "Show this QR at the entry counter")
        c.drawCentredString(w - 105, h / 2 - 110, "Valid for one admission only")
        c.showPage()
    c.save()
    return buf.getvalue()


async def load_ticket_bundle(conn, booking_id) -> list[dict]:
    from lib.pg import rows
    return rows(await conn.fetch(
        "select t.id, t.ticket_code, t.status, t.generated_at, t.checked_in_at, t.revoke_reason, t.seq, "
        "bi.ticket_type_name from tickets t join booking_items bi on bi.id=t.booking_item_id "
        "where t.booking_id=$1 order by bi.ticket_type_name, t.seq", booking_id))


def app_url() -> str:
    return os.environ.get("PUBLIC_APP_URL") or os.environ.get("APP_URL", "")


_ = secrets  # keep import for future token rotation
