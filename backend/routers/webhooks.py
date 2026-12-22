"""WhatsApp Cloud API webhook: verification handshake + signed status callbacks."""

import hashlib
import hmac
import json
import os

from fastapi import APIRouter, Header, HTTPException, Query, Request
from fastapi.responses import PlainTextResponse

from lib import whatsapp

router = APIRouter(prefix="/webhooks", tags=["webhooks"])


@router.get("/whatsapp", response_class=PlainTextResponse)
async def verify(hub_mode: str | None = Query(None, alias="hub.mode"), hub_challenge: str | None = Query(None, alias="hub.challenge"),
                 hub_verify_token: str | None = Query(None, alias="hub.verify_token")):
    expected = os.environ.get("WHATSAPP_VERIFY_TOKEN", "")
    if expected and hub_mode == "subscribe" and hub_challenge and hub_verify_token and hmac.compare_digest(hub_verify_token, expected):
        return hub_challenge
    raise HTTPException(403, "Webhook verification failed")


@router.post("/whatsapp")
async def receive(request: Request, x_hub_signature_256: str | None = Header(None)):
    secret = os.environ.get("WHATSAPP_APP_SECRET", "")
    raw = await request.body()
    if not secret or not x_hub_signature_256 or not x_hub_signature_256.startswith("sha256="):
        raise HTTPException(403, "Missing or unverifiable signature")
    expected = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, x_hub_signature_256.removeprefix("sha256=")):
        raise HTTPException(403, "Invalid webhook signature")
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        raise HTTPException(400, "Invalid JSON")
    return {"received": True, "handled": await whatsapp.handle_webhook(payload)}
