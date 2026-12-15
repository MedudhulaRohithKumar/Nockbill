from pydantic_settings import BaseSettings
from typing import List
import os


class Settings(BaseSettings):
    # Application
    app_name: str = "NockBill Solutions"
    app_version: str = "1.0.0"
    debug: bool = False
    secret_key: str = ""
    jwt_secret_arn: str = ""
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 1440
    google_bridge_secret: str = ""
    google_bridge_secret_arn: str = ""
    # "demo" (self-service activation, local/dev only) or "live" (webhook-verified payments only)
    subscription_payment_mode: str = "demo"
    # Shared secret used to verify HMAC-SHA256 signatures of payment-provider webhooks
    payment_webhook_secret: str = ""
    payment_webhook_secret_arn: str = ""
    # Optional CloudFront -> Function URL shared origin secret (INF-01)
    origin_verify_secret: str = ""
    origin_verify_secret_arn: str = ""
    # Runtime environment name: development | staging | production
    environment: str = "development"
    # Expose /docs, /redoc and /openapi.json (always allowed when debug=true)
    enable_api_docs: bool = False
    # Run CREATE TABLE / ALTER TABLE / backfills on import. Disable on Lambda and run the
    # `migrate_and_seed` action (or `python -m app.database.migrations`) during deployment.
    auto_migrate_on_startup: bool = True

    @property
    def is_production(self) -> bool:
        env_mode = (self.environment or os.environ.get("ENVIRONMENT") or "").strip().lower()
        return env_mode in ("production", "prod", "staging")

    @property
    def demo_activation_allowed(self) -> bool:
        """Self-service subscription activation is only ever allowed outside production."""
        return (
            self.subscription_payment_mode.strip().lower() == "demo"
            and not self.is_production
        )

    def model_post_init(self, __context) -> None:
        # Never allow DEBUG=true in production/staging to weaken SECRET_KEY, cookie, or doc guards (SEC-05).
        if self.is_production:
            self.debug = False

        # Resolve DB and signing secrets from AWS Secrets Manager instead of plaintext Lambda env vars (INF-01).
        effective_region = os.environ.get("AWS_REGION_NAME") or self.aws_region
        if self.db_secret_arn:
            from app.config.secrets import build_database_url_from_secret
            self.database_url = build_database_url_from_secret(
                secret_arn=self.db_secret_arn,
                host=self.db_host,
                port=self.db_port,
                dbname=self.db_name,
                region=effective_region,
            )

        if self.jwt_secret_arn and not (self.secret_key or "").strip():
            from app.config.secrets import fetch_secret_string
            self.secret_key = fetch_secret_string(self.jwt_secret_arn, effective_region)
        if self.payment_webhook_secret_arn and not (self.payment_webhook_secret or "").strip():
            from app.config.secrets import fetch_secret_string
            self.payment_webhook_secret = fetch_secret_string(self.payment_webhook_secret_arn, effective_region)
        if self.google_bridge_secret_arn and not (self.google_bridge_secret or "").strip():
            from app.config.secrets import fetch_secret_string
            self.google_bridge_secret = fetch_secret_string(self.google_bridge_secret_arn, effective_region)
        if self.origin_verify_secret_arn and not (self.origin_verify_secret or "").strip():
            from app.config.secrets import fetch_secret_string
            self.origin_verify_secret = fetch_secret_string(self.origin_verify_secret_arn, effective_region)

        key = (self.secret_key or "").strip()
        insecure_keys = ("change-me", "your-secret-key-here", "insecure-default", "secret", "password", "test")
        if not key or key.lower() in insecure_keys or len(key) < 32:
            env_mode = (os.environ.get("ENVIRONMENT") or "").lower()
            is_prod = env_mode in ("production", "prod", "staging") or self.is_production or (not self.debug and "localhost" not in self.database_url and "sqlite" not in self.database_url)
            if is_prod:
                raise RuntimeError(
                    "FATAL SECURITY CONFIGURATION ERROR: SECRET_KEY is not set or uses an insecure default in production. "
                    "You must provide a cryptographically secure SECRET_KEY (min 32 chars) via environment variable or Secrets Manager."
                )
            import secrets
            self.secret_key = secrets.token_urlsafe(32)

    # Database
    database_url: str = "sqlite:///./fertilizer_db.sqlite3"
    # AWS Secrets Manager secret holding {"username": ..., "password": ...} for PostgreSQL
    db_secret_arn: str = ""
    db_host: str = ""
    db_port: int = 5432
    db_name: str = "postgres"
    # Connection pool sizing. Lambda workers handle one request at a time, so the defaults are tiny
    # when running on Lambda (AWS_LAMBDA_FUNCTION_NAME is set) to avoid exhausting RDS max_connections.
    db_pool_size: int = 0       # 0 = auto (1 on Lambda, 5 elsewhere)
    db_max_overflow: int = -1   # -1 = auto (1 on Lambda, 10 elsewhere)

    # CORS - explicit allowlist only (never a wildcard when credentials are enabled)
    allowed_origins: str = "http://localhost:5173,http://localhost:3000"

    @property
    def cors_origins(self) -> List[str]:
        return [
            o.strip().rstrip("/")
            for o in self.allowed_origins.split(",")
            if o.strip() and o.strip() != "*"
        ]

    # Auth abuse protection (DB-backed so limits hold across Lambda workers)
    rate_limit_captcha_per_15min: int = 60
    rate_limit_login_per_15min: int = 10
    rate_limit_register_per_hour: int = 5
    rate_limit_otp_request_per_hour: int = 5
    rate_limit_otp_verify_per_15min: int = 10

    # OCR
    ocr_provider: str = "tesseract"
    tesseract_cmd: str = "tesseract"
    google_application_credentials: str = ""
    azure_vision_endpoint: str = ""
    azure_vision_key: str = ""
    aws_access_key_id: str = ""
    aws_secret_access_key: str = ""
    aws_session_token: str = ""
    # AWS & S3 Storage
    aws_region: str = "ap-south-2"
    s3_enabled: bool = False
    s3_invoices_bucket: str = "nockbill-sales-invoices"
    s3_purchases_bucket: str = "nockbill-purchase-bills"
    s3_gst_reports_bucket: str = "nockbill-gst-reports"
    s3_stock_reports_bucket: str = "nockbill-stock-reports"
    s3_presigned_url_expire_seconds: int = 900  # 15 minutes
    step_functions_arn_report_generator: str = ""
    frontend_function_url: str = ""

    # Amazon SES Email Settings
    ses_enabled: bool = True
    ses_sender_email: str = "admin@nockbill.com"
    ses_region: str = "ap-south-2"
    app_base_url: str = "https://nockbill.com"

    # Google OAuth
    google_client_id: str = "995123724994-6ejbal37p88sp32fmedph6k296uf8n7k.apps.googleusercontent.com"
    # Never hard-code secrets; supply via GOOGLE_CLIENT_SECRET env var if ever required.
    google_client_secret: str = ""

    # WhatsApp Cloud API (Optional default fallback; shop-level config takes precedence)
    whatsapp_phone_number_id: str = ""
    whatsapp_access_token: str = ""
    whatsapp_api_version: str = "v21.0"
    whatsapp_invoice_template_name: str = ""
    whatsapp_invoice_template_lang: str = "en"

    # File Upload
    max_image_size_mb: int = 10
    upload_dir: str = "uploads"

    # Shop Defaults
    default_shop_name: str = "My Fertilizer Shop"
    default_currency: str = "INR"
    default_gst_rate: int = 18
    invoice_prefix: str = "INV"

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()

# Ensure upload directory exists safely (in Lambda root /var/task is read-only)
try:
    os.makedirs(settings.upload_dir, exist_ok=True)
except OSError:
    pass

