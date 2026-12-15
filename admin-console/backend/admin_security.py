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
from typing import Dict, List, Optional

import bcrypt
from fastapi import HTTPException, Request, Response, status
import jwt
from jwt.exceptions import InvalidTokenError, PyJWTError
from sqlalchemy.orm import Session
from starlette.middleware.base import BaseHTTPMiddleware

from admin_config import AdminSettings

_BCRYPT_ROUNDS = 12
_TOKEN_AUDIENCE = "nockbill-platform-owner"
_MAX_FAILED_ATTEMPTS = 3
_LOCKOUT_SECONDS = 900  # 15 minutes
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


class AdminSecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Apply strict security, framing, caching, and CSP headers on every Owner Portal response."""

    async def dispatch(self, request: Request, call_next):
        response: Response = await call_next(request)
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


def extract_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        first_hop = forwarded.split(",")[0].strip()
        if first_hop:
            return first_hop
    if request.client and request.client.host:
        return request.client.host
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
        client_ip = extract_client_ip(request)
        if client_ip not in allowed_ips:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: IP address is not on owner allowlist.",
            )


def _prune_attempts(bucket_key: str, now_ts: float) -> List[float]:
    attempts = [ts for ts in _DEFAULT_DEV_LOCK.get(bucket_key, []) if (now_ts - ts) < _LOCKOUT_SECONDS]
    if attempts:
        _DEFAULT_DEV_LOCK[bucket_key] = attempts
    else:
        _DEFAULT_DEV_LOCK.pop(bucket_key, None)
    return attempts


def check_login_lockout(bucket_key: str) -> None:
    now_ts = time.time()
    attempts = _prune_attempts(bucket_key, now_ts)
    if len(attempts) >= _MAX_FAILED_ATTEMPTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed owner authentication attempts. Locked for 15 minutes.",
        )


def record_failed_login(bucket_key: str) -> None:
    now_ts = time.time()
    attempts = _prune_attempts(bucket_key, now_ts)
    attempts.append(now_ts)
    _DEFAULT_DEV_LOCK[bucket_key] = attempts


def clear_failed_logins(bucket_key: str) -> None:
    _DEFAULT_DEV_LOCK.pop(bucket_key, None)


def reset_all_lockouts() -> None:
    """Clear in-memory brute-force buckets (used in tests)."""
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
