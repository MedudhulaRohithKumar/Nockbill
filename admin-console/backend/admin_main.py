"""
Isolated FastAPI Backend for the NockBill Platform Owner Control Plane (`admin-console`).

Connects to the shared NockBill database over a private VPC / TLS channel to manage:
- Customer Support Tickets raised from the customer app's Support tile (view, internal notes,
  customer-visible replies, resolution, and 1-click WhatsApp / Phone / Email connect links)
- Multi-tenant Shop Directory & Audited Subscription Lifecycle Management
- Immutable Platform Owner Audit Logs

Zero self-registration endpoints, zero shared JWT secrets, strict CSP & TOTP step-up enforcement.
"""
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import hmac
from pathlib import Path
import secrets
import sys
from typing import Any, Callable, Dict, Generator, List, Optional
from urllib.parse import quote

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import create_engine, func
from sqlalchemy.orm import Session, selectinload, sessionmaker

# Resolve main backend models and static UI cleanly whether run inside repo or Lambda container
_THIS_DIR = Path(__file__).resolve().parent
_REPO_FRONTEND_DIR = _THIS_DIR.parent / "frontend"
_CONTAINER_FRONTEND_DIR = _THIS_DIR / "frontend"
_ADMIN_FRONTEND_DIR = _REPO_FRONTEND_DIR if _REPO_FRONTEND_DIR.exists() else _CONTAINER_FRONTEND_DIR
_MAIN_BACKEND_DIR = _THIS_DIR.parents[1] / "backend"
if _MAIN_BACKEND_DIR.exists() and str(_MAIN_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_MAIN_BACKEND_DIR))

from app.models.models import (  # noqa: E402
    PlatformAdminSession,
    PlatformAdminUser,
    PlatformAuditLog,
    Product,
    Sale,
    ShopSettings,
    SupportTicket,
    SupportTicketMessage,
    User,
)
from admin_config import AdminSettings, admin_settings  # noqa: E402
from admin_extensions import (  # noqa: E402
    ALL_ADMIN_PERMISSIONS,
    parse_permissions,
    register_admin_extension_routes,
)
from admin_ops import register_admin_ops_routes  # noqa: E402
from admin_security import (  # noqa: E402
    AdminSecurityHeadersMiddleware,
    check_login_lockout,
    clear_failed_logins,
    create_admin_token,
    decode_admin_token,
    enforce_network_edge_gates,
    extract_client_ip,
    record_failed_login,
    record_platform_audit,
    verify_owner_password,
    verify_totp_code,
)

_ALLOWED_SUBSCRIPTION_STATUSES = {"ACTIVE", "TRIAL", "PENDING", "EXPIRED", "SUSPENDED", "CANCELLED"}
_ALLOWED_TICKET_STATUSES = {"OPEN", "IN_PROGRESS", "WAITING_ON_CUSTOMER", "RESOLVED", "CLOSED"}
_ALLOWED_TICKET_PRIORITIES = {"LOW", "MEDIUM", "HIGH", "URGENT"}
_FORM_O_CATEGORIES = {"FERTILIZER", "PESTICIDE", "INSECTICIDE", "FUNGICIDE", "HERBICIDE", "BIO-FERTILIZER"}
_ADMIN_API_PREFIX = "/admin-api"
_LOGIN_ACTION_FAIL = "OWNER_LOGIN_FAILED"
_LOGIN_ACTION_OK = "OWNER_LOGIN"


class OwnerLoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=150)
    password: str = Field(..., min_length=1, max_length=200)
    totp_code: Optional[str] = Field(default=None, max_length=12)


class AdminTicketReplyRequest(BaseModel):
    message: str = Field(..., min_length=2, max_length=3000)
    is_internal_note: bool = False
    status: Optional[str] = Field(default=None, max_length=30)


class AdminTicketUpdateRequest(BaseModel):
    status: Optional[str] = Field(default=None, max_length=30)
    priority: Optional[str] = Field(default=None, max_length=20)
    reason: Optional[str] = Field(default=None, max_length=300)


class AdminSubscriptionUpdateRequest(BaseModel):
    subscription_status: str = Field(..., min_length=3, max_length=30)
    subscription_expires_at: Optional[str] = Field(default=None, max_length=40)
    reason: str = Field(..., min_length=4, max_length=300)
    totp_code: Optional[str] = Field(default=None, max_length=12)


class AdminProductSpecUpdateRequest(BaseModel):
    hsn_code: Optional[str] = Field(default=None, max_length=50)
    gst_rate: Optional[Decimal] = Field(default=None, ge=Decimal("0"), le=Decimal("28"))
    category: Optional[str] = Field(default=None, max_length=100)
    sync_matching: bool = False
    reason: Optional[str] = Field(default=None, max_length=300)


def _to_iso(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    aware = dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt
    return aware.isoformat()


def _normalize_phone_digits(raw: Optional[str]) -> Optional[str]:
    digits = "".join(ch for ch in str(raw or "") if ch.isdigit())
    if len(digits) < 10:
        return None
    return digits[-10:]


def _build_whatsapp_connect_url(
    phone: Optional[str],
    ticket_number: str,
    subject: str,
    requester_name: str,
) -> Optional[str]:
    clean = _normalize_phone_digits(phone)
    if not clean:
        return None
    text = (
        f"Hello {requester_name}, this is NockBill Support regarding your ticket "
        f"{ticket_number} ({subject}). How can we assist you right now?"
    )
    return f"https://wa.me/91{clean}?text={quote(text)}"


def _serialize_admin_ticket(
    ticket: SupportTicket,
    shop: Optional[ShopSettings],
) -> Dict[str, Any]:
    raw_phone = ticket.requester_phone or (getattr(shop, "phone", None) if shop else None)
    raw_email = ticket.requester_email or (getattr(shop, "email", None) if shop else None)
    clean_phone = _normalize_phone_digits(raw_phone)
    messages = [
        {
            "id": m.id,
            "ticket_id": m.ticket_id,
            "sender_type": m.sender_type,
            "sender_name": m.sender_name,
            "message": m.message,
            "is_internal_note": bool(m.is_internal_note),
            "created_at": _to_iso(m.created_at),
        }
        for m in (ticket.messages or [])
    ]
    return {
        "id": ticket.id,
        "ticket_number": ticket.ticket_number,
        "shop_id": ticket.shop_id,
        "shop_name": getattr(shop, "shop_name", None) or f"Shop #{ticket.shop_id}",
        "shop_gstin": getattr(shop, "gstin", None) if shop else None,
        "shop_subscription_status": getattr(shop, "subscription_status", None) if shop else None,
        "requester_name": ticket.requester_name,
        "requester_phone": raw_phone,
        "requester_email": raw_email,
        "preferred_contact": ticket.preferred_contact,
        "category": ticket.category,
        "priority": ticket.priority,
        "status": ticket.status,
        "subject": ticket.subject,
        "description": ticket.description,
        "unread_by_admin": bool(ticket.unread_by_admin),
        "unread_by_customer": bool(ticket.unread_by_customer),
        "last_message_at": _to_iso(ticket.last_message_at),
        "resolved_at": _to_iso(ticket.resolved_at),
        "created_at": _to_iso(ticket.created_at),
        "message_count": len(messages),
        "messages": messages,
        "whatsapp_connect_url": _build_whatsapp_connect_url(
            raw_phone, ticket.ticket_number, ticket.subject, ticket.requester_name
        ),
        "tel_uri": f"tel:+91{clean_phone}" if clean_phone else None,
        "mailto_uri": f"mailto:{raw_email}?subject={quote(f'[{ticket.ticket_number}] {ticket.subject}')}"
        if raw_email
        else None,
    }


def _default_session_factory(database_url: str) -> sessionmaker:
    is_sqlite = database_url.startswith("sqlite")
    if is_sqlite:
        engine = create_engine(
            database_url,
            connect_args={"check_same_thread": False},
            pool_pre_ping=True,
        )
    else:
        engine = create_engine(
            database_url,
            pool_size=1,
            max_overflow=1,
            pool_pre_ping=True,
            pool_recycle=300,
        )
    return sessionmaker(autocommit=False, autoflush=False, bind=engine)


def create_admin_app(
    cfg: Optional[AdminSettings] = None,
    session_factory: Optional[Callable[[], Session]] = None,
) -> FastAPI:
    """Create the standalone NockBill Platform Owner Admin Portal FastAPI app."""
    active_cfg = cfg or admin_settings
    active_cfg.validate_runtime_security()
    SessionFactory = session_factory or _default_session_factory(active_cfg.database_url)

    def get_admin_db() -> Generator[Session, None, None]:
        db = SessionFactory()
        try:
            yield db
        finally:
            db.close()

    def require_owner(
        request: Request,
        db: Session = Depends(get_admin_db),
    ) -> Dict[str, Any]:
        enforce_network_edge_gates(request, active_cfg)
        token = request.cookies.get(active_cfg.admin_cookie_name)
        if not token:
            auth_header = request.headers.get("authorization", "")
            if auth_header.lower().startswith("bearer "):
                token = auth_header[7:].strip()
        if not token:
            raise HTTPException(status_code=401, detail="Owner authentication required.")
        decoded = decode_admin_token(token, active_cfg)
        token_jti = str(decoded.get("jti") or "")
        if token_jti:
            sess = (
                db.query(PlatformAdminSession)
                .filter(PlatformAdminSession.jti == token_jti)
                .first()
            )
            if sess is not None and sess.revoked_at is not None:
                raise HTTPException(status_code=401, detail="Admin session has been revoked.")
        if decoded["role"] == "PLATFORM_OWNER":
            return {
                "email": str(decoded["email"]),
                "name": active_cfg.admin_owner_name,
                "role": "PLATFORM_OWNER",
                "user_id": None,
                "jti": token_jti,
                "permissions": list(ALL_ADMIN_PERMISSIONS),
            }
        staff = (
            db.query(PlatformAdminUser)
            .filter(func.lower(PlatformAdminUser.email) == str(decoded["email"]).lower())
            .first()
        )
        if staff is None or not bool(staff.is_active):
            raise HTTPException(status_code=401, detail="Admin operator account is inactive or removed.")
        return {
            "email": staff.email,
            "name": staff.full_name,
            "role": staff.role,
            "user_id": staff.id,
            "jti": token_jti,
            "permissions": parse_permissions(staff.permissions),
        }

    def require_permission(permission: str) -> Callable:
        def _checker(actor: Dict[str, Any] = Depends(require_owner)) -> Dict[str, Any]:
            if actor["role"] == "PLATFORM_OWNER":
                return actor
            if permission not in (actor.get("permissions") or []):
                raise HTTPException(status_code=403, detail=f"Missing required permission: {permission}.")
            return actor

        return _checker

    docs_enabled = bool(active_cfg.debug and not active_cfg.is_production)
    app = FastAPI(
        title=active_cfg.app_name,
        version=active_cfg.app_version,
        docs_url="/admin-api/docs" if docs_enabled else None,
        redoc_url="/admin-api/redoc" if docs_enabled else None,
        openapi_url="/admin-api/openapi.json" if docs_enabled else None,
    )
    app.add_middleware(AdminSecurityHeadersMiddleware)

    cors_list = [o.strip() for o in (active_cfg.admin_cors_origins or "").split(",") if o.strip()]
    if cors_list:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=cors_list,
            allow_credentials=True,
            allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=["Content-Type", "Authorization", "X-Admin-Edge-Secret"],
        )

    @app.get(f"{_ADMIN_API_PREFIX}/health")
    def admin_health(request: Request):
        enforce_network_edge_gates(request, active_cfg)
        return {
            "status": "ok",
            "service": "nockbill-owner-admin-portal",
            "totp_required": bool((active_cfg.admin_totp_secret or "").strip()),
        }

    @app.post(f"{_ADMIN_API_PREFIX}/auth/login")
    def owner_login(
        payload: OwnerLoginRequest,
        request: Request,
        response: Response,
        db: Session = Depends(get_admin_db),
    ):
        enforce_network_edge_gates(request, active_cfg)
        client_ip = extract_client_ip(request)
        email_in = payload.email.strip().lower()
        bucket = f"{email_in}:{client_ip}"
        check_login_lockout(bucket)

        expected_email = active_cfg.admin_owner_email.strip().lower()
        email_ok = hmac.compare_digest(email_in, expected_email)

        if email_ok:
            pw_ok = verify_owner_password(payload.password, active_cfg.admin_owner_password_hash)
            totp_secret = (active_cfg.admin_totp_secret or "").strip()
            totp_ok = True if not totp_secret else verify_totp_code(totp_secret, payload.totp_code)
            if not (pw_ok and totp_ok):
                record_failed_login(bucket)
                record_platform_audit(
                    db,
                    admin_identity=email_in,
                    action=_LOGIN_ACTION_FAIL,
                    target_type="OwnerSession",
                    ip_address=client_ip,
                    reason="Invalid credentials or TOTP code",
                )
                db.commit()
                raise HTTPException(status_code=401, detail="Invalid owner credentials or authenticator code.")

            clear_failed_logins(bucket)
            session_jti = secrets.token_hex(16)
            session_mins = max(5, int(active_cfg.admin_session_minutes or 30))
            token = create_admin_token(active_cfg, expected_email, role="PLATFORM_OWNER", jti=session_jti)
            response.set_cookie(
                key=active_cfg.admin_cookie_name,
                value=token,
                httponly=True,
                secure=active_cfg.is_production,
                samesite="strict",
                max_age=max(300, session_mins * 60),
                path="/",
            )
            now_dt = datetime.now(timezone.utc)
            db.add(
                PlatformAdminSession(
                    jti=session_jti,
                    admin_email=expected_email,
                    admin_name=active_cfg.admin_owner_name,
                    role="PLATFORM_OWNER",
                    ip_address=client_ip,
                    user_agent=(request.headers.get("user-agent") or "Browser")[:255],
                    expires_at=now_dt + timedelta(minutes=session_mins),
                )
            )
            record_platform_audit(
                db,
                admin_identity=expected_email,
                action=_LOGIN_ACTION_OK,
                target_type="OwnerSession",
                ip_address=client_ip,
                details="Verified Platform Owner session issued",
            )
            db.commit()
            return {
                "authenticated": True,
                "email": expected_email,
                "name": active_cfg.admin_owner_name,
                "role": "PLATFORM_OWNER",
                "permissions": list(ALL_ADMIN_PERMISSIONS),
                "totp_enforced": bool(totp_secret),
            }

        # Delegated Admin / Staff login
        staff_user = (
            db.query(PlatformAdminUser)
            .filter(func.lower(PlatformAdminUser.email) == email_in)
            .first()
        )
        staff_pw_ok = bool(staff_user and staff_user.is_active and verify_owner_password(payload.password, staff_user.password_hash))
        staff_totp = (staff_user.totp_secret or "").strip() if staff_user else ""
        staff_totp_ok = True if not staff_totp else verify_totp_code(staff_totp, payload.totp_code)

        if not (staff_user and staff_pw_ok and staff_totp_ok):
            record_failed_login(bucket)
            record_platform_audit(
                db,
                admin_identity=email_in,
                action=_LOGIN_ACTION_FAIL,
                target_type="OwnerSession",
                ip_address=client_ip,
                reason="Invalid credentials, inactive user, or TOTP code",
            )
            db.commit()
            raise HTTPException(status_code=401, detail="Invalid credentials or authenticator code.")

        clear_failed_logins(bucket)
        now_dt = datetime.now(timezone.utc)
        staff_user.last_login_at = now_dt
        session_jti = secrets.token_hex(16)
        session_mins = max(5, int(active_cfg.admin_session_minutes or 30))
        token = create_admin_token(
            active_cfg, staff_user.email, role=staff_user.role, user_id=staff_user.id, jti=session_jti
        )
        response.set_cookie(
            key=active_cfg.admin_cookie_name,
            value=token,
            httponly=True,
            secure=active_cfg.is_production,
            samesite="strict",
            max_age=max(300, session_mins * 60),
            path="/",
        )
        db.add(
            PlatformAdminSession(
                jti=session_jti,
                admin_email=staff_user.email,
                admin_name=staff_user.full_name,
                role=staff_user.role,
                ip_address=client_ip,
                user_agent=(request.headers.get("user-agent") or "Browser")[:255],
                expires_at=now_dt + timedelta(minutes=session_mins),
            )
        )
        record_platform_audit(
            db,
            admin_identity=staff_user.email,
            action=_LOGIN_ACTION_OK,
            target_type="PlatformAdminUser",
            target_id=str(staff_user.id),
            ip_address=client_ip,
            details=f"Verified {staff_user.role} session issued",
        )
        db.commit()
        return {
            "authenticated": True,
            "email": staff_user.email,
            "name": staff_user.full_name,
            "role": staff_user.role,
            "permissions": parse_permissions(staff_user.permissions),
            "totp_enforced": bool(staff_totp),
        }

    @app.post(f"{_ADMIN_API_PREFIX}/auth/logout")
    def owner_logout(
        request: Request,
        response: Response,
        db: Session = Depends(get_admin_db),
    ):
        enforce_network_edge_gates(request, active_cfg)
        token = request.cookies.get(active_cfg.admin_cookie_name)
        actor = active_cfg.admin_owner_email
        if token:
            try:
                decoded_logout = decode_admin_token(token, active_cfg)
                actor = str(decoded_logout["email"])
                jti_logout = str(decoded_logout.get("jti") or "")
                if jti_logout:
                    db.query(PlatformAdminSession).filter(PlatformAdminSession.jti == jti_logout).update(
                        {"revoked_at": datetime.now(timezone.utc)}, synchronize_session=False
                    )
            except HTTPException:
                pass
        response.delete_cookie(key=active_cfg.admin_cookie_name, path="/")
        record_platform_audit(
            db,
            admin_identity=actor,
            action="OWNER_LOGOUT",
            target_type="OwnerSession",
            ip_address=extract_client_ip(request),
        )
        db.commit()
        return {"logged_out": True}

    @app.get(f"{_ADMIN_API_PREFIX}/auth/me")
    def owner_me(owner: Dict[str, Any] = Depends(require_owner)):
        return {
            "authenticated": True,
            "email": owner["email"],
            "name": owner["name"],
            "role": owner["role"],
            "permissions": owner["permissions"],
            "totp_required": bool((active_cfg.admin_totp_secret or "").strip()),
        }

    @app.get(f"{_ADMIN_API_PREFIX}/overview")
    def platform_overview(
        db: Session = Depends(get_admin_db),
        _owner: Dict[str, str] = Depends(require_owner),
    ):
        shops = db.query(ShopSettings).all()
        tickets = db.query(SupportTicket).all()
        total_users = db.query(func.count(User.id)).scalar() or 0
        total_sales_count = db.query(func.count(Sale.id)).scalar() or 0
        total_gmv = db.query(func.coalesce(func.sum(Sale.grand_total), 0)).scalar() or Decimal("0")

        open_tickets = [t for t in tickets if t.status not in ("RESOLVED", "CLOSED")]
        return {
            "total_shops": len(shops),
            "active_shops": sum(1 for s in shops if (s.subscription_status or "").upper() == "ACTIVE"),
            "trial_or_pending_shops": sum(
                1 for s in shops if (s.subscription_status or "").upper() in ("TRIAL", "PENDING")
            ),
            "suspended_or_expired_shops": sum(
                1 for s in shops if (s.subscription_status or "").upper() in ("SUSPENDED", "EXPIRED", "CANCELLED")
            ),
            "total_users": int(total_users),
            "total_bills": int(total_sales_count),
            "total_platform_gmv": float(Decimal(str(total_gmv)).quantize(Decimal("0.01"))),
            "total_tickets": len(tickets),
            "open_tickets": len(open_tickets),
            "unread_tickets": sum(1 for t in tickets if bool(t.unread_by_admin)),
            "urgent_tickets": sum(1 for t in open_tickets if (t.priority or "").upper() in ("URGENT", "HIGH")),
        }

    @app.get(f"{_ADMIN_API_PREFIX}/tickets")
    def admin_list_tickets(
        status: Optional[str] = Query(default=None),
        priority: Optional[str] = Query(default=None),
        search: Optional[str] = Query(default=None, max_length=120),
        db: Session = Depends(get_admin_db),
        _owner: Dict[str, Any] = Depends(require_permission("tickets")),
    ):
        tickets = (
            db.query(SupportTicket)
            .options(selectinload(SupportTicket.messages))
            .order_by(SupportTicket.unread_by_admin.desc(), SupportTicket.last_message_at.desc())
            .all()
        )
        shops = {s.id: s for s in db.query(ShopSettings).all()}
        rows = [_serialize_admin_ticket(t, shops.get(t.shop_id)) for t in tickets]

        if status and status.strip().upper() != "ALL":
            st = status.strip().upper()
            rows = [r for r in rows if (r["status"] or "").upper() == st]
        if priority and priority.strip().upper() != "ALL":
            pr = priority.strip().upper()
            rows = [r for r in rows if (r["priority"] or "").upper() == pr]
        if search and search.strip():
            q = search.strip().lower()
            rows = [
                r
                for r in rows
                if q in (r["ticket_number"] or "").lower()
                or q in (r["subject"] or "").lower()
                or q in (r["shop_name"] or "").lower()
                or q in (r["requester_name"] or "").lower()
                or q in (r["requester_phone"] or "").lower()
            ]
        return {"total": len(rows), "tickets": rows}

    @app.get(f"{_ADMIN_API_PREFIX}/tickets/{{ticket_id}}")
    def admin_get_ticket_detail(
        ticket_id: int,
        db: Session = Depends(get_admin_db),
        _owner: Dict[str, Any] = Depends(require_permission("tickets")),
    ):
        ticket = (
            db.query(SupportTicket)
            .options(selectinload(SupportTicket.messages))
            .filter(SupportTicket.id == ticket_id)
            .first()
        )
        if ticket is None:
            raise HTTPException(status_code=404, detail="Support ticket not found.")
        if ticket.unread_by_admin:
            ticket.unread_by_admin = False
            db.commit()
            db.refresh(ticket)

        shop = db.query(ShopSettings).filter(ShopSettings.id == ticket.shop_id).first()
        shop_sales_count = db.query(func.count(Sale.id)).filter(Sale.shop_id == ticket.shop_id).scalar() or 0
        shop_gmv = (
            db.query(func.coalesce(func.sum(Sale.grand_total), 0))
            .filter(Sale.shop_id == ticket.shop_id)
            .scalar()
            or Decimal("0")
        )
        shop_users_count = db.query(func.count(User.id)).filter(User.shop_id == ticket.shop_id).scalar() or 0

        data = _serialize_admin_ticket(ticket, shop)
        data["shop_dossier"] = {
            "shop_id": ticket.shop_id,
            "shop_name": getattr(shop, "shop_name", None) if shop else None,
            "proprietor_name": getattr(shop, "proprietor_name", None) if shop else None,
            "phone": getattr(shop, "phone", None) if shop else None,
            "email": getattr(shop, "email", None) if shop else None,
            "city": getattr(shop, "city", None) if shop else None,
            "state": getattr(shop, "state", None) if shop else None,
            "gstin": getattr(shop, "gstin", None) if shop else None,
            "subscription_status": getattr(shop, "subscription_status", None) if shop else None,
            "subscription_expires_at": _to_iso(getattr(shop, "subscription_expires_at", None) if shop else None),
            "bills_count": int(shop_sales_count),
            "total_gmv": float(Decimal(str(shop_gmv)).quantize(Decimal("0.01"))),
            "users_count": int(shop_users_count),
        }
        return data

    @app.post(f"{_ADMIN_API_PREFIX}/tickets/{{ticket_id}}/reply")
    def admin_reply_ticket(
        ticket_id: int,
        payload: AdminTicketReplyRequest,
        request: Request,
        db: Session = Depends(get_admin_db),
        owner: Dict[str, Any] = Depends(require_permission("tickets")),
    ):
        ticket = (
            db.query(SupportTicket)
            .options(selectinload(SupportTicket.messages))
            .filter(SupportTicket.id == ticket_id)
            .first()
        )
        if ticket is None:
            raise HTTPException(status_code=404, detail="Support ticket not found.")

        msg_text = payload.message.strip()
        if len(msg_text) < 2:
            raise HTTPException(status_code=400, detail="Reply message is too short.")

        now = datetime.now(timezone.utc)
        db.add(
            SupportTicketMessage(
                ticket_id=ticket.id,
                shop_id=ticket.shop_id,
                sender_type="PLATFORM_ADMIN",
                sender_name=owner.get("name") or active_cfg.admin_owner_name,
                message=msg_text,
                is_internal_note=bool(payload.is_internal_note),
            )
        )
        if payload.status and payload.status.strip().upper() in _ALLOWED_TICKET_STATUSES:
            ticket.status = payload.status.strip().upper()
        elif not payload.is_internal_note and ticket.status == "OPEN":
            ticket.status = "WAITING_ON_CUSTOMER"

        if ticket.status in ("RESOLVED", "CLOSED"):
            ticket.resolved_at = now
        ticket.unread_by_admin = False
        if not payload.is_internal_note:
            ticket.unread_by_customer = True
        ticket.last_message_at = now

        record_platform_audit(
            db,
            admin_identity=owner["email"],
            action="TICKET_INTERNAL_NOTE" if payload.is_internal_note else "TICKET_REPLY",
            target_type="SupportTicket",
            target_id=ticket.ticket_number,
            shop_id=ticket.shop_id,
            ip_address=extract_client_ip(request),
            details=f"status={ticket.status}",
        )
        db.commit()
        db.refresh(ticket)
        shop = db.query(ShopSettings).filter(ShopSettings.id == ticket.shop_id).first()
        return _serialize_admin_ticket(ticket, shop)

    @app.patch(f"{_ADMIN_API_PREFIX}/tickets/{{ticket_id}}")
    def admin_update_ticket(
        ticket_id: int,
        payload: AdminTicketUpdateRequest,
        request: Request,
        db: Session = Depends(get_admin_db),
        owner: Dict[str, Any] = Depends(require_permission("tickets")),
    ):
        ticket = (
            db.query(SupportTicket)
            .options(selectinload(SupportTicket.messages))
            .filter(SupportTicket.id == ticket_id)
            .first()
        )
        if ticket is None:
            raise HTTPException(status_code=404, detail="Support ticket not found.")

        if payload.status:
            st = payload.status.strip().upper()
            if st not in _ALLOWED_TICKET_STATUSES:
                raise HTTPException(status_code=400, detail="Invalid ticket status.")
            ticket.status = st
            ticket.resolved_at = datetime.now(timezone.utc) if st in ("RESOLVED", "CLOSED") else None
        if payload.priority:
            pr = payload.priority.strip().upper()
            if pr not in _ALLOWED_TICKET_PRIORITIES:
                raise HTTPException(status_code=400, detail="Invalid ticket priority.")
            ticket.priority = pr

        record_platform_audit(
            db,
            admin_identity=owner["email"],
            action="TICKET_UPDATE",
            target_type="SupportTicket",
            target_id=ticket.ticket_number,
            shop_id=ticket.shop_id,
            ip_address=extract_client_ip(request),
            reason=payload.reason,
            details=f"status={ticket.status}, priority={ticket.priority}",
        )
        db.commit()
        db.refresh(ticket)
        shop = db.query(ShopSettings).filter(ShopSettings.id == ticket.shop_id).first()
        return _serialize_admin_ticket(ticket, shop)

    @app.get(f"{_ADMIN_API_PREFIX}/shops")
    def admin_list_shops(
        search: Optional[str] = Query(default=None, max_length=120),
        db: Session = Depends(get_admin_db),
        _owner: Dict[str, Any] = Depends(require_permission("shops")),
    ):
        shops = db.query(ShopSettings).order_by(ShopSettings.id.desc()).all()
        users = db.query(User).all()
        tickets = db.query(SupportTicket).all()
        sales_rows = (
            db.query(
                Sale.shop_id,
                func.count(Sale.id),
                func.coalesce(func.sum(Sale.grand_total), 0),
            )
            .group_by(Sale.shop_id)
            .all()
        )
        sales_map = {
            row[0]: (int(row[1]), float(Decimal(str(row[2] or 0)).quantize(Decimal("0.01"))))
            for row in sales_rows
        }

        users_by_shop: Dict[int, int] = {}
        for u in users:
            if u.shop_id:
                users_by_shop[u.shop_id] = users_by_shop.get(u.shop_id, 0) + 1

        open_tickets_by_shop: Dict[int, int] = {}
        for t in tickets:
            if t.status not in ("RESOLVED", "CLOSED"):
                open_tickets_by_shop[t.shop_id] = open_tickets_by_shop.get(t.shop_id, 0) + 1

        out = []
        for s in shops:
            bill_cnt, gmv_val = sales_map.get(s.id, (0, 0.0))
            row = {
                "shop_id": s.id,
                "shop_name": s.shop_name,
                "proprietor_name": s.proprietor_name,
                "phone": s.phone,
                "email": s.email,
                "city": s.city,
                "state": s.state,
                "gstin": s.gstin,
                "subscription_status": s.subscription_status,
                "subscription_expires_at": _to_iso(s.subscription_expires_at),
                "users_count": users_by_shop.get(s.id, 0),
                "bills_count": bill_cnt,
                "total_gmv": gmv_val,
                "open_tickets": open_tickets_by_shop.get(s.id, 0),
            }
            if search and search.strip():
                q = search.strip().lower()
                haystack = " ".join(
                    str(v or "").lower()
                    for v in (s.shop_name, s.proprietor_name, s.phone, s.email, s.gstin, s.city)
                )
                if q not in haystack:
                    continue
            out.append(row)

        return {"total": len(out), "shops": out}

    @app.patch(f"{_ADMIN_API_PREFIX}/shops/{{shop_id}}/subscription")
    def admin_update_shop_subscription(
        shop_id: int,
        payload: AdminSubscriptionUpdateRequest,
        request: Request,
        db: Session = Depends(get_admin_db),
        owner: Dict[str, Any] = Depends(require_permission("shops")),
    ):
        totp_secret = (active_cfg.admin_totp_secret or "").strip()
        if totp_secret and not verify_totp_code(totp_secret, payload.totp_code):
            raise HTTPException(
                status_code=403,
                detail="Step-up TOTP verification failed for subscription mutation.",
            )

        next_status = payload.subscription_status.strip().upper()
        if next_status not in _ALLOWED_SUBSCRIPTION_STATUSES:
            raise HTTPException(status_code=400, detail="Unsupported subscription status.")

        shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
        if shop is None:
            raise HTTPException(status_code=404, detail="Shop not found.")

        old_status = shop.subscription_status
        shop.subscription_status = next_status
        if payload.subscription_expires_at:
            try:
                shop.subscription_expires_at = datetime.fromisoformat(payload.subscription_expires_at[:19])
            except ValueError:
                raise HTTPException(status_code=400, detail="Invalid ISO expiry date format.")

        db.query(User).filter(User.shop_id == shop_id).update(
            {"subscription_status": next_status},
            synchronize_session=False,
        )
        record_platform_audit(
            db,
            admin_identity=owner["email"],
            action="SHOP_SUBSCRIPTION_UPDATE",
            target_type="ShopSettings",
            target_id=str(shop_id),
            shop_id=shop_id,
            ip_address=extract_client_ip(request),
            reason=payload.reason.strip(),
            details=f"{old_status} -> {next_status}",
        )
        db.commit()
        return {
            "success": True,
            "shop_id": shop.id,
            "shop_name": shop.shop_name,
            "previous_status": old_status,
            "subscription_status": shop.subscription_status,
            "subscription_expires_at": _to_iso(shop.subscription_expires_at),
        }

    @app.get(f"{_ADMIN_API_PREFIX}/audit-logs")
    def admin_get_audit_logs(
        limit: int = Query(default=100, ge=1, le=500),
        db: Session = Depends(get_admin_db),
        _owner: Dict[str, Any] = Depends(require_permission("audit")),
    ):
        logs = (
            db.query(PlatformAuditLog)
            .order_by(PlatformAuditLog.created_at.desc(), PlatformAuditLog.id.desc())
            .limit(limit)
            .all()
        )
        return {
            "logs": [
                {
                    "id": row.id,
                    "admin_identity": row.admin_identity,
                    "action": row.action,
                    "target_type": row.target_type,
                    "target_id": row.target_id,
                    "shop_id": row.shop_id,
                    "ip_address": row.ip_address,
                    "reason": row.reason,
                    "details": row.details,
                    "created_at": _to_iso(row.created_at),
                }
                for row in logs
            ]
        }

    @app.get(f"{_ADMIN_API_PREFIX}/products")
    def admin_list_master_products(
        search: Optional[str] = Query(default=None, max_length=120),
        category: Optional[str] = Query(default=None, max_length=60),
        status_filter: Optional[str] = Query(default=None, alias="status", max_length=30),
        db: Session = Depends(get_admin_db),
        _owner: Dict[str, Any] = Depends(require_permission("products")),
    ):
        rows = (
            db.query(Product)
            .filter(Product.is_active == True)  # noqa: E712
            .order_by(Product.id.desc())
            .all()
        )
        groups: Dict[tuple, Dict[str, Any]] = {}
        for p in rows:
            clean_name = (p.product_name or "").strip()
            clean_cat = (p.category or "General").strip()
            clean_hsn = (p.hsn_code or "").strip()
            key = (clean_name.lower(), clean_hsn, clean_cat.lower())
            if key not in groups:
                groups[key] = {
                    "product_id": p.id,
                    "sku_code": p.product_code or f"PRD-{p.id}",
                    "product_name": clean_name,
                    "company_name": (p.company_name or "").strip() or "-",
                    "trade_name": (p.trade_name or "").strip() or "-",
                    "category": clean_cat,
                    "hsn_code": clean_hsn,
                    "gst_rate": float(Decimal(str(p.gst_rate or 0)).quantize(Decimal("0.01"))),
                    "barcode": (p.barcode or "").strip() or "-",
                    "unit": (p.unit or "Units").strip(),
                    "shop_ids": set(),
                    "prices": [],
                    "total_stock": Decimal("0"),
                    "batch_tracked": False,
                }
            g = groups[key]
            g["shop_ids"].add(p.shop_id)
            if p.selling_price is not None:
                g["prices"].append(Decimal(str(p.selling_price)))
            g["total_stock"] += Decimal(str(p.current_stock or 0))
            if p.batch_number or p.expiry_date:
                g["batch_tracked"] = True

        master_items = []
        verified_count = 0
        pending_count = 0
        form_o_count = 0
        for g in groups.values():
            hsn_digits = "".join(ch for ch in g["hsn_code"] if ch.isdigit())
            is_verified = 4 <= len(hsn_digits) <= 8
            is_form_o = g["category"].upper() in _FORM_O_CATEGORIES
            if is_verified:
                verified_count += 1
            else:
                pending_count += 1
            if is_form_o:
                form_o_count += 1
            avg_price = (
                (sum(g["prices"], Decimal("0")) / Decimal(len(g["prices"]))).quantize(Decimal("0.01"))
                if g["prices"]
                else Decimal("0.00")
            )
            master_items.append(
                {
                    "product_id": g["product_id"],
                    "sku_code": g["sku_code"],
                    "product_name": g["product_name"],
                    "company_name": g["company_name"],
                    "trade_name": g["trade_name"],
                    "category": g["category"],
                    "hsn_code": g["hsn_code"] or "-",
                    "gst_rate": g["gst_rate"],
                    "barcode": g["barcode"],
                    "unit": g["unit"],
                    "status": "VERIFIED" if is_verified else "PENDING",
                    "form_o_regulated": is_form_o,
                    "batch_tracked": g["batch_tracked"],
                    "shop_adoption": len(g["shop_ids"]),
                    "avg_mrp": float(avg_price),
                    "total_stock": float(g["total_stock"].quantize(Decimal("0.01"))),
                }
            )

        filtered = master_items
        if category and category.strip().upper() != "ALL":
            cat_q = category.strip().lower()
            filtered = [item for item in filtered if cat_q in item["category"].lower()]
        if status_filter and status_filter.strip().upper() != "ALL":
            st_q = status_filter.strip().upper()
            filtered = [item for item in filtered if item["status"] == st_q]
        if search and search.strip():
            q = search.strip().lower()
            filtered = [
                item
                for item in filtered
                if q in item["product_name"].lower()
                or q in item["sku_code"].lower()
                or q in item["hsn_code"].lower()
                or q in item["barcode"].lower()
                or q in item["company_name"].lower()
                or q in item["category"].lower()
            ]

        return {
            "total": len(filtered),
            "summary": {
                "total_master_skus": len(master_items),
                "verified_hsn_count": verified_count,
                "pending_hsn_count": pending_count,
                "form_o_count": form_o_count,
            },
            "products": filtered[:250],
        }

    @app.patch(f"{_ADMIN_API_PREFIX}/products/{{product_id}}")
    def admin_update_master_product(
        product_id: int,
        payload: AdminProductSpecUpdateRequest,
        request: Request,
        db: Session = Depends(get_admin_db),
        owner: Dict[str, Any] = Depends(require_permission("products")),
    ):
        product = db.query(Product).filter(Product.id == product_id).first()
        if product is None:
            raise HTTPException(status_code=404, detail="Product SKU not found.")

        targets = [product]
        if payload.sync_matching and product.product_name:
            targets = (
                db.query(Product)
                .filter(func.lower(Product.product_name) == product.product_name.strip().lower())
                .all()
            )

        changes = []
        for target in targets:
            if payload.hsn_code is not None:
                target.hsn_code = payload.hsn_code.strip()
            if payload.gst_rate is not None:
                target.gst_rate = payload.gst_rate
            if payload.category is not None and payload.category.strip():
                target.category = payload.category.strip()

        if payload.hsn_code is not None:
            changes.append(f"hsn={payload.hsn_code.strip()}")
        if payload.gst_rate is not None:
            changes.append(f"gst={payload.gst_rate}%")
        if payload.category is not None and payload.category.strip():
            changes.append(f"category={payload.category.strip()}")

        record_platform_audit(
            db,
            admin_identity=owner["email"],
            action="MASTER_PRODUCT_SYNC" if payload.sync_matching else "MASTER_PRODUCT_UPDATE",
            target_type="Product",
            target_id=str(product.id),
            shop_id=product.shop_id,
            ip_address=extract_client_ip(request),
            reason=(payload.reason or "Master catalog compliance standardization").strip(),
            details=f"updated_rows={len(targets)}; " + ", ".join(changes),
        )
        db.commit()
        return {
            "success": True,
            "product_id": product.id,
            "product_name": product.product_name,
            "updated_count": len(targets),
            "hsn_code": product.hsn_code,
            "gst_rate": float(Decimal(str(product.gst_rate or 0)).quantize(Decimal("0.01"))),
            "category": product.category,
        }

    register_admin_extension_routes(
        app,
        get_admin_db=get_admin_db,
        require_permission=require_permission,
        active_cfg=active_cfg,
    )
    register_admin_ops_routes(
        app,
        get_admin_db=get_admin_db,
        require_permission=require_permission,
    )

    if _ADMIN_FRONTEND_DIR.exists():
        app.mount("/static", StaticFiles(directory=str(_ADMIN_FRONTEND_DIR)), name="admin_static")

        @app.get("/")
        def serve_admin_portal(request: Request):
            enforce_network_edge_gates(request, active_cfg)
            return FileResponse(str(_ADMIN_FRONTEND_DIR / "index.html"))

    return app


app = create_admin_app()
