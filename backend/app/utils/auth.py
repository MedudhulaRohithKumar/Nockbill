from datetime import datetime, timedelta, timezone
from typing import Optional
import bcrypt
import jwt
from jwt.exceptions import PyJWTError, InvalidTokenError
from fastapi import Depends, HTTPException, status, Cookie, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from app.config.settings import settings
from app.database.base import get_db
from app.models.models import ShopSettings, User, UserRole

bearer_scheme = HTTPBearer(auto_error=False)
_BCRYPT_ROUNDS = 12
_BLOCKED_SUBSCRIPTION_STATUSES = {"EXPIRED", "SUSPENDED", "CANCELLED", "PAST_DUE"}


def _password_bytes(password: str) -> bytes:
    """Encode password as UTF-8 and clamp to bcrypt's 72-byte input limit."""
    return (password or "").encode("utf-8")[:72]


def hash_password(password: str) -> str:
    hashed = bcrypt.hashpw(_password_bytes(password), bcrypt.gensalt(rounds=_BCRYPT_ROUNDS))
    return hashed.decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    if not plain or not hashed:
        return False
    try:
        return bcrypt.checkpw(_password_bytes(plain), hashed.encode("utf-8"))
    except (ValueError, TypeError):
        return False


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + (
        expires_delta or timedelta(minutes=settings.access_token_expire_minutes)
    )
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, settings.secret_key, algorithm=settings.algorithm)


def create_user_access_token(user: User, expires_delta: Optional[timedelta] = None) -> str:
    """Issue a signed JWT bound to user.id and user.token_version for server-side revocation (S6)."""
    return create_access_token(
        {
            "sub": str(user.id),
            "tv": int(getattr(user, "token_version", 1) or 1),
        },
        expires_delta=expires_delta,
    )


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm])
    except (PyJWTError, InvalidTokenError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )


def _get_user_from_token_str(token: str, db: Session) -> Optional[User]:
    """Decode JWT, look up active user strictly by numeric ID, and verify token_version (S6)."""
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm])
        raw_id = payload.get("user_id") if payload.get("user_id") is not None else payload.get("sub")
        if raw_id is None:
            return None

        try:
            uid = int(raw_id)
        except (ValueError, TypeError):
            return None

        user = db.query(User).filter(User.id == uid, User.is_active == True).first()
        if not user:
            return None

        current_tv = int(getattr(user, "token_version", 1) or 1)
        token_tv = payload.get("tv")
        resolved_tv = int(token_tv) if token_tv is not None else 1
        if resolved_tv != current_tv:
            return None

        return user
    except Exception:
        return None


def _extract_token(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials],
    access_token: Optional[str],
) -> Optional[str]:
    """
    Extract bearer credentials from secure channels only:
    1. Authorization: Bearer header (takes precedence for explicit API/client requests)
    2. HttpOnly 'access_token' cookie (browser sessions, XSS-safe fallback)
    Query-string tokens (?token=...) are deliberately rejected so JWTs never leak
    into CloudFront/S3 access logs, browser history, or Referer headers.
    """
    if credentials and credentials.credentials:
        return credentials.credentials
    if access_token:
        return access_token
    if request and request.cookies.get("access_token"):
        return request.cookies.get("access_token")
    return None


def _is_subscription_exempt_request(request: Optional[Request]) -> bool:
    """Allow auth/session/activation routes and read-only shop settings so users can renew or sign out."""
    if request is None:
        return True
    path = (request.url.path or "").rstrip("/") or "/"
    if path.startswith("/api/auth"):
        return True
    if path == "/api/settings" and request.method.upper() == "GET":
        return True
    return False


def _enforce_subscription_active(user: User, request: Optional[Request], db: Session) -> None:
    """Server-side subscription & trial expiry enforcement across all operational endpoints (SEC-01)."""
    if _is_subscription_exempt_request(request):
        return

    shop = user.shop
    if shop is None and getattr(user, "shop_id", None):
        shop = db.query(ShopSettings).filter(ShopSettings.id == user.shop_id).first()

    expires_at = getattr(shop, "subscription_expires_at", None) if shop is not None else None
    if expires_at is not None:
        exp_utc = expires_at.replace(tzinfo=timezone.utc) if expires_at.tzinfo is None else expires_at
        if datetime.now(timezone.utc) > exp_utc:
            if shop.subscription_status != "EXPIRED" or user.subscription_status != "EXPIRED":
                shop.subscription_status = "EXPIRED"
                user.subscription_status = "EXPIRED"
                db.commit()
            raise HTTPException(
                status_code=status.HTTP_402_PAYMENT_REQUIRED,
                detail="Your shop subscription or free trial has expired. Please renew your license to continue.",
            )

    raw_status = (
        (shop.subscription_status if shop and shop.subscription_status else None)
        or user.subscription_status
        or "ACTIVE"
    )
    normalized = raw_status.strip().upper()
    if normalized in _BLOCKED_SUBSCRIPTION_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail="Active subscription required. Please renew or activate your shop license.",
        )
    if normalized == "PENDING" and not settings.demo_activation_allowed:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail="Subscription activation required. Start your 1-Month Free Trial or activate a plan to access shop operations.",
        )


def get_user_shop_id(user: User) -> int:
    """Return validated tenant shop_id; never silently fall back to Shop #1 (TEN-01)."""
    shop_id = getattr(user, "shop_id", None)
    if not shop_id or int(shop_id) <= 0:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is not bound to a valid tenant shop.",
        )
    return int(shop_id)


def get_current_user(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    access_token: Optional[str] = Cookie(None),
    db: Session = Depends(get_db),
) -> User:
    token_str = _extract_token(request, credentials, access_token)
    if not token_str:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = _get_user_from_token_str(token_str, db)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found or session revoked",
            headers={"WWW-Authenticate": "Bearer"},
        )
    _enforce_subscription_active(user, request, db)
    return user


def get_current_user_optional(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    access_token: Optional[str] = Cookie(None),
    db: Session = Depends(get_db),
) -> Optional[User]:
    """Optional authentication: returns active User if authenticated, else None."""
    token_str = _extract_token(request, credentials, access_token)
    if not token_str:
        return None
    return _get_user_from_token_str(token_str, db)


def is_owner(user: User) -> bool:
    role_val = user.role.value if hasattr(user.role, "value") else str(user.role)
    return role_val.upper() == UserRole.OWNER.value


DEFAULT_STAFF_PERMISSIONS: dict[str, bool] = {
    "billing": True,
    "inventory_view": True,
    "inventory_manage": False,
    "inventory_refill": False,
    "returns": False,
    "whatsapp_broadcast": False,
    "khata": False,
    "purchases": False,
    "reports": False,
    "expenses": False,
    "price_lists": False,
}


def get_effective_permissions(user: User) -> dict[str, bool]:
    """Return resolved module permission flags for any user (Owner gets full access)."""
    if is_owner(user):
        return {k: True for k in DEFAULT_STAFF_PERMISSIONS}
    perms = dict(DEFAULT_STAFF_PERMISSIONS)
    raw = getattr(user, "module_permissions", None)
    if raw:
        try:
            import json
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                for key in DEFAULT_STAFF_PERMISSIONS:
                    if key in parsed and parsed[key] is not None:
                        perms[key] = bool(parsed[key])
        except Exception:
            pass
    if perms.get("inventory_manage") or perms.get("inventory_refill"):
        perms["inventory_view"] = True
    return perms


def serialize_module_permissions(raw: Optional[dict[str, bool]]) -> Optional[str]:
    """Sanitize and serialize staff module permissions JSON using explicit defaults."""
    import json
    if raw is None:
        return None
    normalized = dict(DEFAULT_STAFF_PERMISSIONS)
    for key in DEFAULT_STAFF_PERMISSIONS:
        if key in raw and raw[key] is not None:
            normalized[key] = bool(raw[key])
    if normalized.get("inventory_manage") or normalized.get("inventory_refill"):
        normalized["inventory_view"] = True
    return json.dumps(normalized)


def require_owner(current_user: User = Depends(get_current_user)) -> User:
    if not is_owner(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Owner access required",
        )
    return current_user


def require_permission(*perm_keys: str):
    """Dependency enforcing Owner OR Staff with any of the specified module permissions."""
    def _checker(current_user: User = Depends(get_current_user)) -> User:
        if is_owner(current_user):
            return current_user
        effective = get_effective_permissions(current_user)
        if any(effective.get(key, False) for key in perm_keys):
            return current_user
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions for this module. Ask shop owner to enable access.",
        )
    return _checker
