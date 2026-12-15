"""
AWS Lambda Handler for Frontend SPA on Lambda Function URL.
Serves the Vite React single-page application (SPA):
- Maps all client-side routes (/, /billing, /inventory, /reports, etc.) to index.html
- Serves static assets (/assets/*, fonts, images) with immutable caching
- Applies strict Content Security Policy (CSP) and security headers
- Supports gzip compression and binary base64 encoding
"""
import os
import gzip
import hashlib
import logging
import mimetypes
import base64
import json
import uuid
from typing import Dict, Any, Optional, Tuple

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

DIST_DIR = os.path.join(os.path.dirname(__file__), "dist")

# Common web MIME types
MIME_OVERRIDES = {
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".svg": "image/svg+xml",
    ".json": "application/json",
    ".webmanifest": "application/manifest+json",
    ".vtt": "text/vtt; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".txt": "text/plain; charset=utf-8",
    ".xml": "application/xml; charset=utf-8",
}

BINARY_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".mp4", ".webm", ".ico", ".woff", ".woff2", ".ttf", ".eot"}

_COMPRESSIBLE_EXTENSIONS = {
    ".html",
    ".css",
    ".js",
    ".mjs",
    ".json",
    ".svg",
    ".txt",
    ".xml",
    ".webmanifest",
    ".vtt",
    ".map",
}
_GZIP_MIN_BYTES = 512
_STATIC_ASSET_CACHE: Dict[str, Tuple[int, int, bytes, Optional[bytes], str]] = {}

def _build_connect_src() -> str:
    """connect-src: 'self', exact ALLOWED_ORIGINS entries and Google auth endpoints (no blanket https:)."""
    sources = ["'self'"]
    for origin in os.environ.get("ALLOWED_ORIGINS", "").split(","):
        origin = origin.strip().rstrip("/")
        if origin and origin != "*" and origin not in sources:
            sources.append(origin)
    for google in ("https://accounts.google.com", "https://oauth2.googleapis.com", "https://www.googleapis.com"):
        if google not in sources:
            sources.append(google)
    return " ".join(sources)


_CONNECT_SRC = _build_connect_src()

# NOTE (accepted risk): style-src keeps 'unsafe-inline' because React inline style attributes
# cannot be nonced/hashed. Scripts remain restricted to 'self' + Google Identity Services.
SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "unsafe-none",
    "Content-Security-Policy": (
        "default-src 'self'; "
        "script-src 'self' https://accounts.google.com; "
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com; "
        "font-src 'self' https://fonts.gstatic.com data:; "
        "img-src 'self' data: blob: https:; "
        "media-src 'self' https://d2ol7oe51mr4n9.cloudfront.net blob: data:; "
        f"connect-src {_CONNECT_SRC}; "
        "frame-src 'self' blob: https://accounts.google.com; "
        "frame-ancestors 'none'; "
        "object-src 'none'; "
        "base-uri 'self'; "
        "form-action 'self'; "
        "require-trusted-types-for 'script';"
    )
}

API_SECURITY_HEADERS = {
    **SECURITY_HEADERS,
    "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
}


def _allowed_origins() -> set:
    """Exact-match CORS allowlist from env ALLOWED_ORIGINS (comma separated). No wildcards."""
    raw = os.environ.get("ALLOWED_ORIGINS", "")
    return {o.strip().rstrip("/") for o in raw.split(",") if o.strip() and o.strip() != "*"}


def _get_header(event: Dict[str, Any], name: str) -> str:
    for key, value in (event.get("headers") or {}).items():
        if key.lower() == name.lower():
            return value or ""
    return ""


def resolve_cors_origin(event: Dict[str, Any]) -> Optional[str]:
    """Return the request Origin only if it is allowlisted (or is this function's own origin)."""
    origin = _get_header(event, "origin").strip().rstrip("/")
    if not origin or origin == "*":
        return None
    allowed = _allowed_origins()
    own_domain = (event.get("requestContext") or {}).get("domainName")
    if own_domain:
        allowed.add(f"https://{own_domain}")
    return origin if origin in allowed else None


def cors_headers(event: Dict[str, Any], allow_credentials: bool = True) -> Dict[str, str]:
    """CORS response headers. Always sets Vary: Origin; allow headers only for allowlisted origins."""
    headers = {"Vary": "Origin"}
    origin = resolve_cors_origin(event)
    if origin:
        headers["Access-Control-Allow-Origin"] = origin
        if allow_credentials:
            headers["Access-Control-Allow-Credentials"] = "true"
    return headers


def error_response(status: int, event: Dict[str, Any], message: str, request_id: str) -> Dict[str, Any]:
    """Generic JSON error: never leak exception text to clients."""
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json", **cors_headers(event), **SECURITY_HEADERS},
        "body": json.dumps({"detail": message, "request_id": request_id}),
        "isBase64Encoded": False,
    }


_CACHED_BRIDGE_SECRET: Optional[str] = None
_CACHED_ORIGIN_VERIFY_SECRET: Optional[str] = None


def _fetch_secret_from_sm(secret_arn: str) -> str:
    """Fetch a secret string (or JSON `secret` key) from AWS Secrets Manager with short timeouts."""
    import boto3
    from botocore.config import Config

    region = os.environ.get("AWS_REGION_NAME") or os.environ.get("AWS_REGION") or "ap-south-2"
    client = boto3.client(
        "secretsmanager",
        region_name=region,
        config=Config(connect_timeout=3, read_timeout=5, retries={"max_attempts": 2}),
    )
    val = (client.get_secret_value(SecretId=secret_arn).get("SecretString") or "").strip()
    if val.startswith("{"):
        try:
            parsed = json.loads(val)
            if isinstance(parsed, dict):
                for key in ("secret", "value", "secret_key", "key"):
                    candidate = parsed.get(key)
                    if isinstance(candidate, str) and candidate.strip():
                        return candidate.strip()
        except ValueError:
            pass
    return val


def _resolve_origin_verify_secret() -> str:
    """Resolve shared Frontend->Backend origin verification secret from env or Secrets Manager ARN (H-3)."""
    global _CACHED_ORIGIN_VERIFY_SECRET
    direct = (os.environ.get("ORIGIN_VERIFY_SECRET") or "").strip()
    if direct:
        return direct
    if _CACHED_ORIGIN_VERIFY_SECRET:
        return _CACHED_ORIGIN_VERIFY_SECRET
    secret_arn = (os.environ.get("ORIGIN_VERIFY_SECRET_ARN") or "").strip()
    if not secret_arn:
        return ""
    try:
        val = _fetch_secret_from_sm(secret_arn)
        if val:
            _CACHED_ORIGIN_VERIFY_SECRET = val
        return val
    except Exception as exc:
        logger.error("Failed to fetch origin verify secret from Secrets Manager: %s", exc)
        return ""


def _resolve_bridge_secret() -> str:
    """Resolve Google OAuth bridge HMAC secret from env (local/tests) or AWS Secrets Manager ARN (INF-01)."""
    global _CACHED_BRIDGE_SECRET
    direct = (os.environ.get("GOOGLE_BRIDGE_SECRET") or "").strip()
    if direct:
        return direct
    if _CACHED_BRIDGE_SECRET:
        return _CACHED_BRIDGE_SECRET
    secret_arn = (os.environ.get("GOOGLE_BRIDGE_SECRET_ARN") or "").strip()
    if not secret_arn:
        return ""
    try:
        val = _fetch_secret_from_sm(secret_arn)
        if val:
            _CACHED_BRIDGE_SECRET = val
        return val
    except Exception as exc:
        logger.error("Failed to fetch Google bridge secret from Secrets Manager: %s", exc)
        return ""


def _static_cache_control(clean_path: str) -> str:
    """Apply immutable caching only to hashed /assets/* bundles; cache static images/scripts; revalidate unhashed root assets."""
    if clean_path.startswith("assets/"):
        return "public, max-age=31536000, immutable"
    if clean_path.startswith(("images/", "captions/")) or clean_path.endswith(
        (".js", ".css", ".svg", ".png", ".jpg", ".jpeg", ".webp", ".ico", ".woff", ".woff2")
    ):
        return "public, max-age=86400, stale-while-revalidate=3600"
    return "public, max-age=3600, must-revalidate"


def _compute_etag(raw_bytes: bytes) -> str:
    digest = hashlib.sha256(raw_bytes).hexdigest()[:16]
    return f'"{digest}"'


def _accepts_gzip(event: Dict[str, Any]) -> bool:
    """Return True when the client Accept-Encoding header allows gzip (q > 0)."""
    accept = _get_header(event, "accept-encoding").lower()
    if not accept or "gzip" not in accept:
        return False
    for part in accept.split(","):
        token = part.strip()
        if not token.startswith("gzip"):
            continue
        if ";q=" in token:
            q_part = token.split(";q=", 1)[1].split(";", 1)[0].strip()
            try:
                if float(q_part) <= 0.0:
                    return False
            except ValueError:
                return False
        return True
    return False


def _load_cached_asset(file_path: str, compressible: bool) -> Tuple[bytes, Optional[bytes], str]:
    """Read, ETag-hash, and pre-gzip static assets in-memory per Lambda container."""
    stat_res = os.stat(file_path)
    mtime_ns = stat_res.st_mtime_ns
    size = stat_res.st_size
    cached = _STATIC_ASSET_CACHE.get(file_path)
    if cached and cached[0] == mtime_ns and cached[1] == size:
        return cached[2], cached[3], cached[4]

    with open(file_path, "rb") as f:
        raw_bytes = f.read()

    etag = _compute_etag(raw_bytes)
    gzipped_bytes: Optional[bytes] = None
    if compressible and len(raw_bytes) >= _GZIP_MIN_BYTES:
        compressed = gzip.compress(raw_bytes, compresslevel=6)
        if len(compressed) < len(raw_bytes):
            gzipped_bytes = compressed

    _STATIC_ASSET_CACHE[file_path] = (mtime_ns, size, raw_bytes, gzipped_bytes, etag)
    return raw_bytes, gzipped_bytes, etag


def _matches_if_none_match(event: Dict[str, Any], etag: str) -> bool:
    header_val = _get_header(event, "if-none-match").strip()
    if not header_val:
        return False
    if header_val == "*":
        return True
    tags = [part.strip() for part in header_val.split(",")]
    return etag in tags or f"W/{etag}" in tags


def get_content_type(file_path: str) -> str:
    ext = os.path.splitext(file_path)[1].lower()
    if ext in MIME_OVERRIDES:
        return MIME_OVERRIDES[ext]
    mime, _ = mimetypes.guess_type(file_path)
    return mime or "application/octet-stream"


def _normalize_request_path(raw_path: str) -> str:
    """Normalize URL path without escaping DIST_DIR while preserving RFC 8615 top-level .well-known/."""
    path_only = (raw_path or "/").split("?", 1)[0].replace("\\", "/")
    resolved: list[str] = []
    for seg in path_only.split("/"):
        if not seg or seg == ".":
            continue
        if seg == "..":
            if resolved:
                resolved.pop()
            continue
        # Block hidden dotfiles (e.g. .env, .git) everywhere except top-level .well-known
        if seg.startswith(".") and not (len(resolved) == 0 and seg == ".well-known"):
            return ""
        resolved.append(seg)
    return "/".join(resolved)


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    """Lambda Function URL / API Gateway Payload v2 entrypoint or Step Functions action."""
    # Step Functions or EventBridge warmup / validation actions
    action = event.get("action")
    if action == "warmup":
        return {
            "status": "WARMED",
            "message": "Frontend Lambda execution environment is warm and ready",
            "cloudFrontDistributionId": event.get("cloudFrontDistributionId"),
        }
    if action == "validate_bundle":
        index_path = os.path.join(DIST_DIR, "index.html")
        assets_dir = os.path.join(DIST_DIR, "assets")
        has_index = os.path.isfile(index_path)
        has_assets = os.path.isdir(assets_dir) and len(os.listdir(assets_dir)) > 0
        return {
            "status": "VALID" if (has_index and has_assets) else "INVALID",
            "hasIndex": has_index,
            "hasAssets": has_assets,
            "cloudFrontDistributionId": event.get("cloudFrontDistributionId"),
        }

    try:
        return _handle_http_event(event)
    except Exception:
        request_id = uuid.uuid4().hex[:12]
        logger.exception("Unhandled HTTP handler failure [request_id=%s]", request_id)
        return error_response(500, event, "Internal server error.", request_id)


def _handle_http_event(event: Dict[str, Any]) -> Dict[str, Any]:
    """Serve static assets, OAuth bridge, or proxied /api/* responses with full security headers."""

    raw_path = event.get("rawPath") or event.get("requestContext", {}).get("http", {}).get("path", "/")
    clean_path = _normalize_request_path(raw_path)

    # Google OAuth Verification Bridge (runs in Frontend Lambda outside VPC with direct internet)
    if clean_path == "oauth/google-verify":
        import hmac
        import hashlib
        import time
        import urllib.request
        import urllib.parse
        import urllib.error

        method = event.get("requestContext", {}).get("http", {}).get("method", "POST")
        if method == "OPTIONS":
            return {
                "statusCode": 204,
                "headers": {
                    **cors_headers(event, allow_credentials=False),
                    **API_SECURITY_HEADERS,
                    "Access-Control-Allow-Methods": "POST, OPTIONS",
                    "Access-Control-Allow-Headers": "Content-Type, Authorization",
                },
                "body": "",
                "isBase64Encoded": False,
            }

        # Reject unallowlisted cross-origin calls and include allowlisted CORS headers on POST (S8)
        raw_origin = _get_header(event, "origin").strip()
        if raw_origin and not resolve_cors_origin(event):
            return {
                "statusCode": 403,
                "headers": {"Content-Type": "application/json", "Vary": "Origin", **SECURITY_HEADERS},
                "body": json.dumps({"detail": "Origin not allowed."}),
                "isBase64Encoded": False,
            }
        bridge_headers = {
            "Content-Type": "application/json",
            **cors_headers(event, allow_credentials=False),
            **SECURITY_HEADERS,
        }

        try:
            raw_body = event.get("body") or "{}"
            if event.get("isBase64Encoded"):
                raw_body = base64.b64decode(raw_body).decode("utf-8")
            payload = json.loads(raw_body)
            token_str = (payload.get("credential") or "").strip()
        except Exception:
            token_str = ""

        if not token_str:
            return {
                "statusCode": 400,
                "headers": bridge_headers,
                "body": json.dumps({"detail": "Google credential token is missing."}),
                "isBase64Encoded": False,
            }

        google_data = None
        param_key = "id_token" if token_str.count(".") == 2 else "access_token"
        tokeninfo_url = f"https://oauth2.googleapis.com/tokeninfo?{urllib.parse.urlencode({param_key: token_str})}"
        req = urllib.request.Request(
            tokeninfo_url,
            headers={
                "User-Agent": "NockBill-AuthBridge/1.0 (AWS Lambda)",
                "Accept": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=8) as resp:
                if resp.status == 200:
                    google_data = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as http_err:
            try:
                err_body = json.loads(http_err.read().decode("utf-8"))
                err_desc = err_body.get("error_description") or err_body.get("error")
            except Exception:
                err_desc = None
            return {
                "statusCode": 401,
                "headers": {"Content-Type": "application/json", **SECURITY_HEADERS},
                "body": json.dumps({"detail": f"Google verification failed: {err_desc or 'invalid or expired token.'}"}),
                "isBase64Encoded": False,
            }
        except Exception as exc:
            logger.error("Tokeninfo lookup exception: %s", exc)
            return {
                "statusCode": 503,
                "headers": {"Content-Type": "application/json", **SECURITY_HEADERS},
                "body": json.dumps({
                    "detail": "Google sign-in is temporarily unavailable (network error). Please try again or sign in with your password."
                }),
                "isBase64Encoded": False,
            }

        if google_data and param_key == "access_token":
            try:
                u_req = urllib.request.Request(
                    "https://www.googleapis.com/oauth2/v3/userinfo",
                    headers={
                        "Authorization": f"Bearer {token_str}",
                        "User-Agent": "NockBill-AuthBridge/1.0 (AWS Lambda)",
                        "Accept": "application/json",
                    },
                )
                with urllib.request.urlopen(u_req, timeout=5) as u_resp:
                    if u_resp.status == 200:
                        google_data.update(json.loads(u_resp.read().decode("utf-8")))
            except Exception as exc:
                logger.warning("Userinfo fetch warning: %s", exc)

        if not google_data:
            return {
                "statusCode": 401,
                "headers": {"Content-Type": "application/json", **SECURITY_HEADERS},
                "body": json.dumps({"detail": "Google verification failed: invalid or expired token."}),
                "isBase64Encoded": False,
            }

        expected_cid = os.environ.get(
            "GOOGLE_CLIENT_ID",
            "995123724994-6ejbal37p88sp32fmedph6k296uf8n7k.apps.googleusercontent.com",
        ).strip()
        token_aud = google_data.get("aud") or google_data.get("azp") or ""
        if expected_cid and token_aud != expected_cid:
            return {
                "statusCode": 401,
                "headers": {"Content-Type": "application/json", **SECURITY_HEADERS},
                "body": json.dumps({"detail": "Google token was not issued for this application."}),
                "isBase64Encoded": False,
            }

        bridge_secret_str = _resolve_bridge_secret()
        if not bridge_secret_str or len(bridge_secret_str) < 32:
            return {
                "statusCode": 500,
                "headers": {"Content-Type": "application/json", **SECURITY_HEADERS},
                "body": json.dumps({"detail": "Google OAuth bridge secret is not configured on this server."}),
                "isBase64Encoded": False,
            }

        raw_verified = google_data.get("email_verified")
        if raw_verified is None:
            raw_verified = google_data.get("verified_email")
        email_verified = (
            raw_verified is True
            or (isinstance(raw_verified, str) and raw_verified.strip().lower() in ("true", "1", "yes"))
        )

        bridge_secret = bridge_secret_str.encode("utf-8")
        claims = {
            "email": google_data.get("email"),
            "email_verified": email_verified,
            "sub": google_data.get("sub"),
            "name": google_data.get("name") or google_data.get("given_name"),
            "aud": token_aud,
            "exp": int(time.time()) + 120,
        }
        claims_b64 = base64.urlsafe_b64encode(
            json.dumps(claims, separators=(",", ":"), sort_keys=True).encode("utf-8")
        ).decode("ascii").rstrip("=")
        sig = hmac.new(bridge_secret, claims_b64.encode("ascii"), hashlib.sha256).hexdigest()
        return {
            "statusCode": 200,
            "headers": bridge_headers,
            "body": json.dumps({"verified_credential": f"nockbill_gauth.{claims_b64}.{sig}"}),
            "isBase64Encoded": False,
        }

    # API Reverse Proxy (enables direct Frontend Function URL testing before CloudFront)
    backend_url = os.environ.get("BACKEND_API_URL")
    if backend_url and (clean_path.startswith("api/") or clean_path == "api"):
        import urllib.request
        import urllib.error
        target_url = f"{backend_url.rstrip('/')}/{clean_path}"
        raw_qs = event.get("rawQueryString", "")
        if raw_qs:
            target_url += f"?{raw_qs}"

        method = event.get("requestContext", {}).get("http", {}).get("method", "GET")
        body_data = event.get("body")
        if body_data and event.get("isBase64Encoded"):
            body_data = base64.b64decode(body_data)
        elif body_data and isinstance(body_data, str):
            body_data = body_data.encode("utf-8")
        else:
            body_data = None

        # Fast preflight response
        if method == "OPTIONS":
            return {
                "statusCode": 204,
                "headers": {
                    **cors_headers(event),
                    **API_SECURITY_HEADERS,
                    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, PATCH, OPTIONS",
                    "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, X-Requested-With, Idempotency-Key",
                },
                "body": "",
                "isBase64Encoded": False,
            }

        HOP_BY_HOP = {
            "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
            "te", "trailers", "transfer-encoding", "upgrade", "content-length",
            "content-encoding", "host", "apigw-requestid"
        }

        def clean_headers(header_items):
            out = {}
            for k, v in header_items:
                kl = k.lower()
                # Lambda Function URLs reserve x-amzn-* and reject responses returning them.
                # Set-Cookie headers are returned via Lambda payload format 2.0 top-level 'cookies' key.
                if kl in HOP_BY_HOP or kl.startswith("x-amzn-") or kl.startswith("x-amz-") or kl == "set-cookie":
                    continue
                # Drop any upstream CORS headers; the allowlist below is authoritative.
                if kl.startswith("access-control-") or kl == "vary":
                    continue
                out[k] = v
            present_lower = {k.lower() for k in out.keys()}
            for sec_k, sec_v in API_SECURITY_HEADERS.items():
                if sec_k.lower() not in present_lower:
                    out[sec_k] = sec_v
            out.update(cors_headers(event))
            return out

        def get_response_cookies(header_obj):
            if hasattr(header_obj, "get_all"):
                return header_obj.get_all("Set-Cookie") or []
            return []

        def _maybe_decompress_gzip(body_bytes: bytes, header_obj) -> bytes:
            enc = ""
            if hasattr(header_obj, "get"):
                enc = header_obj.get("Content-Encoding") or header_obj.get("content-encoding") or ""
            if "gzip" in enc.lower() and body_bytes:
                try:
                    return gzip.decompress(body_bytes)
                except Exception:
                    return body_bytes
            return body_bytes

        req_headers = {
            k: v for k, v in (event.get("headers") or {}).items()
            if k.lower() not in (
                "host",
                "content-length",
                "x-forwarded-for",
                "x-forwarded-proto",
                "accept-encoding",
                "x-origin-verify",
                "x-nockbill-client-ip",
            )
        }
        # Avoid compressed upstream bodies when HOP_BY_HOP strips Content-Encoding
        req_headers["Accept-Encoding"] = "identity"

        # Forward incoming cookies from Lambda payload format 2.0 event['cookies'] if missing from headers
        has_cookie = any(k.lower() == "cookie" for k in req_headers.keys())
        if not has_cookie and event.get("cookies"):
            req_headers["Cookie"] = "; ".join(event.get("cookies", []))
        origin_secret = _resolve_origin_verify_secret()
        if origin_secret:
            req_headers["X-Origin-Verify"] = origin_secret
        # Forward API Gateway's authoritative non-spoofable viewer IP to BackendFunction (M-1)
        source_ip = (event.get("requestContext") or {}).get("http", {}).get("sourceIp") or ""
        if source_ip:
            req_headers["X-NockBill-Client-IP"] = str(source_ip).strip()[:64]

        try:
            req = urllib.request.Request(target_url, data=body_data, headers=req_headers, method=method)
            # Keep upstream timeout (25s) strictly below FrontendFunction's 29s Lambda timeout (INF-02)
            with urllib.request.urlopen(req, timeout=25) as resp:
                resp_bytes = _maybe_decompress_gzip(resp.read(), resp.headers)
                resp_headers = clean_headers(resp.getheaders())
                cookie_list = get_response_cookies(resp.headers)
                out_resp = {
                    "statusCode": resp.status,
                    "headers": resp_headers,
                    "body": base64.b64encode(resp_bytes).decode("ascii"),
                    "isBase64Encoded": True,
                }
                if cookie_list:
                    out_resp["cookies"] = cookie_list
                return out_resp
        except urllib.error.HTTPError as err:
            err_bytes = _maybe_decompress_gzip(err.read(), err.headers)
            err_headers = clean_headers(err.headers.items())
            cookie_list = get_response_cookies(err.headers)
            out_resp = {
                "statusCode": err.code,
                "headers": err_headers,
                "body": base64.b64encode(err_bytes).decode("ascii"),
                "isBase64Encoded": True,
            }
            if cookie_list:
                out_resp["cookies"] = cookie_list
            return out_resp
        except Exception:
            request_id = uuid.uuid4().hex[:12]
            logger.exception("Backend proxy failed [request_id=%s]", request_id)
            return error_response(502, event, "Upstream service unavailable.", request_id)

    # Check if target is a concrete static asset strictly inside DIST_DIR (S8 realpath containment)
    dist_real = os.path.realpath(DIST_DIR)
    target_file = os.path.realpath(os.path.join(dist_real, clean_path))
    is_contained = target_file == dist_real or target_file.startswith(dist_real + os.sep)
    is_static_file = is_contained and os.path.isfile(target_file) and not os.path.isdir(target_file)

    if is_static_file and clean_path:
        content_type = get_content_type(target_file)
        ext = os.path.splitext(target_file)[1].lower()
        is_binary = ext in BINARY_EXTENSIONS
        compressible = (not is_binary) and (ext in _COMPRESSIBLE_EXTENSIONS)
        cache_control = _static_cache_control(clean_path)

        try:
            content, gzipped_content, etag = _load_cached_asset(target_file, compressible=compressible)
            headers = {
                "Content-Type": content_type,
                "Cache-Control": cache_control,
                "ETag": etag,
                **SECURITY_HEADERS,
            }
            if compressible:
                headers["Vary"] = "Accept-Encoding"

            if _matches_if_none_match(event, etag):
                return {
                    "statusCode": 304,
                    "headers": headers,
                    "body": "",
                    "isBase64Encoded": False,
                }

            if compressible and _accepts_gzip(event) and gzipped_content is not None:
                headers["Content-Encoding"] = "gzip"
                return {
                    "statusCode": 200,
                    "headers": headers,
                    "body": base64.b64encode(gzipped_content).decode("ascii"),
                    "isBase64Encoded": True,
                }

            if is_binary:
                return {
                    "statusCode": 200,
                    "headers": headers,
                    "body": base64.b64encode(content).decode("ascii"),
                    "isBase64Encoded": True,
                }
            return {
                "statusCode": 200,
                "headers": headers,
                "body": content.decode("utf-8", errors="replace"),
                "isBase64Encoded": False,
            }
        except Exception:
            request_id = uuid.uuid4().hex[:12]
            logger.exception("Error reading asset [request_id=%s]", request_id)
            return error_response(500, event, "Internal server error.", request_id)

    # SPA Client-side Route fallback: Serve index.html
    index_path = os.path.join(DIST_DIR, "index.html")
    if not os.path.isfile(index_path):
        return {
            "statusCode": 404,
            "headers": {"Content-Type": "text/plain"},
            "body": "Frontend build files not found. Run 'npm run build' before packaging.",
        }

    try:
        html_bytes, gzipped_html, etag = _load_cached_asset(index_path, compressible=True)
        # Note: Avoid 'no-store' on HTML documents so browsers can restore pages from
        # back/forward cache (bfcache) while still revalidating fresh deployments on navigation.
        headers = {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-cache, max-age=0, must-revalidate",
            "ETag": etag,
            "Vary": "Accept-Encoding",
            **SECURITY_HEADERS,
        }
        if _matches_if_none_match(event, etag):
            return {
                "statusCode": 304,
                "headers": headers,
                "body": "",
                "isBase64Encoded": False,
            }

        if _accepts_gzip(event) and gzipped_html is not None:
            headers["Content-Encoding"] = "gzip"
            return {
                "statusCode": 200,
                "headers": headers,
                "body": base64.b64encode(gzipped_html).decode("ascii"),
                "isBase64Encoded": True,
            }

        return {
            "statusCode": 200,
            "headers": headers,
            "body": html_bytes.decode("utf-8", errors="replace"),
            "isBase64Encoded": False,
        }
    except Exception:
        request_id = uuid.uuid4().hex[:12]
        logger.exception("Error serving index.html [request_id=%s]", request_id)
        return error_response(500, event, "Internal server error.", request_id)
