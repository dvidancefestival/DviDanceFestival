"""Tokens, hashing, validation helpers and a small in-memory rate limiter."""

import base64
import hashlib
import hmac
import os
import re
import secrets
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request

_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O/1/I confusion


def _secret() -> bytes:
    return os.environ["TICKET_SIGNING_SECRET"].encode()


def derive_token(kind: str, entity_id: str) -> str:
    """Unpredictable token derived from a server secret, so it can be re-sent without being stored.
    Only sha256(token) is persisted."""
    mac = hmac.new(_secret(), f"{kind}:{entity_id}".encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(mac[:24]).decode().rstrip("=")


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def booking_token(booking_id) -> str:
    return derive_token("booking", str(booking_id))


def ticket_qr_token(ticket_id) -> str:
    return derive_token("ticket", str(ticket_id))


def random_code(n: int) -> str:
    return "".join(secrets.choice(_ALPHABET) for _ in range(n))


QR_PREFIX = "DVIT:"


def qr_payload(ticket_id) -> str:
    return QR_PREFIX + ticket_qr_token(ticket_id)


MOBILE_RE = re.compile(r"^\+?[0-9]{10,15}$")


def normalize_mobile(raw: str) -> str:
    m = re.sub(r"[\s\-()]", "", raw or "")
    if not MOBILE_RE.match(m):
        raise ValueError("Enter a valid mobile number (10 digits, or with country code)")
    digits = m.lstrip("+")
    if len(digits) == 10:
        if digits[0] not in "6789":
            raise ValueError("Enter a valid 10-digit Indian mobile number")
        digits = "91" + digits
    return digits


def whatsapp_recipient(mobile: str) -> str:
    return re.sub(r"\D", "", mobile)


# ---- rate limiting (per client IP + bucket, sliding window) -----------------------------
_hits: dict[str, deque] = defaultdict(deque)


def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    return fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else "unknown")


def rate_limit(request: Request, bucket: str, limit: int, window_s: int = 60) -> None:
    key = f"{bucket}:{client_ip(request)}"
    now = time.monotonic()
    q = _hits[key]
    while q and now - q[0] > window_s:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "Too many requests — please wait a minute and try again")
    q.append(now)
