"""Helpers that resolve credentials from AWS Secrets Manager at process start.

Keeps the PostgreSQL master password out of Lambda environment variables
(visible through ``GetFunctionConfiguration`` and the AWS console).
"""
import json
from typing import Any, Dict
from urllib.parse import quote


class SecretResolutionError(RuntimeError):
    """Raised when the database secret cannot be fetched or is malformed."""


def _secrets_client(region: str):
    import boto3
    from botocore.config import Config

    cfg = Config(connect_timeout=3, read_timeout=5, retries={"max_attempts": 2})
    return boto3.client("secretsmanager", region_name=region or None, config=cfg)


def fetch_secret_string(secret_arn: str, region: str) -> str:
    """Resolve a scalar or JSON-wrapped application secret from AWS Secrets Manager (INF-01)."""
    try:
        raw = _secrets_client(region).get_secret_value(SecretId=secret_arn)["SecretString"]
    except Exception as exc:  # noqa: BLE001 - never leak provider internals
        raise SecretResolutionError(
            "Unable to load application secret from AWS Secrets Manager."
        ) from exc
    cleaned = (raw or "").strip()
    if cleaned.startswith("{"):
        try:
            parsed = json.loads(cleaned)
            if isinstance(parsed, dict):
                for key in ("secret", "value", "secret_key", "key"):
                    val = parsed.get(key)
                    if isinstance(val, str) and val.strip():
                        return val.strip()
        except ValueError:
            pass
    if not cleaned:
        raise SecretResolutionError("Application secret in AWS Secrets Manager is empty.")
    return cleaned


def _fetch_secret_json(secret_arn: str, region: str) -> Dict[str, Any]:
    try:
        raw = _secrets_client(region).get_secret_value(SecretId=secret_arn)["SecretString"]
        data = json.loads(raw)
    except Exception as exc:  # noqa: BLE001 - never leak provider internals
        raise SecretResolutionError(
            "Unable to load database credentials from AWS Secrets Manager."
        ) from exc
    if not isinstance(data, dict):
        raise SecretResolutionError("Database secret must be a JSON object.")
    return data


def build_database_url_from_secret(
    secret_arn: str,
    host: str,
    port: int,
    dbname: str,
    region: str,
) -> str:
    """Build a SQLAlchemy PostgreSQL URL from a Secrets Manager JSON secret."""
    secret = _fetch_secret_json(secret_arn, region)
    username = secret.get("username")
    password = secret.get("password")
    resolved_host = host or secret.get("host")
    resolved_port = port or secret.get("port") or 5432
    resolved_db = dbname or secret.get("dbname") or "postgres"
    if not username or not password or not resolved_host:
        raise SecretResolutionError(
            "Database secret must contain 'username' and 'password' (and DB_HOST must be set)."
        )
    return (
        f"postgresql+psycopg2://{quote(str(username), safe='')}:{quote(str(password), safe='')}"
        f"@{resolved_host}:{int(resolved_port)}/{resolved_db}"
    )
