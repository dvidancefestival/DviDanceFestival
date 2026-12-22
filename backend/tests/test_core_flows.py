"""Critical-workflow integration tests against the live backend (TEST_ data only).
Run: cd /app/backend && pytest tests/test_core_flows.py -n 0
Needs TEST_ADMIN_EMAIL / TEST_ADMIN_PASSWORD env (see memory/test_credentials.md)."""

import asyncio
import os
import re
import uuid
from pathlib import Path

import httpx
import pytest

BASE = os.environ.get("BACKEND_URL", "http://localhost:8001") + "/api"
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 64


def _creds():
    email = os.environ.get("TEST_ADMIN_EMAIL")
    pw = os.environ.get("TEST_ADMIN_PASSWORD")
    if not email:
        txt = (Path(__file__).resolve().parents[2] / "memory/test_credentials.md").read_text()
        email = re.search(r"Email: (\S+)", txt).group(1)
        pw = re.search(r"Password: (\S+)", txt).group(1)
    return email, pw


@pytest.fixture(scope="module")
def admin():
    email, pw = _creds()
    r = httpx.post(f"{BASE}/admin/auth/login", json={"email": email, "password": pw}, headers={"X-DVI-CSRF": "1"}, timeout=30)
    assert r.status_code == 200, r.text
    cookie = "; ".join(f"{c.name}={c.value}" for c in r.cookies.jar)
    return httpx.Client(base_url=BASE, headers={"Cookie": cookie, "X-DVI-CSRF": "1"}, timeout=30)


@pytest.fixture(scope="module")
def types(admin):
    tt = [t for t in admin.get("/admin/settings").json()["ticket_types"] if t["name"].startswith("TEST")]
    if len(tt) < 2:
        for n, p in (("TEST General", 500), ("TEST VIP", 1200)):
            admin.post("/admin/ticket-types", json={"name": n, "price": p, "description": "test", "is_active": True, "sort_order": 0})
        tt = [t for t in admin.get("/admin/settings").json()["ticket_types"] if t["name"].startswith("TEST")]
    return sorted(tt, key=lambda t: t["price"])


def book(items, key=None, mobile="9876500001"):
    return httpx.post(f"{BASE}/public/bookings", headers={"Idempotency-Key": key or str(uuid.uuid4())}, timeout=30,
                      json={"customer_name": "TEST_Pytest", "customer_mobile": mobile, "customer_email": None, "items": items, "confirmed": True})


def pay(b, utr):
    return httpx.post(f"{BASE}/public/bookings/{b['reference']}/payment", timeout=30,
                      data={"k": b["access_key"], "utr": utr}, files={"screenshot": ("s.png", PNG, "image/png")})


def payment_id(admin, ref):
    return [p for p in admin.get(f"/admin/payments?q={ref}").json() if p["status"] == "SUBMITTED"][0]["id"]


def test_amount_is_server_calculated_and_idempotent(types):
    key = str(uuid.uuid4())
    items = [{"ticket_type_id": types[0]["id"], "quantity": 2}, {"ticket_type_id": types[1]["id"], "quantity": 1}]
    r1, r2 = book(items, key), book(items, key)
    assert r1.status_code == 200 and r1.json()["total_amount"] == types[0]["price"] * 2 + types[1]["price"]
    assert r2.json()["reference"] == r1.json()["reference"]  # duplicate submission → same booking


def test_invalid_input_rejected(types):
    assert book([{"ticket_type_id": types[0]["id"], "quantity": 1}], mobile="123").status_code == 422
    assert book([{"ticket_type_id": types[0]["id"], "quantity": 0}]).status_code == 422


def test_full_journey_duplicate_utr_and_concurrent_scan(admin, types):
    b = book([{"ticket_type_id": types[0]["id"], "quantity": 2}]).json()
    utr = "TEST" + uuid.uuid4().hex[:10].upper()
    assert pay(b, utr).json()["status"] == "PAYMENT_SUBMITTED"
    other = book([{"ticket_type_id": types[0]["id"], "quantity": 1}]).json()
    assert pay(other, utr).status_code == 409  # duplicate UTR
    pid = payment_id(admin, b["reference"])
    a1, a2 = admin.post(f"/admin/payments/{pid}/approve", json={}), admin.post(f"/admin/payments/{pid}/approve", json={})
    assert a1.json()["tickets"] == 2 and a2.json()["already_approved"] is True
    tickets = httpx.get(f"{BASE}/public/tickets/{b['access_key']}").json()["tickets"]
    assert len(tickets) == 2 and len({t["qr_payload"] for t in tickets}) == 2
    counter = admin.get("/admin/counters").json()[0]["id"]

    async def race():
        async with httpx.AsyncClient(base_url=BASE, headers=admin.headers, timeout=30) as c:
            return await asyncio.gather(*[c.post("/admin/checkin", json={"code": tickets[0]["qr_payload"], "counter_id": counter}) for _ in range(2)])
    results = sorted(r.json()["result"] for r in asyncio.run(race()))
    assert results == ["DUPLICATE", "SUCCESS"]  # two scanners, one admission
    # partial group check-in: second ticket still admissible
    assert admin.post("/admin/checkin", json={"code": tickets[1]["ticket_code"], "counter_id": counter}).json()["result"] == "SUCCESS"
    # resend reuses tickets
    admin.post(f"/admin/bookings/{a1.json()['booking_id']}/resend")
    assert len(httpx.get(f"{BASE}/public/tickets/{b['access_key']}").json()["tickets"]) == 2


def test_reject_refund_and_revoke(admin, types):
    b = book([{"ticket_type_id": types[1]["id"], "quantity": 1}]).json()
    pay(b, "TEST" + uuid.uuid4().hex[:10].upper())
    pid = payment_id(admin, b["reference"])
    assert admin.post(f"/admin/payments/{pid}/reject", json={"reason": "No matching bank credit"}).status_code == 200
    assert pay(b, "TEST" + uuid.uuid4().hex[:10].upper()).json()["status"] == "PAYMENT_SUBMITTED"  # resubmission allowed
    pid2 = payment_id(admin, b["reference"])
    bid = admin.post(f"/admin/payments/{pid2}/approve", json={}).json()["booking_id"]
    assert admin.post(f"/admin/payments/{pid2}/refunds", json={"amount": 100, "refund_date": "2026-01-01"}).json()["status"] == "PARTIALLY_REFUNDED"
    assert admin.post(f"/admin/payments/{pid2}/refunds", json={"amount": 999999, "refund_date": "2026-01-01"}).status_code == 422
    t = admin.get(f"/admin/bookings/{bid}").json()["tickets"][0]
    admin.post(f"/admin/tickets/{t['id']}/revoke", json={"reason": "Test revoke"})
    counter = admin.get("/admin/counters").json()[0]["id"]
    assert admin.post("/admin/checkin", json={"code": t["ticket_code"], "counter_id": counter}).json()["result"] == "REVOKED"


def test_cash_walkin_and_report(admin, types):
    r = admin.post("/admin/walkins", json={"customer_name": "TEST_Walkin", "customer_mobile": "9876500002", "items": [{"ticket_type_id": types[0]["id"], "quantity": 1}],
                                           "payment_method": "CASH", "amount_received": types[0]["price"], "confirm_now": True}).json()
    assert r["confirmed"] and len(r["tickets"]) == 1
    x = admin.get("/admin/reports/master.xlsx")
    assert x.status_code == 200 and x.content[:2] == b"PK"


def test_webhook_rejects_unsigned():
    assert httpx.post(f"{BASE}/webhooks/whatsapp", content=b"{}").status_code == 403
    assert httpx.get(f"{BASE}/webhooks/whatsapp", params={"hub.mode": "subscribe", "hub.verify_token": "x", "hub.challenge": "1"}).status_code == 403
