"""
Farmer Khata (Customer Credit Ledger), Supplier Khata (Accounts Payable),
1-Click Master Agri Product Catalog Onboarding, Expiry Clearance Discounting,
Cashier Shift Handover Summary, and Agriculture Inspector Compliance Register (Form O).
Strictly tenant-isolated by current_user.shop_id.
"""
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
import io
import re
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func
from sqlalchemy.orm import Session, selectinload

from app.database.base import get_db
from app.models.models import (
    AuditAction,
    AuditLog,
    InventoryTransaction,
    InventoryTxType,
    KhataPayment,
    PaymentMethod,
    Product,
    ProductBatch,
    ProductVariant,
    Purchase,
    Sale,
    SalesReturn,
    ShopSettings,
    User,
    WhatsAppPhoneStatus,
)
from app.reports.ledger_pdfs import generate_structured_table_pdf
from app.schemas.schemas import CustomerPhoneUpdateRequest, WhatsAppUnsupportedRequest
from app.services.farmer_ai_service import build_pos_farmer_recommendations
from app.services.whatsapp_service import (
    clear_phone_whatsapp_unsupported,
    get_phone_whatsapp_status,
    mark_phone_whatsapp_unsupported,
    normalize_indian_phone,
)
from app.utils.auth import get_current_user, get_user_shop_id, is_owner, require_permission
from app.utils.helpers import (
    build_pdf_filename,
    format_bill_issuer,
    sanitize_code,
    sanitize_download_filename,
    sanitize_text,
    validate_phone,
)
from app.utils.idempotency import get_idempotent_replay, resolve_idempotency_key, save_idempotent_response

router = APIRouter(prefix="/api/khata", tags=["Khata, Onboarding & Compliance"])

_DEC_ZERO = Decimal("0.00")
_REQUIRE_KHATA_ACCESS = require_permission("khata")
_STATUS_UNSUPPORTED = "UNSUPPORTED"

# Curated Indian Krishi Seva Kendra Master Product Catalog
MASTER_AGRI_CATALOG: List[dict] = [
    {
        "code": "IFFCO-NANO-UREA",
        "product_name": "IFFCO Nano Urea Liquid",
        "trade_name": "Nano Urea",
        "company_name": "IFFCO",
        "category": "Fertilizer",
        "unit": "Bottles",
        "net_content": "0.500",
        "hsn_code": "31021000",
        "gst_rate": "5.00",
        "purchase_price": "190.00",
        "selling_price": "225.00",
        "mrp": "225.00",
        "initial_stock": 40,
    },
    {
        "code": "IFFCO-DAP-50KG",
        "product_name": "IFFCO DAP 18-46-0 Fertilizer (50 Kg)",
        "trade_name": "DAP 18:46",
        "company_name": "IFFCO",
        "category": "Fertilizer",
        "unit": "Bags",
        "net_content": "50.000",
        "hsn_code": "31053000",
        "gst_rate": "5.00",
        "purchase_price": "1260.00",
        "selling_price": "1350.00",
        "mrp": "1350.00",
        "initial_stock": 50,
    },
    {
        "code": "GROMOR-UREA-45KG",
        "product_name": "Coromandel Gromor Neem Coated Urea (45 Kg)",
        "trade_name": "Gromor Urea",
        "company_name": "Coromandel International",
        "category": "Fertilizer",
        "unit": "Bags",
        "net_content": "45.000",
        "hsn_code": "31021000",
        "gst_rate": "5.00",
        "purchase_price": "242.00",
        "selling_price": "266.50",
        "mrp": "266.50",
        "initial_stock": 80,
    },
    {
        "code": "MAHADHAN-19-19-19",
        "product_name": "Mahadhan 100% Water Soluble NPK 19:19:19 (1 Kg)",
        "trade_name": "NPK 19:19:19",
        "company_name": "Deepak Fertilisers",
        "category": "Fertilizer",
        "unit": "Packets",
        "net_content": "1.000",
        "hsn_code": "31052000",
        "gst_rate": "5.00",
        "purchase_price": "125.00",
        "selling_price": "165.00",
        "mrp": "180.00",
        "initial_stock": 35,
    },
    {
        "code": "FMC-CORAGEN-150ML",
        "product_name": "FMC Coragen Chlorantraniliprole 18.5% SC (150 ml)",
        "trade_name": "Coragen",
        "company_name": "FMC India",
        "category": "Pesticide",
        "unit": "Bottles",
        "net_content": "0.150",
        "hsn_code": "38089199",
        "gst_rate": "18.00",
        "purchase_price": "1320.00",
        "selling_price": "1550.00",
        "mrp": "1680.00",
        "initial_stock": 20,
    },
    {
        "code": "BAYER-CONFIDOR-100ML",
        "product_name": "Bayer Confidor Imidacloprid 17.8% SL (100 ml)",
        "trade_name": "Confidor",
        "company_name": "Bayer CropScience",
        "category": "Pesticide",
        "unit": "Bottles",
        "net_content": "0.100",
        "hsn_code": "38089199",
        "gst_rate": "18.00",
        "purchase_price": "240.00",
        "selling_price": "295.00",
        "mrp": "320.00",
        "initial_stock": 30,
    },
    {
        "code": "SYNGENTA-AMISTAR-100ML",
        "product_name": "Syngenta Amistar Azoxystrobin 23% SC Fungicide (100 ml)",
        "trade_name": "Amistar",
        "company_name": "Syngenta India",
        "category": "Pesticide",
        "unit": "Bottles",
        "net_content": "0.100",
        "hsn_code": "38089290",
        "gst_rate": "18.00",
        "purchase_price": "410.00",
        "selling_price": "490.00",
        "mrp": "530.00",
        "initial_stock": 25,
    },
    {
        "code": "UPL-SAAF-500G",
        "product_name": "UPL Saaf Carbendazim 12% + Mancozeb 63% WP (500 g)",
        "trade_name": "Saaf Fungicide",
        "company_name": "UPL Limited",
        "category": "Pesticide",
        "unit": "Packets",
        "net_content": "0.500",
        "hsn_code": "38089290",
        "gst_rate": "18.00",
        "purchase_price": "310.00",
        "selling_price": "380.00",
        "mrp": "410.00",
        "initial_stock": 30,
    },
    {
        "code": "MAHYCO-COTTON-BGII",
        "product_name": "Mahyco MRC 7351 BG-II Hybrid Cotton Seed (450 g)",
        "trade_name": "MRC 7351 BG-II",
        "company_name": "Mahyco Seeds",
        "category": "Seeds",
        "unit": "Packets",
        "net_content": "0.450",
        "hsn_code": "12099190",
        "gst_rate": "0.00",
        "purchase_price": "740.00",
        "selling_price": "864.00",
        "mrp": "864.00",
        "initial_stock": 40,
    },
    {
        "code": "PIONEER-MAIZE-3396",
        "product_name": "Corteva Pioneer P3396 Hybrid Corn / Maize Seed (4 Kg)",
        "trade_name": "Pioneer P3396",
        "company_name": "Corteva Agriscience",
        "category": "Seeds",
        "unit": "Bags",
        "net_content": "4.000",
        "hsn_code": "10051000",
        "gst_rate": "0.00",
        "purchase_price": "1150.00",
        "selling_price": "1380.00",
        "mrp": "1450.00",
        "initial_stock": 25,
    },
    {
        "code": "ARIES-CHELAMIN-500G",
        "product_name": "Aries Chelamin Chelated Zinc EDTA 12% (500 g)",
        "trade_name": "Chelamin Zn",
        "company_name": "Aries Agro",
        "category": "Micronutrients",
        "unit": "Packets",
        "net_content": "0.500",
        "hsn_code": "31059090",
        "gst_rate": "12.00",
        "purchase_price": "260.00",
        "selling_price": "330.00",
        "mrp": "360.00",
        "initial_stock": 25,
    },
    {
        "code": "IFFCO-SAGARIKA-10KG",
        "product_name": "IFFCO Sagarika Seaweed Bio-Stimulant Granules (10 Kg)",
        "trade_name": "Sagarika Z++",
        "company_name": "IFFCO",
        "category": "Bio-Fertilizer",
        "unit": "Bags",
        "net_content": "10.000",
        "hsn_code": "31010099",
        "gst_rate": "5.00",
        "purchase_price": "360.00",
        "selling_price": "415.00",
        "mrp": "415.00",
        "initial_stock": 30,
    },
]


class KhataPaymentCreateRequest(BaseModel):
    ledger_type: str = Field(default="CUSTOMER", description="'CUSTOMER' or 'SUPPLIER'")
    party_name: str = Field(..., min_length=1, max_length=200)
    party_phone: Optional[str] = Field(default=None, max_length=20)
    party_gstin: Optional[str] = Field(default=None, max_length=20)
    reference_id: Optional[int] = Field(default=None)
    reference_number: Optional[str] = Field(default=None, max_length=100)
    amount: Decimal = Field(..., gt=Decimal("0"))
    payment_mode: str = Field(default="CASH", max_length=30)
    notes: Optional[str] = Field(default=None, max_length=300)
    idempotency_key: Optional[str] = Field(default=None, max_length=120)

    @model_validator(mode="after")
    def clean_khata_payment(self) -> "KhataPaymentCreateRequest":
        lt = (self.ledger_type or "CUSTOMER").strip().upper()
        if lt not in ("CUSTOMER", "SUPPLIER"):
            raise ValueError("ledger_type must be 'CUSTOMER' or 'SUPPLIER'")
        self.ledger_type = lt
        self.party_name = sanitize_text(self.party_name, 200) or "Walk-in Party"
        self.party_phone = validate_phone(self.party_phone) if (self.party_phone and self.party_phone.strip()) else None
        self.party_gstin = sanitize_code(self.party_gstin, 20, uppercase=True) if self.party_gstin else None
        self.reference_number = sanitize_code(self.reference_number, 100) if self.reference_number else None
        self.payment_mode = (sanitize_code(self.payment_mode, 30, uppercase=True) or "CASH")
        self.notes = sanitize_text(self.notes, 300) if self.notes else None
        self.amount = Decimal(str(self.amount)).quantize(Decimal("0.01"))
        return self


class CatalogImportRequest(BaseModel):
    codes: Optional[List[str]] = Field(default=None, description="Template codes to import; omit to import all")


class ExpiryClearanceRequest(BaseModel):
    product_id: int = Field(..., gt=0)
    discount_percent: Decimal = Field(..., gt=Decimal("0"), le=Decimal("80"))


def _extract_credit_component(sale: Sale) -> Decimal:
    """Return the credit (Udhar) amount for a sale, supporting full CREDIT, SPLIT, and Split Payment notes."""
    grand = Decimal(str(sale.grand_total or 0)).quantize(Decimal("0.01"))
    pm = sale.payment_method.value if hasattr(sale.payment_method, "value") else str(sale.payment_method or "")
    pm_upper = pm.upper()
    credit_col = Decimal(str(sale.credit_amount or 0)).quantize(Decimal("0.01"))
    if pm_upper == "SPLIT" or credit_col > _DEC_ZERO:
        return min(credit_col, grand)
    if pm_upper == "CREDIT":
        return grand
    notes = str(sale.notes or "")
    if "CREDIT" in notes.upper():
        match = re.search(r"CREDIT\s*[:=]?\s*(?:INR|RS\.?|₹)?\s*([0-9]+(?:\.[0-9]{1,2})?)", notes, re.IGNORECASE)
        if match:
            try:
                parsed = Decimal(match.group(1)).quantize(Decimal("0.01"))
                return min(parsed, grand)
            except Exception:
                pass
    return _DEC_ZERO


def _extract_credit_return_component(ret: SalesReturn) -> Decimal:
    """Return the Udhar reduction from a SalesReturn credit note (FIN-05)."""
    refund = Decimal(str(ret.refund_grand_total or 0)).quantize(Decimal("0.01"))
    rpm = ret.refund_payment_method.value if hasattr(ret.refund_payment_method, "value") else str(ret.refund_payment_method or "")
    if rpm.upper() == "CREDIT":
        return refund
    orig_sale = getattr(ret, "sale", None)
    if orig_sale is not None:
        orig_pm = orig_sale.payment_method.value if hasattr(orig_sale.payment_method, "value") else str(orig_sale.payment_method or "")
        if orig_pm.upper() == "CREDIT":
            return refund
    return _DEC_ZERO


def _customer_key(name: Optional[str], phone: Optional[str]) -> str:
    clean_phone = (phone or "").strip()
    if clean_phone:
        return f"PHONE:{clean_phone}"
    clean_name = (name or "Walk-in Farmer").strip().lower()
    return f"NAME:{clean_name}"


@router.get("/customers")
def list_customer_khata(
    search: Optional[str] = Query(default=None, max_length=100),
    only_due: bool = Query(default=False),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=500, ge=1, le=2000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Aggregate Farmer Khata (Udhar / Credit Ledger) across sales, credit returns, and repayments."""
    shop_id = get_user_shop_id(current_user)
    sales = (
        db.query(Sale)
        .filter(Sale.shop_id == shop_id)
        .order_by(Sale.sale_date.desc())
        .all()
    )
    returns = (
        db.query(SalesReturn)
        .options(selectinload(SalesReturn.sale))
        .filter(SalesReturn.shop_id == shop_id)
        .all()
    )
    repayments = (
        db.query(KhataPayment)
        .filter(
            KhataPayment.shop_id == shop_id,
            KhataPayment.ledger_type == "CUSTOMER",
        )
        .order_by(KhataPayment.created_at.desc())
        .all()
    )

    buckets: dict[str, dict] = {}
    for s in sales:
        cname = (s.customer_name or "").strip()
        cphone = (s.customer_phone or "").strip()
        if not cname and not cphone:
            continue
        key = _customer_key(cname, cphone)
        entry = buckets.get(key)
        if not entry:
            entry = {
                "customer_key": key,
                "customer_name": cname or "Farmer",
                "customer_phone": cphone or None,
                "customer_address": getattr(s, "customer_address", None),
                "customer_aadhar": getattr(s, "customer_aadhar", None),
                "customer_gstin": getattr(s, "customer_gstin", None),
                "bill_count": 0,
                "total_billed": _DEC_ZERO,
                "total_credit_billed": _DEC_ZERO,
                "total_repaid": _DEC_ZERO,
                "last_purchase_date": s.sale_date.isoformat() if s.sale_date else None,
            }
            buckets[key] = entry
        entry["bill_count"] += 1
        grand = Decimal(str(s.grand_total or 0)).quantize(Decimal("0.01"))
        entry["total_billed"] += grand
        entry["total_credit_billed"] += _extract_credit_component(s)
        if not entry["customer_address"] and getattr(s, "customer_address", None):
            entry["customer_address"] = s.customer_address
        if not entry["customer_aadhar"] and getattr(s, "customer_aadhar", None):
            entry["customer_aadhar"] = s.customer_aadhar
        if not entry["customer_gstin"] and getattr(s, "customer_gstin", None):
            entry["customer_gstin"] = s.customer_gstin

    for ret in returns:
        rname = (ret.customer_name or (ret.sale.customer_name if ret.sale else "") or "").strip()
        rphone = (ret.customer_phone or (ret.sale.customer_phone if ret.sale else "") or "").strip()
        if not rname and not rphone:
            continue
        key = _customer_key(rname, rphone)
        entry = buckets.get(key)
        if entry:
            ref_total = Decimal(str(ret.refund_grand_total or 0)).quantize(Decimal("0.01"))
            entry["total_billed"] = max(_DEC_ZERO, entry["total_billed"] - ref_total)
            entry["total_credit_billed"] = max(
                _DEC_ZERO,
                entry["total_credit_billed"] - _extract_credit_return_component(ret),
            )

    for rp in repayments:
        key = _customer_key(rp.party_name, rp.party_phone)
        entry = buckets.get(key)
        if not entry:
            entry = {
                "customer_key": key,
                "customer_name": rp.party_name,
                "customer_phone": rp.party_phone,
                "customer_address": None,
                "customer_aadhar": None,
                "customer_gstin": rp.party_gstin,
                "bill_count": 0,
                "total_billed": _DEC_ZERO,
                "total_credit_billed": _DEC_ZERO,
                "total_repaid": _DEC_ZERO,
                "last_purchase_date": rp.created_at.isoformat() if rp.created_at else None,
            }
            buckets[key] = entry
        entry["total_repaid"] += Decimal(str(rp.amount or 0)).quantize(Decimal("0.01"))

    q = (search or "").strip().lower()
    wa_rows = (
        db.query(WhatsAppPhoneStatus)
        .filter(
            WhatsAppPhoneStatus.shop_id == shop_id,
            WhatsAppPhoneStatus.status == _STATUS_UNSUPPORTED,
        )
        .all()
    )
    wa_map = {row.phone: row for row in wa_rows}

    results = []
    total_outstanding = _DEC_ZERO
    for item in buckets.values():
        outstanding = max(_DEC_ZERO, item["total_credit_billed"] - item["total_repaid"])
        if only_due and outstanding <= _DEC_ZERO:
            continue
        if q:
            haystack = f"{item['customer_name']} {item['customer_phone'] or ''} {item['customer_address'] or ''}".lower()
            if q not in haystack:
                continue
        total_outstanding += outstanding
        norm_p = normalize_indian_phone(item["customer_phone"])
        wa_flag = wa_map.get(norm_p) if norm_p else None
        results.append({
            **item,
            "total_billed": float(item["total_billed"]),
            "total_credit_billed": float(item["total_credit_billed"]),
            "total_repaid": float(item["total_repaid"]),
            "outstanding_balance": float(outstanding),
            "whatsapp_unsupported": wa_flag is not None,
            "whatsapp_failure_reason": wa_flag.failure_reason if wa_flag else None,
            "whatsapp_failed_at": wa_flag.last_failed_at.isoformat() if (wa_flag and wa_flag.last_failed_at) else None,
        })

    results.sort(key=lambda r: (-r["outstanding_balance"], -r["total_billed"]))
    safe_skip = skip if isinstance(skip, int) else 0
    safe_limit = limit if isinstance(limit, int) else 500
    return {
        "total_customers": len(results),
        "total_outstanding_udhar": float(total_outstanding),
        "customers": results[safe_skip : safe_skip + safe_limit],
    }


_GENERIC_WALKIN_NAMES = {
    "walk-in cash customer",
    "walk-in customer",
    "walk-in farmer",
    "farmer",
}


_KNOWN_CROPS = (
    "Cotton",
    "Paddy",
    "Wheat",
    "Chilli",
    "Tomato",
    "Maize",
    "Soybean",
    "Sugarcane",
    "Groundnut",
    "Onion",
    "Potato",
    "Grapes",
    "Banana",
)
_KEY_USED_MOLECULES = "used_molecules"
_KEY_RECENT_SALES = "recent_sales"


def _extract_crops_and_molecules(
    sales: List[Sale],
    product_map: dict[int, Product],
) -> tuple[List[str], List[dict]]:
    now_utc = datetime.now(timezone.utc)
    seen_crops: dict[str, str] = {}
    molecules: dict[str, dict] = {}

    for s in sales:
        raw_crops = (s.customer_crops or "").strip()
        if raw_crops:
            for part in raw_crops.split(","):
                c = part.strip()
                if c and c.lower() not in seen_crops:
                    seen_crops[c.lower()] = c

        sale_dt = s.sale_date
        if sale_dt is not None:
            sale_aware = sale_dt.replace(tzinfo=timezone.utc) if sale_dt.tzinfo is None else sale_dt
            days_ago = max(0, (now_utc - sale_aware).days)
            sale_iso = sale_aware.isoformat()
        else:
            days_ago = 0
            sale_iso = now_utc.isoformat()

        for it in (s.items or []):
            prod = product_map.get(it.product_id) if it.product_id else None
            prod_cat = (getattr(prod, "category", None) or "Fertilizer") if prod else "Fertilizer"
            haystack = " ".join(
                filter(
                    None,
                    [
                        it.product_name,
                        getattr(it, "trade_name", None),
                        getattr(prod, "category_attributes", None) if prod else None,
                    ],
                )
            ).lower()
            for crop_name in _KNOWN_CROPS:
                if crop_name.lower() in haystack and crop_name.lower() not in seen_crops:
                    seen_crops[crop_name.lower()] = crop_name

            molecule_label = (
                (getattr(prod, "trade_name", None) if prod else None)
                or getattr(it, "trade_name", None)
                or (getattr(prod, "product_name", None) if prod else None)
                or it.product_name
                or ""
            ).strip()
            if not molecule_label:
                continue
            m_key = molecule_label.lower()
            is_resistance_risk = prod_cat.lower() == "pesticide" and days_ago <= 45
            if m_key not in molecules:
                molecules[m_key] = {
                    "molecule": molecule_label,
                    "product_name": it.product_name,
                    "category": prod_cat,
                    "last_purchased_at": sale_iso,
                    "days_since_last_use": days_ago,
                    "purchase_count": 1,
                    "resistance_risk": is_resistance_risk,
                }
            else:
                molecules[m_key]["purchase_count"] += 1
                if is_resistance_risk:
                    molecules[m_key]["resistance_risk"] = True

    used_molecules = sorted(
        molecules.values(),
        key=lambda row: (row["days_since_last_use"], -row["purchase_count"]),
    )[:12]
    return list(seen_crops.values()), used_molecules


@router.get("/customers/lookup")
def lookup_customer_for_pos(
    phone: str = Query(..., min_length=3, max_length=40),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Fast POS returning-customer lookup by 10-digit mobile number.
    Returns profile fields, current pending Udhar balance, crop profile,
    recently used molecules (with resistance watch), and last 5 bills.
    """
    shop_id = get_user_shop_id(current_user)
    clean_phone = "".join(ch for ch in phone if ch.isdigit())[-10:]
    if not clean_phone:
        raise HTTPException(status_code=400, detail="Valid phone digits required.")
    wa_row = get_phone_whatsapp_status(db, shop_id, clean_phone) if len(clean_phone) == 10 else None
    is_wa_unsupported = wa_row is not None and wa_row.status == _STATUS_UNSUPPORTED
    wa_info = {
        "whatsapp_unsupported": is_wa_unsupported,
        "whatsapp_failure_reason": wa_row.failure_reason if is_wa_unsupported else None,
        "whatsapp_failed_at": (
            wa_row.last_failed_at.isoformat() if (is_wa_unsupported and wa_row.last_failed_at) else None
        ),
        "whatsapp_failed_count": int(wa_row.failed_count or 0) if is_wa_unsupported else 0,
    }
    if len(clean_phone) < 10:
        return {
            "found": False,
            "customer_phone": clean_phone,
            "outstanding_balance": 0.0,
            "bill_count": 0,
            "crops": [],
            _KEY_USED_MOLECULES: [],
            _KEY_RECENT_SALES: [],
            "ai_summary": None,
            "resistance_alerts": [],
            "recommended_products": [],
            **wa_info,
        }

    sales = (
        db.query(Sale)
        .options(selectinload(Sale.items), selectinload(Sale.creator))
        .filter(Sale.shop_id == shop_id, Sale.customer_phone == clean_phone)
        .order_by(Sale.sale_date.desc())
        .all()
    )
    returns = (
        db.query(SalesReturn)
        .options(selectinload(SalesReturn.sale))
        .filter(SalesReturn.shop_id == shop_id, SalesReturn.customer_phone == clean_phone)
        .all()
    )
    repayments = (
        db.query(KhataPayment)
        .filter(
            KhataPayment.shop_id == shop_id,
            KhataPayment.ledger_type == "CUSTOMER",
            KhataPayment.party_phone == clean_phone,
        )
        .order_by(KhataPayment.created_at.desc())
        .all()
    )
    total_repaid = sum(
        (Decimal(str(rp.amount or 0)).quantize(Decimal("0.01")) for rp in repayments),
        _DEC_ZERO,
    )

    if not sales and not repayments:
        return {
            "found": False,
            "customer_phone": clean_phone,
            "outstanding_balance": 0.0,
            "bill_count": 0,
            "crops": [],
            _KEY_USED_MOLECULES: [],
            _KEY_RECENT_SALES: [],
            "ai_summary": None,
            "resistance_alerts": [],
            "recommended_products": [],
            **wa_info,
        }

    prod_ids = sorted({it.product_id for s in sales for it in (s.items or []) if it.product_id})
    products_list = (
        db.query(Product)
        .filter(Product.shop_id == shop_id, Product.id.in_(prod_ids))
        .all()
        if prod_ids
        else []
    )
    product_map = {p.id: p for p in products_list}
    crops, used_molecules = _extract_crops_and_molecules(sales, product_map)

    resolved_name: Optional[str] = None
    resolved_address: Optional[str] = None
    resolved_aadhar: Optional[str] = None
    resolved_gstin: Optional[str] = None

    for s in sales:
        cname = (s.customer_name or "").strip()
        if cname and resolved_name is None and cname.lower() not in _GENERIC_WALKIN_NAMES:
            resolved_name = cname
        caddr = (getattr(s, "customer_address", None) or "").strip()
        if caddr and resolved_address is None:
            resolved_address = caddr
        caadhar = (getattr(s, "customer_aadhar", None) or "").strip()
        if caadhar and resolved_aadhar is None:
            resolved_aadhar = caadhar
        cgstin = (getattr(s, "customer_gstin", None) or "").strip()
        if cgstin and resolved_gstin is None:
            resolved_gstin = cgstin

    if resolved_name is None and repayments:
        for rp in repayments:
            rp_name = (rp.party_name or "").strip()
            if rp_name and rp_name.lower() not in _GENERIC_WALKIN_NAMES:
                resolved_name = rp_name
                break
        if resolved_gstin is None:
            resolved_gstin = next(
                ((rp.party_gstin or "").strip() for rp in repayments if (rp.party_gstin or "").strip()),
                None,
            )

    if resolved_name is None and sales:
        resolved_name = (sales[0].customer_name or "").strip() or None

    total_billed = _DEC_ZERO
    total_credit = _DEC_ZERO
    for s in sales:
        total_billed += Decimal(str(s.grand_total or 0)).quantize(Decimal("0.01"))
        total_credit += _extract_credit_component(s)
    for ret in returns:
        total_billed = max(_DEC_ZERO, total_billed - Decimal(str(ret.refund_grand_total or 0)).quantize(Decimal("0.01")))
        total_credit = max(_DEC_ZERO, total_credit - _extract_credit_return_component(ret))

    outstanding = max(_DEC_ZERO, total_credit - total_repaid)
    recent_sales = []
    for s in sales[:5]:
        issuer = format_bill_issuer(getattr(s, "creator", None))
        recent_sales.append({
            "id": s.id,
            "invoice_number": s.invoice_number,
            "sale_date": s.sale_date.isoformat() if s.sale_date else None,
            "grand_total": float(s.grand_total or 0),
            "payment_method": s.payment_method.value if hasattr(s.payment_method, "value") else str(s.payment_method),
            "cash_paid": float(s.cash_paid or 0),
            "upi_paid": float(s.upi_paid or 0),
            "credit_amount": float(s.credit_amount or 0),
            "customer_crops": s.customer_crops,
            "created_by_role": issuer["created_by_role"],
            "billed_by": issuer["billed_by"],
            "items": [
                {
                    "product_id": it.product_id,
                    "product_name": it.product_name,
                    "trade_name": getattr(it, "trade_name", None)
                    or (product_map[it.product_id].trade_name if it.product_id in product_map else None),
                    "category": (
                        product_map[it.product_id].category
                        if it.product_id in product_map
                        else "Fertilizer"
                    ),
                    "batch_number": getattr(it, "batch_number", None),
                    "quantity": float(it.quantity or 1),
                    "unit": getattr(it, "unit", None) or "Bags",
                    "unit_price": float(it.price or 0),
                    "gst_rate": float(it.gst_rate or 0),
                    "hsn_code": getattr(it, "hsn_code", None),
                }
                for it in s.items
            ],
        })

    in_stock_products = (
        db.query(Product)
        .filter(
            Product.shop_id == shop_id,
            Product.is_active == True,
            Product.current_stock > 0,
        )
        .limit(100)
        .all()
    )
    ai_pos = build_pos_farmer_recommendations(
        sales=sales,
        crops=crops,
        used_molecules=used_molecules,
        outstanding_balance=outstanding,
        total_spend=total_billed,
        in_stock_products=in_stock_products,
    )

    return {
        "found": True,
        "customer_name": resolved_name,
        "customer_phone": clean_phone,
        "customer_address": resolved_address,
        "customer_aadhar": resolved_aadhar,
        "customer_gstin": resolved_gstin,
        "bill_count": len(sales),
        "total_billed": float(total_billed),
        "total_credit_billed": float(total_credit),
        "total_repaid": float(total_repaid),
        "outstanding_balance": float(outstanding),
        "crops": crops,
        _KEY_USED_MOLECULES: used_molecules,
        _KEY_RECENT_SALES: recent_sales,
        "ai_summary": ai_pos.get("ai_summary"),
        "resistance_alerts": ai_pos.get("resistance_alerts", []),
        "recommended_products": ai_pos.get("recommended_products", []),
        **wa_info,
    }


@router.get("/whatsapp-unsupported")
def list_whatsapp_unsupported_numbers(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List customer numbers flagged as WhatsApp non-supported for follow-up on next store visit."""
    shop_id = get_user_shop_id(current_user)
    rows = (
        db.query(WhatsAppPhoneStatus)
        .filter(
            WhatsAppPhoneStatus.shop_id == shop_id,
            WhatsAppPhoneStatus.status == _STATUS_UNSUPPORTED,
        )
        .order_by(WhatsAppPhoneStatus.last_failed_at.desc(), WhatsAppPhoneStatus.updated_at.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "phone": r.phone,
            "customer_name": r.customer_name,
            "status": r.status,
            "failure_reason": r.failure_reason,
            "error_code": r.error_code,
            "failed_count": int(r.failed_count or 1),
            "last_failed_at": r.last_failed_at.isoformat() if r.last_failed_at else None,
        }
        for r in rows
    ]


@router.post("/whatsapp-unsupported")
def flag_whatsapp_unsupported_number(
    payload: WhatsAppUnsupportedRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Flag a 10-digit customer mobile number as non-WhatsApp / undeliverable."""
    shop_id = get_user_shop_id(current_user)
    try:
        row = mark_phone_whatsapp_unsupported(
            db,
            shop_id=shop_id,
            phone=payload.phone,
            customer_name=payload.customer_name,
            reason=payload.reason,
            error_code=payload.error_code,
            updated_by=current_user.id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    db.commit()
    db.refresh(row)
    return {
        "success": True,
        "phone": row.phone,
        "customer_name": row.customer_name,
        "status": row.status,
        "failure_reason": row.failure_reason,
        "failed_count": int(row.failed_count or 1),
    }


@router.delete("/whatsapp-unsupported/{phone}")
def clear_whatsapp_unsupported_flag(
    phone: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Clear a non-WhatsApp flag on a mobile number once confirmed active."""
    shop_id = get_user_shop_id(current_user)
    clean = normalize_indian_phone(phone)
    if not clean:
        raise HTTPException(status_code=400, detail="Valid 10-digit mobile number is required.")
    row = clear_phone_whatsapp_unsupported(db, shop_id=shop_id, phone=clean, updated_by=current_user.id)
    if not row:
        return {"success": True, "phone": clean, "status": "ACTIVE"}
    db.commit()
    return {"success": True, "phone": row.phone, "status": row.status}


@router.post("/customers/update-phone")
def replace_customer_phone(
    payload: CustomerPhoneUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Atomically replace an old (non-WhatsApp / outdated) customer mobile number with a new number
    across Sales, SalesReturns, and KhataPayments for the current shop.
    """
    shop_id = get_user_shop_id(current_user)
    now = datetime.now(timezone.utc)

    updated_sales = (
        db.query(Sale)
        .filter(Sale.shop_id == shop_id, Sale.customer_phone == payload.old_phone)
        .update({Sale.customer_phone: payload.new_phone}, synchronize_session=False)
    )
    updated_returns = (
        db.query(SalesReturn)
        .filter(SalesReturn.shop_id == shop_id, SalesReturn.customer_phone == payload.old_phone)
        .update({SalesReturn.customer_phone: payload.new_phone}, synchronize_session=False)
    )
    updated_payments = (
        db.query(KhataPayment)
        .filter(
            KhataPayment.shop_id == shop_id,
            KhataPayment.ledger_type == "CUSTOMER",
            KhataPayment.party_phone == payload.old_phone,
        )
        .update({KhataPayment.party_phone: payload.new_phone}, synchronize_session=False)
    )

    old_row = get_phone_whatsapp_status(db, shop_id, payload.old_phone)
    if old_row is not None:
        old_row.status = "REPLACED"
        old_row.replaced_by_phone = payload.new_phone
        old_row.resolved_at = now
        old_row.updated_by = current_user.id
        if payload.customer_name and not old_row.customer_name:
            old_row.customer_name = payload.customer_name

    clear_phone_whatsapp_unsupported(db, shop_id=shop_id, phone=payload.new_phone, updated_by=current_user.id)

    db.add(
        AuditLog(
            user_id=current_user.id,
            shop_id=shop_id,
            action=AuditAction.SETTINGS_UPDATE,
            reference_type="CustomerPhone",
            description=(
                f"Replaced customer mobile {payload.old_phone} -> {payload.new_phone} "
                f"(sales={updated_sales}, returns={updated_returns}, payments={updated_payments})"
            ),
        )
    )
    db.commit()
    return {
        "success": True,
        "old_phone": payload.old_phone,
        "new_phone": payload.new_phone,
        "updated_sales": int(updated_sales or 0),
        "updated_returns": int(updated_returns or 0),
        "updated_payments": int(updated_payments or 0),
        "message": f"Updated mobile number from +91 {payload.old_phone} to +91 {payload.new_phone}.",
    }


@router.get("/suppliers")
def list_supplier_khata(
    db: Session = Depends(get_db),
    current_user: User = Depends(_REQUIRE_KHATA_ACCESS),
):
    """Aggregate Supplier Khata (Accounts Payable) across all inward purchase bills and payouts."""
    shop_id = get_user_shop_id(current_user)
    purchases = (
        db.query(Purchase)
        .filter(Purchase.shop_id == shop_id)
        .order_by(Purchase.purchase_date.desc())
        .all()
    )
    payouts = (
        db.query(KhataPayment)
        .filter(
            KhataPayment.shop_id == shop_id,
            KhataPayment.ledger_type == "SUPPLIER",
        )
        .order_by(KhataPayment.created_at.desc())
        .all()
    )

    buckets: dict[str, dict] = {}
    for p in purchases:
        sname = (p.supplier_name or "Distributor").strip()
        key = sname.lower()
        entry = buckets.get(key)
        if not entry:
            entry = {
                "supplier_name": sname,
                "supplier_phone": getattr(p, "supplier_phone", None),
                "supplier_gstin": getattr(p, "supplier_gstin", None),
                "bill_count": 0,
                "total_purchased": _DEC_ZERO,
                "total_paid": _DEC_ZERO,
                "last_purchase_date": p.purchase_date.isoformat() if p.purchase_date else None,
            }
            buckets[key] = entry
        entry["bill_count"] += 1
        entry["total_purchased"] += Decimal(str(p.grand_total or 0)).quantize(Decimal("0.01"))

    for po in payouts:
        key = (po.party_name or "Distributor").strip().lower()
        entry = buckets.get(key)
        if not entry:
            entry = {
                "supplier_name": po.party_name,
                "supplier_phone": po.party_phone,
                "supplier_gstin": po.party_gstin,
                "bill_count": 0,
                "total_purchased": _DEC_ZERO,
                "total_paid": _DEC_ZERO,
                "last_purchase_date": po.created_at.isoformat() if po.created_at else None,
            }
            buckets[key] = entry
        entry["total_paid"] += Decimal(str(po.amount or 0)).quantize(Decimal("0.01"))

    suppliers = []
    total_payable = _DEC_ZERO
    for item in buckets.values():
        payable = max(_DEC_ZERO, item["total_purchased"] - item["total_paid"])
        total_payable += payable
        suppliers.append({
            **item,
            "total_purchased": float(item["total_purchased"]),
            "total_paid": float(item["total_paid"]),
            "outstanding_payable": float(payable),
        })

    suppliers.sort(key=lambda r: (-r["outstanding_payable"], -r["total_purchased"]))
    return {
        "total_suppliers": len(suppliers),
        "total_outstanding_payable": float(total_payable),
        "suppliers": suppliers,
    }


@router.get("/payments")
def list_khata_payments(
    ledger_type: Optional[str] = Query(default=None, max_length=20),
    party_phone: Optional[str] = Query(default=None, max_length=20),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = db.query(KhataPayment).filter(KhataPayment.shop_id == current_user.shop_id)
    if ledger_type:
        q = q.filter(KhataPayment.ledger_type == ledger_type.strip().upper())
    if party_phone:
        q = q.filter(KhataPayment.party_phone == party_phone.strip())
    rows = q.order_by(KhataPayment.created_at.desc()).limit(limit).all()
    return [
        {
            "id": r.id,
            "ledger_type": r.ledger_type,
            "party_name": r.party_name,
            "party_phone": r.party_phone,
            "party_gstin": r.party_gstin,
            "reference_id": r.reference_id,
            "reference_number": r.reference_number,
            "amount": float(r.amount or 0),
            "payment_mode": r.payment_mode,
            "notes": r.notes,
            "recorded_by": r.recorded_by,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@router.post("/payments", status_code=201)
def record_khata_payment(
    payload: KhataPaymentCreateRequest,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Record a Customer Udhar repayment or Supplier Payable settlement."""
    shop_id = get_user_shop_id(current_user)
    if payload.ledger_type == "SUPPLIER" and not is_owner(current_user):
        raise HTTPException(
            status_code=403,
            detail="Only shop owners can record supplier payable settlements.",
        )
    idem_key = resolve_idempotency_key(request, payload.idempotency_key)
    replay = get_idempotent_replay(db, shop_id, "khata.payment", idem_key)
    if replay is not None:
        return replay

    record = KhataPayment(
        shop_id=shop_id,
        ledger_type=payload.ledger_type,
        party_name=payload.party_name,
        party_phone=payload.party_phone,
        party_gstin=payload.party_gstin,
        reference_id=payload.reference_id,
        reference_number=payload.reference_number,
        amount=payload.amount,
        payment_mode=payload.payment_mode,
        notes=payload.notes,
        recorded_by=current_user.id,
    )
    db.add(record)
    db.flush()
    db.add(AuditLog(
        user_id=current_user.id,
        shop_id=shop_id,
        action=AuditAction.SALE_CREATE if payload.ledger_type == "CUSTOMER" else AuditAction.PURCHASE_CREATE,
        reference_type="KhataPayment",
        reference_id=record.id,
        description=f"Recorded {payload.ledger_type} Khata payment of ₹{payload.amount} for {payload.party_name} ({payload.payment_mode})",
    ))
    resp_body = {
        "id": record.id,
        "ledger_type": record.ledger_type,
        "party_name": record.party_name,
        "party_phone": record.party_phone,
        "amount": float(record.amount),
        "payment_mode": record.payment_mode,
        "notes": record.notes,
        "created_at": record.created_at.isoformat() if record.created_at else None,
    }
    concurrent_replay = save_idempotent_response(
        db, shop_id, "khata.payment", idem_key, resp_body, status_code=201
    )
    if concurrent_replay is not None:
        return concurrent_replay
    db.commit()
    return resp_body


@router.get("/catalog-templates")
def get_master_agri_catalog_templates(
    current_user: User = Depends(get_current_user),
):
    """Return curated Indian Krishi Seva Kendra product templates for 1-click onboarding."""
    return {"templates": MASTER_AGRI_CATALOG}


@router.post("/import-catalog", status_code=201)
def import_master_agri_catalog(
    payload: CatalogImportRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(_REQUIRE_KHATA_ACCESS),
):
    """One-click bulk import of curated Indian Fertilizer, Pesticide, and Seed products into the shop."""
    shop_id = current_user.shop_id
    selected_codes = {c.strip().upper() for c in (payload.codes or []) if c and c.strip()}
    candidates = [
        item for item in MASTER_AGRI_CATALOG
        if not selected_codes or item["code"].upper() in selected_codes
    ]

    existing_products = (
        db.query(Product)
        .filter(Product.shop_id == shop_id)
        .all()
    )
    existing_codes = {(p.product_code or "").upper() for p in existing_products if p.product_code}
    existing_names = {(p.product_name or "").lower() for p in existing_products if p.product_name}

    imported = []
    skipped = 0
    default_expiry = (date.today() + timedelta(days=540)).isoformat()

    for tpl in candidates:
        code_upper = tpl["code"].upper()
        name_lower = tpl["product_name"].lower()
        if code_upper in existing_codes or name_lower in existing_names:
            skipped += 1
            continue

        batch_no = f"{code_upper[:10]}-B1"
        init_qty = Decimal(str(tpl["initial_stock"]))
        p_price = Decimal(tpl["purchase_price"])
        s_price = Decimal(tpl["selling_price"])
        m_price = Decimal(tpl["mrp"])
        net_size = Decimal(tpl["net_content"])
        barcode_str = f"SH{shop_id}-{code_upper}"

        prod = Product(
            shop_id=shop_id,
            product_code=code_upper,
            product_name=tpl["product_name"],
            trade_name=tpl["trade_name"],
            company_name=tpl["company_name"],
            category=tpl["category"],
            batch_number=batch_no,
            net_content=net_size,
            unit=tpl["unit"],
            purchase_price=p_price,
            base_selling_price=s_price,
            selling_price=s_price,
            gst_rate=Decimal(tpl["gst_rate"]),
            hsn_code=tpl["hsn_code"],
            current_stock=init_qty,
            minimum_stock=Decimal("10"),
            expiry_date=default_expiry,
            barcode=barcode_str,
            is_active=True,
        )
        db.add(prod)
        db.flush()

        db.add(ProductVariant(
            product_id=prod.id,
            variant_name=f"{net_size:g} {tpl['unit']}",
            unit_size=net_size,
            unit=tpl["unit"],
            purchase_price=p_price,
            selling_price=s_price,
            mrp=m_price,
            stock=init_qty,
            barcode=barcode_str,
            is_active=True,
        ))
        db.add(ProductBatch(
            product_id=prod.id,
            batch_number=batch_no,
            trade_name=tpl["trade_name"],
            company_name=tpl["company_name"],
            current_stock=init_qty,
            purchase_price=p_price,
            selling_price=s_price,
            mrp=m_price,
            expiry_date=default_expiry,
            is_active=True,
        ))
        if init_qty > _DEC_ZERO:
            db.add(InventoryTransaction(
                shop_id=shop_id,
                product_id=prod.id,
                transaction_type=InventoryTxType.PURCHASE,
                quantity=init_qty,
                previous_stock=Decimal("0"),
                new_stock=init_qty,
                reference_type="INITIAL",
                notes="Imported from Master Agri Catalog",
            ))
        existing_codes.add(code_upper)
        existing_names.add(name_lower)
        imported.append({"id": prod.id, "product_code": prod.product_code, "product_name": prod.product_name})

    if imported:
        db.add(AuditLog(
            user_id=current_user.id,
            shop_id=shop_id,
            action=AuditAction.PRODUCT_CREATE,
            description=f"Imported {len(imported)} products from Master Agri Catalog",
        ))
        db.commit()

    return {
        "imported_count": len(imported),
        "skipped_count": skipped,
        "imported_products": imported,
    }


@router.post("/expiry-clearance")
def apply_expiry_clearance_discount(
    payload: ExpiryClearanceRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(_REQUIRE_KHATA_ACCESS),
):
    """Apply a 1-Click Clearance Discount (%) to a near-expiry product, its batches, and variants."""
    shop_id = get_user_shop_id(current_user)
    prod = (
        db.query(Product)
        .filter(Product.id == payload.product_id, Product.shop_id == shop_id)
        .with_for_update()
        .first()
    )
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found in your shop.")

    base_price = Decimal(str(prod.base_selling_price or prod.selling_price or 0)).quantize(Decimal("0.01"))
    if base_price <= _DEC_ZERO:
        raise HTTPException(status_code=400, detail="Product has no base selling price to discount.")

    if not prod.base_selling_price:
        prod.base_selling_price = base_price

    multiplier = (Decimal("100") - Decimal(str(payload.discount_percent))) / Decimal("100")
    new_price = max(Decimal("1.00"), (base_price * multiplier).quantize(Decimal("0.01")))
    prod.selling_price = new_price

    batches = (
        db.query(ProductBatch)
        .filter(ProductBatch.product_id == prod.id, ProductBatch.is_active == True)
        .with_for_update()
        .all()
    )
    for b in batches:
        b.selling_price = new_price

    variants = (
        db.query(ProductVariant)
        .filter(ProductVariant.product_id == prod.id, ProductVariant.is_active == True)
        .with_for_update()
        .all()
    )
    for v in variants:
        if len(variants) == 1:
            v.selling_price = new_price
        else:
            v_base = Decimal(str(v.mrp or v.selling_price or 0))
            if v_base > _DEC_ZERO:
                v.selling_price = max(Decimal("1.00"), (v_base * multiplier).quantize(Decimal("0.01")))

    db.add(AuditLog(
        user_id=current_user.id,
        shop_id=shop_id,
        action=AuditAction.PRODUCT_UPDATE,
        reference_type="Product",
        reference_id=prod.id,
        description=f"Applied {payload.discount_percent}% expiry clearance discount to {prod.product_name} (new price ₹{new_price})",
    ))
    db.commit()
    return {
        "product_id": prod.id,
        "product_name": prod.product_name,
        "base_selling_price": float(base_price),
        "discount_percent": float(payload.discount_percent),
        "new_selling_price": float(new_price),
    }


@router.get("/shift-handover")
def get_cashier_shift_handover(
    target_date: Optional[date] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """End-of-day Cashier Shift Handover Summary per IAM user for drawer reconciliation."""
    shop_id = current_user.shop_id
    users = db.query(User).filter(User.shop_id == shop_id).order_by(User.id.asc()).all()
    user_map: dict[int, dict] = {
        u.id: {
            "user_id": u.id,
            "username": u.username,
            "name": u.name,
            "role": u.role.value if hasattr(u.role, "value") else str(u.role),
            "bills_count": 0,
            "cash_sales": _DEC_ZERO,
            "upi_sales": _DEC_ZERO,
            "card_sales": _DEC_ZERO,
            "credit_sales_issued": _DEC_ZERO,
            "khata_cash_collected": _DEC_ZERO,
            "khata_upi_collected": _DEC_ZERO,
            "cash_refunds": _DEC_ZERO,
        }
        for u in users
    }

    sales_q = db.query(Sale).filter(Sale.shop_id == shop_id)
    khata_q = db.query(KhataPayment).filter(
        KhataPayment.shop_id == shop_id,
        KhataPayment.ledger_type == "CUSTOMER",
    )
    returns_q = db.query(SalesReturn).filter(SalesReturn.shop_id == shop_id)
    if target_date:
        start_dt = datetime.combine(target_date, datetime.min.time())
        end_dt = start_dt + timedelta(days=1)
        sales_q = sales_q.filter(Sale.sale_date >= start_dt, Sale.sale_date < end_dt)
        khata_q = khata_q.filter(KhataPayment.created_at >= start_dt, KhataPayment.created_at < end_dt)
        returns_q = returns_q.filter(SalesReturn.return_date >= start_dt, SalesReturn.return_date < end_dt)

    for s in sales_q.all():
        uid = getattr(s, "created_by", None) or getattr(s, "sold_by", None) or current_user.id
        bucket = user_map.get(uid) or next(iter(user_map.values()), None)
        if not bucket:
            continue
        bucket["bills_count"] += 1
        grand = Decimal(str(s.grand_total or 0)).quantize(Decimal("0.01"))
        pm = (s.payment_method.value if hasattr(s.payment_method, "value") else str(s.payment_method or "CASH")).upper()
        if pm == "SPLIT":
            bucket["cash_sales"] += Decimal(str(s.cash_paid or 0)).quantize(Decimal("0.01"))
            bucket["upi_sales"] += Decimal(str(s.upi_paid or 0)).quantize(Decimal("0.01"))
            bucket["credit_sales_issued"] += Decimal(str(s.credit_amount or 0)).quantize(Decimal("0.01"))
        elif pm == "CASH":
            bucket["cash_sales"] += grand
        elif pm == "UPI":
            bucket["upi_sales"] += grand
        elif pm == "CARD":
            bucket["card_sales"] += grand
        elif pm == "CREDIT":
            bucket["credit_sales_issued"] += grand

    for kp in khata_q.all():
        uid = kp.recorded_by or current_user.id
        bucket = user_map.get(uid) or next(iter(user_map.values()), None)
        if not bucket:
            continue
        amt = Decimal(str(kp.amount or 0)).quantize(Decimal("0.01"))
        if (kp.payment_mode or "CASH").upper() == "UPI":
            bucket["khata_upi_collected"] += amt
        else:
            bucket["khata_cash_collected"] += amt

    for sr in returns_q.all():
        rpm = (sr.refund_payment_method.value if hasattr(sr.refund_payment_method, "value") else str(sr.refund_payment_method or "CASH")).upper()
        if rpm == "CASH":
            uid = sr.created_by or current_user.id
            bucket = user_map.get(uid) or next(iter(user_map.values()), None)
            if bucket:
                bucket["cash_refunds"] += Decimal(str(sr.refund_grand_total or 0)).quantize(Decimal("0.01"))

    cashiers = []
    total_drawer_cash = _DEC_ZERO
    for b in user_map.values():
        net_cash = max(_DEC_ZERO, b["cash_sales"] + b["khata_cash_collected"] - b["cash_refunds"])
        total_drawer_cash += net_cash
        cashiers.append({
            **b,
            "cash_sales": float(b["cash_sales"]),
            "upi_sales": float(b["upi_sales"]),
            "card_sales": float(b["card_sales"]),
            "credit_sales_issued": float(b["credit_sales_issued"]),
            "khata_cash_collected": float(b["khata_cash_collected"]),
            "khata_upi_collected": float(b["khata_upi_collected"]),
            "cash_refunds": float(b["cash_refunds"]),
            "net_cash_in_drawer": float(net_cash),
        })

    return {
        "date": target_date.isoformat() if target_date else "ALL_TIME",
        "total_net_cash_in_drawer": float(total_drawer_cash),
        "cashiers": cashiers,
    }


@router.get("/compliance-register")
def get_agri_inspector_compliance_register(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Agriculture Department Inspector Audit Pack:
    1. Form O / Daily Stock-Cum-Price Display Board
    2. Batch-wise Farmer Sale Register (with Farmer Aadhar, Village, Batch & Expiry)
    """
    shop_id = current_user.shop_id
    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
    products = (
        db.query(Product)
        .filter(Product.shop_id == shop_id, Product.is_active == True)
        .order_by(Product.category.asc(), Product.product_name.asc())
        .all()
    )
    stock_board = [
        {
            "product_id": p.id,
            "product_code": p.product_code,
            "product_name": p.product_name,
            "company_name": p.company_name,
            "category": p.category or "Fertilizer",
            "batch_number": p.batch_number or "-",
            "expiry_date": p.expiry_date or None,
            "current_stock": float(p.current_stock or 0),
            "unit": p.unit or "Bags",
            "selling_price": float(p.selling_price or 0),
            "mrp": float(getattr(p, "mrp", None) or p.selling_price or 0),
        }
        for p in products
    ]

    recent_sales = (
        db.query(Sale)
        .options(selectinload(Sale.items))
        .filter(Sale.shop_id == shop_id)
        .order_by(Sale.sale_date.desc())
        .limit(100)
        .all()
    )
    batch_sale_register = []
    for s in recent_sales:
        for it in s.items:
            batch_sale_register.append({
                "invoice_number": s.invoice_number,
                "sale_date": (
                    s.sale_date.isoformat()
                    if hasattr(s.sale_date, "isoformat")
                    else (str(s.sale_date) if s.sale_date else None)
                ),
                "farmer_name": s.customer_name or "Walk-in Farmer",
                "farmer_phone": s.customer_phone or "-",
                "farmer_village": getattr(s, "customer_address", None) or "-",
                "farmer_aadhar": getattr(s, "customer_aadhar", None) or "-",
                "product_name": it.product_name,
                "company_name": getattr(it, "company_name", None) or "-",
                "batch_number": getattr(it, "batch_number", None) or "-",
                "quantity": float(it.quantity or 0),
                "unit": getattr(it, "unit", None) or "Bags",
                "total_amount": float(it.total or 0),
            })

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "shop_name": shop.shop_name if shop else "My Shop",
        "gstin": shop.gstin if shop else None,
        "fertilizer_license_no": shop.fertilizer_license_no if shop else None,
        "pesticide_license_no": shop.pesticide_license_no if shop else None,
        "seed_license_no": shop.seed_license_no if shop else None,
        "stock_cum_price_board": stock_board,
        "batch_sale_register": batch_sale_register,
    }


@router.get("/export/pdf")
def export_khata_or_compliance_pdf(
    tab: str = Query(
        default="compliance",
        description="farmers | farmer_statement | suppliers | compliance | form_m | price_board",
    ),
    customer_phone: Optional[str] = Query(default=None, max_length=20),
    customer_name: Optional[str] = Query(default=None, max_length=150),
    inline: bool = Query(default=False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Generate official standalone PDF for Farmer Khata, Supplier Payables, Form O, Form M, or Price Board."""
    shop_id = current_user.shop_id
    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first() or ShopSettings(
        shop_name="NockBill Agro Kendra"
    )
    doc_tab = (tab or "compliance").strip().lower()

    if doc_tab == "farmers":
        data = list_customer_khata(search=None, only_due=False, skip=0, limit=500, db=db, current_user=current_user)
        custs = data.get("customers") or []
        due_count = sum(1 for c in custs if Decimal(str(c.get("outstanding_balance", 0))) > Decimal("0"))
        pdf_bytes = generate_structured_table_pdf(
            shop=shop,
            document_title="FARMER CREDIT (KHATA) RECOVERY LEDGER",
            summary_metrics=[
                ("Registered Growers", str(data.get("total_customers", len(custs)))),
                ("Accounts With Due", str(due_count)),
                ("Outstanding Udhar", f"Rs.{Decimal(str(data.get('total_outstanding_udhar', 0))):,.2f}"),
            ],
            headers=["#", "Farmer Name", "Mobile", "Total Billed (Rs.)", "Credit (Rs.)", "Repaid (Rs.)", "Pending Due (Rs.)"],
            rows=[
                [
                    str(idx),
                    c.get("customer_name") or "Farmer",
                    c.get("customer_phone") or "-",
                    f"{Decimal(str(c.get('total_billed', 0))):,.2f}",
                    f"{Decimal(str(c.get('total_credit_billed', 0))):,.2f}",
                    f"{Decimal(str(c.get('total_repaid', 0))):,.2f}",
                    f"{Decimal(str(c.get('outstanding_balance', 0))):,.2f}",
                ]
                for idx, c in enumerate(custs, 1)
            ],
            col_widths_mm=[10, 44, 26, 28, 26, 26, 30],
            right_align_cols=[3, 4, 5, 6],
        )
        fname = build_pdf_filename("Farmer_Khata_Ledger", shop.shop_name)
    elif doc_tab == "farmer_statement":
        clean_ph = (customer_phone or "").strip()
        clean_nm = (customer_name or "Farmer").strip()
        q_sales = db.query(Sale).filter(Sale.shop_id == shop_id)
        if clean_ph:
            q_sales = q_sales.filter(Sale.customer_phone == clean_ph)
        elif clean_nm:
            q_sales = q_sales.filter(func.lower(Sale.customer_name) == clean_nm.lower())
        f_sales = q_sales.order_by(Sale.sale_date.desc()).limit(200).all()
        tot_billed = sum(Decimal(str(s.grand_total or 0)) for s in f_sales)
        tot_cred = sum(_extract_credit_component(s) for s in f_sales)
        pdf_bytes = generate_structured_table_pdf(
            shop=shop,
            document_title=f"FARMER ACCOUNT STATEMENT — {clean_nm.upper()}",
            subtitle=f"Mobile: {clean_ph or 'N/A'}",
            summary_metrics=[
                ("Invoices", str(len(f_sales))),
                ("Total Billed", f"Rs.{tot_billed:,.2f}"),
                ("Credit Component", f"Rs.{tot_cred:,.2f}"),
            ],
            headers=["#", "Invoice No", "Date", "Mode", "Credit (Rs.)", "Bill Total (Rs.)"],
            rows=[
                [
                    str(idx),
                    s.invoice_number,
                    s.sale_date.strftime("%d/%m/%Y") if s.sale_date else "-",
                    s.payment_method.value if hasattr(s.payment_method, "value") else str(s.payment_method or "CASH"),
                    f"{_extract_credit_component(s):,.2f}",
                    f"{Decimal(str(s.grand_total or 0)):,.2f}",
                ]
                for idx, s in enumerate(f_sales, 1)
            ],
            col_widths_mm=[12, 46, 32, 32, 34, 34],
            right_align_cols=[4, 5],
        )
        fname = build_pdf_filename("Farmer_Statement", shop.shop_name, identifier=clean_ph or clean_nm)
    elif doc_tab == "suppliers":
        if not is_owner(current_user):
            raise HTTPException(status_code=403, detail="Owner access required")
        s_data = list_supplier_khata(db=db, current_user=current_user)
        supps = s_data.get("suppliers") or []
        pdf_bytes = generate_structured_table_pdf(
            shop=shop,
            document_title="SUPPLIER ACCOUNTS PAYABLE REGISTER",
            summary_metrics=[
                ("Suppliers", str(s_data.get("total_suppliers", len(supps)))),
                ("Pending Payables", f"Rs.{Decimal(str(s_data.get('total_outstanding_payable', 0))):,.2f}"),
            ],
            headers=["#", "Supplier / Manufacturer", "GSTIN", "Inward Value (Rs.)", "Paid (Rs.)", "Pending (Rs.)"],
            rows=[
                [
                    str(idx),
                    s.get("supplier_name") or "Supplier",
                    s.get("supplier_gstin") or "Unregistered",
                    f"{Decimal(str(s.get('total_purchased', 0))):,.2f}",
                    f"{Decimal(str(s.get('total_paid', 0))):,.2f}",
                    f"{Decimal(str(s.get('outstanding_payable', 0))):,.2f}",
                ]
                for idx, s in enumerate(supps, 1)
            ],
            col_widths_mm=[10, 56, 34, 30, 30, 30],
            right_align_cols=[3, 4, 5],
        )
        fname = build_pdf_filename("Supplier_Payables_Register", shop.shop_name)
    elif doc_tab == "form_m":
        pesticides = (
            db.query(Product)
            .filter(
                Product.shop_id == shop_id,
                Product.is_active == True,
                func.lower(Product.category).like("%pesticide%"),
            )
            .order_by(Product.product_name.asc())
            .all()
        )
        pdf_bytes = generate_structured_table_pdf(
            shop=shop,
            document_title="STATUTORY FORM M — INSECTICIDES STOCK & CIB-RC REGISTER",
            subtitle="Maintained under Rule 15 of the Insecticides Rules, 1971 & Insecticides Act, 1968",
            summary_metrics=[
                ("Registered Formulations", str(len(pesticides))),
                ("CIB License", getattr(shop, "pesticide_license_no", None) or "Active"),
            ],
            headers=["#", "Formulation & Brand", "Manufacturer", "Batch No", "Expiry", "Stock", "Rate (Rs.)"],
            rows=[
                [
                    str(idx),
                    p.product_name,
                    p.company_name or "-",
                    p.batch_number or "-",
                    p.expiry_date or "-",
                    f"{Decimal(str(p.current_stock or 0)):g} {p.unit or ''}",
                    f"{Decimal(str(p.selling_price or 0)):,.2f}",
                ]
                for idx, p in enumerate(pesticides, 1)
            ],
            col_widths_mm=[10, 52, 34, 26, 22, 24, 22],
            right_align_cols=[5, 6],
            footer_notice="Certified Insecticides Act 1968 Form M Stock Register. Expired batches are segregated from counter sale under strict FEFO.",
        )
        fname = build_pdf_filename("Form_M_Pesticide_Register", shop.shop_name)
    else:
        comp = get_agri_inspector_compliance_register(db=db, current_user=current_user)
        board = comp.get("stock_cum_price_board") or []
        doc_title = (
            "APMC / FORM O RETAIL STOCK-CUM-PRICE DISPLAY BOARD"
            if doc_tab == "price_board"
            else "STATUTORY FORM O & STOCK-CUM-PRICE COMPLIANCE REGISTER"
        )
        pdf_bytes = generate_structured_table_pdf(
            shop=shop,
            document_title=doc_title,
            subtitle="Maintained under Clause 4 & Clause 8 of Fertilizer (Control) Order, 1985",
            summary_metrics=[
                ("Listed SKUs", str(len(board))),
                ("FCO License", comp.get("fertilizer_license_no") or "Active"),
                ("Batch Sales Logged", str(len(comp.get("batch_sale_register") or []))),
            ],
            headers=["#", "Product & Grade", "Manufacturer", "Category", "Batch / Lot", "Available Stock", "Retail Rate (Rs.)"],
            rows=[
                [
                    str(idx),
                    str(p.get("product_name") or ""),
                    str(p.get("company_name") or "-"),
                    str(p.get("category") or "Fertilizer"),
                    str(p.get("batch_number") or "-"),
                    f"{p.get('current_stock', 0)} {p.get('unit') or 'Bags'}",
                    f"{Decimal(str(p.get('selling_price', 0))):,.2f}",
                ]
                for idx, p in enumerate(board, 1)
            ],
            col_widths_mm=[10, 48, 32, 24, 26, 24, 26],
            right_align_cols=[5, 6],
            footer_notice="Statutory Notice: Selling above printed MRP is prohibited under the Essential Commodities Act, 1955.",
        )
        doc_type = "APMC_Form_O_Price_Board" if doc_tab == "price_board" else "Form_O_Compliance_Register"
        fname = build_pdf_filename(doc_type, shop.shop_name)

    clean_fname = sanitize_download_filename(fname, fallback="Statutory_Register.pdf")
    disposition = "inline" if inline else "attachment"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'{disposition}; filename="{clean_fname}"'},
    )
