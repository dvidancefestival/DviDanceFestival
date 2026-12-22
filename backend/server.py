import asyncio
import logging
import os
from contextlib import asynccontextmanager, suppress
from pathlib import Path

from dotenv import load_dotenv
from fastapi import APIRouter, FastAPI, Request
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

from lib import pg, supa, whatsapp  # noqa: E402
from routers import admin_bookings, admin_ops, public, webhooks  # noqa: E402

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        await pg.open_pool()
    except Exception as e:  # noqa: BLE001 — keep serving so health/config errors are visible
        logger.error("database startup failed: %s", e)
    if supa.configured():
        try:
            await supa.ensure_buckets()
        except Exception as e:  # noqa: BLE001
            logger.error("storage bucket setup failed: %s", e)
    worker = asyncio.create_task(whatsapp.worker_loop())
    yield
    worker.cancel()
    with suppress(asyncio.CancelledError):
        await worker
    await pg.close_pool()


app = FastAPI(lifespan=lifespan, title="DVI Festival API")
api_router = APIRouter(prefix="/api")


@api_router.get("/")
async def root():
    return {"message": "DVI Festival API", "database": pg._pool is not None, "storage": supa.configured(),
            "whatsapp": whatsapp.configured()}


api_router.include_router(public.router)
api_router.include_router(admin_bookings.router)
api_router.include_router(admin_ops.router)
api_router.include_router(webhooks.router)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    resp.headers.setdefault("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
    resp.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    if request.url.path.startswith("/api/admin") or request.url.path.startswith("/api/public/tickets"):
        resp.headers.setdefault("Cache-Control", "no-store")
    return resp


app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include the router in the main app — keep last.
app.include_router(api_router)
