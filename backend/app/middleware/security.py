"""
Security and Caching Middleware for AWS Lambda Function URL and API Gateway / CloudFront.
- Implements strict Content Security Policy (CSP)
- Hides backend server identifiers and sensitive headers
- Sets HSTS, X-Content-Type-Options, X-Frame-Options, Permissions-Policy
- Implements appropriate Cache-Control headers for APIs and assets
"""
import hmac
import logging
from urllib.parse import urlparse
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.types import ASGIApp
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.config.settings import settings

logger = logging.getLogger(__name__)


_DOC_PATHS = {"/docs", "/redoc", "/docs/oauth2-redirect"}
_MUTATION_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


def _extract_origin(raw_url: str) -> str:
    parsed = urlparse((raw_url or "").strip())
    if not parsed.scheme or not parsed.netloc:
        return ""
    return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"


def _is_csrf_origin_allowed(request: Request) -> bool:
    """Defense-in-depth CSRF check for cookie-authenticated state-changing requests (SEC-05)."""
    if request.method.upper() not in _MUTATION_METHODS:
        return True
    if not request.cookies.get("access_token"):
        return True
    # Explicit Bearer-authenticated API/CLI calls are immune to ambient browser cookie CSRF
    if request.headers.get("authorization", "").lower().startswith("bearer "):
        return True

    sec_fetch_site = (request.headers.get("sec-fetch-site") or "").strip().lower()
    if sec_fetch_site == "cross-site":
        return False

    raw_source = request.headers.get("origin") or request.headers.get("referer") or ""
    if not raw_source:
        if settings.is_production:
            return sec_fetch_site in ("same-origin", "same-site") or bool(
                request.headers.get("x-requested-with")
            )
        return True

    req_origin = _extract_origin(raw_source)
    if not req_origin:
        return False

    allowed = {o.lower() for o in settings.cors_origins}
    app_origin = _extract_origin(getattr(settings, "app_base_url", "") or "")
    if app_origin:
        allowed.add(app_origin)
    host_hdr = (request.headers.get("host") or "").strip().lower()
    if host_hdr:
        allowed.add(f"https://{host_hdr}")
        if not settings.is_production:
            allowed.add(f"http://{host_hdr}")
    return req_origin in allowed


def _apply_security_headers(response: Response, path: str) -> Response:
    """Attach mandatory security headers and strip server fingerprints for every response status."""
    docs_enabled = bool((settings.debug and not settings.is_production) or settings.enable_api_docs)
    if docs_enabled and path in _DOC_PATHS:
        csp_directives = [
            "default-src 'self'",
            "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
            "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
            "img-src 'self' data: https://fastapi.tiangolo.com",
            "connect-src 'self'",
            "frame-ancestors 'none'",
            "object-src 'none'",
            "base-uri 'self'",
        ]
    else:
        csp_directives = [
            "default-src 'none'",
            "img-src 'self' data:",
            "frame-ancestors 'none'",
            "base-uri 'none'",
            "form-action 'none'",
        ]
    response.headers["Content-Security-Policy"] = "; ".join(csp_directives)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(self), microphone=(), geolocation=()"
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains; preload"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin-allow-popups"
    response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    response.headers["Cross-Origin-Embedder-Policy"] = "unsafe-none"

    if "server" in response.headers:
        del response.headers["server"]
    if "x-powered-by" in response.headers:
        del response.headers["x-powered-by"]
    return response


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    def __init__(self, app: ASGIApp):
        super().__init__(app)

    async def dispatch(self, request: Request, call_next) -> Response:
        path = request.url.path
        origin_secret = (getattr(settings, "origin_verify_secret", "") or "").strip()
        if origin_secret and path != "/health":
            provided = (request.headers.get("x-origin-verify") or "").strip()
            if not provided or not hmac.compare_digest(provided, origin_secret):
                return _apply_security_headers(
                    JSONResponse(status_code=403, content={"detail": "Direct origin access is forbidden."}),
                    path,
                )

        if not _is_csrf_origin_allowed(request):
            return _apply_security_headers(
                JSONResponse(status_code=403, content={"detail": "Cross-origin request blocked by CSRF protection."}),
                path,
            )

        try:
            response = await call_next(request)
        except Exception:
            logger.exception("Unhandled backend exception for %s %s", request.method, path)
            response = JSONResponse(
                status_code=500,
                content={"detail": "Internal server error."},
                headers={"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"},
            )

        _apply_security_headers(response, path)

        # ── Intelligent Caching Headers ────────────────────────────────────────
        method = request.method

        if method in ("POST", "PUT", "DELETE", "PATCH"):
            # Never cache data-modifying mutations
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
            response.headers["Pragma"] = "no-cache"
        elif path.startswith("/api/auth") or path.startswith("/api/sales"):
            # Transactional & authenticated endpoints
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
        elif path.startswith("/api/products/frequently-sold") or path.startswith("/api/settings"):
            # Master data & lookup endpoints: cache lightly for 30s with revalidation
            if "Cache-Control" not in response.headers:
                response.headers["Cache-Control"] = "private, max-age=30, stale-while-revalidate=60"
        elif path.startswith("/uploads/") or path.startswith("/api/uploads/"):
            # Authenticated tenant-scoped uploads must never be cached by shared proxies/CDNs (M1)
            response.headers["Cache-Control"] = "private, max-age=3600"
        elif path.startswith("/assets/"):
            # Public static bundle files
            response.headers["Cache-Control"] = "public, max-age=86400, stale-while-revalidate=3600"
        else:
            # Default for dynamic GET queries
            if "Cache-Control" not in response.headers:
                response.headers["Cache-Control"] = "private, no-cache"

        return response
