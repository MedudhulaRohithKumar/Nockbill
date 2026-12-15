"""
Extended Admin Portal APIs for:
1. Platform Team & RBAC Management (create/edit/delete/reset password/permissions for ADMIN & STAFF)
2. Revenue, Dunning, Abandoned Payment Checkout Leads, Promo Engine & 18% GST Reconciliation
3. Shop Onboarding Funnel, Churn Health Telemetry & Time-Boxed Read-Only Support Impersonation

All metrics are computed strictly from real PostgreSQL rows — zero dummy data.
"""
import csv
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import io
import json
import re
import secrets
from typing import Any, Callable, Dict, List, Optional
from urllib.parse import quote

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.models import (
    KhataPayment,
    PaymentCheckoutLead,
    PlatformAdminUser,
    PlatformAuditLog,
    PlatformPromoCode,
    Product,
    Sale,
    ShopSettings,
    SubscriptionPaymentRecord,
    SupportTicket,
    User,
    UserRole,
)
from admin_security import (
    build_otpauth_uri,
    encrypt_totp_secret,
    extract_client_ip,
    generate_totp_secret,
    hash_owner_password,
    record_platform_audit,
    verify_actor_mfa,
)

ALL_ADMIN_PERMISSIONS: List[str] = [
    "tickets",
    "shops",
    "revenue",
    "onboarding",
    "products",
    "team",
    "webhooks",
    "broadcasts",
    "lifecycle",
    "audit",
    "whatsapp",
]
_ADMIN_API_PREFIX = "/admin-api"
_ALLOWED_TEAM_ROLES = {"ADMIN", "STAFF"}
_ALLOWED_FOLLOWUP_STATUSES = {"NEW", "CONTACTED", "CALLBACK_SCHEDULED", "CONVERTED", "LOST"}
_ALLOWED_PROMO_TYPES = {"PERCENT", "FLAT"}
_ALLOWED_GATEWAYS = {"RAZORPAY", "CASHFREE", "UPI", "GATEWAY", "MANUAL", "CASH", "BANK_TRANSFER", "CHEQUE"}
_ONBOARD_PLAN_DEFAULTS: Dict[str, Dict[str, Any]] = {
    "ANNUAL": {"plan_id": "plan_annual_pro_1y", "plan_name": "Annual Growth License (12 Months)", "days": 365, "base": Decimal("5999.00"), "status": "ACTIVE"},
    "SEMI_ANNUAL": {"plan_id": "plan_semi_annual_6m", "plan_name": "6-Month Crop Season Plan", "days": 180, "base": Decimal("3499.00"), "status": "ACTIVE"},
    "MONTHLY": {"plan_id": "plan_starter_monthly", "plan_name": "Monthly Flex (1 Month)", "days": 30, "base": Decimal("699.00"), "status": "ACTIVE"},
    "TRIAL": {"plan_id": "plan_trial_1m", "plan_name": "1-Month Free Trial (30 Days)", "days": 30, "base": Decimal("0.00"), "status": "TRIAL"},
    "CUSTOM": {"plan_id": "plan_custom_manual", "plan_name": "Custom Assisted Plan", "days": 365, "base": Decimal("5999.00"), "status": "ACTIVE"},
}
_TEMP_PW_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#!"


class AdminShopOnboardRequest(BaseModel):
    # Complete Shop Profile
    shop_name: str = Field(..., min_length=2, max_length=200)
    proprietor_name: str = Field(..., min_length=2, max_length=200)
    phone: str = Field(..., min_length=10, max_length=20)
    email: str = Field(..., min_length=5, max_length=150)
    address_line1: Optional[str] = Field(default=None, max_length=500)
    address_line2: Optional[str] = Field(default=None, max_length=500)
    city: Optional[str] = Field(default=None, max_length=100)
    state: Optional[str] = Field(default=None, max_length=100)
    pincode: Optional[str] = Field(default=None, max_length=10)
    gstin: Optional[str] = Field(default=None, max_length=20)
    fertilizer_license_no: Optional[str] = Field(default=None, max_length=100)
    pesticide_license_no: Optional[str] = Field(default=None, max_length=100)
    seed_license_no: Optional[str] = Field(default=None, max_length=100)
    upi_id: Optional[str] = Field(default=None, max_length=100)
    bank_name: Optional[str] = Field(default=None, max_length=200)
    bank_account_no: Optional[str] = Field(default=None, max_length=50)
    bank_ifsc: Optional[str] = Field(default=None, max_length=20)
    invoice_prefix: Optional[str] = Field(default="INV", max_length=10)
    # Owner Account Credentials
    owner_username: Optional[str] = Field(default=None, max_length=50)
    owner_password: Optional[str] = Field(default=None, max_length=128)
    # Manual Subscription & Offline Payment Collection
    plan_key: str = Field(default="ANNUAL", max_length=30)
    subscription_status: Optional[str] = Field(default=None, max_length=20)
    duration_days: Optional[int] = Field(default=None, ge=1, le=1825)
    base_amount: Optional[Decimal] = Field(default=None, ge=Decimal("0"))
    gst_applicable: bool = True
    payment_mode: str = Field(default="UPI", max_length=30)
    payment_ref: Optional[str] = Field(default=None, max_length=120)
    payment_notes: Optional[str] = Field(default=None, max_length=300)
    reason: str = Field(default="Assisted shop onboarding with offline payment", min_length=4, max_length=300)
    totp_code: Optional[str] = Field(default=None, max_length=12)
_ROLE_OWNER = "PLATFORM_OWNER"
_ERR_TEAM_USER_NOT_FOUND = "Admin team user not found."
_ERR_OWNER_ONLY_ADMIN = "Only the root Platform Owner can create or manage ADMIN accounts."
_ERR_SHOP_NOT_FOUND = "Shop not found."


class TeamUserCreateRequest(BaseModel):
    email: str = Field(..., min_length=4, max_length=150)
    full_name: str = Field(..., min_length=2, max_length=150)
    phone: Optional[str] = Field(default=None, max_length=30)
    role: str = Field(default="STAFF", max_length=20)
    password: str = Field(..., min_length=8, max_length=128)
    permissions: List[str] = Field(default_factory=lambda: ["tickets", "revenue"])
    enable_totp: bool = False


class TeamUserUpdateRequest(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    phone: Optional[str] = Field(default=None, max_length=30)
    role: Optional[str] = Field(default=None, max_length=20)
    permissions: Optional[List[str]] = Field(default=None)
    is_active: Optional[bool] = Field(default=None)


class TeamUserResetPasswordRequest(BaseModel):
    new_password: str = Field(..., min_length=8, max_length=128)
    totp_action: str = Field(default="KEEP", max_length=20)  # KEEP | REGENERATE | DISABLE


class CheckoutLeadFollowupRequest(BaseModel):
    followup_status: Optional[str] = Field(default=None, max_length=30)
    assigned_staff_email: Optional[str] = Field(default=None, max_length=150)
    followup_notes: Optional[str] = Field(default=None, max_length=2000)


class ExtendGraceRequest(BaseModel):
    days: int = Field(default=7, ge=1, le=30)
    reason: Optional[str] = Field(default=None, max_length=300)


class PromoCreateRequest(BaseModel):
    code: str = Field(..., min_length=3, max_length=40)
    discount_type: str = Field(default="PERCENT", max_length=20)
    discount_value: Decimal = Field(..., gt=Decimal("0"))
    max_redemptions: Optional[int] = Field(default=None, ge=1, le=100000)
    expires_at: Optional[str] = Field(default=None, max_length=40)


class PromoUpdateRequest(BaseModel):
    is_active: Optional[bool] = Field(default=None)
    max_redemptions: Optional[int] = Field(default=None, ge=1, le=100000)


class ManualPaymentRecordRequest(BaseModel):
    shop_id: int = Field(..., ge=1)
    plan_name: str = Field(..., min_length=2, max_length=150)
    total_amount: Decimal = Field(..., gt=Decimal("0"))
    gateway: str = Field(default="UPI", max_length=40)
    payment_ref: Optional[str] = Field(default=None, max_length=120)
    promo_code: Optional[str] = Field(default=None, max_length=40)
    activate_days: int = Field(default=30, ge=0, le=730)


def parse_permissions(raw: Optional[str]) -> List[str]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return [str(p).strip().lower() for p in parsed if str(p).strip().lower() in ALL_ADMIN_PERMISSIONS]
    except (ValueError, TypeError):
        pass
    return []


def sanitize_permissions(perms: Optional[List[str]], role: str) -> List[str]:
    clean = [p.strip().lower() for p in (perms or []) if p and p.strip().lower() in ALL_ADMIN_PERMISSIONS]
    unique = list(dict.fromkeys(clean))
    if not unique:
        return ["tickets", "shops", "revenue", "onboarding", "products"] if role == "ADMIN" else ["tickets", "revenue"]
    return unique


def _to_iso(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    aware = dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt
    return aware.isoformat()


def _to_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _clean_phone_10(raw: Optional[str]) -> Optional[str]:
    digits = "".join(ch for ch in str(raw or "") if ch.isdigit())
    return digits[-10:] if len(digits) >= 10 else None


def _build_wa_url(phone: Optional[str], message: str) -> Optional[str]:
    clean = _clean_phone_10(phone)
    if not clean:
        return None
    return f"https://wa.me/91{clean}?text={quote(message)}"


def _csv_safe(val: Any) -> str:
    text = "" if val is None else str(val)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{text}"
    return text


def _serialize_team_user(u: PlatformAdminUser) -> Dict[str, Any]:
    return {
        "id": u.id,
        "email": u.email,
        "full_name": u.full_name,
        "phone": u.phone,
        "role": u.role,
        "permissions": parse_permissions(u.permissions),
        "is_active": bool(u.is_active),
        "totp_enabled": bool((u.totp_secret or "").strip()),
        "created_by": u.created_by,
        "last_login_at": _to_iso(u.last_login_at),
        "created_at": _to_iso(u.created_at),
    }


def _compute_shop_health(
    shop: ShopSettings,
    bills_7d: int,
    bills_30d: int,
    active_skus: int,
    days_since_last_bill: Optional[int],
    open_urgent: int,
) -> tuple[int, str]:
    score = 100
    reasons: List[str] = []
    sub_status = (shop.subscription_status or "PENDING").upper()

    if sub_status in ("EXPIRED", "SUSPENDED", "CANCELLED"):
        score -= 35
        reasons.append(f"Plan {sub_status}")
    elif sub_status in ("PENDING", "TRIAL"):
        score -= 10
        reasons.append(f"Plan {sub_status}")

    if not (shop.gstin or "").strip():
        score -= 10
        reasons.append("GSTIN missing")

    if active_skus == 0:
        score -= 20
        reasons.append("0 active SKUs")

    if bills_7d == 0:
        score -= 30
        if days_since_last_bill is None:
            reasons.append("0 POS bills ever")
        else:
            reasons.append(f"Inactive {days_since_last_bill}d")
    elif bills_30d > 0:
        weekly_avg = Decimal(bills_30d) / Decimal("4")
        if weekly_avg >= Decimal("4") and Decimal(bills_7d) < (weekly_avg * Decimal("0.5")):
            score -= 15
            reasons.append("Weekly bills dropped >50%")

    if open_urgent > 0:
        score -= min(15, open_urgent * 8)
        reasons.append(f"{open_urgent} urgent ticket(s)")

    clamped = max(0, min(100, score))
    return clamped, (" • ".join(reasons[:2]) if reasons else "Healthy POS activity")


def register_admin_extension_routes(
    app: FastAPI,
    *,
    get_admin_db: Callable,
    require_permission: Callable[[str], Callable],
    active_cfg: Any,
) -> None:
    """Attach Team/RBAC, Revenue/Dunning/Checkout Leads, and Onboarding/Health routes."""

    # ==================== 1. TEAM & RBAC MANAGEMENT ====================
    @app.get(f"{_ADMIN_API_PREFIX}/team/users")
    def list_team_users(
        db: Session = Depends(get_admin_db),
        _actor: Dict[str, Any] = Depends(require_permission("team")),
    ):
        members = db.query(PlatformAdminUser).order_by(PlatformAdminUser.id.asc()).all()
        serialized = [_serialize_team_user(m) for m in members]
        return {
            "root_owner": {
                "email": active_cfg.admin_owner_email,
                "full_name": active_cfg.admin_owner_name,
                "role": _ROLE_OWNER,
                "permissions": list(ALL_ADMIN_PERMISSIONS),
                "totp_enabled": bool((active_cfg.admin_totp_secret or "").strip()),
            },
            "available_permissions": list(ALL_ADMIN_PERMISSIONS),
            "summary": {
                "total_members": len(serialized) + 1,
                "admin_count": sum(1 for m in serialized if m["role"] == "ADMIN") + 1,
                "staff_count": sum(1 for m in serialized if m["role"] == "STAFF"),
                "active_count": sum(1 for m in serialized if m["is_active"]) + 1,
            },
            "users": serialized,
        }

    @app.post(f"{_ADMIN_API_PREFIX}/team/users")
    def create_team_user(
        payload: TeamUserCreateRequest,
        request: Request,
        db: Session = Depends(get_admin_db),
        actor: Dict[str, Any] = Depends(require_permission("team")),
    ):
        clean_email = payload.email.strip().lower()
        if clean_email == active_cfg.admin_owner_email.strip().lower():
            raise HTTPException(status_code=409, detail="Email is already reserved for the root Platform Owner.")
        if db.query(PlatformAdminUser).filter(func.lower(PlatformAdminUser.email) == clean_email).first():
            raise HTTPException(status_code=409, detail="An admin/staff user with this email already exists.")

        role = payload.role.strip().upper()
        if role not in _ALLOWED_TEAM_ROLES:
            raise HTTPException(status_code=400, detail="Role must be ADMIN or STAFF.")
        if role == "ADMIN" and actor["role"] != _ROLE_OWNER:
            raise HTTPException(status_code=403, detail=_ERR_OWNER_ONLY_ADMIN)

        perms = sanitize_permissions(payload.permissions, role)
        totp_sec = generate_totp_secret() if payload.enable_totp else None
        user = PlatformAdminUser(
            email=clean_email,
            full_name=payload.full_name.strip(),
            phone=(payload.phone or "").strip() or None,
            role=role,
            password_hash=hash_owner_password(payload.password),
            totp_secret=encrypt_totp_secret(totp_sec, active_cfg),
            permissions=json.dumps(perms),
            is_active=True,
            created_by=actor["email"],
        )
        db.add(user)
        db.flush()
        record_platform_audit(
            db,
            admin_identity=actor["email"],
            action="ADMIN_USER_CREATED",
            target_type="PlatformAdminUser",
            target_id=str(user.id),
            ip_address=extract_client_ip(request),
            details=f"email={clean_email}, role={role}, perms={','.join(perms)}",
        )
        db.commit()
        db.refresh(user)
        out = _serialize_team_user(user)
        if totp_sec:
            out["totp_secret"] = totp_sec
            out["otpauth_uri"] = build_otpauth_uri(totp_sec, clean_email)
        return out

    @app.patch(f"{_ADMIN_API_PREFIX}/team/users/{{user_id}}")
    def update_team_user(
        user_id: int,
        payload: TeamUserUpdateRequest,
        request: Request,
        db: Session = Depends(get_admin_db),
        actor: Dict[str, Any] = Depends(require_permission("team")),
    ):
        user = db.query(PlatformAdminUser).filter(PlatformAdminUser.id == user_id).first()
        if user is None:
            raise HTTPException(status_code=404, detail=_ERR_TEAM_USER_NOT_FOUND)
        if user.role == "ADMIN" and actor["role"] != _ROLE_OWNER:
            raise HTTPException(status_code=403, detail=_ERR_OWNER_ONLY_ADMIN)

        if payload.full_name is not None:
            user.full_name = payload.full_name.strip()
        if payload.phone is not None:
            user.phone = payload.phone.strip() or None
        if payload.role is not None:
            next_role = payload.role.strip().upper()
            if next_role not in _ALLOWED_TEAM_ROLES:
                raise HTTPException(status_code=400, detail="Role must be ADMIN or STAFF.")
            if next_role == "ADMIN" and actor["role"] != _ROLE_OWNER:
                raise HTTPException(status_code=403, detail=_ERR_OWNER_ONLY_ADMIN)
            user.role = next_role
        if payload.permissions is not None:
            user.permissions = json.dumps(sanitize_permissions(payload.permissions, user.role))
        if payload.is_active is not None:
            if actor.get("user_id") == user.id and not payload.is_active:
                raise HTTPException(status_code=400, detail="You cannot deactivate your own active session account.")
            user.is_active = bool(payload.is_active)

        record_platform_audit(
            db,
            admin_identity=actor["email"],
            action="ADMIN_USER_UPDATED",
            target_type="PlatformAdminUser",
            target_id=str(user.id),
            ip_address=extract_client_ip(request),
            details=f"email={user.email}, role={user.role}, active={user.is_active}, perms={user.permissions}",
        )
        db.commit()
        db.refresh(user)
        return _serialize_team_user(user)

    @app.post(f"{_ADMIN_API_PREFIX}/team/users/{{user_id}}/reset-password")
    def reset_team_user_password(
        user_id: int,
        payload: TeamUserResetPasswordRequest,
        request: Request,
        db: Session = Depends(get_admin_db),
        actor: Dict[str, Any] = Depends(require_permission("team")),
    ):
        user = db.query(PlatformAdminUser).filter(PlatformAdminUser.id == user_id).first()
        if user is None:
            raise HTTPException(status_code=404, detail=_ERR_TEAM_USER_NOT_FOUND)
        if user.role == "ADMIN" and actor["role"] != _ROLE_OWNER:
            raise HTTPException(status_code=403, detail=_ERR_OWNER_ONLY_ADMIN)

        user.password_hash = hash_owner_password(payload.new_password)
        totp_action = (payload.totp_action or "KEEP").strip().upper()
        new_totp: Optional[str] = None
        if totp_action == "REGENERATE":
            new_totp = generate_totp_secret()
            user.totp_secret = encrypt_totp_secret(new_totp, active_cfg)
        elif totp_action == "DISABLE":
            user.totp_secret = None

        record_platform_audit(
            db,
            admin_identity=actor["email"],
            action="ADMIN_USER_PASSWORD_RESET",
            target_type="PlatformAdminUser",
            target_id=str(user.id),
            ip_address=extract_client_ip(request),
            details=f"email={user.email}, totp_action={totp_action}",
        )
        db.commit()
        res: Dict[str, Any] = {
            "success": True,
            "user_id": user.id,
            "email": user.email,
            "totp_enabled": bool((user.totp_secret or "").strip()),
        }
        if new_totp:
            res["totp_secret"] = new_totp
            res["otpauth_uri"] = build_otpauth_uri(new_totp, user.email)
        return res

    @app.delete(f"{_ADMIN_API_PREFIX}/team/users/{{user_id}}")
    def delete_team_user(
        user_id: int,
        request: Request,
        db: Session = Depends(get_admin_db),
        actor: Dict[str, Any] = Depends(require_permission("team")),
    ):
        user = db.query(PlatformAdminUser).filter(PlatformAdminUser.id == user_id).first()
        if user is None:
            raise HTTPException(status_code=404, detail=_ERR_TEAM_USER_NOT_FOUND)
        if actor.get("user_id") == user.id:
            raise HTTPException(status_code=400, detail="You cannot delete your own account.")
        if user.role == "ADMIN" and actor["role"] != _ROLE_OWNER:
            raise HTTPException(status_code=403, detail=_ERR_OWNER_ONLY_ADMIN)

        deleted_email = user.email
        deleted_role = user.role
        db.delete(user)
        record_platform_audit(
            db,
            admin_identity=actor["email"],
            action="ADMIN_USER_DELETED",
            target_type="PlatformAdminUser",
            target_id=str(user_id),
            ip_address=extract_client_ip(request),
            details=f"email={deleted_email}, role={deleted_role}",
        )
        db.commit()
        return {"deleted": True, "user_id": user_id, "email": deleted_email}

    # ==================== 2. REVENUE, DUNNING & ABANDONED CHECKOUT LEADS ====================
    @app.get(f"{_ADMIN_API_PREFIX}/revenue/summary")
    def get_revenue_and_dunning_summary(
        stage: Optional[str] = Query(default=None, max_length=40),
        search: Optional[str] = Query(default=None, max_length=120),
        db: Session = Depends(get_admin_db),
        _actor: Dict[str, Any] = Depends(require_permission("revenue")),
    ):
        now = datetime.now(timezone.utc)
        thirty_days_ago = now - timedelta(days=30)

        shops = db.query(ShopSettings).order_by(ShopSettings.id.desc()).all()
        shop_map = {s.id: s for s in shops}
        leads = db.query(PaymentCheckoutLead).order_by(PaymentCheckoutLead.updated_at.desc(), PaymentCheckoutLead.id.desc()).all()
        promos = db.query(PlatformPromoCode).order_by(PlatformPromoCode.id.desc()).all()
        payments = (
            db.query(SubscriptionPaymentRecord)
            .order_by(SubscriptionPaymentRecord.created_at.desc(), SubscriptionPaymentRecord.id.desc())
            .all()
        )

        captured_payments = [p for p in payments if (p.status or "").upper() == "CAPTURED"]
        mrr_val = sum(
            (Decimal(str(p.total_amount or 0)) for p in captured_payments if (_to_utc(p.created_at) or now) >= thirty_days_ago),
            Decimal("0.00"),
        ).quantize(Decimal("0.01"))
        gst_total = sum((Decimal(str(p.gst_amount or 0)) for p in captured_payments), Decimal("0.00")).quantize(Decimal("0.01"))
        gross_total = sum((Decimal(str(p.total_amount or 0)) for p in captured_payments), Decimal("0.00")).quantize(Decimal("0.01"))
        base_total = sum((Decimal(str(p.base_amount or 0)) for p in captured_payments), Decimal("0.00")).quantize(Decimal("0.01"))

        gateway_totals: Dict[str, Decimal] = {}
        for p in captured_payments:
            gw = (p.gateway or "UPI").upper()
            gateway_totals[gw] = gateway_totals.get(gw, Decimal("0.00")) + Decimal(str(p.total_amount or 0))

        # Unified real queue: checkout drop-off leads + expired/pending/suspended shops without open leads
        queue_items: List[Dict[str, Any]] = []
        shops_with_open_lead = set()
        for lead in leads:
            if lead.stage != "CONVERTED":
                shops_with_open_lead.add(lead.shop_id)
            shop = shop_map.get(lead.shop_id)
            phone = lead.phone or (shop.phone if shop else None)
            email = lead.email or (shop.email if shop else None)
            clean_phone = _clean_phone_10(phone)
            wa_msg = (
                f"Hello {lead.contact_name}, this is NockBill team. We noticed you were checking out "
                f"{lead.plan_name or 'your NockBill plan'} for {lead.shop_name}. Need any help completing activation?"
            )
            queue_items.append(
                {
                    "entry_type": "CHECKOUT_LEAD",
                    "lead_id": lead.id,
                    "shop_id": lead.shop_id,
                    "shop_name": lead.shop_name,
                    "contact_name": lead.contact_name,
                    "phone": phone,
                    "email": email,
                    "city": lead.city or (shop.city if shop else None),
                    "state": lead.state or (shop.state if shop else None),
                    "gstin": lead.gstin or (shop.gstin if shop else None),
                    "plan_name": lead.plan_name or "Subscription Plan",
                    "plan_amount": float(Decimal(str(lead.plan_amount or 0)).quantize(Decimal("0.01"))),
                    "payment_method": lead.payment_method or "-",
                    "stage": lead.stage,
                    "exit_reason": lead.exit_reason or "Exited checkout before payment confirmation",
                    "followup_status": lead.followup_status,
                    "assigned_staff_email": lead.assigned_staff_email,
                    "followup_notes": lead.followup_notes,
                    "subscription_status": shop.subscription_status if shop else "PENDING",
                    "subscription_expires_at": _to_iso(shop.subscription_expires_at) if shop else None,
                    "updated_at": _to_iso(lead.updated_at or lead.created_at),
                    "whatsapp_url": _build_wa_url(phone, wa_msg),
                    "tel_uri": f"tel:+91{clean_phone}" if clean_phone else None,
                    "mailto_uri": f"mailto:{email}?subject={quote(f'Complete your NockBill activation — {lead.shop_name}')}" if email else None,
                }
            )

        for shop in shops:
            st = (shop.subscription_status or "").upper()
            if st in ("PENDING", "EXPIRED", "SUSPENDED") and shop.id not in shops_with_open_lead:
                clean_phone = _clean_phone_10(shop.phone)
                wa_msg = (
                    f"Hello {shop.proprietor_name or shop.shop_name}, your NockBill subscription for "
                    f"{shop.shop_name} is currently {st}. Reply here for instant UPI renewal assistance."
                )
                queue_items.append(
                    {
                        "entry_type": "SHOP_DUNNING",
                        "lead_id": None,
                        "shop_id": shop.id,
                        "shop_name": shop.shop_name,
                        "contact_name": shop.proprietor_name or shop.shop_name,
                        "phone": shop.phone,
                        "email": shop.email,
                        "city": shop.city,
                        "state": shop.state,
                        "gstin": shop.gstin,
                        "plan_name": f"Renewal ({st})",
                        "plan_amount": 0.0,
                        "payment_method": "-",
                        "stage": f"SHOP_{st}",
                        "exit_reason": f"Shop subscription status is {st}",
                        "followup_status": "NEW",
                        "assigned_staff_email": None,
                        "followup_notes": None,
                        "subscription_status": st,
                        "subscription_expires_at": _to_iso(shop.subscription_expires_at),
                        "updated_at": _to_iso(getattr(shop, "updated_at", None)),
                        "whatsapp_url": _build_wa_url(shop.phone, wa_msg),
                        "tel_uri": f"tel:+91{clean_phone}" if clean_phone else None,
                        "mailto_uri": f"mailto:{shop.email}?subject={quote(f'NockBill Renewal Assistance — {shop.shop_name}')}" if shop.email else None,
                    }
                )

        open_queue = [item for item in queue_items if item["stage"] != "CONVERTED"]
        abandoned_count = sum(
            1 for item in queue_items if item["stage"] in ("VIEWED_PAYMENT_PAGE", "INITIATED_CHECKOUT", "EXITED_PAYMENT", "PAYMENT_FAILED")
        )
        at_risk_amount = sum(
            (Decimal(str(item["plan_amount"] or 0)) for item in open_queue),
            Decimal("0.00"),
        ).quantize(Decimal("0.01"))

        filtered_queue = queue_items
        if stage and stage.strip().upper() != "ALL":
            st_q = stage.strip().upper()
            if st_q == "EXITED":
                filtered_queue = [i for i in filtered_queue if i["stage"] in ("EXITED_PAYMENT", "VIEWED_PAYMENT_PAGE", "INITIATED_CHECKOUT")]
            elif st_q == "FAILED":
                filtered_queue = [i for i in filtered_queue if i["stage"] == "PAYMENT_FAILED"]
            elif st_q == "DUNNING":
                filtered_queue = [i for i in filtered_queue if i["entry_type"] == "SHOP_DUNNING"]
            elif st_q == "CONVERTED":
                filtered_queue = [i for i in filtered_queue if i["stage"] == "CONVERTED"]
        if search and search.strip():
            q = search.strip().lower()
            filtered_queue = [
                i
                for i in filtered_queue
                if q in (i["shop_name"] or "").lower()
                or q in (i["contact_name"] or "").lower()
                or q in (i["phone"] or "").lower()
                or q in (i["email"] or "").lower()
                or q in (i["city"] or "").lower()
                or q in (i["plan_name"] or "").lower()
            ]

        return {
            "kpis": {
                "mrr": float(mrr_val),
                "gross_collected": float(gross_total),
                "base_collected": float(base_total),
                "gst_collected_18": float(gst_total),
                "dunning_at_risk_count": len(open_queue),
                "dunning_at_risk_amount": float(at_risk_amount),
                "abandoned_checkout_count": abandoned_count,
                "active_promos_count": sum(1 for p in promos if bool(p.is_active)),
                "total_promo_redemptions": sum(int(p.redemptions_count or 0) for p in promos),
                "captured_payments_count": len(captured_payments),
            },
            "gateway_breakdown": [
                {"gateway": gw, "amount": float(amt.quantize(Decimal("0.01")))}
                for gw, amt in sorted(gateway_totals.items())
            ],
            "dunning_queue": filtered_queue[:200],
            "promos": [
                {
                    "id": p.id,
                    "code": p.code,
                    "discount_type": p.discount_type,
                    "discount_value": float(Decimal(str(p.discount_value or 0)).quantize(Decimal("0.01"))),
                    "max_redemptions": p.max_redemptions,
                    "redemptions_count": int(p.redemptions_count or 0),
                    "attributed_revenue": float(Decimal(str(p.attributed_revenue or 0)).quantize(Decimal("0.01"))),
                    "is_active": bool(p.is_active),
                    "expires_at": _to_iso(p.expires_at),
                    "created_at": _to_iso(p.created_at),
                }
                for p in promos
            ],
            "recent_payments": [
                {
                    "id": p.id,
                    "shop_id": p.shop_id,
                    "shop_name": shop_map[p.shop_id].shop_name if p.shop_id in shop_map else f"Shop #{p.shop_id}",
                    "plan_name": p.plan_name,
                    "base_amount": float(Decimal(str(p.base_amount or 0)).quantize(Decimal("0.01"))),
                    "gst_amount": float(Decimal(str(p.gst_amount or 0)).quantize(Decimal("0.01"))),
                    "total_amount": float(Decimal(str(p.total_amount or 0)).quantize(Decimal("0.01"))),
                    "gateway": p.gateway,
                    "payment_ref": p.payment_ref,
                    "status": p.status,
                    "promo_code": p.promo_code,
                    "created_at": _to_iso(p.created_at),
                }
                for p in payments[:50]
            ],
        }

    @app.patch(f"{_ADMIN_API_PREFIX}/revenue/leads/{{lead_id}}")
    def update_checkout_lead_followup(
        lead_id: int,
        payload: CheckoutLeadFollowupRequest,
        request: Request,
        db: Session = Depends(get_admin_db),
        actor: Dict[str, Any] = Depends(require_permission("revenue")),
    ):
        lead = db.query(PaymentCheckoutLead).filter(PaymentCheckoutLead.id == lead_id).first()
        if lead is None:
            raise HTTPException(status_code=404, detail="Checkout lead not found.")

        now = datetime.now(timezone.utc)
        if payload.followup_status is not None:
            st = payload.followup_status.strip().upper()
            if st not in _ALLOWED_FOLLOWUP_STATUSES:
                raise HTTPException(status_code=400, detail="Invalid follow-up status.")
            lead.followup_status = st
            if st in ("CONTACTED", "CALLBACK_SCHEDULED", "CONVERTED"):
                lead.last_contacted_at = now
            if st == "CONVERTED":
                lead.stage = "CONVERTED"
        if payload.assigned_staff_email is not None:
            lead.assigned_staff_email = payload.assigned_staff_email.strip().lower() or None
        if payload.followup_notes is not None:
            lead.followup_notes = payload.followup_notes.strip() or None
        lead.updated_at = now

        record_platform_audit(
            db,
            admin_identity=actor["email"],
            action="CHECKOUT_LEAD_FOLLOWUP",
            target_type="PaymentCheckoutLead",
            target_id=str(lead.id),
            shop_id=lead.shop_id,
            ip_address=extract_client_ip(request),
            details=f"status={lead.followup_status}, assigned={lead.assigned_staff_email or '-'}",
        )
        db.commit()
        db.refresh(lead)
        return {
            "success": True,
            "lead_id": lead.id,
            "followup_status": lead.followup_status,
            "assigned_staff_email": lead.assigned_staff_email,
            "followup_notes": lead.followup_notes,
            "last_contacted_at": _to_iso(lead.last_contacted_at),
        }

    @app.post(f"{_ADMIN_API_PREFIX}/revenue/shops/{{shop_id}}/extend-grace")
    def extend_shop_grace_period(
        shop_id: int,
        payload: ExtendGraceRequest,
        request: Request,
        db: Session = Depends(get_admin_db),
        actor: Dict[str, Any] = Depends(require_permission("revenue")),
    ):
        shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
        if shop is None:
            raise HTTPException(status_code=404, detail=_ERR_SHOP_NOT_FOUND)

        now = datetime.now(timezone.utc)
        current_exp = _to_utc(shop.subscription_expires_at)
        base = current_exp if (current_exp and current_exp > now) else now
        shop.subscription_expires_at = base + timedelta(days=payload.days)
        if (shop.subscription_status or "").upper() in ("EXPIRED", "PENDING", "SUSPENDED"):
            shop.subscription_status = "TRIAL"
            db.query(User).filter(User.shop_id == shop_id).update(
                {"subscription_status": "TRIAL"}, synchronize_session=False
            )

        record_platform_audit(
            db,
            admin_identity=actor["email"],
            action="DUNNING_GRACE_EXTENDED",
            target_type="ShopSettings",
            target_id=str(shop_id),
            shop_id=shop_id,
            ip_address=extract_client_ip(request),
            reason=(payload.reason or f"Extended dunning grace by {payload.days} days").strip(),
            details=f"days={payload.days}, new_expiry={_to_iso(shop.subscription_expires_at)}",
        )
        db.commit()
        return {
            "success": True,
            "shop_id": shop.id,
            "shop_name": shop.shop_name,
            "subscription_status": shop.subscription_status,
            "subscription_expires_at": _to_iso(shop.subscription_expires_at),
        }

    @app.post(f"{_ADMIN_API_PREFIX}/revenue/promos")
    def create_promo_code(
        payload: PromoCreateRequest,
        request: Request,
        db: Session = Depends(get_admin_db),
        actor: Dict[str, Any] = Depends(require_permission("revenue")),
    ):
        clean_code = payload.code.strip().upper().replace(" ", "")
        if db.query(PlatformPromoCode).filter(func.upper(PlatformPromoCode.code) == clean_code).first():
            raise HTTPException(status_code=409, detail="Promo code already exists.")

        dtype = payload.discount_type.strip().upper()
        if dtype not in _ALLOWED_PROMO_TYPES:
            raise HTTPException(status_code=400, detail="discount_type must be PERCENT or FLAT.")
        if dtype == "PERCENT" and payload.discount_value > Decimal("100"):
            raise HTTPException(status_code=400, detail="Percent discount cannot exceed 100%.")

        exp_dt: Optional[datetime] = None
        if payload.expires_at:
            try:
                exp_dt = datetime.fromisoformat(payload.expires_at[:19])
            except ValueError:
                raise HTTPException(status_code=400, detail="Invalid expiry date format.")

        promo = PlatformPromoCode(
            code=clean_code,
            discount_type=dtype,
            discount_value=payload.discount_value.quantize(Decimal("0.01")),
            max_redemptions=payload.max_redemptions,
            is_active=True,
            expires_at=exp_dt,
            created_by=actor["email"],
        )
        db.add(promo)
        db.flush()
        record_platform_audit(
            db,
            admin_identity=actor["email"],
            action="PROMO_CREATED",
            target_type="PlatformPromoCode",
            target_id=clean_code,
            ip_address=extract_client_ip(request),
            details=f"type={dtype}, value={promo.discount_value}",
        )
        db.commit()
        db.refresh(promo)
        return {"id": promo.id, "code": promo.code, "is_active": promo.is_active}

    @app.patch(f"{_ADMIN_API_PREFIX}/revenue/promos/{{promo_id}}")
    def update_promo_code(
        promo_id: int,
        payload: PromoUpdateRequest,
        request: Request,
        db: Session = Depends(get_admin_db),
        actor: Dict[str, Any] = Depends(require_permission("revenue")),
    ):
        promo = db.query(PlatformPromoCode).filter(PlatformPromoCode.id == promo_id).first()
        if promo is None:
            raise HTTPException(status_code=404, detail="Promo code not found.")
        if payload.is_active is not None:
            promo.is_active = bool(payload.is_active)
        if payload.max_redemptions is not None:
            promo.max_redemptions = payload.max_redemptions
        record_platform_audit(
            db,
            admin_identity=actor["email"],
            action="PROMO_UPDATED",
            target_type="PlatformPromoCode",
            target_id=promo.code,
            ip_address=extract_client_ip(request),
            details=f"is_active={promo.is_active}, max={promo.max_redemptions}",
        )
        db.commit()
        return {"id": promo.id, "code": promo.code, "is_active": promo.is_active}

    @app.post(f"{_ADMIN_API_PREFIX}/revenue/payments")
    def record_subscription_payment(
        payload: ManualPaymentRecordRequest,
        request: Request,
        db: Session = Depends(get_admin_db),
        actor: Dict[str, Any] = Depends(require_permission("revenue")),
    ):
        shop = db.query(ShopSettings).filter(ShopSettings.id == payload.shop_id).first()
        if shop is None:
            raise HTTPException(status_code=404, detail=_ERR_SHOP_NOT_FOUND)

        gw = payload.gateway.strip().upper()
        if gw not in _ALLOWED_GATEWAYS:
            gw = "MANUAL"

        total_amt = payload.total_amount.quantize(Decimal("0.01"))
        base_amt = (total_amt / Decimal("1.18")).quantize(Decimal("0.01"))
        gst_amt = (total_amt - base_amt).quantize(Decimal("0.01"))
        clean_promo = payload.promo_code.strip().upper() if payload.promo_code else None
        clean_ref = (payload.payment_ref or f"ADM-{shop.id}-{int(datetime.now(timezone.utc).timestamp())}").strip()[:120]

        rec = SubscriptionPaymentRecord(
            shop_id=shop.id,
            plan_name=payload.plan_name.strip(),
            base_amount=base_amt,
            gst_amount=gst_amt,
            total_amount=total_amt,
            gateway=gw,
            payment_ref=clean_ref,
            status="CAPTURED",
            promo_code=clean_promo,
        )
        db.add(rec)

        if clean_promo:
            promo = db.query(PlatformPromoCode).filter(func.upper(PlatformPromoCode.code) == clean_promo).first()
            if promo:
                promo.redemptions_count = int(promo.redemptions_count or 0) + 1
                promo.attributed_revenue = (Decimal(str(promo.attributed_revenue or 0)) + total_amt).quantize(Decimal("0.01"))

        if payload.activate_days > 0:
            now = datetime.now(timezone.utc)
            current_exp = _to_utc(shop.subscription_expires_at)
            base_time = current_exp if (current_exp and current_exp > now) else now
            shop.subscription_status = "ACTIVE"
            shop.subscription_expires_at = base_time + timedelta(days=payload.activate_days)
            db.query(User).filter(User.shop_id == shop.id).update(
                {"subscription_status": "ACTIVE"}, synchronize_session=False
            )

        db.query(PaymentCheckoutLead).filter(
            PaymentCheckoutLead.shop_id == shop.id,
            PaymentCheckoutLead.stage != "CONVERTED",
        ).update({"stage": "CONVERTED", "followup_status": "CONVERTED"}, synchronize_session=False)

        record_platform_audit(
            db,
            admin_identity=actor["email"],
            action="SUBSCRIPTION_PAYMENT_RECORDED",
            target_type="SubscriptionPaymentRecord",
            target_id=clean_ref,
            shop_id=shop.id,
            ip_address=extract_client_ip(request),
            details=f"plan={rec.plan_name}, total={total_amt}, gst={gst_amt}, gateway={gw}",
        )
        db.commit()
        db.refresh(rec)
        return {
            "success": True,
            "payment_id": rec.id,
            "payment_ref": rec.payment_ref,
            "total_amount": float(total_amt),
            "gst_amount": float(gst_amt),
        }

    @app.get(f"{_ADMIN_API_PREFIX}/revenue/gstr1-csv")
    def export_revenue_gstr1_csv(
        db: Session = Depends(get_admin_db),
        _actor: Dict[str, Any] = Depends(require_permission("revenue")),
    ):
        shops = {s.id: s for s in db.query(ShopSettings).all()}
        rows = (
            db.query(SubscriptionPaymentRecord)
            .filter(SubscriptionPaymentRecord.status == "CAPTURED")
            .order_by(SubscriptionPaymentRecord.created_at.desc())
            .all()
        )
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([
            "Date (UTC)",
            "Payment Ref",
            "Shop ID",
            "Shop Name",
            "GSTIN",
            "Plan",
            "HSN/SAC",
            "Taxable Value (INR)",
            "CGST 9% (INR)",
            "SGST 9% (INR)",
            "Total Paid (INR)",
            "Gateway",
            "Promo Code",
        ])
        for r in rows:
            s = shops.get(r.shop_id)
            gst = Decimal(str(r.gst_amount or 0)).quantize(Decimal("0.01"))
            half = (gst / Decimal("2")).quantize(Decimal("0.01"))
            writer.writerow([
                _csv_safe(_to_iso(r.created_at) or ""),
                _csv_safe(r.payment_ref or ""),
                r.shop_id,
                _csv_safe(s.shop_name if s else f"Shop #{r.shop_id}"),
                _csv_safe(s.gstin if s and s.gstin else "URP"),
                _csv_safe(r.plan_name),
                "998314",
                f"{Decimal(str(r.base_amount or 0)):.2f}",
                f"{half:.2f}",
                f"{(gst - half):.2f}",
                f"{Decimal(str(r.total_amount or 0)):.2f}",
                _csv_safe(r.gateway),
                _csv_safe(r.promo_code or ""),
            ])
        return Response(
            content=buf.getvalue(),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="nockbill_subscription_gstr1.csv"'},
        )

    # ==================== 3. ONBOARDING FUNNEL & SHOP HEALTH TELEMETRY ====================
    @app.get(f"{_ADMIN_API_PREFIX}/onboarding/health")
    def get_onboarding_and_health(
        db: Session = Depends(get_admin_db),
        _actor: Dict[str, Any] = Depends(require_permission("onboarding")),
    ):
        now = datetime.now(timezone.utc)
        cutoff_7d = now - timedelta(days=7)
        cutoff_14d = now - timedelta(days=14)
        cutoff_30d = now - timedelta(days=30)
        cutoff_60d = now - timedelta(days=60)
        cutoff_15m = now - timedelta(minutes=15)

        shops = db.query(ShopSettings).order_by(ShopSettings.id.desc()).all()
        products_by_shop = dict(
            db.query(Product.shop_id, func.count(Product.id))
            .filter(Product.is_active == True)  # noqa: E712
            .group_by(Product.shop_id)
            .all()
        )
        sales_summary_rows = (
            db.query(Sale.shop_id, func.count(Sale.id), func.max(Sale.sale_date))
            .filter(Sale.shop_id.isnot(None))
            .group_by(Sale.shop_id)
            .all()
        )
        recent_sales_30d = (
            db.query(Sale.shop_id, Sale.sale_date)
            .filter(Sale.shop_id.isnot(None), Sale.sale_date >= cutoff_30d.replace(tzinfo=None))
            .all()
        )
        urgent_tickets_by_shop = dict(
            db.query(SupportTicket.shop_id, func.count(SupportTicket.id))
            .filter(SupportTicket.status.notin_(["RESOLVED", "CLOSED"]), SupportTicket.priority.in_(["URGENT", "HIGH"]))
            .group_by(SupportTicket.shop_id)
            .all()
        )
        active_sessions = (
            db.query(func.count(PlatformAuditLog.id))
            .filter(PlatformAuditLog.action == "SHOP_READONLY_VIEW", PlatformAuditLog.created_at >= cutoff_15m)
            .scalar()
            or 0
        )

        # Build per-shop real sale counts (SQL GROUP BY) + bounded 30d/14d daily histogram
        day_keys = [(now - timedelta(days=i)).strftime("%Y-%m-%d") for i in range(13, -1, -1)]
        shop_sales_total: Dict[int, int] = {}
        shop_sales_7d: Dict[int, int] = {}
        shop_sales_30d: Dict[int, int] = {}
        shop_last_sale: Dict[int, datetime] = {}
        shop_daily_14d: Dict[int, Dict[str, int]] = {}

        for sid, cnt, last_dt in sales_summary_rows:
            if sid is None:
                continue
            shop_sales_total[sid] = int(cnt or 0)
            dt_last = _to_utc(last_dt)
            if dt_last is not None:
                shop_last_sale[sid] = dt_last

        for sid, sdate in recent_sales_30d:
            if sid is None:
                continue
            dt = _to_utc(sdate)
            if dt is None:
                continue
            if dt >= cutoff_7d:
                shop_sales_7d[sid] = shop_sales_7d.get(sid, 0) + 1
            if dt >= cutoff_30d:
                shop_sales_30d[sid] = shop_sales_30d.get(sid, 0) + 1
            if dt >= cutoff_14d:
                dkey = dt.strftime("%Y-%m-%d")
                bucket = shop_daily_14d.setdefault(sid, {})
                bucket[dkey] = bucket.get(dkey, 0) + 1

        shop_signup_map = dict(
            db.query(User.shop_id, func.min(User.created_at))
            .filter(User.shop_id.isnot(None))
            .group_by(User.shop_id)
            .all()
        )
        total_shops = len(shops)
        signups_30d = 0
        prev_signups_30d = 0
        for s in shops:
            joined = _to_utc(shop_signup_map.get(s.id) or getattr(s, "updated_at", None))
            if joined is None:
                continue
            if joined >= cutoff_30d:
                signups_30d += 1
            elif cutoff_60d <= joined < cutoff_30d:
                prev_signups_30d += 1
        signups_delta_pct = (
            round(((signups_30d - prev_signups_30d) / prev_signups_30d) * 100, 1)
            if prev_signups_30d > 0
            else (100.0 if signups_30d > 0 else 0.0)
        )

        gstin_verified = sum(1 for s in shops if bool((s.gstin or "").strip()))
        with_products = sum(1 for s in shops if int(products_by_shop.get(s.id, 0)) > 0)
        with_first_bill = sum(1 for s in shops if int(shop_sales_total.get(s.id, 0)) > 0)
        activation_rate_pct = round((with_first_bill / total_shops) * 100, 1) if total_shops > 0 else 0.0

        def _pct(val: int) -> float:
            return round((val / total_shops) * 100, 1) if total_shops > 0 else 0.0

        funnel = [
            {"step": "01 / REGISTERED", "count": total_shops, "pct": 100.0 if total_shops > 0 else 0.0, "drop_pct": 0.0},
            {
                "step": "02 / GSTIN VERIFIED",
                "count": gstin_verified,
                "pct": _pct(gstin_verified),
                "drop_pct": round(_pct(gstin_verified) - (100.0 if total_shops > 0 else 0.0), 1),
            },
            {
                "step": "03 / FIRST PRODUCT ADDED",
                "count": with_products,
                "pct": _pct(with_products),
                "drop_pct": round(_pct(with_products) - _pct(gstin_verified), 1),
            },
            {
                "step": "04 / FIRST POS BILL",
                "count": with_first_bill,
                "pct": _pct(with_first_bill),
                "drop_pct": round(_pct(with_first_bill) - _pct(with_products), 1),
            },
        ]

        shops_health: List[Dict[str, Any]] = []
        for s in shops:
            b7 = shop_sales_7d.get(s.id, 0)
            b30 = shop_sales_30d.get(s.id, 0)
            skus = int(products_by_shop.get(s.id, 0))
            last_dt = shop_last_sale.get(s.id)
            days_since = int((now - last_dt).days) if last_dt else None
            urgent = int(urgent_tickets_by_shop.get(s.id, 0))
            hscore, reason = _compute_shop_health(s, b7, b30, skus, days_since, urgent)
            weekly_avg = (b30 / 4.0) if b30 > 0 else 0.0
            delta_pct = round(((b7 - weekly_avg) / weekly_avg) * 100, 1) if weekly_avg > 0 else 0.0
            daily_map = shop_daily_14d.get(s.id, {})
            daily_series = [{"date": d, "count": daily_map.get(d, 0)} for d in day_keys]
            wa_msg = (
                f"Hello {s.proprietor_name or s.shop_name}, checking in from NockBill Support regarding "
                f"{s.shop_name}. Let us know if you need help with POS billing, inventory, or GST reports!"
            )
            shops_health.append(
                {
                    "shop_id": s.id,
                    "shop_name": s.shop_name,
                    "proprietor_name": s.proprietor_name or "-",
                    "phone": s.phone,
                    "email": s.email,
                    "city": s.city or "-",
                    "state": s.state or "-",
                    "gstin": s.gstin or "Pending",
                    "subscription_status": s.subscription_status or "PENDING",
                    "health_score": hscore,
                    "at_risk": hscore < 60,
                    "risk_reason": reason,
                    "bills_7d": b7,
                    "bills_30d": b30,
                    "bills_delta_pct": delta_pct,
                    "active_skus": skus,
                    "days_since_last_bill": days_since,
                    "daily_volume_14d": daily_series,
                    "whatsapp_checkin_url": _build_wa_url(s.phone, wa_msg),
                }
            )

        shops_health.sort(key=lambda item: (item["health_score"], item["bills_7d"], item["shop_id"]))
        at_risk_count = sum(1 for item in shops_health if item["at_risk"])

        return {
            "kpis": {
                "new_signups_30d": signups_30d,
                "signups_delta_pct": signups_delta_pct,
                "activation_rate_pct": activation_rate_pct,
                "at_risk_count": at_risk_count,
                "active_support_sessions": int(active_sessions),
                "total_shops": total_shops,
            },
            "funnel": funnel,
            "shops_health": shops_health,
        }

    @app.post(f"{_ADMIN_API_PREFIX}/onboarding/shops/{{shop_id}}/impersonate-readonly")
    def start_readonly_shop_impersonation(
        shop_id: int,
        request: Request,
        db: Session = Depends(get_admin_db),
        actor: Dict[str, Any] = Depends(require_permission("onboarding")),
    ):
        shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
        if shop is None:
            raise HTTPException(status_code=404, detail=_ERR_SHOP_NOT_FOUND)

        now = datetime.now(timezone.utc)
        expires_at = now + timedelta(minutes=15)

        recent_sales = (
            db.query(Sale)
            .filter(Sale.shop_id == shop_id)
            .order_by(Sale.sale_date.desc())
            .limit(8)
            .all()
        )
        low_stock_products = (
            db.query(Product)
            .filter(Product.shop_id == shop_id, Product.is_active == True)  # noqa: E712
            .order_by(Product.current_stock.asc())
            .limit(8)
            .all()
        )
        customer_count = (
            db.query(func.count(func.distinct(Sale.customer_phone)))
            .filter(Sale.shop_id == shop_id, Sale.customer_phone.isnot(None), Sale.customer_phone != "")
            .scalar()
            or 0
        )
        total_credit = (
            db.query(func.coalesce(func.sum(Sale.credit_amount), 0))
            .filter(Sale.shop_id == shop_id)
            .scalar()
            or Decimal("0")
        )
        total_khata_paid = (
            db.query(func.coalesce(func.sum(KhataPayment.amount), 0))
            .filter(KhataPayment.shop_id == shop_id)
            .scalar()
            or Decimal("0")
        )
        khata_due = max(Decimal("0"), Decimal(str(total_credit)) - Decimal(str(total_khata_paid)))
        users = db.query(User).filter(User.shop_id == shop_id).all()

        record_platform_audit(
            db,
            admin_identity=actor["email"],
            action="SHOP_READONLY_VIEW",
            target_type="ShopSettings",
            target_id=str(shop_id),
            shop_id=shop_id,
            ip_address=extract_client_ip(request),
            reason="Time-boxed 15m read-only support diagnostic view",
            details=f"expires_at={_to_iso(expires_at)}",
        )
        db.commit()

        return {
            "mode": "READ_ONLY_SUPPORT_SNAPSHOT",
            "expires_at": _to_iso(expires_at),
            "shop": {
                "shop_id": shop.id,
                "shop_name": shop.shop_name,
                "proprietor_name": shop.proprietor_name,
                "phone": shop.phone,
                "email": shop.email,
                "city": shop.city,
                "state": shop.state,
                "gstin": shop.gstin,
                "subscription_status": shop.subscription_status,
                "customer_count": int(customer_count),
                "total_khata_due": float(Decimal(str(khata_due)).quantize(Decimal("0.01"))),
                "staff_count": len(users),
            },
            "recent_sales": [
                {
                    "invoice_number": s.invoice_number,
                    "customer_name": s.customer_name or "Walk-in",
                    "grand_total": float(Decimal(str(s.grand_total or 0)).quantize(Decimal("0.01"))),
                    "payment_method": str(getattr(s.payment_method, "value", s.payment_method or "-")),
                    "sale_date": _to_iso(s.sale_date),
                }
                for s in recent_sales
            ],
            "low_stock_skus": [
                {
                    "product_name": p.product_name,
                    "category": p.category,
                    "current_stock": float(Decimal(str(p.current_stock or 0)).quantize(Decimal("0.01"))),
                    "unit": p.unit,
                }
                for p in low_stock_products
            ],
        }

    @app.get(f"{_ADMIN_API_PREFIX}/onboarding/csv")
    def export_onboarding_health_csv(
        db: Session = Depends(get_admin_db),
        actor: Dict[str, Any] = Depends(require_permission("onboarding")),
    ):
        data = get_onboarding_and_health(db=db, _actor=actor)
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([
            "Shop ID",
            "Shop Name",
            "Owner",
            "Phone",
            "City",
            "State",
            "GSTIN",
            "Plan Status",
            "Health Score",
            "At Risk",
            "Risk Reason",
            "Bills (7D)",
            "Bills (30D)",
            "Active SKUs",
            "Days Since Last Bill",
        ])
        for row in data["shops_health"]:
            writer.writerow([
                row["shop_id"],
                _csv_safe(row["shop_name"]),
                _csv_safe(row["proprietor_name"]),
                _csv_safe(row["phone"] or ""),
                _csv_safe(row["city"]),
                _csv_safe(row["state"]),
                _csv_safe(row["gstin"]),
                _csv_safe(row["subscription_status"]),
                row["health_score"],
                "YES" if row["at_risk"] else "NO",
                _csv_safe(row["risk_reason"]),
                row["bills_7d"],
                row["bills_30d"],
                row["active_skus"],
                "" if row["days_since_last_bill"] is None else row["days_since_last_bill"],
            ])
        return Response(
            content=buf.getvalue(),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="nockbill_onboarding_health.csv"'},
        )

    # ==================== 4. ASSISTED / MANUAL SHOP ONBOARDING & CREDENTIAL HANDOVER ====================
    @app.post(f"{_ADMIN_API_PREFIX}/shops/onboard")
    def onboard_shop_manually(
        payload: AdminShopOnboardRequest,
        request: Request,
        db: Session = Depends(get_admin_db),
        actor: Dict[str, Any] = Depends(require_permission("shops")),
    ):
        root_totp_enabled = bool((getattr(active_cfg, "admin_totp_secret", "") or "").strip())
        if not verify_actor_mfa(
            actor,
            payload.totp_code,
            db,
            active_cfg,
            require_mfa_enabled=root_totp_enabled,
            allowed_roles=("PLATFORM_OWNER", "ADMIN", "STAFF"),
        ):
            raise HTTPException(
                status_code=403,
                detail="Step-up TOTP verification failed for assisted shop onboarding.",
            )

        clean_phone = _clean_phone_10(payload.phone)
        if not clean_phone:
            raise HTTPException(status_code=400, detail="Enter a valid 10-digit shop owner mobile number.")

        clean_email = payload.email.strip().lower()
        if "@" not in clean_email or "." not in clean_email.split("@")[-1]:
            raise HTTPException(status_code=400, detail="Enter a valid shop owner email address.")

        clean_shop_name = payload.shop_name.strip()
        clean_owner_name = payload.proprietor_name.strip()

        raw_username = (payload.owner_username or "").strip().lower()
        if not raw_username:
            slug = re.sub(r"[^a-z0-9]+", "", clean_shop_name.lower())[:14] or "shop"
            raw_username = f"{slug}{clean_phone[-4:]}"
        clean_username = re.sub(r"[^a-z0-9._-]+", "", raw_username)[:50]
        if len(clean_username) < 3:
            raise HTTPException(status_code=400, detail="Owner username must be at least 3 alphanumeric characters.")

        if db.query(User).filter(func.lower(User.email) == clean_email).first():
            raise HTTPException(status_code=409, detail="A NockBill account with this email already exists.")
        if db.query(User).filter(func.lower(User.username) == clean_username).first():
            raise HTTPException(status_code=409, detail=f"Username '{clean_username}' is already taken. Enter another username.")
        existing_phone_users = db.query(User.id, User.phone).filter(User.phone.isnot(None)).all()
        if any(_clean_phone_10(p) == clean_phone for _, p in existing_phone_users):
            raise HTTPException(status_code=409, detail=f"Mobile number +91 {clean_phone} is already registered to another shop.")

        raw_pw = (payload.owner_password or "").strip()
        if raw_pw and len(raw_pw) < 8:
            raise HTTPException(status_code=400, detail="Owner password must be at least 8 characters (or leave blank to auto-generate).")
        temp_password = raw_pw or (
            "Nb@" + "".join(secrets.choice(_TEMP_PW_ALPHABET) for _ in range(9))
        )

        plan_key = (payload.plan_key or "ANNUAL").strip().upper()
        plan_meta = _ONBOARD_PLAN_DEFAULTS.get(plan_key) or _ONBOARD_PLAN_DEFAULTS["CUSTOM"]
        duration_days = int(payload.duration_days or plan_meta["days"])
        base_amt = (
            Decimal(str(payload.base_amount))
            if payload.base_amount is not None
            else Decimal(str(plan_meta["base"]))
        ).quantize(Decimal("0.01"))
        gst_amt = (
            (base_amt * Decimal("0.18")).quantize(Decimal("0.01"))
            if (payload.gst_applicable and base_amt > Decimal("0"))
            else Decimal("0.00")
        )
        total_amt = (base_amt + gst_amt).quantize(Decimal("0.01"))

        sub_status = (payload.subscription_status or plan_meta["status"]).strip().upper()
        if sub_status not in ("ACTIVE", "TRIAL", "PENDING"):
            raise HTTPException(status_code=400, detail="Initial subscription status must be ACTIVE, TRIAL, or PENDING.")

        pay_mode = (payload.payment_mode or "UPI").strip().upper()
        if pay_mode not in _ALLOWED_GATEWAYS:
            pay_mode = "MANUAL"

        now = datetime.now(timezone.utc)
        expires_at = now + timedelta(days=duration_days)
        pay_ref = (
            (payload.payment_ref or "").strip()[:120]
            or f"OFFLINE-{now.strftime('%Y%m%d')}-{secrets.token_hex(3).upper()}"
        )

        addr1 = (payload.address_line1 or "").strip() or None
        addr2 = (payload.address_line2 or "").strip() or None
        city_val = (payload.city or "").strip() or None
        state_val = (payload.state or "").strip() or None
        pin_val = (payload.pincode or "").strip() or None
        full_addr = ", ".join(p for p in (addr1, addr2, city_val, state_val, pin_val) if p) or None
        clean_gstin = (payload.gstin or "").strip().upper()[:20] or None
        clean_prefix = re.sub(r"[^A-Za-z0-9-]+", "", (payload.invoice_prefix or "INV").strip().upper())[:10] or "INV"

        shop = ShopSettings(
            shop_name=clean_shop_name,
            proprietor_name=clean_owner_name,
            address=full_addr,
            address_line1=addr1,
            address_line2=addr2,
            city=city_val,
            state=state_val,
            pincode=pin_val,
            phone=clean_phone,
            email=clean_email,
            gstin=clean_gstin,
            fertilizer_license_no=(payload.fertilizer_license_no or "").strip()[:100] or None,
            pesticide_license_no=(payload.pesticide_license_no or "").strip()[:100] or None,
            seed_license_no=(payload.seed_license_no or "").strip()[:100] or None,
            upi_id=(payload.upi_id or "").strip()[:100] or None,
            bank_name=(payload.bank_name or "").strip()[:200] or None,
            bank_account_no=(payload.bank_account_no or "").strip()[:50] or None,
            bank_ifsc=(payload.bank_ifsc or "").strip().upper()[:20] or None,
            invoice_prefix=clean_prefix,
            subscription_status=sub_status,
            trial_used=(plan_key == "TRIAL" or sub_status == "TRIAL"),
            subscription_expires_at=expires_at,
        )
        db.add(shop)
        db.flush()

        owner_user = User(
            name=clean_owner_name[:100],
            username=clean_username,
            password_hash=hash_owner_password(temp_password),
            role=UserRole.OWNER,
            email=clean_email,
            phone=clean_phone,
            email_verified=True,
            token_version=1,
            shop_id=shop.id,
            subscription_status=sub_status,
            is_active=True,
        )
        db.add(owner_user)
        db.flush()

        payment_record_id: Optional[int] = None
        if total_amt > Decimal("0"):
            pay_rec = SubscriptionPaymentRecord(
                shop_id=shop.id,
                plan_name=plan_meta["plan_name"],
                base_amount=base_amt,
                gst_amount=gst_amt,
                total_amount=total_amt,
                gateway=pay_mode,
                payment_ref=pay_ref,
                status="CAPTURED",
            )
            db.add(pay_rec)
            db.flush()
            payment_record_id = pay_rec.id

        record_platform_audit(
            db,
            admin_identity=actor["email"],
            action="SHOP_MANUAL_ONBOARDED",
            target_type="ShopSettings",
            target_id=str(shop.id),
            shop_id=shop.id,
            ip_address=extract_client_ip(request, active_cfg),
            reason=payload.reason.strip(),
            details=(
                f"shop={clean_shop_name}, owner={clean_email}, plan={plan_key}, "
                f"status={sub_status}, days={duration_days}, total=Rs.{total_amt:.2f}, "
                f"mode={pay_mode}, ref={pay_ref}"
            ),
        )
        db.commit()

        login_url = "https://nockbill.com/login"
        expiry_label = expires_at.strftime("%d %b %Y")
        share_lines = [
            f"Namaskaram {clean_owner_name}!",
            f"Welcome to *NockBill Solutions* — your store *{clean_shop_name}* is now active and ready for billing.",
            "",
            f"Portal Link: {login_url}",
            f"Login Email: {clean_email}",
            f"Login Mobile: +91 {clean_phone}",
            f"Username: {clean_username}",
            f"Temporary Password: {temp_password}",
            "",
            f"Plan: {plan_meta['plan_name']} ({sub_status})",
            f"Valid Until: {expiry_label}",
            f"Payment Received: Rs.{total_amt:,.2f} via {pay_mode} (Ref: {pay_ref})",
            "",
            "Please sign in and update your password anytime from Store Settings.",
        ]
        share_message = "\n".join(share_lines)
        wa_share_url = f"https://wa.me/91{clean_phone}?text={quote(share_message)}"
        mailto_subject = quote(f"Welcome to NockBill Solutions — Login Credentials for {clean_shop_name}")
        mailto_share_url = f"mailto:{clean_email}?subject={mailto_subject}&body={quote(share_message)}"

        return {
            "success": True,
            "shop_id": shop.id,
            "shop_name": shop.shop_name,
            "user_id": owner_user.id,
            "proprietor_name": clean_owner_name,
            "username": clean_username,
            "login_email": clean_email,
            "login_phone": clean_phone,
            "temporary_password": temp_password,
            "login_url": login_url,
            "plan_key": plan_key,
            "plan_name": plan_meta["plan_name"],
            "subscription_status": sub_status,
            "duration_days": duration_days,
            "subscription_expires_at": _to_iso(expires_at),
            "base_amount": float(base_amt),
            "gst_amount": float(gst_amt),
            "total_amount": float(total_amt),
            "payment_mode": pay_mode,
            "payment_ref": pay_ref,
            "payment_record_id": payment_record_id,
            "share_message": share_message,
            "whatsapp_share_url": wa_share_url,
            "mailto_share_url": mailto_share_url,
        }
