"""
WhatsApp Invoice PDF Auto-Dispatch & Non-WhatsApp Number Tracking Service.

Sends generated A4/Thermal invoice PDFs automatically via Meta WhatsApp Cloud API
when configured for the shop, or provides structured READY_CLIENT_SHARE metadata for
counter click-to-chat dispatch. Automatically flags recipient phone numbers into
`whatsapp_phone_statuses` ONLY on explicit recipient non-WhatsApp / undeliverable errors
or manual staff reporting so the cashier can update the customer's number next visit.
"""
from datetime import datetime, timezone
from decimal import Decimal
import logging
from typing import Any, Dict, Optional
from urllib.parse import quote

import httpx
from sqlalchemy.orm import Session

from app.config.settings import settings
from app.models.models import Sale, ShopSettings, WhatsAppPhoneStatus
from app.reports.invoice_pdf import generate_invoice_pdf
from app.utils.helpers import build_pdf_filename, sanitize_text
from app.utils.platform_whatsapp import (
    is_shop_permitted_platform_whatsapp,
    read_platform_whatsapp_config,
)

logger = logging.getLogger(__name__)

_STATUS_UNSUPPORTED = "UNSUPPORTED"
_STATUS_ACTIVE = "ACTIVE"
_STATUS_REPLACED = "REPLACED"
_KEY_WA_UNSUPPORTED = "whatsapp_unsupported"
_KEY_FILENAME = "filename"
_MIME_PDF = "application/pdf"
_DEFAULT_WA_VERSION = "v21.0"
_META_GRAPH_BASE = "https://graph.facebook.com"
_META_NON_WA_CODES = {"131026", "131021", "131051", "131030"}
_NON_WA_TEXT_HINTS = (
    "not a valid whatsapp",
    "not on whatsapp",
    "undeliverable",
    "not registered on whatsapp",
    "message undeliverable",
)


def normalize_indian_phone(raw: Optional[str]) -> str:
    """Normalize a phone input to a 10-digit Indian mobile string, or '' if fewer than 10 digits."""
    digits = "".join(ch for ch in str(raw or "") if ch.isdigit())
    if len(digits) < 10:
        return ""
    return digits[-10:]


def get_phone_whatsapp_status(
    db: Session,
    shop_id: int,
    phone: Optional[str],
) -> Optional[WhatsAppPhoneStatus]:
    """Fetch tenant-scoped WhatsApp phone status record if present."""
    clean_phone = normalize_indian_phone(phone)
    if not clean_phone:
        return None
    return (
        db.query(WhatsAppPhoneStatus)
        .filter(
            WhatsAppPhoneStatus.shop_id == shop_id,
            WhatsAppPhoneStatus.phone == clean_phone,
        )
        .first()
    )


def mark_phone_whatsapp_unsupported(
    db: Session,
    shop_id: int,
    phone: str,
    customer_name: Optional[str] = None,
    reason: Optional[str] = None,
    error_code: Optional[str] = None,
    updated_by: Optional[int] = None,
) -> WhatsAppPhoneStatus:
    """Upsert a customer mobile number into the shop's WhatsApp non-supported list."""
    clean_phone = normalize_indian_phone(phone)
    if not clean_phone:
        raise ValueError("Valid 10-digit mobile number is required.")

    now = datetime.now(timezone.utc)
    clean_reason = sanitize_text(reason, 280) or "Number is not registered or undeliverable on WhatsApp"
    clean_name = sanitize_text(customer_name, 180) if customer_name else None
    clean_code = sanitize_text(error_code, 40) if error_code else None

    row = get_phone_whatsapp_status(db, shop_id, clean_phone)
    if row is None:
        row = WhatsAppPhoneStatus(
            shop_id=shop_id,
            phone=clean_phone,
            customer_name=clean_name,
            status=_STATUS_UNSUPPORTED,
            failure_reason=clean_reason,
            error_code=clean_code,
            failed_count=1,
            last_failed_at=now,
            replaced_by_phone=None,
            resolved_at=None,
            updated_by=updated_by,
        )
        db.add(row)
    else:
        row.status = _STATUS_UNSUPPORTED
        if clean_name:
            row.customer_name = clean_name
        row.failure_reason = clean_reason
        if clean_code:
            row.error_code = clean_code
        row.failed_count = int(row.failed_count or 0) + 1
        row.last_failed_at = now
        row.replaced_by_phone = None
        row.resolved_at = None
        row.updated_by = updated_by
    db.flush()
    return row


def clear_phone_whatsapp_unsupported(
    db: Session,
    shop_id: int,
    phone: str,
    updated_by: Optional[int] = None,
) -> Optional[WhatsAppPhoneStatus]:
    """Clear a non-WhatsApp flag so future bills attempt WhatsApp delivery again."""
    row = get_phone_whatsapp_status(db, shop_id, phone)
    if row is None:
        return None
    row.status = _STATUS_ACTIVE
    row.resolved_at = datetime.now(timezone.utc)
    row.updated_by = updated_by
    db.flush()
    return row


def is_meta_non_whatsapp_error(error_code: Any, error_message: str) -> bool:
    """Return True strictly for recipient non-WhatsApp / undeliverable errors, never auth or 5xx errors."""
    code_str = str(error_code or "").strip()
    if code_str in _META_NON_WA_CODES:
        return True
    msg_lower = (error_message or "").lower()
    return any(hint in msg_lower for hint in _NON_WA_TEXT_HINTS)


def _extract_meta_error(resp: httpx.Response) -> tuple[str, str]:
    """Parse Meta Graph API error JSON cleanly into (code, message)."""
    try:
        data = resp.json()
        err = data.get("error") if isinstance(data, dict) else None
        if isinstance(err, dict):
            code = str(err.get("code") or resp.status_code)
            err_data = err.get("error_data") if isinstance(err.get("error_data"), dict) else {}
            details = err_data.get("details") or err.get("message") or resp.text
            return code, str(details)[:280]
    except Exception:
        pass
    return str(resp.status_code), (resp.text or f"HTTP {resp.status_code}")[:280]


def _format_payment_summary_for_whatsapp(sale: Sale) -> str:
    """Build a concise payment/split breakdown string for WhatsApp, SMS, and document captions."""
    pm_raw = sale.payment_method.value if hasattr(sale.payment_method, "value") else str(sale.payment_method or "CASH")
    pm_upper = pm_raw.upper()
    cash_v = Decimal(str(getattr(sale, "cash_paid", 0) or 0)).quantize(Decimal("0.01"))
    upi_v = Decimal(str(getattr(sale, "upi_paid", 0) or 0)).quantize(Decimal("0.01"))
    credit_v = Decimal(str(getattr(sale, "credit_amount", 0) or 0)).quantize(Decimal("0.01"))
    parts = []
    if cash_v > Decimal("0"):
        parts.append(f"Cash Rs.{cash_v:,.2f}")
    if upi_v > Decimal("0"):
        parts.append(f"UPI Rs.{upi_v:,.2f}")
    if credit_v > Decimal("0"):
        parts.append(f"Khata Rs.{credit_v:,.2f}")
    if (pm_upper == "SPLIT" or len(parts) >= 2) and parts:
        return " + ".join(parts)
    if parts:
        return f"{pm_upper} ({parts[0]})"
    return pm_upper


def _ensure_invoice_pdf_and_presigned_url(
    sale: Sale,
    shop: ShopSettings,
    filename: str,
) -> tuple[bytes, Optional[str]]:
    """Generate invoice PDF bytes and, if S3 is active, upload + return a 7-day presigned download URL."""
    pdf_bytes = generate_invoice_pdf(sale, shop)
    pdf_url: Optional[str] = None
    if settings.s3_enabled:
        try:
            from app.services.s3_service import (
                ReportCategory,
                build_date_wise_key,
                check_report_exists_in_s3,
                generate_presigned_download_url,
                upload_report_to_s3,
            )

            file_date = getattr(sale, "sale_date", None) or datetime.now(timezone.utc)
            key = build_date_wise_key(filename, file_date, shop_id=sale.shop_id, record_id=sale.id)
            if not check_report_exists_in_s3(key, ReportCategory.SALES_INVOICE):
                upload_report_to_s3(
                    file_bytes=pdf_bytes,
                    filename=filename,
                    category=ReportCategory.SALES_INVOICE,
                    content_type=_MIME_PDF,
                    file_date=file_date,
                    metadata={
                        "sale_id": str(sale.id),
                        "invoice_number": str(sale.invoice_number or sale.id),
                        "shop_id": str(sale.shop_id),
                    },
                    shop_id=sale.shop_id,
                    record_id=sale.id,
                    key_override=key,
                )
            pdf_url = generate_presigned_download_url(
                key=key,
                category=ReportCategory.SALES_INVOICE,
                filename_override=filename,
                expires_in=604800,
            )
        except Exception as exc:
            logger.warning("Invoice S3 presigned URL generation skipped for sale %s: %s", getattr(sale, "id", None), exc)
    return pdf_bytes, pdf_url


def _build_sms_fallback_url(
    clean_phone: str,
    sale: Sale,
    shop: ShopSettings,
    payment_summary: str,
    pdf_url: Optional[str] = None,
) -> str:
    """Build a 1-tap sms:+91... URI fallback for customers whose mobile number is not on WhatsApp."""
    shop_label = (getattr(shop, "shop_name", None) or "NockBill Store").strip()
    total_str = f"{Decimal(str(sale.grand_total or 0)):,.2f}"
    body = (
        f"{shop_label}: Tax Invoice #{sale.invoice_number} for Rs.{total_str} "
        f"(Payment: {payment_summary})."
    )
    if pdf_url:
        body += f" Download PDF: {pdf_url}"
    return f"sms:+91{clean_phone}?body={quote(body)}"


def resolve_whatsapp_credentials(
    db: Session,
    shop: Optional[ShopSettings],
) -> Dict[str, Any]:
    """
    Resolve effective Meta WhatsApp Cloud API credentials in priority order:
      1. Shop's own configured credentials (optional per-shop override)
      2. Admin Portal centralized NockBill gateway (enforcing per-shop/plan entitlement)
      3. Environment variables (fallback)
    """
    shop_pid = (getattr(shop, "whatsapp_phone_number_id", None) if shop else None) or ""
    shop_tok = (getattr(shop, "whatsapp_access_token", None) if shop else None) or ""
    shop_ver = (getattr(shop, "whatsapp_api_version", None) if shop else None) or ""
    if shop_pid.strip() and shop_tok.strip():
        return {
            "phone_number_id": shop_pid.strip(),
            "access_token": shop_tok.strip(),
            "api_version": shop_ver.strip() or _DEFAULT_WA_VERSION,
            "template_name": (getattr(settings, "whatsapp_invoice_template_name", "") or "").strip(),
            "template_lang": (getattr(settings, "whatsapp_invoice_template_lang", "") or "en").strip() or "en",
            "source": "SHOP_OVERRIDE",
            "restricted": False,
        }

    platform_cfg = read_platform_whatsapp_config(db)
    has_platform_creds = bool(
        (platform_cfg.get("phone_number_id") or "").strip()
        and (platform_cfg.get("access_token") or "").strip()
    )
    if platform_cfg.get("enabled") and has_platform_creds:
        if is_shop_permitted_platform_whatsapp(platform_cfg, shop):
            return {
                "phone_number_id": platform_cfg["phone_number_id"],
                "access_token": platform_cfg["access_token"],
                "api_version": platform_cfg.get("api_version") or _DEFAULT_WA_VERSION,
                "template_name": platform_cfg.get("template_name") or "",
                "template_lang": platform_cfg.get("template_lang") or "en",
                "source": "PLATFORM_ADMIN_PORTAL",
                "restricted": False,
            }
        return {
            "phone_number_id": "",
            "access_token": "",
            "api_version": _DEFAULT_WA_VERSION,
            "template_name": "",
            "template_lang": "en",
            "source": "RESTRICTED_BY_ADMIN",
            "restricted": True,
        }

    env_pid = (settings.whatsapp_phone_number_id or "").strip()
    env_tok = (settings.whatsapp_access_token or "").strip()
    if env_pid and env_tok:
        return {
            "phone_number_id": env_pid,
            "access_token": env_tok,
            "api_version": (settings.whatsapp_api_version or _DEFAULT_WA_VERSION).strip() or _DEFAULT_WA_VERSION,
            "template_name": (getattr(settings, "whatsapp_invoice_template_name", "") or "").strip(),
            "template_lang": (getattr(settings, "whatsapp_invoice_template_lang", "") or "en").strip() or "en",
            "source": "PLATFORM_ENV",
            "restricted": False,
        }

    return {
        "phone_number_id": "",
        "access_token": "",
        "api_version": _DEFAULT_WA_VERSION,
        "template_name": "",
        "template_lang": "en",
        "source": "NONE",
        "restricted": False,
    }


def send_invoice_pdf_via_whatsapp(
    db: Session,
    sale: Sale,
    shop: ShopSettings,
    force: bool = False,
) -> Dict[str, Any]:
    """
    Generate the invoice PDF and send it via WhatsApp Cloud API if configured.
    Provides direct S3 presigned PDF links and SMS fallback URLs for non-WhatsApp numbers.
    Never raises: returns a structured status dictionary suitable for API responses.
    """
    clean_phone = normalize_indian_phone(getattr(sale, "customer_phone", None))
    if not clean_phone:
        return {
            "status": "NO_PHONE",
            "sent": False,
            _KEY_WA_UNSUPPORTED: False,
            "message": "No customer mobile number on invoice.",
        }

    filename = build_pdf_filename(
        "Tax_Invoice",
        getattr(shop, "shop_name", None),
        identifier=sale.invoice_number or str(sale.id),
        generated_on=sale.sale_date,
    )
    payment_summary = _format_payment_summary_for_whatsapp(sale)

    existing_status = get_phone_whatsapp_status(db, sale.shop_id, clean_phone)
    if existing_status is not None and existing_status.status == _STATUS_UNSUPPORTED and not force:
        _, pdf_url = _ensure_invoice_pdf_and_presigned_url(sale, shop, filename)
        sms_url = _build_sms_fallback_url(clean_phone, sale, shop, payment_summary, pdf_url)
        return {
            "status": "SKIPPED_UNSUPPORTED",
            "sent": False,
            _KEY_WA_UNSUPPORTED: True,
            "fallback_channel": "SMS",
            "phone": clean_phone,
            _KEY_FILENAME: filename,
            "pdf_download_url": pdf_url,
            "sms_url": sms_url,
            "reason": existing_status.failure_reason,
            "message": f"+91 {clean_phone} is flagged non-WhatsApp. Use SMS / Print fallback or update mobile.",
        }

    auto_enabled = getattr(shop, "whatsapp_auto_send_invoice", True)
    if auto_enabled is False and not force:
        return {
            "status": "DISABLED",
            "sent": False,
            _KEY_WA_UNSUPPORTED: False,
            "phone": clean_phone,
            "message": "Automatic WhatsApp invoice PDF dispatch is disabled in settings.",
        }

    creds = resolve_whatsapp_credentials(db, shop)
    phone_number_id = creds["phone_number_id"]
    access_token = creds["access_token"]
    api_version = creds["api_version"]
    template_name = creds["template_name"]
    template_lang = creds["template_lang"]

    pdf_bytes, pdf_url = _ensure_invoice_pdf_and_presigned_url(sale, shop, filename)
    sms_url = _build_sms_fallback_url(clean_phone, sale, shop, payment_summary, pdf_url)

    if not phone_number_id or not access_token:
        shop_label = (getattr(shop, "shop_name", None) or "NockBill Store").strip()
        total_str = f"{Decimal(str(sale.grand_total or 0)):,.2f}"
        wa_lines = [
            f"Hello {getattr(sale, 'customer_name', None) or 'Valued Customer'},",
            f"Thank you for shopping at *{shop_label}*.",
            f"Tax Invoice *#{sale.invoice_number}* | Total: *Rs.{total_str}*",
            f"Payment: {payment_summary}",
        ]
        if pdf_url:
            wa_lines.append(f"Download Invoice PDF: {pdf_url}")
        wa_text = "\n".join(wa_lines)
        restricted_msg = (
            "Direct NockBill WhatsApp PDF delivery is restricted for this store by the platform admin. "
            "Contact NockBill Support to enable access or configure your own credentials in Settings."
            if creds.get("restricted")
            else (
                "Configure Meta WhatsApp Cloud API in the Admin Portal or Shop Settings for direct background PDF delivery, "
                f"or share Invoice PDF / SMS to +91 {clean_phone} below."
            )
        )
        return {
            "status": "RESTRICTED" if creds.get("restricted") else "READY_CLIENT_SHARE",
            "sent": False,
            _KEY_WA_UNSUPPORTED: False,
            "cloud_api_configured": False,
            "restricted_by_admin": bool(creds.get("restricted")),
            "provider": "CLIENT_FALLBACK",
            "phone": clean_phone,
            _KEY_FILENAME: filename,
            "pdf_endpoint": f"/api/invoices/{sale.id}/pdf",
            "pdf_download_url": pdf_url,
            "sms_url": sms_url,
            "wa_me_url": f"https://wa.me/91{clean_phone}?text={quote(wa_text)}",
            "message": restricted_msg,
        }

    try:
        headers = {"Authorization": f"Bearer {access_token}"}
        media_url = f"{_META_GRAPH_BASE}/{api_version}/{phone_number_id}/media"
        msg_url = f"{_META_GRAPH_BASE}/{api_version}/{phone_number_id}/messages"
        total_str = f"{Decimal(str(sale.grand_total or 0)):,.2f}"
        caption = (
            f"Tax Invoice #{sale.invoice_number} from {getattr(shop, 'shop_name', None) or 'NockBill Store'} "
            f"| Total: Rs.{total_str} | Payment: {payment_summary}"
        )

        with httpx.Client(timeout=8.0) as client:
            media_resp = client.post(
                media_url,
                headers=headers,
                data={"messaging_product": "whatsapp", "type": _MIME_PDF},
                files={"file": (filename, pdf_bytes, _MIME_PDF)},
            )
            if media_resp.status_code >= 400:
                code, reason = _extract_meta_error(media_resp)
                if is_meta_non_whatsapp_error(code, reason):
                    mark_phone_whatsapp_unsupported(
                        db,
                        shop_id=sale.shop_id,
                        phone=clean_phone,
                        customer_name=getattr(sale, "customer_name", None),
                        reason=reason,
                        error_code=code,
                        updated_by=getattr(sale, "created_by", None),
                    )
                    db.commit()
                    return {
                        "status": "FAILED_UNSUPPORTED",
                        "sent": False,
                        _KEY_WA_UNSUPPORTED: True,
                        "fallback_channel": "SMS",
                        "phone": clean_phone,
                        _KEY_FILENAME: filename,
                        "pdf_download_url": pdf_url,
                        "sms_url": sms_url,
                        "error_code": code,
                        "reason": reason,
                        "message": f"WhatsApp delivery failed: +91 {clean_phone} does not support WhatsApp (flagged; SMS fallback ready).",
                    }
                return {
                    "status": "FAILED_RETRYABLE",
                    "sent": False,
                    _KEY_WA_UNSUPPORTED: False,
                    "phone": clean_phone,
                    _KEY_FILENAME: filename,
                    "pdf_download_url": pdf_url,
                    "sms_url": sms_url,
                    "error_code": code,
                    "error": reason,
                    "message": "WhatsApp Cloud API media upload failed temporarily.",
                }

            media_json = media_resp.json()
            media_id = media_json.get("id") if isinstance(media_json, dict) else None
            if not media_id:
                return {
                    "status": "FAILED_RETRYABLE",
                    "sent": False,
                    _KEY_WA_UNSUPPORTED: False,
                    "phone": clean_phone,
                    _KEY_FILENAME: filename,
                    "pdf_download_url": pdf_url,
                    "sms_url": sms_url,
                    "error": "Missing WhatsApp media id from Cloud API.",
                    "message": "WhatsApp Cloud API did not return a media id.",
                }

            shop_label = (getattr(shop, "shop_name", None) or "NockBill Store").strip()
            customer_label = (getattr(sale, "customer_name", None) or "Valued Customer").strip()

            template_payload = {
                "messaging_product": "whatsapp",
                "to": f"91{clean_phone}",
                "type": "template",
                "template": {
                    "name": template_name,
                    "language": {"code": template_lang},
                    "components": [
                        {
                            "type": "header",
                            "parameters": [
                                {
                                    "type": "document",
                                    "document": {
                                        "id": media_id,
                                        _KEY_FILENAME: filename,
                                    },
                                }
                            ],
                        },
                        {
                            "type": "body",
                            "parameters": [
                                {"type": "text", "text": customer_label[:80]},
                                {"type": "text", "text": shop_label[:80]},
                                {"type": "text", "text": str(sale.invoice_number or sale.id)[:40]},
                                {"type": "text", "text": f"Rs.{total_str}"},
                                {"type": "text", "text": payment_summary[:100]},
                            ],
                        },
                    ],
                },
            }
            document_payload = {
                "messaging_product": "whatsapp",
                "to": f"91{clean_phone}",
                "type": "document",
                "document": {
                    "id": media_id,
                    _KEY_FILENAME: filename,
                    "caption": caption,
                },
            }

            # Centralized NockBill sender with an approved Utility Template delivers to ANY customer
            # (including first-time buyers outside Meta's 24h window) on the very first call.
            if template_name:
                msg_resp = client.post(
                    msg_url,
                    headers={**headers, "Content-Type": "application/json"},
                    json=template_payload,
                )
                if msg_resp.status_code >= 400:
                    err_code, err_reason = _extract_meta_error(msg_resp)
                    if not is_meta_non_whatsapp_error(err_code, err_reason):
                        msg_resp = client.post(
                            msg_url,
                            headers={**headers, "Content-Type": "application/json"},
                            json=document_payload,
                        )
            else:
                msg_resp = client.post(
                    msg_url,
                    headers={**headers, "Content-Type": "application/json"},
                    json=document_payload,
                )
            if msg_resp.status_code >= 400:
                code, reason = _extract_meta_error(msg_resp)
                if is_meta_non_whatsapp_error(code, reason):
                    mark_phone_whatsapp_unsupported(
                        db,
                        shop_id=sale.shop_id,
                        phone=clean_phone,
                        customer_name=getattr(sale, "customer_name", None),
                        reason=reason,
                        error_code=code,
                        updated_by=getattr(sale, "created_by", None),
                    )
                    db.commit()
                    return {
                        "status": "FAILED_UNSUPPORTED",
                        "sent": False,
                        _KEY_WA_UNSUPPORTED: True,
                        "fallback_channel": "SMS",
                        "phone": clean_phone,
                        _KEY_FILENAME: filename,
                        "pdf_download_url": pdf_url,
                        "sms_url": sms_url,
                        "error_code": code,
                        "reason": reason,
                        "message": f"WhatsApp delivery failed: +91 {clean_phone} does not support WhatsApp (flagged; SMS fallback ready).",
                    }
                return {
                    "status": "FAILED_RETRYABLE",
                    "sent": False,
                    _KEY_WA_UNSUPPORTED: False,
                    "phone": clean_phone,
                    _KEY_FILENAME: filename,
                    "pdf_download_url": pdf_url,
                    "sms_url": sms_url,
                    "error_code": code,
                    "error": reason,
                    "message": "WhatsApp Cloud API message dispatch failed temporarily.",
                }

            if existing_status is not None and existing_status.status == _STATUS_UNSUPPORTED:
                clear_phone_whatsapp_unsupported(
                    db,
                    shop_id=sale.shop_id,
                    phone=clean_phone,
                    updated_by=getattr(sale, "created_by", None),
                )
                db.commit()

            msg_json = msg_resp.json()
            messages = msg_json.get("messages") if isinstance(msg_json, dict) else None
            msg_id = messages[0].get("id") if isinstance(messages, list) and messages else None
            return {
                "status": "SENT",
                "sent": True,
                _KEY_WA_UNSUPPORTED: False,
                "cloud_api_configured": True,
                "provider": "META_CLOUD_API",
                "phone": clean_phone,
                _KEY_FILENAME: filename,
                "pdf_download_url": pdf_url,
                "message_id": msg_id,
                "message": f"Invoice PDF sent directly on WhatsApp to +91 {clean_phone}.",
            }
    except Exception as exc:
        logger.warning("WhatsApp invoice dispatch exception for sale %s: %s", sale.id, exc)
        return {
            "status": "FAILED_RETRYABLE",
            "sent": False,
            _KEY_WA_UNSUPPORTED: False,
            "phone": clean_phone,
            _KEY_FILENAME: filename,
            "pdf_download_url": pdf_url,
            "sms_url": sms_url,
            "error": str(exc)[:200],
            "message": "WhatsApp delivery encountered a temporary network issue.",
        }


def send_text_message_via_whatsapp(
    db: Session,
    shop: Optional[ShopSettings],
    phone: Optional[str],
    message_text: str,
    customer_name: Optional[str] = None,
    updated_by: Optional[int] = None,
    force: bool = False,
) -> Dict[str, Any]:
    """
    Send a personalized WhatsApp text message via Meta Cloud API when configured,
    or return a verified `wa.me` click-to-chat URL fallback. Never raises.
    Automatically flags recipient numbers into `whatsapp_phone_statuses` only on Meta
    non-WhatsApp / undeliverable recipient errors.
    """
    clean_phone = normalize_indian_phone(phone)
    if not clean_phone:
        return {
            "status": "NO_PHONE",
            "sent": False,
            _KEY_WA_UNSUPPORTED: False,
            "phone": None,
            "wa_me_url": None,
            "message": "Valid 10-digit customer mobile number is required for WhatsApp.",
        }

    shop_id = getattr(shop, "id", None)
    existing_status = get_phone_whatsapp_status(db, shop_id, clean_phone) if shop_id else None
    if existing_status is not None and existing_status.status == _STATUS_UNSUPPORTED and not force:
        return {
            "status": "SKIPPED_UNSUPPORTED",
            "sent": False,
            _KEY_WA_UNSUPPORTED: True,
            "phone": clean_phone,
            "reason": existing_status.failure_reason,
            "wa_me_url": None,
            "message": f"+91 {clean_phone} is flagged as non-WhatsApp. Update mobile number first.",
        }

    clean_body = sanitize_text(message_text, 1200)
    if not clean_body:
        return {
            "status": "EMPTY_MESSAGE",
            "sent": False,
            _KEY_WA_UNSUPPORTED: False,
            "phone": clean_phone,
            "wa_me_url": None,
            "message": "Message text cannot be empty.",
        }

    wa_me_url = f"https://wa.me/91{clean_phone}?text={quote(clean_body)}"

    creds = resolve_whatsapp_credentials(db, shop)
    phone_number_id = creds["phone_number_id"]
    access_token = creds["access_token"]
    api_version = creds["api_version"]

    if not phone_number_id or not access_token:
        return {
            "status": "RESTRICTED" if creds.get("restricted") else "READY_CLIENT_SHARE",
            "sent": False,
            _KEY_WA_UNSUPPORTED: False,
            "restricted_by_admin": bool(creds.get("restricted")),
            "provider": "CLIENT_FALLBACK",
            "phone": clean_phone,
            "wa_me_url": wa_me_url,
            "message": (
                "Direct NockBill WhatsApp messaging is restricted for this store by the platform admin."
                if creds.get("restricted")
                else f"WhatsApp message prepared for +91 {clean_phone}. Click Open WhatsApp Web to send."
            ),
        }

    try:
        headers = {
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
        }
        msg_url = f"{_META_GRAPH_BASE}/{api_version}/{phone_number_id}/messages"
        with httpx.Client(timeout=8.0) as client:
            msg_resp = client.post(
                msg_url,
                headers=headers,
                json={
                    "messaging_product": "whatsapp",
                    "to": f"91{clean_phone}",
                    "type": "text",
                    "text": {"preview_url": False, "body": clean_body},
                },
            )
            if msg_resp.status_code >= 400:
                code, reason = _extract_meta_error(msg_resp)
                if shop_id and is_meta_non_whatsapp_error(code, reason):
                    mark_phone_whatsapp_unsupported(
                        db,
                        shop_id=shop_id,
                        phone=clean_phone,
                        customer_name=customer_name,
                        reason=reason,
                        error_code=code,
                        updated_by=updated_by,
                    )
                    db.commit()
                    return {
                        "status": "FAILED_UNSUPPORTED",
                        "sent": False,
                        _KEY_WA_UNSUPPORTED: True,
                        "phone": clean_phone,
                        "error_code": code,
                        "reason": reason,
                        "wa_me_url": None,
                        "message": f"WhatsApp delivery failed: +91 {clean_phone} does not support WhatsApp and was flagged.",
                    }
                return {
                    "status": "FAILED_RETRYABLE",
                    "sent": False,
                    _KEY_WA_UNSUPPORTED: False,
                    "phone": clean_phone,
                    "error_code": code,
                    "error": reason,
                    "wa_me_url": wa_me_url,
                    "message": "WhatsApp Cloud API delivery failed temporarily; you can send via WhatsApp Web.",
                }

            if existing_status is not None and existing_status.status == _STATUS_UNSUPPORTED and shop_id:
                clear_phone_whatsapp_unsupported(
                    db,
                    shop_id=shop_id,
                    phone=clean_phone,
                    updated_by=updated_by,
                )
                db.commit()

            msg_json = msg_resp.json()
            messages = msg_json.get("messages") if isinstance(msg_json, dict) else None
            msg_id = messages[0].get("id") if isinstance(messages, list) and messages else None
            return {
                "status": "SENT",
                "sent": True,
                _KEY_WA_UNSUPPORTED: False,
                "provider": "META_CLOUD_API",
                "phone": clean_phone,
                "message_id": msg_id,
                "wa_me_url": wa_me_url,
                "message": f"WhatsApp message sent via Cloud API to +91 {clean_phone}.",
            }
    except Exception as exc:
        logger.warning("WhatsApp text dispatch exception for %s: %s", clean_phone, exc)
        return {
            "status": "FAILED_RETRYABLE",
            "sent": False,
            _KEY_WA_UNSUPPORTED: False,
            "phone": clean_phone,
            "wa_me_url": wa_me_url,
            "error": str(exc)[:200],
            "message": "WhatsApp Cloud API encountered a temporary issue; use Open WhatsApp Web.",
        }
