"""
Server-side cryptographic CAPTCHA generator and single-use verifier.
Renders a distorted raster PNG image (base64 data URI) so no plaintext
characters ever exist in the DOM or network payload, and signs challenges
with HMAC-SHA256 + database-backed single-use nonce tracking so solved
challenges cannot be replayed across stateless AWS Lambda workers.
"""
import base64
from datetime import datetime, timezone
import hashlib
import hmac
import io
import random
import secrets
import time
from typing import Dict, Optional, Tuple

from PIL import Image, ImageDraw, ImageFont
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config.settings import settings
from app.models.models import UsedCaptchaNonce

# Unambiguous character set (excludes 0/O, 1/I/L, 5/S)
CAPTCHA_CHARS = "2346789ABCDEFGHJKMNPQRTUVWXYZ"
CAPTCHA_LENGTH = 6
CAPTCHA_TTL_SECONDS = 300  # 5 minutes

# Fallback in-process nonce set used only when verify_captcha_challenge is called without a DB session
_FALLBACK_USED_NONCES: Dict[str, int] = {}


def _cleanup_fallback_nonces(now: int) -> None:
    if len(_FALLBACK_USED_NONCES) > 2000:
        expired = [k for k, exp in _FALLBACK_USED_NONCES.items() if exp < now]
        for k in expired:
            _FALLBACK_USED_NONCES.pop(k, None)


def _compute_signature(nonce: str, expires_at: int, code: str) -> str:
    raw_secret = (settings.secret_key or "").strip()
    if not raw_secret:
        raise RuntimeError("SECRET_KEY must be configured before signing CAPTCHA tokens.")
    secret = raw_secret.encode("utf-8")
    msg = f"{nonce}:{expires_at}:{code.strip().upper()}".encode("utf-8")
    return hmac.new(secret, msg, hashlib.sha256).hexdigest()


def _load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    """Load a bold TrueType font if available, or fall back to scaled default font."""
    font_candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf",
        "/System/Library/Fonts/Supplemental/Courier New Bold.ttf",
        "/System/Library/Fonts/Monaco.ttf",
    ]
    for path in font_candidates:
        try:
            return ImageFont.truetype(path, size)
        except Exception:
            continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def _render_captcha_png(code: str) -> str:
    """
    Render the CAPTCHA code into a crisp, human-readable raster PNG image
    with subtle anti-OCR styling and return it as a base64 data URI.
    """
    width, height = 240, 72
    bg_color = (246, 251, 248)
    img = Image.new("RGB", (width, height), bg_color)
    draw = ImageDraw.Draw(img)

    rng = random.SystemRandom()

    for x in range(0, width, 24):
        draw.line([(x, 0), (x, height)], fill=(234, 243, 238), width=1)
    for y in range(0, height, 24):
        draw.line([(0, y), (width, y)], fill=(234, 243, 238), width=1)

    for _ in range(28):
        nx = rng.randint(0, width - 1)
        ny = rng.randint(0, height - 1)
        dot_color = (
            rng.randint(180, 215),
            rng.randint(200, 225),
            rng.randint(190, 220),
        )
        draw.point((nx, ny), fill=dot_color)

    for _ in range(2):
        pts = [
            (rng.randint(0, 24), rng.randint(12, height - 12)),
            (rng.randint(70, 120), rng.randint(12, height - 12)),
            (rng.randint(135, 185), rng.randint(12, height - 12)),
            (rng.randint(210, width), rng.randint(12, height - 12)),
        ]
        draw.line(pts, fill=(190, 216, 204), width=1, joint="curve")

    palette = [
        (6, 78, 59),
        (15, 23, 42),
        (30, 64, 175),
        (17, 94, 89),
    ]

    font = _load_font(38)
    slot_width = (width - 24) // len(code)

    for idx, ch in enumerate(code):
        char_layer = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
        char_draw = ImageDraw.Draw(char_layer)
        color = rng.choice(palette)

        char_draw.text((12, 8), ch, font=font, fill=(*color, 255))

        angle = rng.randint(-8, 8)
        rotated = char_layer.rotate(angle, resample=Image.Resampling.BICUBIC, expand=False)

        x_pos = 12 + idx * slot_width + rng.randint(-1, 1)
        y_pos = rng.randint(6, 10)
        img.paste(rotated, (x_pos, y_pos), rotated)

    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def _consume_nonce(nonce: str, expires_at: int, now: int, db: Optional[Session]) -> bool:
    """
    Atomically claim a CAPTCHA nonce as consumed.
    Returns True if newly claimed, False if already consumed (replay attempt).
    """
    if db is not None:
        now_dt = datetime.fromtimestamp(now, tz=timezone.utc)
        exp_dt = datetime.fromtimestamp(expires_at + 60, tz=timezone.utc)
        try:
            db.query(UsedCaptchaNonce).filter(
                UsedCaptchaNonce.expires_at < now_dt
            ).delete(synchronize_session=False)
            db.add(UsedCaptchaNonce(nonce=nonce, expires_at=exp_dt))
            db.commit()
            return True
        except IntegrityError:
            db.rollback()
            return False

    _cleanup_fallback_nonces(now)
    if nonce in _FALLBACK_USED_NONCES:
        return False
    _FALLBACK_USED_NONCES[nonce] = expires_at + 60
    return True


def generate_captcha_challenge() -> Tuple[str, str]:
    """
    Generate a new single-use CAPTCHA challenge.
    Returns (captcha_token, captcha_image_data_uri).
    """
    now = int(time.time())
    rng = random.SystemRandom()
    code = "".join(rng.choice(CAPTCHA_CHARS) for _ in range(CAPTCHA_LENGTH))
    nonce = secrets.token_hex(16)
    expires_at = now + CAPTCHA_TTL_SECONDS

    sig = _compute_signature(nonce, expires_at, code)
    token = f"{nonce}.{expires_at}.{sig}"
    image_data_uri = _render_captcha_png(code)

    return token, image_data_uri


def verify_captcha_challenge(
    captcha_token: str,
    user_code: str,
    db: Optional[Session] = None,
) -> Tuple[bool, str]:
    """
    Strictly validate and immediately consume a CAPTCHA challenge token.
    Every verification attempt burns the nonce in the shared database so it can
    NEVER be replayed across Lambda workers.
    """
    if not captcha_token or not user_code:
        return False, "Security CAPTCHA code is required."

    cleaned_code = "".join(ch for ch in user_code.strip().upper() if ch.isalnum())
    if len(cleaned_code) != CAPTCHA_LENGTH:
        return False, f"CAPTCHA code must be {CAPTCHA_LENGTH} characters."

    parts = captcha_token.strip().split(".")
    if len(parts) != 3:
        return False, "Invalid CAPTCHA security token. Please refresh CAPTCHA."

    nonce, exp_str, provided_sig = parts
    if not nonce or len(nonce) > 64 or not nonce.isalnum():
        return False, "Malformed CAPTCHA token. Please refresh CAPTCHA."
    try:
        expires_at = int(exp_str)
    except ValueError:
        return False, "Malformed CAPTCHA token. Please refresh CAPTCHA."

    now = int(time.time())

    # 1. Check expiration before inserting a nonce row
    if now > expires_at:
        return False, "CAPTCHA has expired. Please enter the newly generated code."

    # 2. Atomically burn the nonce across all workers (even if the typed code is wrong)
    if not _consume_nonce(nonce, expires_at, now, db):
        return False, "This CAPTCHA has already been used. Please enter the new CAPTCHA code."

    # 3. Verify cryptographic HMAC-SHA256 signature in constant time
    expected_sig = _compute_signature(nonce, expires_at, cleaned_code)
    if not hmac.compare_digest(expected_sig, provided_sig):
        return False, "Incorrect CAPTCHA code. Please try again with the new code."

    return True, "CAPTCHA verified."
