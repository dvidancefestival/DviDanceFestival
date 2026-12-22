"""Admin authentication: Supabase Auth session in httpOnly cookies + admins allowlist."""

import hashlib
import time

from fastapi import HTTPException, Request, Response

from lib import pg, supa

AT, RT = "dvi_at", "dvi_rt"
_cache: dict[str, tuple[float, dict]] = {}


def set_session_cookies(resp: Response, session: dict) -> None:
    opts = dict(httponly=True, secure=True, samesite="strict", path="/")
    resp.set_cookie(AT, session["access_token"], max_age=int(session.get("expires_in", 3600)), **opts)
    resp.set_cookie(RT, session["refresh_token"], max_age=60 * 60 * 24 * 7, **opts)


def clear_session_cookies(resp: Response) -> None:
    resp.delete_cookie(AT, path="/")
    resp.delete_cookie(RT, path="/")


async def _admin_for_email(email: str) -> dict | None:
    async with pg.pool().acquire() as conn:
        return pg.row(await conn.fetchrow("select id, email, full_name from admins where email=$1 and is_active", email.lower()))


async def require_admin(request: Request, response: Response) -> dict:
    # CSRF: state-changing admin calls must carry the custom header (forces a CORS preflight
    # cross-site) on top of SameSite=Strict cookies.
    if request.method not in ("GET", "HEAD", "OPTIONS") and request.headers.get("x-dvi-csrf") != "1":
        raise HTTPException(403, "Missing CSRF header")
    token = request.cookies.get(AT)
    user = None
    if token:
        key = hashlib.sha256(token.encode()).hexdigest()
        hit = _cache.get(key)
        if hit and hit[0] > time.time():
            return hit[1]  # verified user + active-admin check, cached for 30 s
        user = await supa.get_user(token)
    if not user and request.cookies.get(RT):
        session = await supa.refresh_session(request.cookies[RT])
        if session:
            set_session_cookies(response, session)
            user = session.get("user")
            token = session["access_token"]
    if not user or not user.get("email"):
        raise HTTPException(401, "Please sign in")
    admin = await _admin_for_email(user["email"])
    if not admin:
        raise HTTPException(403, "This account is not an administrator")
    if token:
        if len(_cache) > 2000:
            _cache.clear()
        _cache[hashlib.sha256(token.encode()).hexdigest()] = (time.time() + 30, admin)
    return admin


def forget_token(token: str | None) -> None:
    if token:
        _cache.pop(hashlib.sha256(token.encode()).hexdigest(), None)
