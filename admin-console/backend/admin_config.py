"""
Isolated configuration for the NockBill Platform Owner Control Plane (`admin-console`).
Uses completely separate signing secrets, cookies, and owner credentials from the tenant app.
"""
import os
from pathlib import Path
import sys
from typing import Optional

from pydantic import Field
from pydantic_settings import BaseSettings

_THIS_DIR = Path(__file__).resolve().parent
_MAIN_BACKEND_DIR = _THIS_DIR.parents[1] / "backend"
if _MAIN_BACKEND_DIR.exists() and str(_MAIN_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_MAIN_BACKEND_DIR))


class AdminSettings(BaseSettings):
    app_name: str = "NockBill Platform Owner Portal"
    app_version: str = "1.0.0"
    admin_environment: str = Field(default="development")
    debug: bool = Field(default=False)

    database_url: str = Field(default="sqlite:///./nockbill.db")
    admin_db_secret_arn: str = Field(default="")
    admin_db_host: str = Field(default="")
    admin_db_port: int = Field(default=5432)
    admin_db_name: str = Field(default="nockbill_db")
    # Optional aliases for unit tests or direct overrides
    db_secret_arn: str = Field(default="")
    db_host: str = Field(default="")
    db_port: int = Field(default=5432)
    db_name: str = Field(default="")

    admin_jwt_secret: str = Field(default="")
    admin_jwt_secret_arn: Optional[str] = Field(default=None)
    admin_totp_encryption_key: str = Field(default="")
    admin_totp_encryption_key_arn: Optional[str] = Field(default=None)
    admin_algorithm: str = Field(default="HS256")
    admin_session_minutes: int = Field(default=30)
    admin_cookie_name: str = Field(default="nockbill_owner_session")

    admin_owner_secret_arn: Optional[str] = Field(default=None)
    admin_owner_email: str = Field(default="owner@nockbill.local")
    admin_owner_name: str = Field(default="Platform Owner")
    admin_owner_password_hash: str = Field(default="")
    admin_totp_secret: str = Field(default="")

    # Optional edge defense-in-depth gates (comma-separated IPs + CloudFront/Cloudflare edge secret)
    admin_allowed_ips: str = Field(default="")
    admin_edge_access_secret: str = Field(default="")
    admin_edge_access_secret_arn: Optional[str] = Field(default=None)
    admin_cors_origins: str = Field(default="")

    aws_region: str = Field(default="ap-south-2")
    aws_region_name: Optional[str] = Field(default=None)

    model_config = {
        "env_file": ".env",
        "extra": "ignore",
    }

    @property
    def is_production(self) -> bool:
        mode = (self.admin_environment or os.environ.get("ADMIN_ENVIRONMENT") or "").strip().lower()
        return mode in ("production", "prod", "staging")

    def _resolve_aws_secrets(self) -> None:
        effective_region = (
            self.aws_region_name
            or os.environ.get("AWS_REGION_NAME")
            or os.environ.get("AWS_REGION")
            or self.aws_region
        )
        effective_db_secret = (self.admin_db_secret_arn or self.db_secret_arn or "").strip()
        effective_db_host = (self.admin_db_host or self.db_host or "").strip()
        effective_db_port = self.admin_db_port or self.db_port or 5432
        effective_db_name = (self.admin_db_name or self.db_name or "nockbill_db").strip()

        if (
            effective_db_secret
            or self.admin_jwt_secret_arn
            or self.admin_totp_encryption_key_arn
            or self.admin_edge_access_secret_arn
            or self.admin_owner_secret_arn
        ):
            from app.config.secrets import (
                _fetch_secret_json,
                build_database_url_from_secret,
                fetch_secret_string,
            )

            if effective_db_secret:
                self.database_url = build_database_url_from_secret(
                    secret_arn=effective_db_secret,
                    host=effective_db_host,
                    port=effective_db_port,
                    dbname=effective_db_name,
                    region=effective_region,
                )
            if self.admin_jwt_secret_arn and not (self.admin_jwt_secret or "").strip():
                self.admin_jwt_secret = fetch_secret_string(self.admin_jwt_secret_arn, effective_region)
            if self.admin_totp_encryption_key_arn and not (self.admin_totp_encryption_key or "").strip():
                self.admin_totp_encryption_key = fetch_secret_string(
                    self.admin_totp_encryption_key_arn, effective_region
                )
            if self.admin_edge_access_secret_arn and not (self.admin_edge_access_secret or "").strip():
                self.admin_edge_access_secret = fetch_secret_string(
                    self.admin_edge_access_secret_arn, effective_region
                )
            if self.admin_owner_secret_arn:
                owner_data = _fetch_secret_json(self.admin_owner_secret_arn, effective_region)
                if owner_data.get("email") and self.admin_owner_email == "owner@nockbill.local":
                    self.admin_owner_email = str(owner_data["email"]).strip()
                if owner_data.get("name") and self.admin_owner_name == "Platform Owner":
                    self.admin_owner_name = str(owner_data["name"]).strip()
                if owner_data.get("password_hash") and not (self.admin_owner_password_hash or "").strip():
                    self.admin_owner_password_hash = str(owner_data["password_hash"]).strip()
                if owner_data.get("totp_secret") and not (self.admin_totp_secret or "").strip():
                    self.admin_totp_secret = str(owner_data["totp_secret"]).strip()

    def validate_runtime_security(self) -> None:
        self._resolve_aws_secrets()

        if self.is_production:
            self.debug = False
            if len((self.admin_jwt_secret or "").strip()) < 32:
                raise RuntimeError("ADMIN_JWT_SECRET must be at least 32 characters in production.")
            if not (self.admin_owner_password_hash or "").strip():
                raise RuntimeError("ADMIN_OWNER_PASSWORD_HASH must be configured in production.")
            if not (self.admin_totp_secret or "").strip():
                raise RuntimeError("ADMIN_TOTP_SECRET is mandatory in production.")
        elif not (self.admin_jwt_secret or "").strip():
            # Development-only ephemeral secret scoped strictly to this dev process
            self.admin_jwt_secret = "dev-admin-console-ephemeral-key-not-for-prod-use-only-32"


admin_settings = AdminSettings()
admin_settings.validate_runtime_security()
