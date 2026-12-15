"""
Encrypted centralized NockBill Platform WhatsApp Cloud API configuration store.

Allows the Platform Owner (or MFA-verified Admins with the `whatsapp` RBAC permission)
to configure, rotate, and scope NockBill's central Meta WhatsApp Business Cloud API
credentials directly from the isolated Admin Portal — with zero GitHub Secrets changes
and zero redeployment required.

Security properties:
- Permanent Meta access tokens are Fernet-encrypted (`enc:v1:...`) before persistence
  in `platform_system_configs` (never stored plaintext in PostgreSQL).
- Encryption key is derived from `PLATFORM_CRYPTO_KEY` (if set) or the shared DB
  credential secret resolved from AWS Secrets Manager (held in memory by both the
  main Backend Lambda and the Admin Portal Lambda, never stored inside PostgreSQL).
- Supports tenant access restriction (`ALL_ACTIVE`, `PAID_ONLY`, or `ALLOWLIST` of
  specific `shop_id`s) so the Platform Owner controls which shops can dispatch via
  NockBill's centralized Meta WhatsApp number.
"""
import base64
import hashlib
import json
import os
import time
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy.orm import Session

from app.models.models import PlatformSystemConfig

PLATFORM_WHATSAPP_CONFIG_KEY = "platform_whatsapp_gateway"
_ENC_PREFIX = "enc:v1:"
_CACHE_TTL_SEC = 15.0
_WA_CFG_CACHE: Dict[str, Any] = {"ts": 0.0, "data": None}
_ALLOWED_ACCESS_MODES = {"ALL_ACTIVE", "PAID_ONLY", "ALLOWLIST"}


def _resolve_crypto_seed(database_url: Optional[str] = None) -> str:
    """Resolve a shared high-entropy secret held in memory by both Backend & Admin Portal."""
    explicit = (os.environ.get("PLATFORM_CRYPTO_KEY") or "").strip()
    if explicit:
        return explicit

    raw_url = (database_url or "").strip()
    if not raw_url:
        try:
            from app.config.settings import settings

            raw_url = (settings.database_url or "").strip()
        except Exception:
            raw_url = ""

    if raw_url:
        parsed = urlparse(raw_url)
        if parsed.password:
            return f"db-cred:{parsed.password}:{parsed.hostname or 'local'}"
        return f"db-url:{raw_url}"

    return "nockbill-dev-platform-whatsapp-crypto-fallback-only"


def _build_fernet(database_url: Optional[str] = None) -> Fernet:
    seed = _resolve_crypto_seed(database_url)
    digest = hashlib.sha256(f"nockbill-platform-wa-enc-v1:{seed}".encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_platform_secret(plain_value: Optional[str], database_url: Optional[str] = None) -> Optional[str]:
    """Encrypt a secret string with Fernet (`enc:v1:...`) before storing in PostgreSQL."""
    clean = (plain_value or "").strip()
    if not clean:
        return None
    if clean.startswith(_ENC_PREFIX):
        return clean
    token = _build_fernet(database_url).encrypt(clean.encode("utf-8")).decode("ascii")
    return f"{_ENC_PREFIX}{token}"


def decrypt_platform_secret(stored_value: Optional[str], database_url: Optional[str] = None) -> str:
    """Decrypt an `enc:v1:` secret; fails closed to empty string on tampered/invalid ciphertext."""
    clean = (stored_value or "").strip()
    if not clean:
        return ""
    if not clean.startswith(_ENC_PREFIX):
        return clean
    ciphertext = clean[len(_ENC_PREFIX):].encode("ascii")
    try:
        return _build_fernet(database_url).decrypt(ciphertext).decode("utf-8").strip()
    except (InvalidToken, ValueError):
        return ""


def mask_secret(plain_value: Optional[str]) -> Optional[str]:
    clean = (plain_value or "").strip()
    if not clean:
        return None
    if len(clean) <= 8:
        return "••••••••"
    return f"{clean[:4]}••••••••{clean[-4:]}"


def invalidate_platform_whatsapp_cache() -> None:
    _WA_CFG_CACHE["ts"] = 0.0
    _WA_CFG_CACHE["data"] = None


def normalize_allowed_shop_ids(raw_ids: Any) -> List[int]:
    if not isinstance(raw_ids, list):
        return []
    out: List[int] = []
    seen = set()
    for item in raw_ids:
        try:
            sid = int(item)
        except (TypeError, ValueError):
            continue
        if sid > 0 and sid not in seen:
            seen.add(sid)
            out.append(sid)
    return sorted(out)


def read_platform_whatsapp_config(
    db: Session,
    *,
    database_url: Optional[str] = None,
    use_cache: bool = True,
) -> Dict[str, Any]:
    """Load and decrypt centralized NockBill Meta WhatsApp Cloud API config from PostgreSQL."""
    now = time.monotonic()
    if use_cache and _WA_CFG_CACHE["data"] is not None and (now - float(_WA_CFG_CACHE["ts"])) < _CACHE_TTL_SEC:
        return dict(_WA_CFG_CACHE["data"])

    default_cfg: Dict[str, Any] = {
        "enabled": False,
        "phone_number_id": "",
        "access_token": "",
        "api_version": "v21.0",
        "template_name": "",
        "template_lang": "en",
        "access_mode": "ALL_ACTIVE",
        "allowed_shop_ids": [],
        "updated_by": None,
        "updated_at": None,
    }
    row = (
        db.query(PlatformSystemConfig)
        .filter(PlatformSystemConfig.key == PLATFORM_WHATSAPP_CONFIG_KEY)
        .first()
    )
    if row is None or not row.value_json:
        if use_cache:
            _WA_CFG_CACHE["ts"] = now
            _WA_CFG_CACHE["data"] = dict(default_cfg)
        return default_cfg

    try:
        parsed = json.loads(row.value_json)
    except (ValueError, TypeError):
        return default_cfg

    # Derive DB URL from the bound session engine if caller didn't pass one explicitly
    effective_db_url = database_url
    if not effective_db_url:
        try:
            bind = db.get_bind()
            if bind is not None and hasattr(bind, "url"):
                effective_db_url = bind.url.render_as_string(hide_password=False)
        except Exception:
            effective_db_url = None

    raw_mode = str(parsed.get("access_mode") or "ALL_ACTIVE").strip().upper()
    access_mode = raw_mode if raw_mode in _ALLOWED_ACCESS_MODES else "ALL_ACTIVE"
    decrypted_token = decrypt_platform_secret(parsed.get("access_token_enc"), effective_db_url)

    data = {
        "enabled": bool(parsed.get("enabled", False)),
        "phone_number_id": str(parsed.get("phone_number_id") or "").strip(),
        "access_token": decrypted_token,
        "api_version": str(parsed.get("api_version") or "v21.0").strip() or "v21.0",
        "template_name": str(parsed.get("template_name") or "").strip(),
        "template_lang": str(parsed.get("template_lang") or "en").strip() or "en",
        "access_mode": access_mode,
        "allowed_shop_ids": normalize_allowed_shop_ids(parsed.get("allowed_shop_ids")),
        "updated_by": row.updated_by,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }
    if use_cache:
        _WA_CFG_CACHE["ts"] = now
        _WA_CFG_CACHE["data"] = dict(data)
    return data


def is_shop_permitted_platform_whatsapp(cfg: Dict[str, Any], shop: Any) -> bool:
    """Check whether a given shop is permitted to dispatch using NockBill's centralized WhatsApp gateway."""
    if not cfg.get("enabled"):
        return False
    if not (cfg.get("phone_number_id") or "").strip() or not (cfg.get("access_token") or "").strip():
        return False
    if shop is None:
        return False

    shop_id = getattr(shop, "id", None)
    sub_status = str(getattr(shop, "subscription_status", "") or "").strip().upper()
    mode = str(cfg.get("access_mode") or "ALL_ACTIVE").upper()

    if mode == "ALLOWLIST":
        allowed = set(cfg.get("allowed_shop_ids") or [])
        return shop_id in allowed
    if mode == "PAID_ONLY":
        return sub_status == "ACTIVE"
    # ALL_ACTIVE: allow ACTIVE and TRIAL shops (exclude SUSPENDED / EXPIRED / CANCELLED / PENDING)
    return sub_status in ("ACTIVE", "TRIAL", "")
