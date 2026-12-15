from datetime import datetime, timezone
import json
import time
from typing import Any, Dict

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session, sessionmaker
from starlette.middleware.base import BaseHTTPMiddleware

from app.config.settings import settings
from app.routers import auth, products, sales, purchases, inventory, ocr, reports, expenses, settings as settings_router, invoices, returns, price_lists, khata, agri_doctor, campaigns, eway_bill, farmers, support
from app.database.base import engine, get_db
from app.database.migrations import ensure_schema
from app.middleware.security import SecurityHeadersMiddleware
from app.models.models import PlatformSystemConfig, User
from app.utils.auth import get_current_user
import app.models.models  # noqa – ensure all models are registered

_DOCS_ENABLED = bool(settings.debug or settings.enable_api_docs)
_MAINTENANCE_CACHE_TTL_SEC = 5.0
_MAINTENANCE_CACHE: Dict[str, Any] = {"ts": 0.0, "data": None}
_MAINTENANCE_EXEMPT_PATHS = {
    "/",
    "/health",
    "/api/health",
    "/api/system/maintenance-status",
    "/api/auth/logout",
}
_DEFAULT_MAINTENANCE_STATE: Dict[str, Any] = {
    "maintenance_mode": False,
    "title": "Scheduled Platform Maintenance",
    "message": "NockBill is currently undergoing scheduled maintenance. Your store data and invoices are completely safe.",
    "started_at_iso": None,
    "expected_end_iso": None,
    "expected_end_at": None,
    "duration_minutes": None,
    "auto_disable_at_end": False,
}


def _parse_iso_utc(raw: Any) -> Any:
    text_val = str(raw or "").strip()
    if not text_val:
        return None
    try:
        dt = datetime.fromisoformat(text_val.replace("Z", "+00:00"))
        return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)
    except ValueError:
        return None


def invalidate_maintenance_cache() -> None:
    _MAINTENANCE_CACHE["ts"] = 0.0
    _MAINTENANCE_CACHE["data"] = None


def _read_maintenance_state(db: Session) -> Dict[str, Any]:
    row = db.query(PlatformSystemConfig).filter(PlatformSystemConfig.key == "maintenance_mode").first()
    if row is None or not row.value_json:
        return dict(_DEFAULT_MAINTENANCE_STATE)
    try:
        parsed = json.loads(row.value_json)
    except (ValueError, TypeError):
        return dict(_DEFAULT_MAINTENANCE_STATE)

    now_utc = datetime.now(timezone.utc)
    enabled = bool(parsed.get("enabled", False))
    started_at_iso = parsed.get("started_at_iso")
    expected_end_iso = parsed.get("expected_end_iso")
    auto_disable = bool(parsed.get("auto_disable_at_end", False))

    start_dt = _parse_iso_utc(started_at_iso)
    end_dt = _parse_iso_utc(expected_end_iso)

    effective_active = enabled
    if effective_active and start_dt is not None and now_utc < start_dt:
        effective_active = False
    if effective_active and auto_disable and end_dt is not None and now_utc >= end_dt:
        effective_active = False

    return {
        "maintenance_mode": effective_active,
        "title": str(parsed.get("title") or _DEFAULT_MAINTENANCE_STATE["title"]),
        "message": str(parsed.get("message") or _DEFAULT_MAINTENANCE_STATE["message"]),
        "started_at_iso": started_at_iso,
        "expected_end_iso": expected_end_iso,
        "expected_end_at": parsed.get("expected_end_at"),
        "duration_minutes": parsed.get("duration_minutes"),
        "auto_disable_at_end": auto_disable,
    }


def _get_cached_maintenance_state() -> Dict[str, Any]:
    now = time.monotonic()
    if _MAINTENANCE_CACHE["data"] is not None and (now - float(_MAINTENANCE_CACHE["ts"])) < _MAINTENANCE_CACHE_TTL_SEC:
        return _MAINTENANCE_CACHE["data"]
    # Always resolve via get_db override when tests override dependency_overrides, else engine
    db_gen = None
    try:
        override = app.dependency_overrides.get(get_db)
        if override is not None:
            db_gen = override()
            db = next(db_gen)
            state = _read_maintenance_state(db)
        else:
            local_session = sessionmaker(autocommit=False, autoflush=False, bind=engine)()
            try:
                state = _read_maintenance_state(local_session)
            finally:
                local_session.close()
    except Exception:
        state = dict(_DEFAULT_MAINTENANCE_STATE)
    finally:
        if db_gen is not None:
            try:
                next(db_gen)
            except StopIteration:
                pass
    _MAINTENANCE_CACHE["ts"] = now
    _MAINTENANCE_CACHE["data"] = state
    return state


class MaintenanceModeMiddleware(BaseHTTPMiddleware):
    """Block operational API traffic with HTTP 503 whenever Owner/Admin enables Maintenance Mode."""

    async def dispatch(self, request: Request, call_next):
        if request.method.upper() != "OPTIONS" and request.url.path not in _MAINTENANCE_EXEMPT_PATHS:
            state = _get_cached_maintenance_state()
            if state.get("maintenance_mode"):
                return JSONResponse(
                    status_code=503,
                    content={
                        "detail": state["message"],
                        "maintenance_mode": True,
                        "title": state["title"],
                        "message": state["message"],
                        "started_at_iso": state.get("started_at_iso"),
                        "expected_end_iso": state.get("expected_end_iso"),
                        "expected_end_at": state["expected_end_at"],
                        "duration_minutes": state.get("duration_minutes"),
                        "auto_disable_at_end": bool(state.get("auto_disable_at_end", False)),
                        "checked_at": datetime.now(timezone.utc).isoformat(),
                    },
                    headers={"Retry-After": "300", "Cache-Control": "no-store"},
                )
        return await call_next(request)


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="NockBill Solutions — Agricultural & Fertilizer Shop Management & Billing System",
    # Never publish the API surface (OpenAPI schema / Swagger UI) in production.
    docs_url="/docs" if _DOCS_ENABLED else None,
    redoc_url="/redoc" if _DOCS_ENABLED else None,
    openapi_url="/openapi.json" if _DOCS_ENABLED else None,
)

# ── Schema bootstrap ──────────────────────────────────────────────────────────
# Production (Lambda) sets AUTO_MIGRATE_ON_STARTUP=false: migrations run once as a deployment
# step (`migrate_and_seed` action / `python -m app.database.migrations`), never on cold start.
if settings.auto_migrate_on_startup:
    ensure_schema(engine)

# ── Security & Caching Middleware ─────────────────────────────────────────────
app.add_middleware(MaintenanceModeMiddleware)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(GZipMiddleware, minimum_size=500)

# ── CORS: explicit allowlist (credentials are enabled, so a wildcard is never acceptable) ──
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "Idempotency-Key", "X-Requested-With"],
    expose_headers=["X-Total-Count", "Content-Disposition"],
    max_age=600,
)

# ── Routers ───────────────────────────────────────────────────────────────────
app.include_router(auth.router)
app.include_router(products.router)
app.include_router(price_lists.router)
app.include_router(sales.router)
app.include_router(returns.router)
app.include_router(purchases.router)
app.include_router(inventory.router)
app.include_router(ocr.router)
app.include_router(reports.router)
app.include_router(expenses.router)
app.include_router(settings_router.router)
app.include_router(invoices.router)
app.include_router(khata.router)
app.include_router(agri_doctor.router)
app.include_router(campaigns.router)
app.include_router(eway_bill.router)
app.include_router(farmers.router)
app.include_router(support.router)

# ── Authenticated, tenant-scoped file serving (replaces unauthenticated /uploads mount — M1) ─
@app.get("/uploads/{filename}")
@app.get("/api/uploads/{filename}")
def get_uploaded_file(
    filename: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return settings_router.serve_tenant_upload(filename, db, current_user)


@app.get("/health")
@app.get("/api/health")
def health():
    return {"status": "ok", "version": settings.app_version}


@app.get("/api/system/maintenance-status")
def get_public_maintenance_status(db: Session = Depends(get_db)):
    """Lightweight public endpoint checked by the user-facing NockBill SPA."""
    state = _read_maintenance_state(db)
    _MAINTENANCE_CACHE["ts"] = time.monotonic()
    _MAINTENANCE_CACHE["data"] = state
    return JSONResponse(content=state, headers={"Cache-Control": "no-store"})


@app.get("/")
def root():
    return {"message": f"Welcome to {settings.app_name} API"}
