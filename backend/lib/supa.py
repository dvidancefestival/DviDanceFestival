"""Supabase Auth + Storage over REST (server-side only; secret key never leaves the backend)."""

import os
from urllib.parse import quote

import httpx
from fastapi import HTTPException


def configured() -> bool:
    return bool(os.environ.get("SUPABASE_URL") and _secret_key() and _pub_key())


def _url() -> str:
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    if not url:
        raise HTTPException(503, "Supabase is not configured yet")
    return url


def _secret_key() -> str:
    return os.environ.get("SUPABASE_SECRET_KEY") or os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")


def _pub_key() -> str:
    return os.environ.get("SUPABASE_PUBLISHABLE_KEY") or os.environ.get("SUPABASE_ANON_KEY", "")


def _svc_headers() -> dict:
    k = _secret_key()
    h = {"apikey": k}
    if not k.startswith("sb_secret_"):
        h["Authorization"] = f"Bearer {k}"  # legacy service_role JWT
    return h


_client: httpx.AsyncClient | None = None


def _http() -> httpx.AsyncClient:
    """One keep-alive client: avoids a fresh TLS handshake to Supabase on every request."""
    global _client
    if _client is None:
        _client = httpx.AsyncClient(timeout=20)
    return _client


PRIVATE_BUCKET = lambda: os.environ.get("SUPABASE_PRIVATE_BUCKET", "dvi-private")  # noqa: E731
PUBLIC_BUCKET = lambda: os.environ.get("SUPABASE_PUBLIC_BUCKET", "dvi-public")  # noqa: E731


# ---------------- Auth ----------------
async def password_sign_in(email: str, password: str) -> dict | None:
    c = _http()
    r = await c.post(f"{_url()}/auth/v1/token?grant_type=password",
                     headers={"apikey": _pub_key()}, json={"email": email, "password": password})
    return r.json() if r.status_code == 200 else None


async def refresh_session(refresh_token: str) -> dict | None:
    c = _http()
    r = await c.post(f"{_url()}/auth/v1/token?grant_type=refresh_token",
                     headers={"apikey": _pub_key()}, json={"refresh_token": refresh_token})
    return r.json() if r.status_code == 200 else None


async def get_user(access_token: str) -> dict | None:
    """Server-side verification: Supabase validates the JWT and returns the user."""
    c = _http()
    r = await c.get(f"{_url()}/auth/v1/user",
                    headers={"apikey": _pub_key(), "Authorization": f"Bearer {access_token}"})
    return r.json() if r.status_code == 200 else None


async def sign_out(access_token: str) -> None:
    c = _http()
    await c.post(f"{_url()}/auth/v1/logout",
                 headers={"apikey": _pub_key(), "Authorization": f"Bearer {access_token}"})


async def admin_create_user(email: str, password: str) -> dict:
    c = _http()
    r = await c.post(f"{_url()}/auth/v1/admin/users", headers=_svc_headers(),
                     json={"email": email, "password": password, "email_confirm": True})
    if r.status_code >= 300:
        raise RuntimeError(f"create user failed: {r.status_code} {r.text[:300]}")
    return r.json()


# ---------------- Storage ----------------
async def ensure_buckets() -> None:
    c = _http()
    for name, public in ((PRIVATE_BUCKET(), False), (PUBLIC_BUCKET(), True)):
        r = await c.get(f"{_url()}/storage/v1/bucket/{name}", headers=_svc_headers())
        if r.status_code == 200:
            continue
        await c.post(f"{_url()}/storage/v1/bucket", headers=_svc_headers(),
                     json={"id": name, "name": name, "public": public,
                           "file_size_limit": 5 * 1024 * 1024,
                           "allowed_mime_types": ["image/png", "image/jpeg", "image/webp", "application/pdf"]})


async def upload(bucket: str, path: str, data: bytes, content_type: str) -> None:
    c = _http()
    r = await c.post(f"{_url()}/storage/v1/object/{bucket}/{quote(path, safe='/')}",
                     headers={**_svc_headers(), "Content-Type": content_type, "x-upsert": "false"},
                     content=data)
    if r.status_code >= 300:
        raise HTTPException(502, "File storage upload failed — please try again")


async def signed_url(bucket: str, path: str, expires: int = 300) -> str:
    c = _http()
    r = await c.post(f"{_url()}/storage/v1/object/sign/{bucket}/{quote(path, safe='/')}",
                     headers=_svc_headers(), json={"expiresIn": expires})
    if r.status_code >= 300:
        raise HTTPException(502, "Could not create a secure link for this file")
    s = r.json().get("signedURL") or r.json().get("signedUrl")
    return s if s.startswith("http") else f"{_url()}/storage/v1{s}"


def public_url(path: str) -> str:
    return f"{_url()}/storage/v1/object/public/{PUBLIC_BUCKET()}/{quote(path, safe='/')}"


ALLOWED_IMAGES = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}


def check_image(content_type: str | None, data: bytes) -> str:
    ext = ALLOWED_IMAGES.get(content_type or "")
    if not ext:
        raise HTTPException(415, "Upload a PNG, JPG or WEBP image")
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(413, "Image must be 5 MB or smaller")
    sig = data[:12]
    if not (sig.startswith(b"\x89PNG") or sig.startswith(b"\xff\xd8") or sig[8:12] == b"WEBP"):
        raise HTTPException(415, "File content is not a valid image")
    return ext
