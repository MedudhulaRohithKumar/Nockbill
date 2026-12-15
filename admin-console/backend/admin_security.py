"""
Security primitives for the isolated NockBill Platform Owner Control Plane:
- RFC 6238 TOTP MFA verification (pure Python stdlib — zero third-party OTP dependencies)
- Bcrypt password verification + single-owner JWT session signing (`aud="nockbill-platform-owner"`)
- Brute-force lockout guard (3 failed attempts -> 15-minute cooldown)
- Optional IP allowlist & edge shared-secret enforcement
- Strict Content-Security-Policy & security response headers middleware
- Immutable PlatformAuditLog writer
"""
import base64
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import secrets
import struct
import time
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse

import bcrypt
from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException, Request, Response, status
from fastapi.responses import JSONResponse
import jwt
from jwt.exceptions import InvalidTokenError, PyJWTError
from sqlalchemy import func
from sqlalchemy.orm import Session
from starlette.middleware.base import BaseHTTPMiddleware

from admin_config import AdminSettings

_BCRYPT_ROUNDS = 12
_TOKEN_AUDIENCE = "nockbill-platform-owner"
_MAX_FAILED_ATTEMPTS = 3
_MAX_IP_SPRAY_ATTEMPTS = 12
_LOCKOUT_SECONDS = 900  # 15 minutes
_LOGIN_BUCKET_PREFIX = "admin_login:"
_LOGIN_IP_BUCKET_PREFIX = "admin_login_ip:"
_TOTP_ENC_PREFIX = "enc:v1:"
_MUTATION_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
_DEFAULT_DEV_LOCK: Dict[str, List[float]] = {}

_CSP_HEADER = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self'; "
    "img-src 'self' data:; "
    "connect-src 'self'; "
    "frame-ancestors 'none'; "
    "base-uri 'self'; "
    "form-action 'self'"
)


def _apply_admin_security_headers(response: Response) -> Response:
    response.headers["Content-Security-Policy"] = _CSP_HEADER
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains; preload"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cache-Control"] = "no-store"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    return response


def _extract_origin_base(raw_url: str) -> str:
    parsed = urlparse((raw_url or "").strip())
    if not parsed.scheme or not parsed.netloc:
        return ""
    return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"


def _is_admin_csrf_origin_allowed(request: Request, cfg: Optional[AdminSettings]) -> bool:
    """Defense-in-depth CSRF Origin / Sec-Fetch-Site guard for cookie-authenticated admin mutations (M-4)."""
    if request.method.upper() not in _MUTATION_METHODS:
        return True
    cookie_name = getattr(cfg, "admin_cookie_name", "nockbill_owner_session") if cfg else "nockbill_owner_session"
    if not request.cookies.get(cookie_name):
        return True
    if request.headers.get("authorization", "").lower().startswith("bearer "):
        return True

    sec_fetch_site = (request.headers.get("sec-fetch-site") or "").strip().lower()
    if sec_fetch_site == "cross-site":
        return False

    raw_source = request.headers.get("origin") or request.headers.get("referer") or ""
    if not raw_source:
        is_prod = bool(getattr(cfg, "is_production", False)) if cfg else False
        if is_prod:
            return sec_fetch_site in ("same-origin", "same-site") or bool(request.headers.get("x-requested-with"))
        return True

    req_origin = _extract_origin_base(raw_source)
    if not req_origin:
        return False

    allowed = set()
    if cfg and getattr(cfg, "admin_cors_origins", ""):
        for item in cfg.admin_cors_origins.split(","):
            norm = _extract_origin_base(item)
            if norm:
                allowed.add(norm)
    host_hdr = (request.headers.get("host") or "").strip().lower()
    if host_hdr:
        allowed.add(f"https://{host_hdr}")
        if not (cfg and getattr(cfg, "is_production", False)):
            allowed.add(f"http://{host_hdr}")
    return req_origin in allowed


class AdminSecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Apply strict security, framing, caching, CSP headers, and CSRF Origin protection on Owner Portal."""

    def __init__(self, app, cfg: Optional[AdminSettings] = None):
        super().__init__(app)
        self._cfg = cfg

    async def dispatch(self, request: Request, call_next):
        if not _is_admin_csrf_origin_allowed(request, self._cfg):
            return _apply_admin_security_headers(
                JSONResponse(
                    status_code=status.HTTP_403_FORBIDDEN,
                    content={"detail": "Cross-origin admin mutation blocked by CSRF protection."},
                )
            )
        response: Response = await call_next(request)
        return _apply_admin_security_headers(response)


def hash_owner_password(password: str) -> str:
    raw = (password or "").encode("utf-8")[:72]
    return bcrypt.hashpw(raw, bcrypt.gensalt(rounds=_BCRYPT_ROUNDS)).decode("utf-8")


def verify_owner_password(plain: str, hashed: str) -> bool:
    if not plain or not hashed:
        return False
    try:
        return bcrypt.checkpw(plain.encode("utf-8")[:72], hashed.encode("utf-8"))
    except (ValueError, TypeError):
        return False


def generate_totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def _totp_at_counter(secret_b32: str, counter: int) -> str:
    padded = secret_b32.strip().upper().replace(" ", "")
    padding = (-len(padded)) % 8
    key = base64.b32decode(padded + ("=" * padding))
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = (struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF) % 1_000_000
    return f"{code_int:06d}"


def generate_totp_code(secret_b32: str, at_timestamp: Optional[float] = None) -> str:
    now_ts = time.time() if at_timestamp is None else at_timestamp
    return _totp_at_counter(secret_b32, int(now_ts // 30))


def verify_totp_code(secret_b32: str, submitted_code: Optional[str], at_timestamp: Optional[float] = None) -> bool:
    clean_secret = (secret_b32 or "").strip()
    if not clean_secret:
        return False
    clean_code = "".join(ch for ch in str(submitted_code or "") if ch.isdigit())
    if len(clean_code) != 6:
        return False
    now_ts = time.time() if at_timestamp is None else at_timestamp
    base_counter = int(now_ts // 30)
    for drift in (-1, 0, 1):
        expected = _totp_at_counter(clean_secret, base_counter + drift)
        if hmac.compare_digest(expected, clean_code):
            return True
    return False


def build_otpauth_uri(secret_b32: str, owner_email: str) -> str:
    return (
        f"otpauth://totp/NockBill%20Owner%20Portal:{owner_email}"
        f"?secret={secret_b32}&issuer=NockBill%20Control%20Plane"
    )


def _build_totp_fernet(cfg: AdminSettings) -> Fernet:
    """Derive a domain-separated 256-bit Fernet key for encrypting delegated admin TOTP seeds (H-2)."""
    key_material = (
        (getattr(cfg, "admin_totp_encryption_key", "") or "").strip()
        or (getattr(cfg, "admin_jwt_secret", "") or "").strip()
        or "dev-admin-console-ephemeral-key-not-for-prod-use-only-32"
    )
    digest = hashlib.sha256(f"nockbill-admin-totp-enc-v1:{key_material}".encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_totp_secret(plain_secret: Optional[str], cfg: AdminSettings) -> Optional[str]:
    """Encrypt a Base32 TOTP secret before writing to PostgreSQL (`enc:v1:...`)."""
    clean = (plain_secret or "").strip()
    if not clean:
        return None
    if clean.startswith(_TOTP_ENC_PREFIX):
        return clean
    token = _build_totp_fernet(cfg).encrypt(clean.encode("utf-8")).decode("ascii")
    return f"{_TOTP_ENC_PREFIX}{token}"


def decrypt_totp_secret(stored_secret: Optional[str], cfg: AdminSettings) -> str:
    """Decrypt an `enc:v1:` TOTP secret, with seamless fallback for legacy plaintext Base32 rows."""
    clean = (stored_secret or "").strip()
    if not clean:
        return ""
    if not clean.startswith(_TOTP_ENC_PREFIX):
        return clean
    ciphertext = clean[len(_TOTP_ENC_PREFIX):].encode("ascii")
    try:
        return _build_totp_fernet(cfg).decrypt(ciphertext).decode("utf-8").strip()
    except (InvalidToken, ValueError):
        return ""


def verify_actor_mfa(
    actor: Dict[str, Any],
    submitted_code: Optional[str],
    db: Session,
    cfg: AdminSettings,
    *,
    require_mfa_enabled: bool = True,
    allowed_roles: Tuple[str, ...] = ("PLATFORM_OWNER", "ADMIN"),
) -> bool:
    """
    Verify per-actor RFC 6238 TOTP MFA (H-4):
    - PLATFORM_OWNER uses root `cfg.admin_totp_secret`
    - Delegated ADMIN/STAFF uses their own encrypted `PlatformAdminUser.totp_secret`
    Raises HTTP 403 if role is disallowed or MFA is required but not enabled; returns True if code valid.
    """
    role = str(actor.get("role") or "")
    if role not in allowed_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only authorized Platform Owner or Admin accounts with MFA can perform this action.",
        )

    if role == "PLATFORM_OWNER":
        totp_secret = (getattr(cfg, "admin_totp_secret", None) or "").strip()
        if not totp_secret:
            if require_mfa_enabled:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="MFA (ADMIN_TOTP_SECRET) must be enabled on the Platform Owner account for this action.",
                )
            return True
    else:
        from app.models.models import PlatformAdminUser

        admin_user = (
            db.query(PlatformAdminUser)
            .filter(func.lower(PlatformAdminUser.email) == str(actor.get("email") or "").lower())
            .first()
        )
        totp_secret = decrypt_totp_secret(admin_user.totp_secret, cfg) if admin_user else ""
        if not totp_secret:
            if require_mfa_enabled:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Your Admin account must have TOTP 2FA enabled before performing this action.",
                )
            return True

    return verify_totp_code(totp_secret, submitted_code)


def _strip_ip_port(raw_addr: str) -> str:
    addr = (raw_addr or "").strip()
    if addr.startswith("[") and "]:" in addr:
        return addr[1 : addr.index("]:")]
    if addr.count(":") == 1:
        return addr.split(":", 1)[0]
    return addr


def extract_client_ip(request: Request, cfg: Optional[AdminSettings] = None) -> str:
    """
    Extract authoritative, non-spoofable client IP (M-1):
    1. Verified CloudFront-Viewer-Address (only when X-Admin-Edge-Secret matches)
    2. Authoritative AWS API Gateway HTTP API v2 / Lambda `requestContext.http.sourceIp`
    3. Direct non-loopback TCP peer (`request.client.host`)
    4. Rightmost `X-Forwarded-For` hop (only behind local proxy / test client, never spoofable slot 0).
    """
    headers = request.headers if request.headers else {}
    edge_secret = (getattr(cfg, "admin_edge_access_secret", "") or "").strip() if cfg else ""
    cf_viewer = headers.get("cloudfront-viewer-address")
    if cf_viewer and edge_secret:
        provided = (headers.get("x-admin-edge-secret") or "").strip()
        if provided and hmac.compare_digest(provided, edge_secret):
            cleaned = _strip_ip_port(cf_viewer)
            if cleaned:
                return cleaned[:64]

    aws_event = request.scope.get("aws.event") if getattr(request, "scope", None) else None
    if isinstance(aws_event, dict):
        req_ctx = aws_event.get("requestContext") or {}
        http_ctx = req_ctx.get("http") or {}
        source_ip = http_ctx.get("sourceIp") or (req_ctx.get("identity") or {}).get("sourceIp")
        if source_ip and str(source_ip).strip():
            return str(source_ip).strip()[:64]

    if request.client and request.client.host and request.client.host not in ("127.0.0.1", "::1", "testclient"):
        return str(request.client.host)[:64]

    forwarded = headers.get("x-forwarded-for", "")
    if forwarded:
        hops = [h.strip() for h in forwarded.split(",") if h.strip()]
        if hops:
            return hops[-1][:64]

    if request.client and request.client.host:
        return str(request.client.host)[:64]
    return "unknown"


def enforce_network_edge_gates(request: Request, cfg: AdminSettings) -> None:
    """Block unauthorized edge proxies or client IPs before reaching admin auth or endpoints."""
    edge_secret = (cfg.admin_edge_access_secret or "").strip()
    if edge_secret:
        provided = request.headers.get("x-admin-edge-secret", "")
        if not provided or not hmac.compare_digest(provided, edge_secret):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: invalid or missing edge access verification.",
            )

    allowed_raw = (cfg.admin_allowed_ips or "").strip()
    if allowed_raw:
        allowed_ips = {ip.strip() for ip in allowed_raw.split(",") if ip.strip()}
        client_ip = extract_client_ip(request, cfg)
        if client_ip not in allowed_ips:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: IP address is not on owner allowlist.",
            )


def _db_bucket(bucket_key: str) -> str:
    return f"{_LOGIN_BUCKET_PREFIX}{bucket_key.strip().lower()}"[:200]


def _db_ip_bucket(client_ip: str) -> str:
    return f"{_LOGIN_IP_BUCKET_PREFIX}{(client_ip or 'unknown').strip().lower()}"[:200]


def _prune_attempts(bucket_key: str, now_ts: float) -> List[float]:
    attempts = [ts for ts in _DEFAULT_DEV_LOCK.get(bucket_key, []) if (now_ts - ts) < _LOCKOUT_SECONDS]
    if attempts:
        _DEFAULT_DEV_LOCK[bucket_key] = attempts
    else:
        _DEFAULT_DEV_LOCK.pop(bucket_key, None)
    return attempts


def check_login_lockout(
    bucket_key: str,
    db: Optional[Session] = None,
    *,
    client_ip: Optional[str] = None,
) -> None:
    """Check DB-backed sliding-window lockout shared across all AWS Lambda workers (H-1)."""
    if db is not None:
        from app.models.models import RateLimitEvent

        now = datetime.now(timezone.utc)
        cutoff = now - timedelta(seconds=_LOCKOUT_SECONDS)
        b_key = _db_bucket(bucket_key)
        count = (
            db.query(func.count(RateLimitEvent.id))
            .filter(RateLimitEvent.bucket == b_key, RateLimitEvent.created_at >= cutoff)
            .scalar()
            or 0
        )
        if int(count) >= _MAX_FAILED_ATTEMPTS:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many failed owner authentication attempts. Locked for 15 minutes.",
                headers={"Retry-After": str(_LOCKOUT_SECONDS)},
            )
        if client_ip:
            ip_key = _db_ip_bucket(client_ip)
            ip_count = (
                db.query(func.count(RateLimitEvent.id))
                .filter(RateLimitEvent.bucket == ip_key, RateLimitEvent.created_at >= cutoff)
                .scalar()
                or 0
            )
            if int(ip_count) >= _MAX_IP_SPRAY_ATTEMPTS:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many failed authentication attempts from this IP. Locked for 15 minutes.",
                    headers={"Retry-After": str(_LOCKOUT_SECONDS)},
                )
        return

    now_ts = time.time()
    attempts = _prune_attempts(bucket_key, now_ts)
    if len(attempts) >= _MAX_FAILED_ATTEMPTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed owner authentication attempts. Locked for 15 minutes.",
            headers={"Retry-After": str(_LOCKOUT_SECONDS)},
        )


def record_failed_login(
    bucket_key: str,
    db: Optional[Session] = None,
    *,
    client_ip: Optional[str] = None,
) -> None:
    """Persist failed admin login event in `rate_limit_events` so all Lambda workers enforce lockout (H-1)."""
    if db is not None:
        from app.models.models import RateLimitEvent

        now = datetime.now(timezone.utc)
        cutoff = now - timedelta(seconds=_LOCKOUT_SECONDS)
        b_key = _db_bucket(bucket_key)
        db.query(RateLimitEvent).filter(
            RateLimitEvent.bucket == b_key,
            RateLimitEvent.created_at < cutoff,
        ).delete(synchronize_session=False)
        db.add(RateLimitEvent(bucket=b_key, created_at=now))
        if client_ip:
            ip_key = _db_ip_bucket(client_ip)
            db.query(RateLimitEvent).filter(
                RateLimitEvent.bucket == ip_key,
                RateLimitEvent.created_at < cutoff,
            ).delete(synchronize_session=False)
            db.add(RateLimitEvent(bucket=ip_key, created_at=now))
        db.flush()
        return

    now_ts = time.time()
    attempts = _prune_attempts(bucket_key, now_ts)
    attempts.append(now_ts)
    _DEFAULT_DEV_LOCK[bucket_key] = attempts


def clear_failed_logins(bucket_key: str, db: Optional[Session] = None) -> None:
    if db is not None:
        from app.models.models import RateLimitEvent

        b_key = _db_bucket(bucket_key)
        db.query(RateLimitEvent).filter(RateLimitEvent.bucket == b_key).delete(synchronize_session=False)
        db.flush()
    _DEFAULT_DEV_LOCK.pop(bucket_key, None)


def reset_all_lockouts(db: Optional[Session] = None) -> None:
    """Clear in-memory and optional DB brute-force buckets (used in tests)."""
    if db is not None:
        from app.models.models import RateLimitEvent

        db.query(RateLimitEvent).filter(
            RateLimitEvent.bucket.like(f"{_LOGIN_BUCKET_PREFIX}%")
            | RateLimitEvent.bucket.like(f"{_LOGIN_IP_BUCKET_PREFIX}%")
        ).delete(synchronize_session=False)
        db.commit()
    _DEFAULT_DEV_LOCK.clear()


_ALLOWED_ADMIN_ROLES = {"PLATFORM_OWNER", "ADMIN", "STAFF"}


def create_admin_token(
    cfg: AdminSettings,
    owner_email: str,
    *,
    role: str = "PLATFORM_OWNER",
    user_id: Optional[int] = None,
    jti: Optional[str] = None,
) -> str:
    now = datetime.now(timezone.utc)
    clean_role = role if role in _ALLOWED_ADMIN_ROLES else "STAFF"
    token_jti = jti or secrets.token_hex(16)
    payload = {
        "sub": owner_email,
        "role": clean_role,
        "uid": user_id,
        "jti": token_jti,
        "aud": _TOKEN_AUDIENCE,
        "iat": now,
        "exp": now + timedelta(minutes=max(5, int(cfg.admin_session_minutes or 30))),
    }
    return jwt.encode(payload, cfg.admin_jwt_secret, algorithm=cfg.admin_algorithm)


def decode_admin_token(token: str, cfg: AdminSettings) -> Dict[str, object]:
    try:
        decoded = jwt.decode(
            token,
            cfg.admin_jwt_secret,
            algorithms=[cfg.admin_algorithm],
            audience=_TOKEN_AUDIENCE,
        )
        role = str(decoded.get("role") or "")
        if role not in _ALLOWED_ADMIN_ROLES or not decoded.get("sub"):
            raise HTTPException(status_code=401, detail="Invalid owner session token.")
        return {
            "email": str(decoded["sub"]),
            "role": role,
            "user_id": decoded.get("uid"),
            "jti": str(decoded.get("jti") or ""),
        }
    except (PyJWTError, InvalidTokenError):
        raise HTTPException(status_code=401, detail="Owner session expired or invalid.")


def record_platform_audit(
    db: Session,
    *,
    admin_identity: str,
    action: str,
    target_type: str,
    target_id: Optional[str] = None,
    shop_id: Optional[int] = None,
    ip_address: Optional[str] = None,
    reason: Optional[str] = None,
    details: Optional[str] = None,
) -> None:
    from app.models.models import PlatformAuditLog

    db.add(
        PlatformAuditLog(
            admin_identity=admin_identity[:150],
            action=action[:80],
            target_type=target_type[:60],
            target_id=str(target_id)[:80] if target_id is not None else None,
            shop_id=shop_id,
            ip_address=ip_address[:64] if ip_address else None,
            reason=reason[:300] if reason else None,
            details=details[:2000] if details else None,
        )
    )
