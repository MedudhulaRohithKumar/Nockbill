"""
Farmers Info Directory, Hover Intelligence, Direct WhatsApp Messaging & AI Purchase Predictions Router.

All queries and mutations are strictly tenant-scoped by `current_user.shop_id`.
"""
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, selectinload

from app.database.base import get_db
from app.models.models import (
    AuditAction,
    AuditLog,
    KhataPayment,
    Product,
    Sale,
    SalesReturn,
    ShopSettings,
    User,
    WhatsAppPhoneStatus,
)
from app.routers.khata import (
    _extract_credit_component,
    _extract_credit_return_component,
    _extract_crops_and_molecules,
)
from app.services.farmer_ai_service import (
    analyze_farmer_purchases_and_predict,
    compute_farmer_cadence_and_quick_prediction,
)
from app.services.whatsapp_service import (
    normalize_indian_phone,
    send_text_message_via_whatsapp,
)
from app.utils.auth import (
    get_current_user,
    get_effective_permissions,
    get_user_shop_id,
    is_owner,
)
from app.utils.helpers import sanitize_text

router = APIRouter(prefix="/api/farmers", tags=["Farmers Info & AI Insights"])

_DEC_ZERO = Decimal("0.00")
_REQUIRED_MODULES = {"billing", "khata", "reports", "whatsapp_broadcast"}
_DEFAULT_WALKIN_NAMES = {"walk-in customer", "walkin customer", "counter customer", "customer", "walk-in"}
_SEGMENT_ALL = "all"
_SEGMENT_TOP_BUYERS = "top_buyers"
_SEGMENT_KHATA_DUE = "khata_due"
_SEGMENT_REORDER_DUE = "reorder_due"
_SEGMENT_WA_READY = "wa_ready"
_SEGMENT_WA_UNSUPPORTED = "wa_unsupported"
_URGENCY_REORDER_SET = {"DUE_NOW", "UPCOMING", "AT_RISK"}
_KEY_CUSTOMER_NAME = "customer_name"
_KEY_CUSTOMER_PHONE = "customer_phone"
_KEY_OUTSTANDING = "outstanding_balance"
_KEY_WA_UNSUPPORTED = "whatsapp_unsupported"
_KEY_TOTAL_SPEND = "total_spend"
_ERR_FARMER_NOT_FOUND = "Farmer not found in this shop."


class FarmerWhatsAppSendRequest(BaseModel):
    message: str = Field(..., min_length=2, max_length=1200)
    phone: Optional[str] = Field(default=None, max_length=25)
    force: bool = False


class FarmerCropsUpdateRequest(BaseModel):
    crops: List[str] = Field(default_factory=list, max_length=25)


def _require_farmers_access(current_user: User = Depends(get_current_user)) -> User:
    """Allow store owners or staff with billing, khata, reports, or WhatsApp broadcast permissions."""
    if is_owner(current_user):
        return current_user
    perms = get_effective_permissions(current_user)
    if any(perms.get(mod) for mod in _REQUIRED_MODULES):
        return current_user
    raise HTTPException(
        status_code=403,
        detail="Access denied. Farmers Info requires Billing, Khata, Reports, or WhatsApp permission.",
    )


def _derive_farmer_key(sale: Sale) -> Optional[str]:
    clean_phone = normalize_indian_phone(sale.customer_phone)
    if clean_phone:
        return clean_phone
    clean_name = " ".join((sale.customer_name or "").strip().split())
    if not clean_name or clean_name.lower() in _DEFAULT_WALKIN_NAMES:
        return None
    return f"name:{clean_name.lower()}"


def _to_utc_iso(dt: Optional[datetime]) -> str:
    if dt is None:
        return datetime.now(timezone.utc).isoformat()
    aware = dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt
    return aware.isoformat()


def _build_farmer_directory(
    db: Session,
    shop_id: int,
) -> tuple[List[Dict[str, Any]], Dict[str, List[Sale]], List[Product]]:
    """Aggregate all tenant farmers with purchase totals, Khata balance, crops, molecules, & cadence."""
    sales = (
        db.query(Sale)
        .options(selectinload(Sale.items), selectinload(Sale.creator))
        .filter(Sale.shop_id == shop_id)
        .order_by(Sale.sale_date.desc())
        .all()
    )
    sales_returns = (
        db.query(SalesReturn)
        .filter(SalesReturn.shop_id == shop_id)
        .all()
    )
    khata_payments = (
        db.query(KhataPayment)
        .filter(KhataPayment.shop_id == shop_id, KhataPayment.ledger_type == "CUSTOMER")
        .all()
    )
    products = (
        db.query(Product)
        .filter(Product.shop_id == shop_id, Product.is_active == True)
        .all()
    )
    wa_statuses = (
        db.query(WhatsAppPhoneStatus)
        .filter(WhatsAppPhoneStatus.shop_id == shop_id)
        .all()
    )

    product_map = {p.id: p for p in products}
    wa_by_phone = {w.phone: w for w in wa_statuses}

    returns_by_sale_id: Dict[int, Decimal] = {}
    for ret in sales_returns:
        returns_by_sale_id[ret.sale_id] = (
            returns_by_sale_id.get(ret.sale_id, _DEC_ZERO) + _extract_credit_return_component(ret)
        )

    paid_by_phone: Dict[str, Decimal] = {}
    paid_by_name: Dict[str, Decimal] = {}
    for kp in khata_payments:
        amt = Decimal(str(kp.amount or 0))
        p_phone = normalize_indian_phone(kp.party_phone)
        if p_phone:
            paid_by_phone[p_phone] = paid_by_phone.get(p_phone, _DEC_ZERO) + amt
        else:
            clean_party = " ".join((kp.party_name or "").strip().lower().split())
            if clean_party:
                paid_by_name[clean_party] = paid_by_name.get(clean_party, _DEC_ZERO) + amt

    grouped_sales: Dict[str, List[Sale]] = {}
    for s in sales:
        key = _derive_farmer_key(s)
        if not key:
            continue
        grouped_sales.setdefault(key, []).append(s)

    directory: List[Dict[str, Any]] = []
    for farmer_key, f_sales in grouped_sales.items():
        # f_sales is ordered sale_date DESC
        latest_sale = f_sales[0]
        oldest_sale = f_sales[-1]
        is_phone_key = not farmer_key.startswith("name:")
        clean_phone = farmer_key if is_phone_key else ""

        display_name = next(
            (
                (s.customer_name or "").strip()
                for s in f_sales
                if (s.customer_name or "").strip()
                and (s.customer_name or "").strip().lower() not in _DEFAULT_WALKIN_NAMES
            ),
            (latest_sale.customer_name or "Valued Farmer").strip(),
        )
        address = next(((s.customer_address or "").strip() for s in f_sales if (s.customer_address or "").strip()), None)
        aadhar = next(((s.customer_aadhar or "").strip() for s in f_sales if (s.customer_aadhar or "").strip()), None)
        gstin = next(((s.customer_gstin or "").strip() for s in f_sales if (s.customer_gstin or "").strip()), None)

        total_spend = sum((Decimal(str(s.grand_total or 0)) for s in f_sales), _DEC_ZERO)
        total_credit = sum((_extract_credit_component(s) for s in f_sales), _DEC_ZERO)
        total_credit_ret = sum((returns_by_sale_id.get(s.id, _DEC_ZERO) for s in f_sales), _DEC_ZERO)

        if is_phone_key:
            total_paid = paid_by_phone.get(clean_phone, _DEC_ZERO)
        else:
            total_paid = paid_by_name.get(display_name.lower(), _DEC_ZERO)

        outstanding = max(_DEC_ZERO, total_credit - total_credit_ret - total_paid)
        bill_count = len(f_sales)
        avg_bill = (total_spend / bill_count).quantize(Decimal("0.01")) if bill_count else _DEC_ZERO

        crops, used_molecules = _extract_crops_and_molecules(f_sales, product_map)
        cadence = compute_farmer_cadence_and_quick_prediction(
            sales=f_sales,
            crops=crops,
            used_molecules=used_molecules,
            outstanding_balance=outstanding,
            total_spend=total_spend,
        )

        # Top purchased products summary
        top_prod_acc: Dict[str, Dict[str, Any]] = {}
        for s in f_sales:
            for it in (s.items or []):
                p_name = (it.product_name or "").strip()
                if not p_name:
                    continue
                pkey = p_name.lower()
                qty_f = float(it.quantity or 0)
                spend_f = float(it.total or 0)
                if pkey not in top_prod_acc:
                    top_prod_acc[pkey] = {
                        "product_id": it.product_id,
                        "product_name": p_name,
                        "purchase_count": 1,
                        "total_qty": round(qty_f, 2),
                        _KEY_TOTAL_SPEND: round(spend_f, 2),
                    }
                else:
                    top_prod_acc[pkey]["purchase_count"] += 1
                    top_prod_acc[pkey]["total_qty"] = round(top_prod_acc[pkey]["total_qty"] + qty_f, 2)
                    top_prod_acc[pkey][_KEY_TOTAL_SPEND] = round(top_prod_acc[pkey][_KEY_TOTAL_SPEND] + spend_f, 2)

        top_products = sorted(
            top_prod_acc.values(),
            key=lambda x: (-x["purchase_count"], -x[_KEY_TOTAL_SPEND]),
        )[:5]

        recent_sales = [
            {
                "id": s.id,
                "invoice_number": s.invoice_number,
                "sale_date": _to_utc_iso(s.sale_date),
                "payment_method": s.payment_method.value if hasattr(s.payment_method, "value") else str(s.payment_method),
                "grand_total": float(s.grand_total or 0),
                "invoice_pdf_url": f"/api/invoices/{s.id}/pdf",
                "items": [
                    {
                        "product_id": it.product_id,
                        "product_name": it.product_name,
                        "trade_name": it.trade_name,
                        "quantity": float(it.quantity or 0),
                        "unit": it.unit,
                        "total": float(it.total or 0),
                    }
                    for it in (s.items or [])
                ],
            }
            for s in f_sales[:50]
        ]

        wa_row = wa_by_phone.get(clean_phone) if clean_phone else None
        is_wa_unsupported = bool(wa_row is not None and wa_row.status == "UNSUPPORTED")
        wa_supported = bool(clean_phone and not is_wa_unsupported)

        directory.append({
            "farmer_key": farmer_key,
            _KEY_CUSTOMER_NAME: display_name,
            _KEY_CUSTOMER_PHONE: clean_phone or None,
            "customer_address": address,
            "customer_aadhar": aadhar,
            "customer_gstin": gstin,
            "crops": crops,
            _KEY_TOTAL_SPEND: float(total_spend.quantize(Decimal("0.01"))),
            "bill_count": bill_count,
            "avg_bill_value": float(avg_bill),
            _KEY_OUTSTANDING: float(outstanding.quantize(Decimal("0.01"))),
            "total_paid_khata": float(total_paid.quantize(Decimal("0.01"))),
            "first_visit_date": _to_utc_iso(oldest_sale.sale_date),
            "last_visit_date": _to_utc_iso(latest_sale.sale_date),
            "top_products": top_products,
            "used_molecules": used_molecules[:10],
            "recent_sales": recent_sales,
            "whatsapp_supported": wa_supported,
            _KEY_WA_UNSUPPORTED: is_wa_unsupported,
            "whatsapp_failure_reason": wa_row.failure_reason if is_wa_unsupported else None,
            "whatsapp_failed_at": _to_utc_iso(wa_row.last_failed_at) if (is_wa_unsupported and wa_row.last_failed_at) else None,
            "whatsapp_me_url": f"https://wa.me/91{clean_phone}?text={quote(f'Hello {display_name}')}" if wa_supported else None,
            **cadence,
        })

    directory.sort(key=lambda row: (-row[_KEY_TOTAL_SPEND], row["last_visit_date"]))
    return directory, grouped_sales, products


def _matches_search(entry: Dict[str, Any], q_lower: str) -> bool:
    fields = [
        entry.get(_KEY_CUSTOMER_NAME) or "",
        entry.get(_KEY_CUSTOMER_PHONE) or "",
        entry.get("customer_address") or "",
        entry.get("customer_gstin") or "",
        " ".join(entry.get("crops") or []),
        " ".join(p.get("product_name") or "" for p in (entry.get("top_products") or [])),
        " ".join(m.get("molecule") or "" for m in (entry.get("used_molecules") or [])),
    ]
    return any(q_lower in f.lower() for f in fields if f)


def _matches_segment(entry: Dict[str, Any], segment: str) -> bool:
    seg = (segment or _SEGMENT_ALL).strip().lower()
    if seg == _SEGMENT_TOP_BUYERS:
        return entry.get("loyalty_tier") == "Top Buyer" or float(entry.get(_KEY_TOTAL_SPEND) or 0) >= 10000.0
    if seg == _SEGMENT_KHATA_DUE:
        return float(entry.get(_KEY_OUTSTANDING) or 0) > 0.0
    if seg == _SEGMENT_REORDER_DUE:
        return entry.get("visit_urgency") in _URGENCY_REORDER_SET
    if seg == _SEGMENT_WA_READY:
        return bool(entry.get("whatsapp_supported"))
    if seg == _SEGMENT_WA_UNSUPPORTED:
        return bool(entry.get(_KEY_WA_UNSUPPORTED))
    return True


@router.get("")
def list_farmers_directory(
    search: Optional[str] = Query(default=None, max_length=120),
    segment: str = Query(default=_SEGMENT_ALL),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(_require_farmers_access),
):
    """Return searchable, hover-ready farmer profiles with purchase metrics and reorder cadence."""
    shop_id = get_user_shop_id(current_user)
    directory, _, _ = _build_farmer_directory(db, shop_id)

    summary = {
        "total_farmers": len(directory),
        "top_buyers_count": sum(1 for f in directory if _matches_segment(f, _SEGMENT_TOP_BUYERS)),
        "khata_due_count": sum(1 for f in directory if _matches_segment(f, _SEGMENT_KHATA_DUE)),
        "reorder_due_count": sum(1 for f in directory if _matches_segment(f, _SEGMENT_REORDER_DUE)),
        "whatsapp_ready_count": sum(1 for f in directory if _matches_segment(f, _SEGMENT_WA_READY)),
        "whatsapp_unsupported_count": sum(1 for f in directory if _matches_segment(f, _SEGMENT_WA_UNSUPPORTED)),
        "total_khata_outstanding": round(
            sum(float(f.get(_KEY_OUTSTANDING) or 0) for f in directory),
            2,
        ),
    }

    filtered = directory
    if search and search.strip():
        q_lower = search.strip().lower()
        filtered = [f for f in filtered if _matches_search(f, q_lower)]
    if segment and segment != _SEGMENT_ALL:
        filtered = [f for f in filtered if _matches_segment(f, segment)]

    total_filtered = len(filtered)
    sliced = filtered[offset : offset + limit]
    return {
        "summary": summary,
        "total": total_filtered,
        "limit": limit,
        "offset": offset,
        "farmers": sliced,
    }


def _find_farmer_in_directory(
    directory: List[Dict[str, Any]],
    farmer_key: str,
) -> Optional[Dict[str, Any]]:
    raw_key = farmer_key.strip()
    exact = next((f for f in directory if f["farmer_key"] == raw_key), None)
    if exact is not None:
        return exact
    clean_phone = normalize_indian_phone(raw_key)
    if clean_phone:
        return next((f for f in directory if f["farmer_key"] == clean_phone), None)
    return None


@router.post("/{farmer_key}/ai-insights")
def generate_farmer_ai_insights(
    farmer_key: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(_require_farmers_access),
):
    """Analyze a specific farmer's purchase history & crops and return AI predictions + WhatsApp draft."""
    shop_id = get_user_shop_id(current_user)
    directory, grouped_sales, products = _build_farmer_directory(db, shop_id)
    entry = _find_farmer_in_directory(directory, farmer_key)
    if entry is None:
        raise HTTPException(status_code=404, detail=_ERR_FARMER_NOT_FOUND)

    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
    shop_name = (getattr(shop, "shop_name", None) or "NockBill Agro Store").strip()
    f_sales = grouped_sales.get(entry["farmer_key"], [])
    return analyze_farmer_purchases_and_predict(
        db_products=products,
        farmer_entry=entry,
        sales=f_sales,
        shop_name=shop_name,
    )


@router.post("/{farmer_key}/whatsapp")
def send_farmer_whatsapp_message(
    farmer_key: str,
    payload: FarmerWhatsAppSendRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(_require_farmers_access),
):
    """Send a personalized WhatsApp message to a farmer (Meta Cloud API + wa.me fallback + tracking)."""
    shop_id = get_user_shop_id(current_user)
    directory, _, _ = _build_farmer_directory(db, shop_id)
    entry = _find_farmer_in_directory(directory, farmer_key)
    if entry is None:
        raise HTTPException(status_code=404, detail=_ERR_FARMER_NOT_FOUND)

    target_phone = payload.phone or entry.get(_KEY_CUSTOMER_PHONE)
    clean_target = normalize_indian_phone(target_phone)
    if not clean_target:
        raise HTTPException(
            status_code=400,
            detail="This farmer does not have a valid 10-digit mobile number for WhatsApp.",
        )

    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
    result = send_text_message_via_whatsapp(
        db=db,
        shop=shop,
        phone=clean_target,
        message_text=payload.message,
        customer_name=entry.get(_KEY_CUSTOMER_NAME),
        updated_by=current_user.id,
        force=payload.force,
    )

    db.add(AuditLog(
        user_id=current_user.id,
        shop_id=shop_id,
        action=AuditAction.SETTINGS_UPDATE,
        reference_id=current_user.id,
        reference_type="FarmerWhatsApp",
        description=sanitize_text(
            f"WhatsApp message ({result.get('status')}) to {entry.get(_KEY_CUSTOMER_NAME)} (+91 {clean_target})",
            300,
        ),
    ))
    db.commit()
    return result


@router.patch("/{farmer_key}/crops")
def update_farmer_crops(
    farmer_key: str,
    payload: FarmerCropsUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(_require_farmers_access),
):
    """Update crop tags persisted for a farmer across shop sales records."""
    shop_id = get_user_shop_id(current_user)
    directory, grouped_sales, _ = _build_farmer_directory(db, shop_id)
    entry = _find_farmer_in_directory(directory, farmer_key)
    if entry is None:
        raise HTTPException(status_code=404, detail=_ERR_FARMER_NOT_FOUND)

    seen_lower: set[str] = set()
    cleaned_crops: List[str] = []
    for raw_crop in payload.crops:
        cleaned = sanitize_text((raw_crop or "").strip(), 40)
        if not cleaned:
            continue
        low = cleaned.lower()
        if low in seen_lower:
            continue
        seen_lower.add(low)
        cleaned_crops.append(cleaned)

    joined_crops = ", ".join(cleaned_crops) if cleaned_crops else None
    f_sales = grouped_sales.get(entry["farmer_key"], [])
    for s in f_sales:
        s.customer_crops = joined_crops

    db.add(AuditLog(
        user_id=current_user.id,
        shop_id=shop_id,
        action=AuditAction.SETTINGS_UPDATE,
        reference_id=current_user.id,
        reference_type="FarmerCrops",
        description=sanitize_text(
            f"Updated crops for {entry.get(_KEY_CUSTOMER_NAME)} ({entry['farmer_key']}): {joined_crops or 'None'}",
            300,
        ),
    ))
    db.commit()
    return {
        "farmer_key": entry["farmer_key"],
        "crops": cleaned_crops,
    }
