"""
Customer Support Ticket Router (Tenant-Scoped).

Allows authenticated store users (owners & staff) to raise support requests, track replies
from the NockBill Support Team, and post follow-up messages.
Ticket resolution/closure is controlled exclusively by the company owner in `admin-console`,
and internal admin notes (`is_internal_note=True`) are strictly filtered out of every customer response.
"""
from datetime import datetime, timezone
import secrets
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, selectinload

from app.database.base import get_db
from app.models.models import (
    BroadcastReadReceipt,
    PlatformBroadcast,
    ShopSettings,
    SupportTicket,
    SupportTicketMessage,
    User,
)
from app.services.support_ai import (
    answer_support_question,
    get_docs_catalog,
    has_ticket_status_intent,
)
from app.utils.auth import get_current_user, get_user_shop_id
from app.utils.helpers import sanitize_text
from app.utils.rate_limit import enforce_rate_limit

router = APIRouter(prefix="/api/support", tags=["Customer Support Tickets"])

_ALLOWED_CATEGORIES = {"BILLING", "GST_REPORTS", "WHATSAPP", "SUBSCRIPTION", "INVENTORY", "HARDWARE", "OTHER"}
_ALLOWED_PRIORITIES = {"LOW", "MEDIUM", "HIGH", "URGENT"}
_ALLOWED_CONTACTS = {"WHATSAPP", "CALL", "IN_APP", "EMAIL"}
_STATUS_OPEN = "OPEN"
_STATUS_RESOLVED = "RESOLVED"
_STATUS_CLOSED = "CLOSED"
_SENDER_CUSTOMER = "CUSTOMER"
_ASSISTANT_RATE_LIMIT = 30
_ASSISTANT_RATE_WINDOW = 300


class SupportTicketCreateRequest(BaseModel):
    subject: str = Field(..., min_length=4, max_length=200)
    description: str = Field(..., min_length=8, max_length=3000)
    category: str = Field(default="BILLING", max_length=40)
    priority: str = Field(default="MEDIUM", max_length=20)
    requester_phone: Optional[str] = Field(default=None, max_length=25)
    preferred_contact: str = Field(default="WHATSAPP", max_length=20)


class SupportTicketReplyRequest(BaseModel):
    message: str = Field(..., min_length=2, max_length=3000)


class SupportAssistantTurn(BaseModel):
    role: str = Field(default="user", max_length=20)
    content: str = Field(default="", max_length=1500)


class SupportAssistantRequest(BaseModel):
    question: str = Field(..., min_length=3, max_length=1000)
    history: List[SupportAssistantTurn] = Field(default_factory=list, max_length=10)


def _to_iso(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    aware = dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt
    return aware.isoformat()


def _serialize_customer_message(msg: SupportTicketMessage) -> Dict[str, Any]:
    return {
        "id": msg.id,
        "ticket_id": msg.ticket_id,
        "sender_type": msg.sender_type,
        "sender_name": msg.sender_name,
        "message": msg.message,
        "created_at": _to_iso(msg.created_at),
    }


def _serialize_customer_ticket(ticket: SupportTicket) -> Dict[str, Any]:
    visible_messages = [
        _serialize_customer_message(m)
        for m in (ticket.messages or [])
        if not bool(m.is_internal_note)
    ]
    return {
        "id": ticket.id,
        "ticket_number": ticket.ticket_number,
        "shop_id": ticket.shop_id,
        "requester_name": ticket.requester_name,
        "requester_phone": ticket.requester_phone,
        "requester_email": ticket.requester_email,
        "preferred_contact": ticket.preferred_contact,
        "category": ticket.category,
        "priority": ticket.priority,
        "status": ticket.status,
        "subject": ticket.subject,
        "description": ticket.description,
        "unread_by_customer": bool(ticket.unread_by_customer),
        "last_message_at": _to_iso(ticket.last_message_at),
        "resolved_at": _to_iso(ticket.resolved_at),
        "created_at": _to_iso(ticket.created_at),
        "message_count": len(visible_messages),
        "messages": visible_messages,
    }


def _generate_ticket_number(db: Session) -> str:
    prefix = f"SUP-{datetime.now(timezone.utc).strftime('%Y%m')}"
    for _ in range(8):
        suffix = f"{secrets.randbelow(9000) + 1000}"
        candidate = f"{prefix}-{suffix}"
        if not db.query(SupportTicket.id).filter(SupportTicket.ticket_number == candidate).first():
            return candidate
    return f"{prefix}-{int(datetime.now(timezone.utc).timestamp()) % 100000}"


@router.get("/tickets")
def list_my_support_tickets(
    status: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None, max_length=120),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List support tickets for the authenticated shop."""
    shop_id = get_user_shop_id(current_user)
    tickets = (
        db.query(SupportTicket)
        .options(selectinload(SupportTicket.messages))
        .filter(SupportTicket.shop_id == shop_id)
        .order_by(SupportTicket.last_message_at.desc(), SupportTicket.id.desc())
        .all()
    )

    open_count = sum(1 for t in tickets if t.status not in (_STATUS_RESOLVED, _STATUS_CLOSED))
    unread_replies_count = sum(1 for t in tickets if bool(t.unread_by_customer))

    filtered = tickets
    if status and status.strip().upper() != "ALL":
        target_status = status.strip().upper()
        filtered = [t for t in filtered if (t.status or "").upper() == target_status]
    if search and search.strip():
        q = search.strip().lower()
        filtered = [
            t
            for t in filtered
            if q in (t.subject or "").lower()
            or q in (t.ticket_number or "").lower()
            or q in (t.description or "").lower()
            or q in (t.category or "").lower()
        ]

    return {
        "total": len(filtered),
        "open_count": open_count,
        "unread_replies_count": unread_replies_count,
        "tickets": [_serialize_customer_ticket(t) for t in filtered],
    }


@router.post("/tickets", status_code=201)
def create_support_ticket(
    payload: SupportTicketCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a new support ticket routed to the isolated Platform Owner Admin Portal."""
    shop_id = get_user_shop_id(current_user)
    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()

    clean_subject = sanitize_text(payload.subject, 200)
    clean_desc = sanitize_text(payload.description, 3000)
    if not clean_subject or len(clean_subject) < 4:
        raise HTTPException(status_code=400, detail="Subject must be at least 4 characters.")
    if not clean_desc or len(clean_desc) < 8:
        raise HTTPException(status_code=400, detail="Description must be at least 8 characters.")

    cat = (payload.category or "BILLING").strip().upper()
    if cat not in _ALLOWED_CATEGORIES:
        cat = "OTHER"
    prio = (payload.priority or "MEDIUM").strip().upper()
    if prio not in _ALLOWED_PRIORITIES:
        prio = "MEDIUM"
    contact = (payload.preferred_contact or "WHATSAPP").strip().upper()
    if contact not in _ALLOWED_CONTACTS:
        contact = "WHATSAPP"

    raw_phone = payload.requester_phone or current_user.phone or (getattr(shop, "phone", None) if shop else None)
    clean_phone = sanitize_text(raw_phone, 25) if raw_phone else None
    req_name = sanitize_text(current_user.name or current_user.username, 200) or current_user.username
    req_email = sanitize_text(current_user.email or (getattr(shop, "email", None) if shop else None), 150)

    now = datetime.now(timezone.utc)
    ticket = SupportTicket(
        ticket_number=_generate_ticket_number(db),
        shop_id=shop_id,
        created_by=current_user.id,
        requester_name=req_name,
        requester_phone=clean_phone,
        requester_email=req_email,
        preferred_contact=contact,
        category=cat,
        priority=prio,
        status=_STATUS_OPEN,
        subject=clean_subject,
        description=clean_desc,
        unread_by_admin=True,
        unread_by_customer=False,
        last_message_at=now,
    )
    db.add(ticket)
    db.flush()

    initial_msg = SupportTicketMessage(
        ticket_id=ticket.id,
        shop_id=shop_id,
        sender_type=_SENDER_CUSTOMER,
        sender_name=req_name,
        message=clean_desc,
        is_internal_note=False,
    )
    db.add(initial_msg)
    db.commit()
    db.refresh(ticket)
    return _serialize_customer_ticket(ticket)


@router.get("/docs")
def get_support_documentation(
    search: Optional[str] = Query(default=None, max_length=120),
    current_user: User = Depends(get_current_user),
):
    """Return comprehensive NockBill feature documentation & FAQs for the in-app Docs center."""
    _ = current_user
    return get_docs_catalog(search)


@router.post("/assistant")
def ask_support_assistant(
    payload: SupportAssistantRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Docs-grounded Support Chatbot endpoint.
    Checks shop rate limit, optionally attaches customer-visible ticket statuses
    (strictly excluding internal admin notes), releases the DB connection before any
    external LLM call, and returns actionable Docs steps + 1-click Admin escalation metadata.
    """
    _ = request
    shop_id = get_user_shop_id(current_user)
    enforce_rate_limit(
        db=db,
        action="support_assistant",
        key=f"shop:{shop_id}:user:{current_user.id}",
        limit=_ASSISTANT_RATE_LIMIT,
        window_seconds=_ASSISTANT_RATE_WINDOW,
    )

    ticket_snapshots: List[Dict[str, Any]] = []
    if has_ticket_status_intent(payload.question):
        recent_tickets = (
            db.query(SupportTicket)
            .filter(SupportTicket.shop_id == shop_id)
            .order_by(SupportTicket.last_message_at.desc(), SupportTicket.id.desc())
            .limit(5)
            .all()
        )
        ticket_snapshots = [
            {
                "id": t.id,
                "ticket_number": t.ticket_number,
                "status": t.status,
                "priority": t.priority,
                "category": t.category,
                "subject": t.subject,
                "unread_by_customer": bool(t.unread_by_customer),
                "last_message_at": _to_iso(t.last_message_at),
            }
            for t in recent_tickets
        ]

    # Release DB connection before external Gemini/Groq network I/O
    db.close()

    history_dicts = [
        {"role": turn.role, "content": turn.content}
        for turn in payload.history[-6:]
    ]
    return answer_support_question(
        question=payload.question,
        history=history_dicts,
        shop_tickets=ticket_snapshots,
    )


@router.get("/broadcasts/active")
def get_active_broadcasts_for_shop(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return active platform announcements targeted to the authenticated shop."""
    shop_id = get_user_shop_id(current_user)
    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
    shop_state = (getattr(shop, "state", None) or "").strip().lower()
    shop_plan = (getattr(shop, "subscription_status", None) or "ACTIVE").strip().upper()

    broadcasts = (
        db.query(PlatformBroadcast)
        .filter(PlatformBroadcast.status == "ACTIVE")
        .order_by(PlatformBroadcast.created_at.desc())
        .all()
    )
    acked_ids = {
        r.broadcast_id
        for r in db.query(BroadcastReadReceipt.broadcast_id)
        .filter(BroadcastReadReceipt.shop_id == shop_id)
        .all()
    }
    matched = []
    for b in broadcasts:
        t_state = (b.target_state or "ALL").strip().lower()
        t_plan = (b.target_plan or "ALL").strip().upper()
        if t_state != "all" and shop_state != t_state:
            continue
        if t_plan != "ALL" and shop_plan != t_plan:
            continue
        matched.append(
            {
                "id": b.id,
                "title": b.title,
                "message": b.message,
                "display_type": b.display_type,
                "acknowledged": b.id in acked_ids,
                "created_at": _to_iso(b.created_at),
            }
        )
    return {"broadcasts": matched}


@router.post("/broadcasts/{broadcast_id}/ack")
def acknowledge_broadcast(
    broadcast_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Record a real shop read/acknowledgment receipt for a platform broadcast."""
    shop_id = get_user_shop_id(current_user)
    broadcast = db.query(PlatformBroadcast).filter(PlatformBroadcast.id == broadcast_id).first()
    if broadcast is None:
        raise HTTPException(status_code=404, detail="Broadcast not found.")
    existing = (
        db.query(BroadcastReadReceipt)
        .filter(
            BroadcastReadReceipt.broadcast_id == broadcast_id,
            BroadcastReadReceipt.shop_id == shop_id,
        )
        .first()
    )
    if existing is None:
        db.add(BroadcastReadReceipt(broadcast_id=broadcast_id, shop_id=shop_id))
        db.commit()
    return {"acknowledged": True, "broadcast_id": broadcast_id}


def _get_tenant_ticket_or_404(db: Session, ticket_id: int, shop_id: int) -> SupportTicket:
    ticket = (
        db.query(SupportTicket)
        .options(selectinload(SupportTicket.messages))
        .filter(SupportTicket.id == ticket_id, SupportTicket.shop_id == shop_id)
        .first()
    )
    if ticket is None:
        raise HTTPException(status_code=404, detail="Support ticket not found.")
    return ticket


@router.get("/tickets/{ticket_id}")
def get_support_ticket_detail(
    ticket_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Fetch full customer-visible ticket thread and clear unread customer reply badge."""
    shop_id = get_user_shop_id(current_user)
    ticket = _get_tenant_ticket_or_404(db, ticket_id, shop_id)
    if ticket.unread_by_customer:
        ticket.unread_by_customer = False
        db.commit()
        db.refresh(ticket)
    return _serialize_customer_ticket(ticket)


@router.post("/tickets/{ticket_id}/messages")
def reply_to_support_ticket(
    ticket_id: int,
    payload: SupportTicketReplyRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Post a customer follow-up message on an existing ticket."""
    shop_id = get_user_shop_id(current_user)
    ticket = _get_tenant_ticket_or_404(db, ticket_id, shop_id)

    clean_msg = sanitize_text(payload.message, 3000)
    if not clean_msg or len(clean_msg) < 2:
        raise HTTPException(status_code=400, detail="Reply message is too short.")

    now = datetime.now(timezone.utc)
    sender_name = sanitize_text(current_user.name or current_user.username, 150) or current_user.username
    db.add(SupportTicketMessage(
        ticket_id=ticket.id,
        shop_id=shop_id,
        sender_type=_SENDER_CUSTOMER,
        sender_name=sender_name,
        message=clean_msg,
        is_internal_note=False,
    ))
    if ticket.status in ("WAITING_ON_CUSTOMER", _STATUS_RESOLVED, _STATUS_CLOSED):
        ticket.status = _STATUS_OPEN
        ticket.resolved_at = None
    ticket.unread_by_admin = True
    ticket.unread_by_customer = False
    ticket.last_message_at = now
    db.commit()
    db.refresh(ticket)
    return _serialize_customer_ticket(ticket)


@router.get("/docs")
def get_support_documentation(
    search: Optional[str] = Query(default=None, max_length=120),
    current_user: User = Depends(get_current_user),
):
    """Return comprehensive NockBill feature documentation & FAQs for the in-app Docs center."""
    _ = current_user
    return get_docs_catalog(search)


@router.post("/assistant")
def ask_support_assistant(
    payload: SupportAssistantRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Docs-grounded Support Chatbot endpoint.
    Checks shop rate limit, optionally attaches customer-visible ticket statuses
    (strictly excluding internal admin notes), releases the DB connection before any
    external LLM call, and returns actionable Docs steps + 1-click Admin escalation metadata.
    """
    _ = request
    shop_id = get_user_shop_id(current_user)
    enforce_rate_limit(
        db=db,
        action="support_assistant",
        key=f"shop:{shop_id}:user:{current_user.id}",
        limit=_ASSISTANT_RATE_LIMIT,
        window_seconds=_ASSISTANT_RATE_WINDOW,
    )

    ticket_snapshots: List[Dict[str, Any]] = []
    if has_ticket_status_intent(payload.question):
        recent_tickets = (
            db.query(SupportTicket)
            .filter(SupportTicket.shop_id == shop_id)
            .order_by(SupportTicket.last_message_at.desc(), SupportTicket.id.desc())
            .limit(5)
            .all()
        )
        ticket_snapshots = [
            {
                "id": t.id,
                "ticket_number": t.ticket_number,
                "status": t.status,
                "priority": t.priority,
                "category": t.category,
                "subject": t.subject,
                "unread_by_customer": bool(t.unread_by_customer),
                "last_message_at": _to_iso(t.last_message_at),
            }
            for t in recent_tickets
        ]

    # Release DB connection before external Gemini/Groq network I/O
    db.close()

    history_dicts = [
        {"role": turn.role, "content": turn.content}
        for turn in payload.history[-6:]
    ]
    return answer_support_question(
        question=payload.question,
        history=history_dicts,
        shop_tickets=ticket_snapshots,
    )


@router.get("/broadcasts/active")
def get_active_broadcasts_for_shop(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return active platform announcements targeted to the authenticated shop."""
    shop_id = get_user_shop_id(current_user)
    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
    shop_state = (getattr(shop, "state", None) or "").strip().lower()
    shop_plan = (getattr(shop, "subscription_status", None) or "ACTIVE").strip().upper()

    broadcasts = (
        db.query(PlatformBroadcast)
        .filter(PlatformBroadcast.status == "ACTIVE")
        .order_by(PlatformBroadcast.created_at.desc())
        .all()
    )
    acked_ids = {
        r.broadcast_id
        for r in db.query(BroadcastReadReceipt.broadcast_id)
        .filter(BroadcastReadReceipt.shop_id == shop_id)
        .all()
    }
    matched = []
    for b in broadcasts:
        t_state = (b.target_state or "ALL").strip().lower()
        t_plan = (b.target_plan or "ALL").strip().upper()
        if t_state != "all" and shop_state != t_state:
            continue
        if t_plan != "ALL" and shop_plan != t_plan:
            continue
        matched.append(
            {
                "id": b.id,
                "title": b.title,
                "message": b.message,
                "display_type": b.display_type,
                "acknowledged": b.id in acked_ids,
                "created_at": _to_iso(b.created_at),
            }
        )
    return {"broadcasts": matched}


@router.post("/broadcasts/{broadcast_id}/ack")
def acknowledge_broadcast(
    broadcast_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Record a real shop read/acknowledgment receipt for a platform broadcast."""
    shop_id = get_user_shop_id(current_user)
    broadcast = db.query(PlatformBroadcast).filter(PlatformBroadcast.id == broadcast_id).first()
    if broadcast is None:
        raise HTTPException(status_code=404, detail="Broadcast not found.")
    existing = (
        db.query(BroadcastReadReceipt)
        .filter(
            BroadcastReadReceipt.broadcast_id == broadcast_id,
            BroadcastReadReceipt.shop_id == shop_id,
        )
        .first()
    )
    if existing is None:
        db.add(BroadcastReadReceipt(broadcast_id=broadcast_id, shop_id=shop_id))
        db.commit()
    return {"acknowledged": True, "broadcast_id": broadcast_id}
