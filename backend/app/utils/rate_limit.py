"""Database-backed sliding-window rate limiter safe across multi-worker AWS Lambda."""
from datetime import datetime, timedelta, timezone
import hmac
from typing import Optional
from fastapi import HTTPException, Request, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config.settings import settings
from app.models.models import RateLimitEvent

_GLOBAL_RETENTION_HOURS = 24


def _strip_port(raw_addr: str) -> str:
    """Strip :port suffix from CloudFront-Viewer-Address (supports IPv4:port and [IPv6]:port)."""
    addr = raw_addr.strip()
    if addr.startswith("[") and "]:" in addr:
        return addr[1:addr.index("]:")]
    if addr.count(":") == 1:
        return addr.split(":", 1)[0]
    return addr


def get_client_ip(request: Optional[Request]) -> str:
    """
    Extract authoritative client IP without trusting client-spoofable leftmost X-Forwarded-For (S2, SEC-04).
    Priority:
      1. Verified CloudFront-Viewer-Address (when request arrives through CloudFront edge or trusted loopback)
      2. Mangum/AWS Lambda Function URL / API Gateway authoritative requestContext.http.sourceIp
      3. Direct TCP peer (request.client.host) when non-loopback, or rightmost X-Forwarded-For hop.
    """
    if request is None:
        return "unknown"

    headers = request.headers if request.headers else {}
    aws_event = request.scope.get("aws.event") if getattr(request, "scope", None) else None
    origin_secret = (getattr(settings, "origin_verify_secret", "") or "").strip()
    origin_verified = bool(
        origin_secret
        and hmac.compare_digest((headers.get("x-origin-verify") or "").strip(), origin_secret)
    )

    # Verified Frontend->Backend reverse-proxy authoritative API Gateway sourceIp (M-1 / H-3)
    if origin_verified:
        proxied_ip = (headers.get("x-nockbill-client-ip") or "").strip()
        if proxied_ip:
            return _strip_port(proxied_ip)[:64]

    cf_viewer = headers.get("cloudfront-viewer-address")
    if cf_viewer:
        peer_host = request.client.host if (request.client and request.client.host) else ""
        cf_trusted = origin_verified or (
            not origin_secret
            and (
                (isinstance(aws_event, dict) and bool(headers.get("x-amz-cf-id")))
                or (not isinstance(aws_event, dict) and peer_host in ("127.0.0.1", "::1", "testclient", ""))
            )
        )
        if cf_trusted:
            cleaned = _strip_port(cf_viewer)
            if cleaned:
                return cleaned[:64]

    if isinstance(aws_event, dict):
        req_ctx = aws_event.get("requestContext") or {}
        http_ctx = req_ctx.get("http") or {}
        source_ip = http_ctx.get("sourceIp") or (req_ctx.get("identity") or {}).get("sourceIp")
        if source_ip and str(source_ip).strip():
            return str(source_ip).strip()[:64]

    if request.client and request.client.host and request.client.host not in ("127.0.0.1", "::1", "testclient"):
        return str(request.client.host)[:64]

    xff = headers.get("x-forwarded-for")
    if xff:
        # Use the RIGHTMOST hop appended by the trusted reverse proxy, never client-controlled slot 0
        hops = [h.strip() for h in xff.split(",") if h.strip()]
        if hops:
            return hops[-1][:64]

    if request.client and request.client.host:
        return str(request.client.host)[:64]
    return "unknown"


def enforce_rate_limit(
    db: Session,
    action: str,
    key: str,
    limit: int,
    window_seconds: int,
) -> None:
    """
    Atomically record an attempt in ``rate_limit_events`` and raise HTTP 429 if the caller
    has exceeded ``limit`` attempts within the past ``window_seconds`` (SEC-04).
    Prunes both expired bucket entries and stale global rows (>24h) to prevent unbounded growth (SD6).
    """
    if limit <= 0 or window_seconds <= 0:
        return

    clean_key = (key or "unknown").strip().lower()[:140]
    bucket = f"{action}:{clean_key}"[:200]
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(seconds=window_seconds)
    global_cutoff = now - timedelta(hours=_GLOBAL_RETENTION_HOURS)

    bind = db.get_bind()
    dialect = bind.dialect.name if bind is not None else ""
    if dialect == "postgresql":
        # Transaction-scoped bucket advisory lock serializes concurrent Lambda bursts per bucket
        # with zero table contention.
        db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:b))"), {"b": bucket})

    db.query(RateLimitEvent).filter(
        RateLimitEvent.bucket == bucket,
        RateLimitEvent.created_at < cutoff,
    ).delete(synchronize_session="evaluate")

    # Bound table growth across distributed/one-off attacker buckets (SD6)
    db.query(RateLimitEvent).filter(
        RateLimitEvent.created_at < global_cutoff,
    ).delete(synchronize_session="evaluate")

    inserted = db.execute(
        text(
            "INSERT INTO rate_limit_events (bucket, created_at) "
            "SELECT :bucket, :now "
            "WHERE (SELECT COUNT(*) FROM rate_limit_events "
            "       WHERE bucket = :bucket AND created_at >= :cutoff) < :lim"
        ),
        {"bucket": bucket, "now": now, "cutoff": cutoff, "lim": int(limit)},
    )
    db.commit()

    if (inserted.rowcount or 0) != 1:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many requests. Please wait and try again later.",
            headers={"Retry-After": str(window_seconds)},
        )
