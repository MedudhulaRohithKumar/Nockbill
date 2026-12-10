from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Dict, List, Literal, Optional, Tuple

import io

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import and_, case, extract, func, text
from sqlalchemy.orm import Session, selectinload

from app.database.base import get_db
from app.models.models import (
    Expense,
    GstTransaction,
    KhataPayment,
    PaymentMethod,
    Product,
    ProductBatch,
    Purchase,
    Sale,
    SaleItem,
    SalesReturn,
    SalesReturnItem,
    ShopSettings,
    User,
    WhatsAppPhoneStatus,
)
from app.reports.accounting_export import (
    generate_busy_accounting_excel,
    generate_tally_prime_xml,
)
from app.reports.ledger_pdfs import generate_structured_table_pdf
from app.routers.khata import _extract_credit_component, _extract_credit_return_component
from app.schemas.schemas import GstReportRow, GstReportSummary
from app.services.whatsapp_service import normalize_indian_phone
from app.utils.auth import get_current_user, get_effective_permissions, get_user_shop_id, is_owner, require_permission
from app.utils.helpers import build_pdf_filename, format_bill_issuer, sanitize_download_filename
from app.utils.stock_sync import normalize_category_name

router = APIRouter(prefix="/api/reports", tags=["Reports"])
_REQUIRE_REPORTS_ACCESS = require_permission("reports")

_IST = timezone(timedelta(hours=5, minutes=30))
_DEFAULT_CATEGORY_PRODUCTS_LIMIT = 50
_COL_TAXABLE_RS = "Taxable (Rs.)"
_KEY_INVOICE_IDS = "invoice_ids"
_KEY_QUANTITY = "quantity"
_KEY_TAXABLE_VALUE = "taxable_value"
_KEY_CGST = "cgst"
_KEY_SGST = "sgst"
_KEY_IGST = "igst"
_KEY_TOTAL_GST = "total_gst"
_KEY_GROSS_SALES = "gross_sales"
_KEY_TOTAL_QUANTITY = "total_quantity"
_KEY_SUMMARY = "summary"
_KEY_CATEGORIES = "categories"
_KEY_PRODUCTS = "products"
_KEY_PRODUCT_KEYS = "product_keys"
_KEY_PRODUCT_ID = "product_id"
_KEY_PRODUCT_NAME = "product_name"
_KEY_TRADE_NAME = "trade_name"
_KEY_COMPANY_NAME = "company_name"
_KEY_CATEGORY = "category"
_KEY_HSN_CODE = "hsn_code"
_KEY_UNIT = "unit"
_KEY_LAST_SOLD_DATE = "last_sold_date"
_KEY_INVOICE_COUNT = "invoice_count"
_KEY_GST_RATE = "gst_rate"
_KEY_BILL_COUNT = "bill_count"
_KEY_TOTAL_SPEND = "total_spend"
_KEY_AVG_BILL_VALUE = "avg_bill_value"
_KEY_DAYS_LAST_VISIT = "days_since_last_visit"
_KEY_OUTSTANDING_KHATA = "outstanding_khata"
_KEY_LAST_PURCHASE_DATE = "last_purchase_date"
_KEY_LAST_SALE_DT = "last_sale_dt"
_KEY_CUSTOMER_KEY = "customer_key"
_PREFIX_PHONE = "PHONE:"
_PREFIX_NAME = "NAME:"
_TWO_PLACES = Decimal("0.01")
_ZERO_DEC = Decimal("0")
_NOTIF_CAT_INVENTORY = "Inventory"
_NOTIF_CAT_EXPIRY = "Expiry Watch"
_NOTIF_CAT_KHATA = "Farmer Khata"
_NOTIF_CAT_RETURNS = "Returns"
_NOTIF_CAT_COMPLIANCE = "Compliance"
_NOTIF_CAT_SALES = "Sales Pulse"
_ROUTE_INVENTORY = "/inventory"
_ROUTE_KHATA = "/khata"
_ROUTE_RETURNS = "/returns"
_ROUTE_SETTINGS = "/settings"
_ROUTE_DASHBOARD = "/dashboard"
_ROUTE_POS = "/pos"
_SEV_CRITICAL = "critical"
_SEV_WARNING = "warning"
_SEV_INFO = "info"
_SEV_SUCCESS = "success"

_STANDARD_GST_SLABS: Tuple[Decimal, ...] = (
    Decimal("0"),
    Decimal("5"),
    Decimal("12"),
    Decimal("18"),
    Decimal("28"),
)

_STANDARD_CATEGORIES: Tuple[str, ...] = (
    "Fertilizer",
    "Pesticide",
    "Seeds",
    "Micronutrients",
    "Bio-Fertilizer",
    "Organic",
    "Others",
)


def _ist_start_to_utc_naive(d: date) -> datetime:
    """Convert IST calendar day start (00:00:00+05:30) to UTC-naive datetime for DB filtering (SD7)."""
    return datetime(d.year, d.month, d.day, 0, 0, 0, tzinfo=_IST).astimezone(timezone.utc).replace(tzinfo=None)


def _ist_end_to_utc_naive(d: date) -> datetime:
    """Convert IST calendar day end (23:59:59.999999+05:30) to UTC-naive datetime for DB filtering (SD7)."""
    return datetime(d.year, d.month, d.day, 23, 59, 59, 999999, tzinfo=_IST).astimezone(timezone.utc).replace(tzinfo=None)


def _ist_month_bounds_utc_naive(year: int, month: int) -> Tuple[datetime, datetime]:
    """Convert an IST calendar month into an index-friendly UTC-naive [start, end] range (SD7)."""
    first_day = date(year, month, 1)
    next_month_first = date(year + 1, 1, 1) if month == 12 else date(year, month + 1, 1)
    last_day = next_month_first - timedelta(days=1)
    return _ist_start_to_utc_naive(first_day), _ist_end_to_utc_naive(last_day)


def _effective_cost_expr():
    """Prefer immutable SaleItem.cost_price snapshot; fall back to Product.purchase_price for legacy rows (B6)."""
    return func.coalesce(SaleItem.cost_price, Product.purchase_price, Decimal("0"))


def _effective_return_cost_expr():
    """Prefer immutable SalesReturnItem.cost_price snapshot; fall back to Product.purchase_price (SD2)."""
    return func.coalesce(SalesReturnItem.cost_price, Product.purchase_price, Decimal("0"))


def _sql_day_expr(db: Session, column):
    """Bucket UTC timestamps by IST (+05:30) calendar day (SD7)."""
    dialect = db.bind.dialect.name if db.bind is not None else "sqlite"
    if dialect == "postgresql":
        return func.to_char(column + text("INTERVAL '330 minutes'"), "YYYY-MM-DD")
    return func.strftime("%Y-%m-%d", column, "+5 hours", "+30 minutes")


def _sql_hour_expr(db: Session, column):
    """Bucket UTC timestamps by IST (+05:30) hour of day (SD7)."""
    dialect = db.bind.dialect.name if db.bind is not None else "sqlite"
    if dialect == "postgresql":
        return extract("hour", column + text("INTERVAL '330 minutes'"))
    return func.cast(func.strftime("%H", column, "+5 hours", "+30 minutes"), Sale.id.type)


def _resolve_date_window(
    preset: Optional[str],
    start_date: Optional[str],
    end_date: Optional[str],
) -> Tuple[datetime, datetime]:
    """Resolve preset or explicit date strings into UTC-naive bounds aligned to IST business days (SD7)."""
    now_ist = datetime.now(_IST)
    today_ist = now_ist.date()
    now_utc_naive = now_ist.astimezone(timezone.utc).replace(tzinfo=None)
    dt_start: Optional[datetime] = None
    dt_end: Optional[datetime] = None

    if preset == "today":
        dt_start = _ist_start_to_utc_naive(today_ist)
        dt_end = _ist_end_to_utc_naive(today_ist)
    elif preset == "yesterday":
        yest = today_ist - timedelta(days=1)
        dt_start = _ist_start_to_utc_naive(yest)
        dt_end = _ist_end_to_utc_naive(yest)
    elif preset == "last_7_days":
        dt_start = _ist_start_to_utc_naive(today_ist - timedelta(days=7))
        dt_end = now_utc_naive
    elif preset == "this_month":
        dt_start = _ist_start_to_utc_naive(date(today_ist.year, today_ist.month, 1))
        dt_end = now_utc_naive
    elif preset == "last_month":
        first_this = date(today_ist.year, today_ist.month, 1)
        last_month_end_day = first_this - timedelta(days=1)
        dt_start = _ist_start_to_utc_naive(date(last_month_end_day.year, last_month_end_day.month, 1))
        dt_end = _ist_end_to_utc_naive(last_month_end_day)
    elif preset == "all":
        # Cap open-ended preset at 3 years to keep analytics responsive at scale (B5)
        dt_start = _ist_start_to_utc_naive(date(max(2020, today_ist.year - 3), 1, 1))
        dt_end = now_utc_naive

    if start_date:
        try:
            if "T" in start_date or " " in start_date:
                parsed = datetime.fromisoformat(start_date.replace("Z", "+00:00").replace(" ", "T"))
                dt_start = parsed.astimezone(timezone.utc).replace(tzinfo=None) if parsed.tzinfo else parsed
            else:
                dt_start = _ist_start_to_utc_naive(date.fromisoformat(start_date))
        except Exception:
            pass

    if end_date:
        try:
            if "T" in end_date or " " in end_date:
                parsed = datetime.fromisoformat(end_date.replace("Z", "+00:00").replace(" ", "T"))
                dt_end = parsed.astimezone(timezone.utc).replace(tzinfo=None) if parsed.tzinfo else parsed
            else:
                dt_end = _ist_end_to_utc_naive(date.fromisoformat(end_date))
        except Exception:
            pass

    return dt_start or _ist_start_to_utc_naive(date(today_ist.year, today_ist.month, 1)), dt_end or now_utc_naive


# ─── GST Report ──────────────────────────────────────────────────────────────

@router.get("/gst", response_model=GstReportSummary)
def gst_report(
    month: Optional[int] = Query(None, ge=1, le=12),
    year: Optional[int] = Query(None, ge=2020),
    from_date: Optional[date] = None,
    to_date: Optional[date] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=5000),
    db: Session = Depends(get_db),
    current_user: User = Depends(_REQUIRE_REPORTS_ACCESS),
):
    shop_id = get_user_shop_id(current_user)
    base_query = db.query(GstTransaction).filter(GstTransaction.shop_id == shop_id)
    if month and year:
        m_start, m_end = _ist_month_bounds_utc_naive(year, month)
        base_query = base_query.filter(
            GstTransaction.transaction_date >= m_start,
            GstTransaction.transaction_date <= m_end,
        )
    elif from_date and to_date:
        base_query = base_query.filter(
            GstTransaction.transaction_date >= _ist_start_to_utc_naive(from_date),
            GstTransaction.transaction_date <= _ist_end_to_utc_naive(to_date),
        )

    # SQL GROUP BY across ALL GST slabs AND interstate vs intrastate supply (B5, B6, FIN-05)
    interstate_expr = func.coalesce(Sale.is_interstate, False)
    slab_rows = (
        base_query.outerjoin(Sale, Sale.id == GstTransaction.sale_id)
        .with_entities(
            GstTransaction.gst_rate,
            interstate_expr.label("is_interstate"),
            func.coalesce(func.sum(GstTransaction.taxable_amount), Decimal("0")).label("taxable"),
            func.coalesce(func.sum(GstTransaction.gst_amount), Decimal("0")).label("gst"),
        )
        .group_by(GstTransaction.gst_rate, interstate_expr)
        .all()
    )

    slab_map: Dict[Decimal, Dict[str, Decimal]] = {
        slab: {"taxable": Decimal("0"), "intra_gst": Decimal("0"), "inter_gst": Decimal("0")}
        for slab in _STANDARD_GST_SLABS
    }
    total_taxable = Decimal("0")
    total_intra_gst = Decimal("0")
    total_inter_gst = Decimal("0")

    for row in slab_rows:
        rate_key = Decimal(str(row.gst_rate or 0)).normalize()
        if rate_key == rate_key.to_integral_value():
            rate_key = rate_key.quantize(Decimal("1"))
        taxable_val = Decimal(str(row.taxable or 0))
        gst_val = Decimal(str(row.gst or 0))
        is_inter = bool(row.is_interstate)
        total_taxable += taxable_val
        if rate_key not in slab_map:
            slab_map[rate_key] = {"taxable": Decimal("0"), "intra_gst": Decimal("0"), "inter_gst": Decimal("0")}
        slab_map[rate_key]["taxable"] += taxable_val
        if is_inter:
            slab_map[rate_key]["inter_gst"] += gst_val
            total_inter_gst += gst_val
        else:
            slab_map[rate_key]["intra_gst"] += gst_val
            total_intra_gst += gst_val

    total_gst = total_intra_gst + total_inter_gst
    gst5_sales = slab_map[Decimal("5")]["taxable"]
    gst5_amount = slab_map[Decimal("5")]["intra_gst"] + slab_map[Decimal("5")]["inter_gst"]
    gst18_sales = slab_map[Decimal("18")]["taxable"]
    gst18_amount = slab_map[Decimal("18")]["intra_gst"] + slab_map[Decimal("18")]["inter_gst"]

    gst_breakdown = [
        {
            "gst_rate": float(rate),
            "taxable_value": float(vals["taxable"]),
            "cgst": float(vals["intra_gst"] / Decimal("2")),
            "sgst": float(vals["intra_gst"] / Decimal("2")),
            "igst": float(vals["inter_gst"]),
            "total_tax": float(vals["intra_gst"] + vals["inter_gst"]),
        }
        for rate, vals in sorted(slab_map.items(), key=lambda kv: kv[0])
    ]

    # Paginated ledger rows (summary totals above remain exact across all rows)
    transactions = (
        base_query.order_by(GstTransaction.transaction_date.desc())
        .offset(skip)
        .limit(limit)
        .all()
    )
    rows = [
        GstReportRow(
            transaction_date=tx.transaction_date,
            invoice_number=tx.invoice_number,
            taxable_amount=tx.taxable_amount,
            gst_rate=tx.gst_rate,
            gst_amount=tx.gst_amount,
            total=tx.taxable_amount + tx.gst_amount,
        )
        for tx in transactions
    ]

    period = f"{month}/{year}" if month and year else (
        f"{from_date} to {to_date}" if from_date else "All Time"
    )

    return {
        "period": period,
        "from_date": str(from_date) if from_date else None,
        "to_date": str(to_date) if to_date else None,
        "total_sales": float(total_taxable + total_gst),
        "taxable_amount": float(total_taxable),
        "total_taxable": float(total_taxable),
        "total_cgst": float(total_intra_gst / Decimal("2")),
        "total_sgst": float(total_intra_gst / Decimal("2")),
        "total_igst": float(total_inter_gst),
        "total_gst": float(total_gst),
        "total_tax": float(total_gst),
        "gst_5_sales": float(gst5_sales),
        "gst_5_amount": float(gst5_amount),
        "gst_18_sales": float(gst18_sales),
        "gst_18_amount": float(gst18_amount),
        "gst_breakdown": gst_breakdown,
        "rows": [
            {
                "transaction_date": r.transaction_date.isoformat(),
                "invoice_number": r.invoice_number,
                "taxable_amount": float(r.taxable_amount),
                "gst_rate": float(r.gst_rate),
                "gst_amount": float(r.gst_amount),
                "total": float(r.total),
            }
            for r in rows
        ],
    }


def _normalize_gst_rate_key(raw_rate: Any) -> Decimal:
    """Normalize numeric GST percentage rates (e.g. 18.00 -> Decimal('18'), 12.50 -> Decimal('12.5'))."""
    rate_dec = Decimal(str(raw_rate if raw_rate is not None else 0)).normalize()
    if rate_dec == rate_dec.to_integral_value():
        return rate_dec.quantize(Decimal("1"))
    return rate_dec


def _format_gst_slab_label(rate_dec: Decimal) -> str:
    if rate_dec == _ZERO_DEC:
        return "0% GST (Exempt)"
    return f"{float(rate_dec):g}% GST"


def _new_gst_bucket() -> Dict[str, Any]:
    return {
        _KEY_INVOICE_IDS: set(),
        _KEY_QUANTITY: _ZERO_DEC,
        _KEY_TAXABLE_VALUE: _ZERO_DEC,
        _KEY_CGST: _ZERO_DEC,
        _KEY_SGST: _ZERO_DEC,
        _KEY_IGST: _ZERO_DEC,
        _KEY_TOTAL_GST: _ZERO_DEC,
        _KEY_GROSS_SALES: _ZERO_DEC,
    }


def _accumulate_bucket(
    bucket: Dict[str, Any],
    sale_id: int,
    qty: Decimal,
    taxable: Decimal,
    cgst: Decimal,
    sgst: Decimal,
    igst: Decimal,
    line_gst: Decimal,
    line_total: Decimal,
) -> None:
    bucket[_KEY_INVOICE_IDS].add(sale_id)
    bucket[_KEY_QUANTITY] += qty
    bucket[_KEY_TAXABLE_VALUE] += taxable
    bucket[_KEY_CGST] += cgst
    bucket[_KEY_SGST] += sgst
    bucket[_KEY_IGST] += igst
    bucket[_KEY_TOTAL_GST] += line_gst
    bucket[_KEY_GROSS_SALES] += line_total


def _build_gst_products_report(
    db: Session,
    shop_id: int,
    from_date: Optional[date] = None,
    to_date: Optional[date] = None,
    gst_rate: Optional[Decimal] = None,
    category: Optional[str] = None,
) -> Dict[str, Any]:
    """Aggregate sold products and categories grouped by GST slab (0%, 5%, 12%, 18%, 28%, custom)."""
    start_d = from_date
    end_d = to_date
    if start_d and end_d and start_d > end_d:
        start_d, end_d = end_d, start_d

    q = (
        db.query(
            SaleItem.product_id,
            SaleItem.product_name,
            SaleItem.trade_name,
            SaleItem.company_name,
            SaleItem.hsn_code,
            SaleItem.unit,
            SaleItem.gst_rate,
            SaleItem.quantity,
            SaleItem.gst_amount,
            SaleItem.total,
            Sale.id.label("sale_id"),
            Sale.sale_date,
            Sale.is_interstate,
            Product.category.label("product_category"),
        )
        .join(Sale, Sale.id == SaleItem.sale_id)
        .outerjoin(Product, Product.id == SaleItem.product_id)
        .filter(Sale.shop_id == shop_id)
    )
    if start_d and end_d:
        q = q.filter(
            Sale.sale_date >= _ist_start_to_utc_naive(start_d),
            Sale.sale_date <= _ist_end_to_utc_naive(end_d),
        )
    elif start_d:
        q = q.filter(Sale.sale_date >= _ist_start_to_utc_naive(start_d))
    elif end_d:
        q = q.filter(Sale.sale_date <= _ist_end_to_utc_naive(end_d))

    raw_rows = q.order_by(Sale.sale_date.desc(), SaleItem.id.asc()).all()

    target_rate = _normalize_gst_rate_key(gst_rate) if gst_rate is not None else None
    raw_cat_filter = (category or "").strip()
    target_cat = (
        normalize_category_name(raw_cat_filter).lower()
        if raw_cat_filter and raw_cat_filter.upper() != "ALL"
        else None
    )

    slabs_state: Dict[Decimal, Dict[str, Any]] = {}
    if target_rate is not None:
        slabs_state[target_rate] = {
            _KEY_SUMMARY: _new_gst_bucket(),
            _KEY_CATEGORIES: {},
            _KEY_PRODUCTS: {},
        }
    else:
        for std_rate in _STANDARD_GST_SLABS:
            norm_std = _normalize_gst_rate_key(std_rate)
            slabs_state[norm_std] = {
                _KEY_SUMMARY: _new_gst_bucket(),
                _KEY_CATEGORIES: {},
                _KEY_PRODUCTS: {},
            }

    available_categories_set: set[str] = set()
    for row in raw_rows:
        canonical_cat = normalize_category_name(row.product_category)
        available_categories_set.add(canonical_cat)

        rate_key = _normalize_gst_rate_key(row.gst_rate)
        if target_rate is not None and rate_key != target_rate:
            continue
        if target_cat is not None and canonical_cat.lower() != target_cat:
            continue

        if rate_key not in slabs_state:
            slabs_state[rate_key] = {
                _KEY_SUMMARY: _new_gst_bucket(),
                _KEY_CATEGORIES: {},
                _KEY_PRODUCTS: {},
            }

        qty = Decimal(str(row.quantity or 0))
        line_total = Decimal(str(row.total or 0)).quantize(_TWO_PLACES)
        line_gst = Decimal(str(row.gst_amount or 0)).quantize(_TWO_PLACES)
        line_taxable = max(_ZERO_DEC, line_total - line_gst).quantize(_TWO_PLACES)
        if bool(row.is_interstate):
            igst_amt = line_gst
            cgst_amt = _ZERO_DEC
            sgst_amt = _ZERO_DEC
        else:
            cgst_amt = (line_gst / Decimal("2")).quantize(_TWO_PLACES)
            sgst_amt = (line_gst - cgst_amt).quantize(_TWO_PLACES)
            igst_amt = _ZERO_DEC

        slab_entry = slabs_state[rate_key]
        _accumulate_bucket(
            slab_entry[_KEY_SUMMARY],
            int(row.sale_id),
            qty,
            line_taxable,
            cgst_amt,
            sgst_amt,
            igst_amt,
            line_gst,
            line_total,
        )

        cat_bucket = slab_entry[_KEY_CATEGORIES].setdefault(canonical_cat, _new_gst_bucket())
        cat_bucket.setdefault(_KEY_PRODUCT_KEYS, set())
        prod_key = (
            row.product_id if row.product_id is not None else (row.product_name or "").strip().lower(),
            (row.hsn_code or "").strip(),
            canonical_cat,
        )
        cat_bucket[_KEY_PRODUCT_KEYS].add(prod_key)
        _accumulate_bucket(
            cat_bucket,
            int(row.sale_id),
            qty,
            line_taxable,
            cgst_amt,
            sgst_amt,
            igst_amt,
            line_gst,
            line_total,
        )

        prod_bucket = slab_entry[_KEY_PRODUCTS].get(prod_key)
        if prod_bucket is None:
            prod_bucket = {
                **_new_gst_bucket(),
                _KEY_PRODUCT_ID: row.product_id,
                _KEY_PRODUCT_NAME: row.product_name or "Agro Input Item",
                _KEY_TRADE_NAME: row.trade_name or "",
                _KEY_COMPANY_NAME: row.company_name or "",
                _KEY_CATEGORY: canonical_cat,
                _KEY_HSN_CODE: row.hsn_code or "",
                _KEY_UNIT: row.unit or "Bags",
                _KEY_LAST_SOLD_DATE: row.sale_date,
            }
            slab_entry[_KEY_PRODUCTS][prod_key] = prod_bucket
        if row.sale_date and (prod_bucket[_KEY_LAST_SOLD_DATE] is None or row.sale_date > prod_bucket[_KEY_LAST_SOLD_DATE]):
            prod_bucket[_KEY_LAST_SOLD_DATE] = row.sale_date
        if not prod_bucket[_KEY_TRADE_NAME] and row.trade_name:
            prod_bucket[_KEY_TRADE_NAME] = row.trade_name
        if not prod_bucket[_KEY_HSN_CODE] and row.hsn_code:
            prod_bucket[_KEY_HSN_CODE] = row.hsn_code
        _accumulate_bucket(
            prod_bucket,
            int(row.sale_id),
            qty,
            line_taxable,
            cgst_amt,
            sgst_amt,
            igst_amt,
            line_gst,
            line_total,
        )

    slabs_out: List[Dict[str, Any]] = []
    tot_qty = _ZERO_DEC
    tot_taxable = _ZERO_DEC
    tot_cgst = _ZERO_DEC
    tot_sgst = _ZERO_DEC
    tot_igst = _ZERO_DEC
    tot_gst = _ZERO_DEC
    tot_gross = _ZERO_DEC
    tot_products = 0
    slabs_with_sales = 0

    for rate_key, data in sorted(slabs_state.items(), key=lambda kv: kv[0]):
        summary_b = data[_KEY_SUMMARY]
        products_list: List[Dict[str, Any]] = []
        for p_item in data[_KEY_PRODUCTS].values():
            p_qty = p_item[_KEY_QUANTITY]
            p_gross = p_item[_KEY_GROSS_SALES]
            avg_price = (p_gross / p_qty).quantize(_TWO_PLACES) if p_qty > _ZERO_DEC else _ZERO_DEC
            products_list.append(
                {
                    _KEY_PRODUCT_ID: p_item[_KEY_PRODUCT_ID],
                    _KEY_PRODUCT_NAME: p_item[_KEY_PRODUCT_NAME],
                    _KEY_TRADE_NAME: p_item[_KEY_TRADE_NAME],
                    _KEY_COMPANY_NAME: p_item[_KEY_COMPANY_NAME],
                    _KEY_CATEGORY: p_item[_KEY_CATEGORY],
                    _KEY_HSN_CODE: p_item[_KEY_HSN_CODE],
                    _KEY_UNIT: p_item[_KEY_UNIT],
                    _KEY_GST_RATE: float(rate_key),
                    _KEY_INVOICE_COUNT: len(p_item[_KEY_INVOICE_IDS]),
                    "quantity_sold": float(p_qty),
                    "avg_unit_price": float(avg_price),
                    _KEY_TAXABLE_VALUE: float(p_item[_KEY_TAXABLE_VALUE]),
                    _KEY_CGST: float(p_item[_KEY_CGST]),
                    _KEY_SGST: float(p_item[_KEY_SGST]),
                    _KEY_IGST: float(p_item[_KEY_IGST]),
                    _KEY_TOTAL_GST: float(p_item[_KEY_TOTAL_GST]),
                    _KEY_GROSS_SALES: float(p_gross),
                    _KEY_LAST_SOLD_DATE: p_item[_KEY_LAST_SOLD_DATE].isoformat() if p_item[_KEY_LAST_SOLD_DATE] else None,
                }
            )
        products_list.sort(key=lambda item: (-item[_KEY_GROSS_SALES], item[_KEY_PRODUCT_NAME].lower()))

        categories_list = [
            {
                _KEY_CATEGORY: cat_name,
                "product_count": len(cat_b.get(_KEY_PRODUCT_KEYS, ())),
                _KEY_INVOICE_COUNT: len(cat_b[_KEY_INVOICE_IDS]),
                _KEY_TOTAL_QUANTITY: float(cat_b[_KEY_QUANTITY]),
                _KEY_TAXABLE_VALUE: float(cat_b[_KEY_TAXABLE_VALUE]),
                _KEY_CGST: float(cat_b[_KEY_CGST]),
                _KEY_SGST: float(cat_b[_KEY_SGST]),
                _KEY_IGST: float(cat_b[_KEY_IGST]),
                _KEY_TOTAL_GST: float(cat_b[_KEY_TOTAL_GST]),
                _KEY_GROSS_SALES: float(cat_b[_KEY_GROSS_SALES]),
            }
            for cat_name, cat_b in data[_KEY_CATEGORIES].items()
        ]
        categories_list.sort(key=lambda item: (-item[_KEY_GROSS_SALES], item[_KEY_CATEGORY].lower()))

        if products_list:
            slabs_with_sales += 1
        tot_products += len(products_list)
        tot_qty += summary_b[_KEY_QUANTITY]
        tot_taxable += summary_b[_KEY_TAXABLE_VALUE]
        tot_cgst += summary_b[_KEY_CGST]
        tot_sgst += summary_b[_KEY_SGST]
        tot_igst += summary_b[_KEY_IGST]
        tot_gst += summary_b[_KEY_TOTAL_GST]
        tot_gross += summary_b[_KEY_GROSS_SALES]

        slabs_out.append(
            {
                _KEY_GST_RATE: float(rate_key),
                "slab_label": _format_gst_slab_label(rate_key),
                "product_count": len(products_list),
                _KEY_INVOICE_COUNT: len(summary_b[_KEY_INVOICE_IDS]),
                _KEY_TOTAL_QUANTITY: float(summary_b[_KEY_QUANTITY]),
                _KEY_TAXABLE_VALUE: float(summary_b[_KEY_TAXABLE_VALUE]),
                _KEY_CGST: float(summary_b[_KEY_CGST]),
                _KEY_SGST: float(summary_b[_KEY_SGST]),
                _KEY_IGST: float(summary_b[_KEY_IGST]),
                _KEY_TOTAL_GST: float(summary_b[_KEY_TOTAL_GST]),
                _KEY_GROSS_SALES: float(summary_b[_KEY_GROSS_SALES]),
                _KEY_CATEGORIES: categories_list,
                _KEY_PRODUCTS: products_list,
            }
        )

    return {
        "from_date": start_d.isoformat() if start_d else None,
        "to_date": end_d.isoformat() if end_d else None,
        "applied_gst_rate": float(target_rate) if target_rate is not None else None,
        "applied_category": normalize_category_name(raw_cat_filter) if target_cat is not None else None,
        "total_slabs_with_sales": slabs_with_sales,
        "total_products_sold": tot_products,
        _KEY_TOTAL_QUANTITY: float(tot_qty),
        "total_taxable": float(tot_taxable),
        "total_cgst": float(tot_cgst),
        "total_sgst": float(tot_sgst),
        "total_igst": float(tot_igst),
        _KEY_TOTAL_GST: float(tot_gst),
        "total_gross_sales": float(tot_gross),
        "available_categories": sorted(available_categories_set),
        "slabs": slabs_out,
    }


@router.get("/gst-products")
def gst_products_report(
    from_date: Optional[date] = None,
    to_date: Optional[date] = None,
    gst_rate: Optional[Decimal] = Query(None, ge=0, le=100, description="Filter to a single GST % slab e.g. 0, 5, 12, 18, 28"),
    category: Optional[str] = Query(None, description="Optional product category filter"),
    db: Session = Depends(get_db),
    current_user: User = Depends(_REQUIRE_REPORTS_ACCESS),
):
    """Return sold products & categories grouped by GST slab (0%, 5%, 12%, 18%, 28%, custom)."""
    shop_id = get_user_shop_id(current_user)
    return _build_gst_products_report(
        db=db,
        shop_id=shop_id,
        from_date=from_date,
        to_date=to_date,
        gst_rate=gst_rate,
        category=category,
    )


def _relationship_tier_for_spend(net_spend: Decimal) -> str:
    if net_spend >= Decimal("50000"):
        return "PLATINUM"
    if net_spend >= Decimal("20000"):
        return "GOLD"
    if net_spend >= Decimal("5000"):
        return "SILVER"
    return "REGULAR"


def _build_customer_leaderboard_data(
    db: Session,
    shop_id: int,
    from_date: Optional[date] = None,
    to_date: Optional[date] = None,
    sort_by: str = _KEY_TOTAL_SPEND,
    limit: int = 50,
    offset: int = 0,
    search: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Aggregate top-purchasing named/registered customers for relationship management.
    Excludes anonymous walk-in bills without a mobile number or real customer name.
    """
    q_sales = db.query(Sale).options(selectinload(Sale.items)).filter(Sale.shop_id == shop_id)
    if from_date and to_date:
        q_sales = q_sales.filter(
            Sale.sale_date >= _ist_start_to_utc_naive(from_date),
            Sale.sale_date <= _ist_end_to_utc_naive(to_date),
        )
    sales = q_sales.order_by(Sale.sale_date.desc()).all()

    q_returns = db.query(SalesReturn).options(selectinload(SalesReturn.sale)).filter(SalesReturn.shop_id == shop_id)
    if from_date and to_date:
        q_returns = q_returns.filter(
            SalesReturn.return_date >= _ist_start_to_utc_naive(from_date),
            SalesReturn.return_date <= _ist_end_to_utc_naive(to_date),
        )
    returns = q_returns.all()

    repayments = (
        db.query(KhataPayment)
        .filter(
            KhataPayment.shop_id == shop_id,
            KhataPayment.ledger_type == "CUSTOMER",
        )
        .all()
    )
    all_products = db.query(Product.id, Product.category).filter(Product.shop_id == shop_id).all()
    prod_cat_map = {pid: normalize_category_name(cat or "Fertilizer") for pid, cat in all_products}

    wa_rows = (
        db.query(WhatsAppPhoneStatus)
        .filter(
            WhatsAppPhoneStatus.shop_id == shop_id,
            WhatsAppPhoneStatus.status == "UNSUPPORTED",
        )
        .all()
    )
    wa_map = {r.phone: r for r in wa_rows}

    generic_names = {"walk-in cash customer", "walk-in customer", "walk-in farmer", "farmer", "cash customer / farmer", ""}
    now_ist = datetime.now(_IST)
    buckets: Dict[str, Dict[str, Any]] = {}

    for s in sales:
        phone = normalize_indian_phone(s.customer_phone)
        cname = (s.customer_name or "").strip()
        if not phone and cname.lower() in generic_names:
            continue
        key = f"{_PREFIX_PHONE}{phone}" if phone else f"{_PREFIX_NAME}{cname.lower()}"
        entry = buckets.get(key)
        if not entry:
            entry = {
                _KEY_CUSTOMER_KEY: key,
                "customer_name": cname if cname.lower() not in generic_names else f"Farmer {phone}",
                "customer_phone": phone or None,
                "customer_address": getattr(s, "customer_address", None),
                _KEY_BILL_COUNT: 0,
                "gross_spend": _ZERO_DEC,
                "returned_total": _ZERO_DEC,
                "credit_billed": _ZERO_DEC,
                "credit_repaid": _ZERO_DEC,
                _KEY_LAST_SALE_DT: s.sale_date,
                "cat_spend": {},
                "prod_qty": {},
                "crops_set": set(),
            }
            buckets[key] = entry
        elif cname and cname.lower() not in generic_names and entry["customer_name"].startswith("Farmer "):
            entry["customer_name"] = cname
        if not entry["customer_address"] and getattr(s, "customer_address", None):
            entry["customer_address"] = s.customer_address

        entry[_KEY_BILL_COUNT] += 1
        grand = Decimal(str(s.grand_total or 0)).quantize(_TWO_PLACES)
        entry["gross_spend"] += grand
        entry["credit_billed"] += _extract_credit_component(s)
        if s.sale_date and (entry[_KEY_LAST_SALE_DT] is None or s.sale_date > entry[_KEY_LAST_SALE_DT]):
            entry[_KEY_LAST_SALE_DT] = s.sale_date

        if s.customer_crops:
            for cp in str(s.customer_crops).split(","):
                cleaned_cp = cp.strip()
                if cleaned_cp:
                    entry["crops_set"].add(cleaned_cp)

        for it in s.items or []:
            cat = prod_cat_map.get(it.product_id, "Fertilizer") if it.product_id else "Fertilizer"
            line_tot = Decimal(str(it.total or 0)).quantize(_TWO_PLACES)
            entry["cat_spend"][cat] = entry["cat_spend"].get(cat, _ZERO_DEC) + line_tot
            pname = (it.product_name or "").strip()
            if pname:
                entry["prod_qty"][pname] = entry["prod_qty"].get(pname, _ZERO_DEC) + Decimal(str(it.quantity or 0))

    for ret in returns:
        phone = normalize_indian_phone(ret.customer_phone or (ret.sale.customer_phone if ret.sale else None))
        cname = (ret.customer_name or (ret.sale.customer_name if ret.sale else "") or "").strip()
        key = f"{_PREFIX_PHONE}{phone}" if phone else f"{_PREFIX_NAME}{cname.lower()}"
        entry = buckets.get(key)
        if entry:
            entry["returned_total"] += Decimal(str(ret.refund_grand_total or 0)).quantize(_TWO_PLACES)
            entry["credit_billed"] = max(_ZERO_DEC, entry["credit_billed"] - _extract_credit_return_component(ret))

    for rp in repayments:
        phone = normalize_indian_phone(rp.party_phone)
        cname = (rp.party_name or "").strip()
        key = f"{_PREFIX_PHONE}{phone}" if phone else f"{_PREFIX_NAME}{cname.lower()}"
        entry = buckets.get(key)
        if entry:
            entry["credit_repaid"] += Decimal(str(rp.amount or 0)).quantize(_TWO_PLACES)

    rows: List[Dict[str, Any]] = []
    total_revenue = _ZERO_DEC
    repeat_buyers = 0

    for entry in buckets.values():
        net_spend = max(_ZERO_DEC, entry["gross_spend"] - entry["returned_total"]).quantize(_TWO_PLACES)
        bills = int(entry[_KEY_BILL_COUNT])
        if bills == 0:
            continue
        if bills >= 2:
            repeat_buyers += 1
        total_revenue += net_spend
        avg_val = (net_spend / Decimal(bills)).quantize(_TWO_PLACES)
        outstanding = max(_ZERO_DEC, entry["credit_billed"] - entry["credit_repaid"]).quantize(_TWO_PLACES)

        last_dt = entry[_KEY_LAST_SALE_DT]
        days_ago = 0
        last_iso = None
        if last_dt is not None:
            dt_aware = last_dt.replace(tzinfo=timezone.utc) if last_dt.tzinfo is None else last_dt
            last_iso = dt_aware.astimezone(_IST).date().isoformat()
            days_ago = max(0, (now_ist.date() - dt_aware.astimezone(_IST).date()).days)

        fav_cat = (
            max(entry["cat_spend"].items(), key=lambda kv: kv[1])[0]
            if entry["cat_spend"]
            else "Fertilizer"
        )
        top_prods = [
            name for name, _q in sorted(entry["prod_qty"].items(), key=lambda kv: -kv[1])[:3]
        ]
        wa_flag = wa_map.get(entry["customer_phone"]) if entry["customer_phone"] else None

        rows.append({
            _KEY_CUSTOMER_KEY: entry[_KEY_CUSTOMER_KEY],
            "customer_name": entry["customer_name"],
            "customer_phone": entry["customer_phone"],
            "customer_address": entry["customer_address"],
            _KEY_BILL_COUNT: bills,
            _KEY_TOTAL_SPEND: float(net_spend),
            _KEY_AVG_BILL_VALUE: float(avg_val),
            _KEY_OUTSTANDING_KHATA: float(outstanding),
            _KEY_LAST_PURCHASE_DATE: last_iso,
            _KEY_DAYS_LAST_VISIT: days_ago,
            "favorite_category": fav_cat,
            "top_products": top_prods,
            "crops": sorted(entry["crops_set"]),
            "relationship_tier": _relationship_tier_for_spend(net_spend),
            "whatsapp_unsupported": wa_flag is not None,
            "whatsapp_failure_reason": wa_flag.failure_reason if wa_flag else None,
        })

    sort_key = (sort_by or _KEY_TOTAL_SPEND).strip().lower()
    if sort_key == _KEY_BILL_COUNT:
        rows.sort(key=lambda r: (-r[_KEY_BILL_COUNT], -r[_KEY_TOTAL_SPEND]))
    elif sort_key == _KEY_AVG_BILL_VALUE:
        rows.sort(key=lambda r: (-r[_KEY_AVG_BILL_VALUE], -r[_KEY_TOTAL_SPEND]))
    elif sort_key == "recent":
        rows.sort(key=lambda r: (r[_KEY_DAYS_LAST_VISIT], -r[_KEY_TOTAL_SPEND]))
    else:
        rows.sort(key=lambda r: (-r[_KEY_TOTAL_SPEND], -r[_KEY_BILL_COUNT]))

    ranked_all = [{"rank": idx, **r} for idx, r in enumerate(rows, 1)]

    filtered_rows = ranked_all
    if search and search.strip():
        q = search.strip().lower()
        filtered_rows = [
            r for r in ranked_all
            if (
                q in str(r.get("customer_name") or "").lower()
                or q in str(r.get("customer_phone") or "").lower()
                or q in str(r.get("customer_address") or "").lower()
                or q in str(r.get("favorite_category") or "").lower()
                or any(q in str(crop).lower() for crop in (r.get("crops") or []))
            )
        ]

    filtered_total = len(filtered_rows)
    ranked = filtered_rows[offset : offset + limit]

    top_10_rev = sum(Decimal(str(r[_KEY_TOTAL_SPEND])) for r in rows[:10])
    top_10_pct = (
        float((top_10_rev * Decimal("100") / total_revenue).quantize(_TWO_PLACES))
        if total_revenue > _ZERO_DEC
        else 0.0
    )
    top_buyer = ranked_all[0] if ranked_all else None
    return {
        "from_date": from_date.isoformat() if from_date else None,
        "to_date": to_date.isoformat() if to_date else None,
        "total_ranked_customers": len(rows),
        "filtered_total": filtered_total,
        "limit": limit,
        "offset": offset,
        "repeat_buyer_count": repeat_buyers,
        "total_leaderboard_revenue": float(total_revenue),
        "top_10_revenue_share_pct": top_10_pct,
        "top_buyer_name": top_buyer["customer_name"] if top_buyer else None,
        "top_buyer_spend": top_buyer[_KEY_TOTAL_SPEND] if top_buyer else 0.0,
        "customers": ranked,
    }


@router.get("/customer-leaderboard")
def get_customer_leaderboard(
    from_date: Optional[date] = None,
    to_date: Optional[date] = None,
    sort_by: Literal["total_spend", "bill_count", "avg_bill_value", "recent"] = "total_spend",
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    search: Optional[str] = Query(default=None, max_length=120),
    db: Session = Depends(get_db),
    current_user: User = Depends(_REQUIRE_REPORTS_ACCESS),
):
    """Return top-purchasing customers ranked by spend, visits, or recency for customer retention."""
    shop_id = get_user_shop_id(current_user)
    return _build_customer_leaderboard_data(
        db=db,
        shop_id=shop_id,
        from_date=from_date,
        to_date=to_date,
        sort_by=sort_by,
        limit=limit,
        offset=offset,
        search=search,
    )


# ─── Stock Report ─────────────────────────────────────────────────────────────

@router.get("/stock")
def stock_report(
    from_date: Optional[date] = None,
    to_date: Optional[date] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=2000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    shop_id = get_user_shop_id(current_user)
    base_query = db.query(Product).filter(
        Product.shop_id == shop_id,
        Product.is_active == True,
    )

    # Exact totals computed in SQL instead of loading every SKU into RAM (B5)
    agg = base_query.with_entities(
        func.count(Product.id).label("cnt"),
        func.coalesce(func.sum(Product.current_stock), 0).label("units"),
        func.coalesce(func.sum(Product.current_stock * Product.purchase_price), 0).label("cost_val"),
        func.coalesce(func.sum(Product.current_stock * Product.selling_price), 0).label("retail_val"),
    ).first()

    total_count = int(agg.cnt or 0) if agg else 0
    tot_units = float(agg.units or 0) if agg else 0.0
    tot_cost = float(agg.cost_val or 0) if agg else 0.0
    tot_retail = float(agg.retail_val or 0) if agg else 0.0

    products = base_query.order_by(Product.product_name.asc()).offset(skip).limit(limit).all()

    items_list = [
        {
            "id": p.id,
            "product_id": p.id,
            "name": p.product_name,
            "product_name": p.product_name,
            "company_name": p.company_name or "",
            "category": getattr(p, "category", None) or "Fertilizer",
            "batch": getattr(p, "batch_number", None) or p.product_code or f"BAT-{p.id}",
            "batch_number": getattr(p, "batch_number", None) or p.product_code or f"BAT-{p.id}",
            "stock": float(p.current_stock or 0),
            "current_stock": float(p.current_stock or 0),
            "unit": p.unit.value if hasattr(p.unit, "value") else str(p.unit),
            "cost_price": float(p.purchase_price or 0),
            "sell_price": float(p.selling_price or 0),
            "selling_price": float(p.selling_price or 0),
            "cost_value": float((p.current_stock or 0) * (p.purchase_price or 0)),
            "retail_value": float((p.current_stock or 0) * (p.selling_price or 0)),
            "stock_value": float((p.current_stock or 0) * (p.selling_price or 0)),
        }
        for p in products
    ]

    return {
        "total_items_count": total_count,
        "total_products": total_count,
        "total_units": tot_units,
        "total_stock_units": tot_units,
        "total_cost_value": tot_cost,
        "total_retail_value": tot_retail,
        "estimated_margin": tot_retail - tot_cost,
        "items": items_list,
    }


# ─── Profit & Loss ────────────────────────────────────────────────────────────

@router.get("/profit-loss")
def profit_loss(
    month: Optional[int] = Query(None, ge=1, le=12),
    year: Optional[int] = Query(None, ge=2020),
    from_date: Optional[date] = None,
    to_date: Optional[date] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(_REQUIRE_REPORTS_ACCESS),
):
    shop_id = get_user_shop_id(current_user)
    sale_filters = [Sale.shop_id == shop_id]
    return_filters = [SalesReturn.shop_id == shop_id]
    exp_filters = [Expense.shop_id == shop_id]

    if month and year:
        m_start, m_end = _ist_month_bounds_utc_naive(year, month)
        first_day = date(year, month, 1)
        last_day = (date(year + 1, 1, 1) if month == 12 else date(year, month + 1, 1)) - timedelta(days=1)
        sale_filters.extend([Sale.sale_date >= m_start, Sale.sale_date <= m_end])
        return_filters.extend([SalesReturn.return_date >= m_start, SalesReturn.return_date <= m_end])
        exp_filters.extend([Expense.expense_date >= first_day, Expense.expense_date <= last_day])
    elif from_date and to_date:
        d_start = _ist_start_to_utc_naive(from_date)
        d_end = _ist_end_to_utc_naive(to_date)
        sale_filters.extend([Sale.sale_date >= d_start, Sale.sale_date <= d_end])
        return_filters.extend([SalesReturn.return_date >= d_start, SalesReturn.return_date <= d_end])
        exp_filters.extend([Expense.expense_date >= from_date, Expense.expense_date <= to_date])

    # Pure SQL aggregations netting out SalesReturn refunds, output GST liability, & returned COGS (B5, B6, SD2, FIN-05)
    sale_sums = db.query(
        func.coalesce(func.sum(Sale.grand_total), Decimal("0")).label("grand"),
        func.coalesce(func.sum(Sale.subtotal), Decimal("0")).label("taxable"),
    ).filter(*sale_filters).first()
    ret_sums = db.query(
        func.coalesce(func.sum(SalesReturn.refund_grand_total), Decimal("0")).label("grand"),
        func.coalesce(func.sum(SalesReturn.refund_subtotal), Decimal("0")).label("taxable"),
    ).filter(*return_filters).first()

    gross_sales = Decimal(str(sale_sums.grand or 0)) if sale_sums else Decimal("0")
    total_returns = Decimal(str(ret_sums.grand or 0)) if ret_sums else Decimal("0")
    total_sales = gross_sales - total_returns
    net_taxable_sales = (
        (Decimal(str(sale_sums.taxable or 0)) if sale_sums else Decimal("0"))
        - (Decimal(str(ret_sums.taxable or 0)) if ret_sums else Decimal("0"))
    )
    net_gst_collected = total_sales - net_taxable_sales

    gross_cogs = (
        db.query(func.coalesce(func.sum(SaleItem.quantity * _effective_cost_expr()), Decimal("0")))
        .join(Sale, Sale.id == SaleItem.sale_id)
        .outerjoin(Product, Product.id == SaleItem.product_id)
        .filter(*sale_filters)
        .scalar()
    ) or Decimal("0")
    returned_cogs = (
        db.query(func.coalesce(func.sum(SalesReturnItem.returned_quantity * _effective_return_cost_expr()), Decimal("0")))
        .join(SalesReturn, SalesReturn.id == SalesReturnItem.sales_return_id)
        .outerjoin(Product, Product.id == SalesReturnItem.product_id)
        .filter(*return_filters)
        .scalar()
    ) or Decimal("0")
    cogs = gross_cogs - returned_cogs

    exp_rows = (
        db.query(Expense.category, func.coalesce(func.sum(Expense.amount), Decimal("0")).label("total"))
        .filter(*exp_filters)
        .group_by(Expense.category)
        .all()
    )
    exp_by_cat: Dict[str, float] = {}
    total_expenses = Decimal("0")
    for cat, amt in exp_rows:
        cat_str = cat.value if hasattr(cat, "value") else str(cat)
        amt_dec = Decimal(str(amt or 0))
        exp_by_cat[cat_str] = float(amt_dec)
        total_expenses += amt_dec

    period = f"{month}/{year}" if month and year else (
        f"{from_date} to {to_date}" if from_date else "All Time"
    )

    t_sales = float(total_sales)
    net_taxable_f = float(net_taxable_sales)
    cogs_f = float(cogs)
    # Output GST is a statutory pass-through liability and is excluded from merchant Gross/Net Profit (FIN-05).
    g_profit = round(net_taxable_f - cogs_f, 2)
    tot_exp = float(total_expenses)
    n_profit = round(g_profit - tot_exp, 2)
    g_margin_pct = round((g_profit / net_taxable_f * 100), 2) if net_taxable_f > 0 else 0.0
    n_profit_pct = round((n_profit / net_taxable_f * 100), 2) if net_taxable_f > 0 else 0.0

    return {
        "period": period,
        "gross_sales": float(gross_sales),
        "total_returns": float(total_returns),
        "total_sales": t_sales,
        "sales_revenue": t_sales,
        "net_taxable_sales": net_taxable_f,
        "net_gst_collected": round(float(net_gst_collected), 2),
        "cost_of_goods": cogs_f,
        "cogs": cogs_f,
        "gross_profit": g_profit,
        "gross_margin_percent": g_margin_pct,
        "total_expenses": tot_exp,
        "operating_expenses": tot_exp,
        "net_profit": n_profit,
        "net_profit_percent": n_profit_pct,
        "expenses_by_category": exp_by_cat,
    }


# ─── Dashboard Summary ────────────────────────────────────────────────────────

@router.get("/dashboard")
def dashboard_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    shop_id = get_user_shop_id(current_user)
    today = datetime.now(_IST).date()
    today_start = _ist_start_to_utc_naive(today)
    today_end = _ist_end_to_utc_naive(today)
    month_start = _ist_start_to_utc_naive(date(today.year, today.month, 1))

    # Single conditional-aggregation query for today & month sales metrics
    sale_aggs = (
        db.query(
            func.coalesce(func.sum(Sale.grand_total), Decimal("0")).label("month_grand"),
            func.coalesce(func.sum(Sale.subtotal), Decimal("0")).label("month_taxable"),
            func.coalesce(
                func.sum(
                    case(
                        (and_(Sale.sale_date >= today_start, Sale.sale_date <= today_end), Sale.grand_total),
                        else_=Decimal("0"),
                    )
                ),
                Decimal("0"),
            ).label("today_grand"),
            func.coalesce(
                func.sum(
                    case(
                        (and_(Sale.sale_date >= today_start, Sale.sale_date <= today_end), 1),
                        else_=0,
                    )
                ),
                0,
            ).label("today_bills"),
        )
        .filter(
            Sale.shop_id == shop_id,
            Sale.sale_date >= month_start,
        )
        .first()
    )

    # Single conditional-aggregation query for today & month sales returns
    ret_aggs = (
        db.query(
            func.coalesce(func.sum(SalesReturn.refund_grand_total), Decimal("0")).label("month_grand"),
            func.coalesce(func.sum(SalesReturn.refund_subtotal), Decimal("0")).label("month_taxable"),
            func.coalesce(
                func.sum(
                    case(
                        (
                            and_(SalesReturn.return_date >= today_start, SalesReturn.return_date <= today_end),
                            SalesReturn.refund_grand_total,
                        ),
                        else_=Decimal("0"),
                    )
                ),
                Decimal("0"),
            ).label("today_grand"),
        )
        .filter(
            SalesReturn.shop_id == shop_id,
            SalesReturn.return_date >= month_start,
        )
        .first()
    )

    today_gross_sales = Decimal(str(sale_aggs.today_grand or 0)) if sale_aggs else Decimal("0")
    today_returns = Decimal(str(ret_aggs.today_grand or 0)) if ret_aggs else Decimal("0")
    today_sales = today_gross_sales - today_returns

    today_gst = db.query(func.sum(GstTransaction.gst_amount)).filter(
        GstTransaction.shop_id == shop_id,
        GstTransaction.transaction_date >= today_start,
        GstTransaction.transaction_date <= today_end,
    ).scalar() or Decimal("0")

    today_bills = int(sale_aggs.today_bills or 0) if sale_aggs else 0

    monthly_sales = (
        (Decimal(str(sale_aggs.month_grand or 0)) if sale_aggs else Decimal("0"))
        - (Decimal(str(ret_aggs.month_grand or 0)) if ret_aggs else Decimal("0"))
    )
    monthly_taxable_sales = (
        (Decimal(str(sale_aggs.month_taxable or 0)) if sale_aggs else Decimal("0"))
        - (Decimal(str(ret_aggs.month_taxable or 0)) if ret_aggs else Decimal("0"))
    )

    monthly_expenses = db.query(func.sum(Expense.amount)).filter(
        Expense.shop_id == shop_id,
        Expense.expense_date >= date(today.year, today.month, 1),
    ).scalar() or Decimal("0")

    month_gross_cogs = (
        db.query(func.sum(SaleItem.quantity * _effective_cost_expr()))
        .join(Sale, Sale.id == SaleItem.sale_id)
        .outerjoin(Product, Product.id == SaleItem.product_id)
        .filter(
            Sale.shop_id == shop_id,
            Sale.sale_date >= month_start,
        )
        .scalar()
    ) or Decimal("0")
    month_returned_cogs = (
        db.query(func.sum(SalesReturnItem.returned_quantity * _effective_return_cost_expr()))
        .join(SalesReturn, SalesReturn.id == SalesReturnItem.sales_return_id)
        .outerjoin(Product, Product.id == SalesReturnItem.product_id)
        .filter(
            SalesReturn.shop_id == shop_id,
            SalesReturn.return_date >= month_start,
        )
        .scalar()
    ) or Decimal("0")
    month_cogs = month_gross_cogs - month_returned_cogs

    month_net_profit = monthly_taxable_sales - month_cogs - monthly_expenses

    next_m = today.month + 3
    next_y = today.year + (next_m - 1) // 12
    next_m = ((next_m - 1) % 12) + 1
    limit_ym = f"{next_y:04d}-{next_m:02d}"

    # Single conditional-aggregation query for all product inventory counts & valuation
    prod_aggs = (
        db.query(
            func.count(Product.id).label("total_products"),
            func.coalesce(func.sum(Product.current_stock * Product.selling_price), Decimal("0")).label("stock_value"),
            func.coalesce(
                func.sum(case((Product.current_stock <= Product.minimum_stock, 1), else_=0)),
                0,
            ).label("low_stock"),
            func.coalesce(
                func.sum(
                    case(
                        (
                            and_(
                                Product.expiry_date.isnot(None),
                                Product.expiry_date != "",
                                Product.expiry_date <= limit_ym,
                            ),
                            1,
                        ),
                        else_=0,
                    )
                ),
                0,
            ).label("near_expiry"),
            func.coalesce(
                func.sum(case((Product.current_stock == 0, 1), else_=0)),
                0,
            ).label("out_of_stock"),
        )
        .filter(
            Product.shop_id == shop_id,
            Product.is_active == True,
        )
        .first()
    )

    total_products = int(prod_aggs.total_products or 0) if prod_aggs else 0
    stock_value = Decimal(str(prod_aggs.stock_value or 0)) if prod_aggs else Decimal("0")
    low_stock = int(prod_aggs.low_stock or 0) if prod_aggs else 0
    near_expiry = int(prod_aggs.near_expiry or 0) if prod_aggs else 0
    out_of_stock = int(prod_aggs.out_of_stock or 0) if prod_aggs else 0

    low_stock_prods = (
        db.query(Product)
        .filter(
            Product.shop_id == shop_id,
            Product.is_active == True,
            Product.current_stock <= Product.minimum_stock,
        )
        .limit(10)
        .all()
        if low_stock > 0
        else []
    )

    near_expiry_prods = (
        db.query(Product)
        .filter(
            Product.shop_id == shop_id,
            Product.is_active == True,
            Product.expiry_date.isnot(None),
            Product.expiry_date != "",
            Product.expiry_date <= limit_ym,
        )
        .limit(10)
        .all()
        if near_expiry > 0
        else []
    )

    recent_sales_list = (
        db.query(Sale)
        .options(selectinload(Sale.creator))
        .filter(Sale.shop_id == shop_id)
        .order_by(Sale.sale_date.desc())
        .limit(5)
        .all()
    )

    def serialize_product(p: Product):
        return {
            "id": p.id,
            "name": p.product_name,
            "product_name": p.product_name,
            "product_code": p.product_code,
            "category": getattr(p, "category", None) or "Fertilizer",
            "company_name": p.company_name,
            "hsn_code": p.hsn_code or "",
            "unit": p.unit.value if hasattr(p.unit, "value") else str(p.unit),
            "current_stock": float(p.current_stock or 0),
            "cost_price": float(p.purchase_price or 0),
            "purchase_price": float(p.purchase_price or 0),
            "selling_price": float(p.selling_price or 0),
            "mrp": float(p.selling_price or 0),
            "gst_rate": float(p.gst_rate or 0),
            "batch_number": getattr(p, "batch_number", None) or p.product_code or f"BAT-{p.id}",
            "expiry_date": p.expiry_date,
            "min_stock_level": float(p.minimum_stock or 0),
            "minimum_stock": float(p.minimum_stock or 0),
            "is_active": p.is_active,
        }

    def serialize_sale(s: Sale):
        is_inter = bool(getattr(s, "is_interstate", False))
        gst_val = s.gst_amount or Decimal("0")
        igst_val = getattr(s, "total_igst", None)
        if igst_val is None:
            igst_val = gst_val if is_inter else Decimal("0")
        cgst_val = Decimal("0") if is_inter else (gst_val / Decimal("2"))
        issuer = format_bill_issuer(getattr(s, "creator", None))
        return {
            "id": s.id,
            "invoice_number": s.invoice_number,
            "invoice_date": s.sale_date.isoformat() if s.sale_date else datetime.now(timezone.utc).isoformat(),
            "sale_date": s.sale_date.isoformat() if s.sale_date else datetime.now(timezone.utc).isoformat(),
            "customer_name": s.customer_name or "Farmer / Customer",
            "customer_phone": s.customer_phone or "",
            "payment_mode": s.payment_method.value if hasattr(s.payment_method, "value") else str(s.payment_method),
            "payment_method": s.payment_method.value if hasattr(s.payment_method, "value") else str(s.payment_method),
            "is_interstate": is_inter,
            "subtotal": float(s.subtotal or 0),
            "total_discount": float(getattr(s, "total_discount", 0) or 0),
            "total_taxable": float(s.subtotal or 0),
            "total_cgst": float(cgst_val),
            "total_sgst": float(cgst_val),
            "total_igst": float(igst_val),
            "gst_amount": float(gst_val),
            "round_off": float(getattr(s, "round_off", 0) or 0),
            "grand_total": float(s.grand_total or 0),
            "status": "Completed",
            "notes": s.notes or "",
            "created_by": s.created_by,
            **issuer,
            "items": [],
        }

    return {
        "today_sales": float(today_sales),
        "today_gst": float(today_gst),
        "today_bills": today_bills,
        "month_sales": float(monthly_sales),
        "monthly_sales": float(monthly_sales),
        "month_purchases": 0.0,
        "month_expenses": float(monthly_expenses),
        "month_net_profit": float(month_net_profit),
        "total_products": total_products,
        "stock_value": float(stock_value),
        "total_inventory_value": float(stock_value),
        "low_stock": low_stock,
        "low_stock_count": low_stock,
        "near_expiry_count": near_expiry,
        "out_of_stock": out_of_stock,
        "recent_sales": [serialize_sale(s) for s in recent_sales_list],
        "low_stock_products": [serialize_product(p) for p in low_stock_prods],
        "near_expiry_products": [serialize_product(p) for p in near_expiry_prods],
    }


# ─── Analytics Endpoint (SQL GROUP BY Aggregations — B5 & B6) ────────────────

def _build_category_skeleton(products: List[Product]) -> Tuple[Dict[str, Dict[str, Any]], Dict[int, str]]:
    cat_map: Dict[str, Dict[str, Any]] = {
        cat: {
            "category": cat,
            "product_count": 0,
            "stock_units": 0.0,
            "stock_value": 0.0,
            "units_sold": 0.0,
            "orders": 0,
            "revenue": 0.0,
            "cogs": 0.0,
            "profit": 0.0,
            "percentage": 0.0,
            "products_map": {},
        }
        for cat in _STANDARD_CATEGORIES
    }
    prod_cat_map: Dict[int, str] = {}

    for p in products:
        p_cat = (getattr(p, "category", None) or "Fertilizer").strip()
        if not p_cat or (p.company_name and p_cat == p.company_name):
            p_cat = "Fertilizer"
        matched_cat = next((c for c in cat_map if c.lower() == p_cat.lower()), None)
        if not matched_cat:
            matched_cat = p_cat
            cat_map[matched_cat] = {
                "category": matched_cat,
                "product_count": 0,
                "stock_units": 0.0,
                "stock_value": 0.0,
                "units_sold": 0.0,
                "orders": 0,
                "revenue": 0.0,
                "cogs": 0.0,
                "profit": 0.0,
                "percentage": 0.0,
                "products_map": {},
            }
        prod_cat_map[p.id] = matched_cat
        if not p.is_active:
            continue

        stock_qty = float(p.current_stock or 0)
        s_price = float(p.selling_price or 0)
        c_price = float(p.purchase_price or 0)
        unit_str = p.unit.value if hasattr(p.unit, "value") else str(p.unit or "Bags")

        cat_map[matched_cat]["product_count"] += 1
        cat_map[matched_cat]["stock_units"] += stock_qty
        cat_map[matched_cat]["stock_value"] += stock_qty * s_price
        cat_map[matched_cat]["products_map"][p.id] = {
            "id": p.id,
            "product_name": p.product_name,
            "trade_name": getattr(p, "trade_name", None) or "",
            "company_name": p.company_name or "",
            "category": matched_cat,
            "barcode": p.barcode or str(10000 + p.id),
            "batch_number": getattr(p, "batch_number", None) or p.product_code or "",
            "unit": unit_str,
            "current_stock": stock_qty,
            "selling_price": s_price,
            "cost_price": c_price,
            "units_sold": 0.0,
            "revenue": 0.0,
            "profit": 0.0,
            "orders": 0,
        }
    return cat_map, prod_cat_map


@router.get("/analytics")
def get_analytics(
    start_date: Optional[str] = Query(None, description="ISO format datetime or YYYY-MM-DD"),
    end_date: Optional[str] = Query(None, description="ISO format datetime or YYYY-MM-DD"),
    preset: Optional[str] = Query("this_month", description="today | yesterday | last_7_days | this_month | last_month | all"),
    include_all_products: bool = Query(False, description="Return all products per category instead of top 50"),
    db: Session = Depends(get_db),
    current_user: User = Depends(_REQUIRE_REPORTS_ACCESS),
):
    shop_id = get_user_shop_id(current_user)
    dt_start, dt_end = _resolve_date_window(preset, start_date, end_date)
    sale_filters = [
        Sale.shop_id == shop_id,
        Sale.sale_date >= dt_start,
        Sale.sale_date <= dt_end,
    ]
    return_filters = [
        SalesReturn.shop_id == shop_id,
        SalesReturn.return_date >= dt_start,
        SalesReturn.return_date <= dt_end,
    ]

    # 1. Summary KPIs via SQL aggregate (net of SalesReturn credit notes — SD2)
    summary_row = db.query(
        func.count(Sale.id).label("bills"),
        func.coalesce(func.sum(Sale.grand_total), 0).label("revenue"),
        func.coalesce(func.sum(Sale.subtotal), 0).label("taxable"),
        func.coalesce(func.sum(Sale.gst_amount), 0).label("gst"),
    ).filter(*sale_filters).first()

    return_summary = db.query(
        func.coalesce(func.sum(SalesReturn.refund_grand_total), 0).label("refund"),
        func.coalesce(func.sum(SalesReturn.refund_subtotal), 0).label("taxable"),
        func.coalesce(func.sum(SalesReturn.refund_gst_amount), 0).label("gst"),
    ).filter(*return_filters).first()

    total_bills = int(summary_row.bills or 0) if summary_row else 0
    total_returns = float(return_summary.refund or 0) if return_summary else 0.0
    total_revenue = (float(summary_row.revenue or 0) if summary_row else 0.0) - total_returns
    total_taxable = (float(summary_row.taxable or 0) if summary_row else 0.0) - (
        float(return_summary.taxable or 0) if return_summary else 0.0
    )
    total_gst = (float(summary_row.gst or 0) if summary_row else 0.0) - (
        float(return_summary.gst or 0) if return_summary else 0.0
    )

    # 2. Total COGS via SQL aggregate (immutable SaleItem/SalesReturnItem cost_price snapshot — B6 & SD2)
    gross_cogs = float(
        db.query(func.coalesce(func.sum(SaleItem.quantity * _effective_cost_expr()), 0))
        .join(Sale, Sale.id == SaleItem.sale_id)
        .outerjoin(Product, Product.id == SaleItem.product_id)
        .filter(*sale_filters)
        .scalar()
        or 0
    )
    returned_cogs = float(
        db.query(func.coalesce(func.sum(SalesReturnItem.returned_quantity * _effective_return_cost_expr()), 0))
        .join(SalesReturn, SalesReturn.id == SalesReturnItem.sales_return_id)
        .outerjoin(Product, Product.id == SalesReturnItem.product_id)
        .filter(*return_filters)
        .scalar()
        or 0
    )
    total_cogs = gross_cogs - returned_cogs

    # 3. Daily & Monthly series via SQL GROUP BY (IST calendar days, net of returns)
    day_col = _sql_day_expr(db, Sale.sale_date)
    daily_sales_rows = (
        db.query(
            day_col.label("day"),
            func.count(Sale.id).label("bills"),
            func.coalesce(func.sum(Sale.grand_total), 0).label("revenue"),
            func.coalesce(func.sum(Sale.subtotal), 0).label("taxable"),
            func.coalesce(func.sum(Sale.gst_amount), 0).label("gst"),
        )
        .filter(*sale_filters)
        .group_by(day_col)
        .order_by(day_col.asc())
        .all()
    )

    daily_cogs_rows = (
        db.query(
            day_col.label("day"),
            func.coalesce(func.sum(SaleItem.quantity * _effective_cost_expr()), 0).label("cogs"),
        )
        .join(Sale, Sale.id == SaleItem.sale_id)
        .outerjoin(Product, Product.id == SaleItem.product_id)
        .filter(*sale_filters)
        .group_by(day_col)
        .all()
    )
    daily_cogs_map = {str(r.day): float(r.cogs or 0) for r in daily_cogs_rows if r.day}

    ret_day_col = _sql_day_expr(db, SalesReturn.return_date)
    daily_ret_rows = (
        db.query(
            ret_day_col.label("day"),
            func.coalesce(func.sum(SalesReturn.refund_grand_total), 0).label("refund"),
            func.coalesce(func.sum(SalesReturn.refund_subtotal), 0).label("taxable"),
            func.coalesce(func.sum(SalesReturn.refund_gst_amount), 0).label("gst"),
        )
        .filter(*return_filters)
        .group_by(ret_day_col)
        .all()
    )
    daily_ret_map = {
        str(r.day): (float(r.refund or 0), float(r.taxable or 0), float(r.gst or 0))
        for r in daily_ret_rows if r.day
    }
    daily_ret_cogs_rows = (
        db.query(
            ret_day_col.label("day"),
            func.coalesce(func.sum(SalesReturnItem.returned_quantity * _effective_return_cost_expr()), 0).label("cogs"),
        )
        .join(SalesReturn, SalesReturn.id == SalesReturnItem.sales_return_id)
        .outerjoin(Product, Product.id == SalesReturnItem.product_id)
        .filter(*return_filters)
        .group_by(ret_day_col)
        .all()
    )
    daily_ret_cogs_map = {str(r.day): float(r.cogs or 0) for r in daily_ret_cogs_rows if r.day}

    day_series = []
    month_map: Dict[str, Dict[str, Any]] = {}
    for r in daily_sales_rows:
        if not r.day:
            continue
        day_str = str(r.day)
        parsed_day = datetime.strptime(day_str, "%Y-%m-%d")
        ret_rev, ret_sub, ret_gst = daily_ret_map.get(day_str, (0.0, 0.0, 0.0))
        rev = float(r.revenue or 0) - ret_rev
        sub = float(r.taxable or 0) - ret_sub
        gst = float(r.gst or 0) - ret_gst
        bills = int(r.bills or 0)
        d_cogs = daily_cogs_map.get(day_str, 0.0) - daily_ret_cogs_map.get(day_str, 0.0)
        d_profit = sub - d_cogs

        day_series.append({
            "date": day_str,
            "label": parsed_day.strftime("%d %b"),
            "revenue": round(rev, 2),
            "bills": bills,
            "gst": round(gst, 2),
            "profit": round(d_profit, 2),
            "cogs": round(d_cogs, 2),
        })

        m_key = parsed_day.strftime("%Y-%m")
        if m_key not in month_map:
            month_map[m_key] = {
                "month": m_key,
                "label": parsed_day.strftime("%b %Y"),
                "revenue": 0.0,
                "bills": 0,
                "gst": 0.0,
                "profit": 0.0,
            }
        month_map[m_key]["revenue"] += rev
        month_map[m_key]["bills"] += bills
        month_map[m_key]["gst"] += gst
        month_map[m_key]["profit"] += d_profit

    month_series = [
        {
            "month": k,
            "label": v["label"],
            "revenue": round(v["revenue"], 2),
            "bills": v["bills"],
            "gst": round(v["gst"], 2),
            "profit": round(v["profit"], 2),
        }
        for k, v in sorted(month_map.items())
    ]

    # 4. Hourly rush distribution via SQL GROUP BY (at most 24 rows)
    hour_col = _sql_hour_expr(db, Sale.sale_date)
    hour_rows = (
        db.query(
            hour_col.label("hr"),
            func.count(Sale.id).label("orders"),
            func.coalesce(func.sum(Sale.grand_total), 0).label("revenue"),
        )
        .filter(*sale_filters)
        .group_by(hour_col)
        .all()
    )
    hour_counts = [0] * 24
    hour_revenues = [0.0] * 24
    for r in hour_rows:
        if r.hr is not None:
            idx = int(r.hr)
            if 0 <= idx < 24:
                hour_counts[idx] = int(r.orders or 0)
                hour_revenues[idx] = float(r.revenue or 0)

    hourly_data = []
    for hr in range(24):
        period_ampm = "AM" if hr < 12 else "PM"
        display_hr = hr if hr <= 12 else hr - 12
        if display_hr == 0:
            display_hr = 12
        hourly_data.append({
            "hour": hr,
            "label": f"{display_hr} {period_ampm}",
            "orders": hour_counts[hr],
            "revenue": round(hour_revenues[hr], 2),
        })

    # 5. Payment method breakdown via SQL GROUP BY
    payment_rows = (
        db.query(
            Sale.payment_method,
            func.count(Sale.id).label("cnt"),
            func.coalesce(func.sum(Sale.grand_total), 0).label("amt"),
        )
        .filter(*sale_filters)
        .group_by(Sale.payment_method)
        .all()
    )
    payment_breakdown = []
    for pm, cnt, amt in payment_rows:
        pm_str = pm.value if hasattr(pm, "value") else str(pm)
        amt_f = float(amt or 0)
        pct = (amt_f / total_revenue * 100) if total_revenue > 0 else 0.0
        payment_breakdown.append({
            "method": pm_str,
            "count": int(cnt or 0),
            "amount": round(amt_f, 2),
            "percentage": round(pct, 1),
        })

    # 6. Category & per-product aggregates via SQL GROUP BY SaleItem.product_id
    products = db.query(Product).filter(Product.shop_id == shop_id).all()
    cat_map, prod_cat_map = _build_category_skeleton(products)

    per_product_rows = (
        db.query(
            SaleItem.product_id,
            func.coalesce(func.sum(SaleItem.quantity), 0).label("qty"),
            func.coalesce(func.sum(SaleItem.total), 0).label("rev"),
            func.coalesce(func.sum(SaleItem.quantity * _effective_cost_expr()), 0).label("cogs"),
            func.count(SaleItem.id).label("orders"),
        )
        .join(Sale, Sale.id == SaleItem.sale_id)
        .outerjoin(Product, Product.id == SaleItem.product_id)
        .filter(*sale_filters)
        .group_by(SaleItem.product_id)
        .all()
    )
    for row in per_product_rows:
        qty = float(row.qty or 0)
        rev = float(row.rev or 0)
        cost = float(row.cogs or 0)
        orders = int(row.orders or 0)
        matched_cat = prod_cat_map.get(row.product_id, "Others")
        cat_entry = cat_map[matched_cat]
        cat_entry["units_sold"] += qty
        cat_entry["orders"] += orders
        cat_entry["revenue"] += rev
        cat_entry["cogs"] += cost
        cat_entry["profit"] += (rev - cost)

        if row.product_id and row.product_id in cat_entry["products_map"]:
            p_stat = cat_entry["products_map"][row.product_id]
            p_stat["units_sold"] = round(qty, 2)
            p_stat["revenue"] = round(rev, 2)
            p_stat["profit"] = round(rev - cost, 2)
            p_stat["orders"] = orders

    # Subtract returned units/revenue/COGS per product (SD2)
    per_product_ret_rows = (
        db.query(
            SalesReturnItem.product_id,
            func.coalesce(func.sum(SalesReturnItem.returned_quantity), 0).label("qty"),
            func.coalesce(func.sum(SalesReturnItem.refund_total), 0).label("rev"),
            func.coalesce(func.sum(SalesReturnItem.returned_quantity * _effective_return_cost_expr()), 0).label("cogs"),
        )
        .join(SalesReturn, SalesReturn.id == SalesReturnItem.sales_return_id)
        .outerjoin(Product, Product.id == SalesReturnItem.product_id)
        .filter(*return_filters)
        .group_by(SalesReturnItem.product_id)
        .all()
    )
    for row in per_product_ret_rows:
        r_qty = float(row.qty or 0)
        r_rev = float(row.rev or 0)
        r_cost = float(row.cogs or 0)
        matched_cat = prod_cat_map.get(row.product_id, "Others")
        cat_entry = cat_map[matched_cat]
        cat_entry["units_sold"] -= r_qty
        cat_entry["revenue"] -= r_rev
        cat_entry["cogs"] -= r_cost
        cat_entry["profit"] -= (r_rev - r_cost)
        if row.product_id and row.product_id in cat_entry["products_map"]:
            p_stat = cat_entry["products_map"][row.product_id]
            p_stat["units_sold"] = round(p_stat["units_sold"] - r_qty, 2)
            p_stat["revenue"] = round(p_stat["revenue"] - r_rev, 2)
            p_stat["profit"] = round(p_stat["profit"] - (r_rev - r_cost), 2)

    category_breakdown = []
    for cat_name, c_data in cat_map.items():
        rev = round(c_data["revenue"], 2)
        pct = round((rev / total_revenue * 100), 1) if total_revenue > 0 else 0.0
        prods_list = sorted(
            c_data["products_map"].values(),
            key=lambda x: (x["revenue"], x["current_stock"]),
            reverse=True,
        )
        bounded_products = prods_list if include_all_products else prods_list[:_DEFAULT_CATEGORY_PRODUCTS_LIMIT]
        category_breakdown.append({
            "category": cat_name,
            "product_count": c_data["product_count"],
            "stock_units": round(c_data["stock_units"], 2),
            "stock_value": round(c_data["stock_value"], 2),
            "units_sold": round(c_data["units_sold"], 2),
            "orders": c_data["orders"],
            "revenue": rev,
            "cogs": round(c_data["cogs"], 2),
            "profit": round(c_data["profit"], 2),
            "percentage": pct,
            "products": bounded_products,
        })

    # 7. Top 10 products by revenue via SQL GROUP BY + LIMIT 10
    top_rows = (
        db.query(
            SaleItem.product_name,
            func.max(SaleItem.product_id).label("product_id"),
            func.max(SaleItem.net_content).label("unit"),
            func.coalesce(func.sum(SaleItem.quantity), 0).label("qty"),
            func.coalesce(func.sum(SaleItem.total), 0).label("rev"),
            func.coalesce(func.sum(SaleItem.quantity * _effective_cost_expr()), 0).label("cogs"),
            func.count(SaleItem.id).label("orders"),
        )
        .join(Sale, Sale.id == SaleItem.sale_id)
        .outerjoin(Product, Product.id == SaleItem.product_id)
        .filter(*sale_filters)
        .group_by(SaleItem.product_name)
        .order_by(func.sum(SaleItem.total).desc())
        .limit(10)
        .all()
    )
    top_products = [
        {
            "product_name": r.product_name or f"Product #{r.product_id}",
            "category": prod_cat_map.get(r.product_id, "Others"),
            "quantity": float(r.qty or 0),
            "revenue": round(float(r.rev or 0), 2),
            "cogs": round(float(r.cogs or 0), 2),
            "profit": round(float(r.rev or 0) - float(r.cogs or 0), 2),
            "orders": int(r.orders or 0),
            "unit": r.unit or "",
        }
        for r in top_rows
    ]

    gross_profit = total_taxable - total_cogs
    gross_margin = (gross_profit / total_taxable * 100) if total_taxable > 0 else 0.0
    avg_bill = (total_revenue / total_bills) if total_bills > 0 else 0.0

    return {
        "period": {
            "start": dt_start.isoformat(),
            "end": dt_end.isoformat(),
            "preset": preset,
        },
        "summary": {
            "total_revenue": round(total_revenue, 2),
            "total_returns": round(total_returns, 2),
            "total_taxable": round(total_taxable, 2),
            "total_gst": round(total_gst, 2),
            "total_bills": total_bills,
            "average_bill_value": round(avg_bill, 2),
            "total_cogs": round(total_cogs, 2),
            "gross_profit": round(gross_profit, 2),
            "gross_margin_percent": round(gross_margin, 1),
        },
        "day_wise": day_series,
        "monthly": month_series,
        "hourly": hourly_data,
        "payment_breakdown": payment_breakdown,
        "category_breakdown": category_breakdown,
        "top_products": top_products,
    }


@router.get("/export/pdf")
def export_report_pdf(
    report_type: str = Query(default="sales", description="sales | purchases | gst | gst_products | stock | pnl"),
    from_date: Optional[date] = None,
    to_date: Optional[date] = None,
    gst_rate: Optional[Decimal] = Query(None, ge=0, le=100),
    category: Optional[str] = Query(None),
    inline: bool = Query(default=False),
    db: Session = Depends(get_db),
    current_user: User = Depends(_REQUIRE_REPORTS_ACCESS),
):
    """Generate a standalone statutory/financial PDF report (never screen-printing web UI)."""
    shop_id = get_user_shop_id(current_user)
    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first() or ShopSettings(
        shop_name="NockBill Agro Kendra"
    )
    rtype = (report_type or "sales").strip().lower()
    period_label = f"Period: {from_date} to {to_date}" if (from_date and to_date) else "Period: All Active Records"

    if rtype == "purchases":
        q = db.query(Purchase).filter(Purchase.shop_id == shop_id)
        if from_date and to_date:
            q = q.filter(
                Purchase.purchase_date >= _ist_start_to_utc_naive(from_date),
                Purchase.purchase_date <= _ist_end_to_utc_naive(to_date),
            )
        purchases = q.order_by(Purchase.purchase_date.desc()).limit(500).all()
        tot_sub = sum(Decimal(str(p.subtotal or 0)) for p in purchases)
        tot_gst = sum(Decimal(str(p.gst_amount or 0)) for p in purchases)
        tot_grand = sum(Decimal(str(p.grand_total or 0)) for p in purchases)
        pdf_bytes = generate_structured_table_pdf(
            shop=shop,
            document_title="INWARD PURCHASES & ITC REGISTER",
            subtitle=period_label,
            summary_metrics=[
                ("Consignments", str(len(purchases))),
                ("Taxable Inward", f"Rs.{tot_sub:,.2f}"),
                ("Eligible ITC (GST)", f"Rs.{tot_gst:,.2f}"),
                ("Total Inward Value", f"Rs.{tot_grand:,.2f}"),
            ],
            headers=["#", "Bill / Inv No", "Date", "Supplier", _COL_TAXABLE_RS, "GST (Rs.)", "Total (Rs.)"],
            rows=[
                [
                    str(idx),
                    p.invoice_number or f"PO-{p.id}",
                    p.purchase_date.strftime("%d/%m/%Y") if p.purchase_date else "-",
                    p.supplier_name or "Supplier Depot",
                    f"{Decimal(str(p.subtotal or 0)):,.2f}",
                    f"{Decimal(str(p.gst_amount or 0)):,.2f}",
                    f"{Decimal(str(p.grand_total or 0)):,.2f}",
                ]
                for idx, p in enumerate(purchases, 1)
            ],
            col_widths_mm=[10, 32, 24, 52, 24, 22, 26],
            right_align_cols=[4, 5, 6],
        )
        fname = build_pdf_filename("Purchases_Register", shop.shop_name, from_date=from_date, to_date=to_date)
    elif rtype == "gst":
        gst_data = gst_report(
            month=None,
            year=None,
            from_date=from_date,
            to_date=to_date,
            skip=0,
            limit=500,
            db=db,
            current_user=current_user,
        )
        slab_rows = gst_data.get("gst_breakdown") or []
        tx_rows = gst_data.get("rows") or []
        combined_rows: List[List[str]] = [
            [
                f"Slab {s['gst_rate']:g}%",
                "-",
                f"{Decimal(str(s['taxable_value'])):,.2f}",
                f"{Decimal(str(s['cgst'] + s['sgst'])):,.2f}",
                f"{Decimal(str(s.get('igst', 0))):,.2f}",
                f"{Decimal(str(s['total_tax'])):,.2f}",
            ]
            for s in slab_rows
        ]
        for tx in tx_rows[:250]:
            combined_rows.append(
                [
                    f"Inv ({tx['gst_rate']:g}%)",
                    str(tx["invoice_number"]),
                    f"{Decimal(str(tx['taxable_amount'])):,.2f}",
                    "-",
                    "-",
                    f"{Decimal(str(tx['gst_amount'])):,.2f}",
                ]
            )
        pdf_bytes = generate_structured_table_pdf(
            shop=shop,
            document_title="STATUTORY GST / GSTR-1 SUMMARY REPORT",
            subtitle=period_label,
            summary_metrics=[
                ("Gross Sales", f"Rs.{Decimal(str(gst_data['total_sales'])):,.2f}"),
                ("Taxable Value", f"Rs.{Decimal(str(gst_data['total_taxable'])):,.2f}"),
                ("CGST + SGST", f"Rs.{Decimal(str(gst_data['total_cgst'] + gst_data['total_sgst'])):,.2f}"),
                ("IGST", f"Rs.{Decimal(str(gst_data.get('total_igst', 0))):,.2f}"),
            ],
            headers=["Slab / Entry", "Invoice Ref", _COL_TAXABLE_RS, "CGST+SGST (Rs.)", "IGST (Rs.)", "Total Tax (Rs.)"],
            rows=combined_rows,
            col_widths_mm=[32, 42, 32, 28, 26, 30],
            right_align_cols=[2, 3, 4, 5],
        )
        fname = build_pdf_filename("GST_GSTR1_Summary", shop.shop_name, from_date=from_date, to_date=to_date)
    elif rtype == "gst_products":
        gst_prod_data = _build_gst_products_report(
            db=db,
            shop_id=shop_id,
            from_date=from_date,
            to_date=to_date,
            gst_rate=gst_rate,
            category=category,
        )
        flat_rows: List[List[str]] = []
        row_idx = 1
        for slab in gst_prod_data.get("slabs") or []:
            for prod in slab.get(_KEY_PRODUCTS) or []:
                prod_label = (
                    f"{prod[_KEY_PRODUCT_NAME]} ({prod[_KEY_COMPANY_NAME]})"
                    if prod.get(_KEY_COMPANY_NAME)
                    else str(prod[_KEY_PRODUCT_NAME])
                )
                flat_rows.append(
                    [
                        str(row_idx),
                        f"{prod[_KEY_GST_RATE]:g}%",
                        prod_label,
                        str(prod.get(_KEY_CATEGORY) or "Fertilizer"),
                        str(prod.get(_KEY_HSN_CODE) or "-"),
                        f"{Decimal(str(prod.get('quantity_sold', 0))):g} {prod.get(_KEY_UNIT, '')}".strip(),
                        f"{Decimal(str(prod.get(_KEY_TAXABLE_VALUE, 0))):,.2f}",
                        f"{Decimal(str(prod.get(_KEY_TOTAL_GST, 0))):,.2f}",
                        f"{Decimal(str(prod.get(_KEY_GROSS_SALES, 0))):,.2f}",
                    ]
                )
                row_idx += 1
        slab_heading = (
            f"GST {float(_normalize_gst_rate_key(gst_rate)):g}% PRODUCT & CATEGORY SALES REPORT"
            if gst_rate is not None
            else "GST SLAB-WISE PRODUCT & CATEGORY SALES REPORT"
        )
        slab_tag = f"{float(_normalize_gst_rate_key(gst_rate)):g}pct" if gst_rate is not None else "AllSlabs"
        pdf_bytes = generate_structured_table_pdf(
            shop=shop,
            document_title=slab_heading,
            subtitle=period_label,
            summary_metrics=[
                ("SKUs Sold", str(gst_prod_data.get("total_products_sold", 0))),
                ("Taxable Value", f"Rs.{Decimal(str(gst_prod_data.get('total_taxable', 0))):,.2f}"),
                ("Total GST", f"Rs.{Decimal(str(gst_prod_data.get(_KEY_TOTAL_GST, 0))):,.2f}"),
                ("Gross Sales", f"Rs.{Decimal(str(gst_prod_data.get('total_gross_sales', 0))):,.2f}"),
            ],
            headers=["#", "GST", "Product & Brand", "Category", "HSN", "Qty", _COL_TAXABLE_RS, "GST (Rs.)", "Total (Rs.)"],
            rows=flat_rows[:500],
            col_widths_mm=[8, 12, 46, 22, 18, 18, 22, 20, 24],
            right_align_cols=[5, 6, 7, 8],
        )
        fname = build_pdf_filename(
            f"GST_Products_{slab_tag}",
            shop.shop_name,
            identifier=category if (category and category.upper() != "ALL") else None,
            from_date=from_date,
            to_date=to_date,
        )
    elif rtype == "stock":
        stk = stock_report(from_date=from_date, to_date=to_date, skip=0, limit=500, db=db, current_user=current_user)
        items = stk.get("items") or []
        pdf_bytes = generate_structured_table_pdf(
            shop=shop,
            document_title="STOCK BALANCE & VALUATION REGISTER",
            subtitle=period_label,
            summary_metrics=[
                ("Active SKUs", str(stk.get("total_items_count", len(items)))),
                ("Total Units", f"{Decimal(str(stk.get('total_units', 0))):,.2f}"),
                ("Cost Valuation", f"Rs.{Decimal(str(stk.get('total_cost_value', 0))):,.2f}"),
                ("Retail Valuation", f"Rs.{Decimal(str(stk.get('total_retail_value', 0))):,.2f}"),
            ],
            headers=["#", "Product & Brand", "Category", "Batch", "Stock", "Rate (Rs.)", "Value (Rs.)"],
            rows=[
                [
                    str(idx),
                    f"{it.get('product_name', '')} ({it.get('company_name') or '-'})",
                    str(it.get("category") or "Fertilizer"),
                    str(it.get("batch_number") or "-"),
                    f"{it.get('current_stock', 0)} {it.get('unit', '')}",
                    f"{Decimal(str(it.get('selling_price', 0))):,.2f}",
                    f"{Decimal(str(it.get('stock_value', 0))):,.2f}",
                ]
                for idx, it in enumerate(items, 1)
            ],
            col_widths_mm=[10, 56, 26, 26, 24, 22, 26],
            right_align_cols=[4, 5, 6],
        )
        fname = build_pdf_filename("Stock_Valuation_Report", shop.shop_name)
    elif rtype == "pnl":
        pnl_data = profit_loss(
            month=None,
            year=None,
            from_date=from_date,
            to_date=to_date,
            db=db,
            current_user=current_user,
        )
        gross_sales = Decimal(str(pnl_data.get("total_sales", 0)))
        rev = Decimal(str(pnl_data.get("net_taxable_sales", 0)))
        cogs = Decimal(str(pnl_data.get("cost_of_goods", 0)))
        gross_prof = Decimal(str(pnl_data.get("gross_profit", 0)))
        tot_exp = Decimal(str(pnl_data.get("total_expenses", 0)))
        net_prof = Decimal(str(pnl_data.get("net_profit", 0)))
        pdf_bytes = generate_structured_table_pdf(
            shop=shop,
            document_title="PROFIT & LOSS (P&L) FINANCIAL STATEMENT",
            subtitle=period_label,
            summary_metrics=[
                ("Net Billed Sales", f"Rs.{gross_sales:,.2f}"),
                ("Net Taxable Sales", f"Rs.{rev:,.2f}"),
                ("Gross Profit", f"Rs.{gross_prof:,.2f}"),
                ("Net Profit", f"Rs.{net_prof:,.2f}"),
            ],
            headers=["Account Head", "Category", "Description", "Amount (Rs.)"],
            rows=[
                ["Operating Revenue", "Income", "Net Taxable Retail Sales (ex-GST, net of returns)", f"{rev:,.2f}"],
                ["Cost of Goods Sold (COGS)", "Direct Cost", "Batch-snapshot purchase cost (net of returned stock)", f"{cogs:,.2f}"],
                ["Gross Margin", "Subtotal", "Net Taxable Revenue minus COGS", f"{gross_prof:,.2f}"],
                ["Operating Expenses", "Indirect Cost", "Recorded store operating expense entries", f"{tot_exp:,.2f}"],
                ["Net Operating Profit", "Bottom Line", "Gross Profit minus Operating Expenses", f"{net_prof:,.2f}"],
            ],
            col_widths_mm=[48, 32, 74, 36],
            right_align_cols=[3],
        )
        fname = build_pdf_filename("Profit_Loss_Statement", shop.shop_name, from_date=from_date, to_date=to_date)
    elif rtype == "customer_leaderboard":
        lb = _build_customer_leaderboard_data(
            db=db,
            shop_id=shop_id,
            from_date=from_date,
            to_date=to_date,
            limit=200,
        )
        lb_customers = lb.get("customers") or []
        pdf_bytes = generate_structured_table_pdf(
            shop=shop,
            document_title="TOP PURCHASING CUSTOMERS LEADERBOARD",
            subtitle=period_label,
            summary_metrics=[
                ("Ranked Customers", str(lb.get("total_ranked_customers", 0))),
                ("Top Buyer", str(lb.get("top_buyer_name") or "-")),
                ("Top 10 Share", f"{lb.get('top_10_revenue_share_pct', 0)}%"),
                ("Total Revenue", f"Rs.{Decimal(str(lb.get('total_leaderboard_revenue', 0))):,.2f}"),
            ],
            headers=["Rank", "Customer Name", "Mobile", "Bills", "Tier", "Fav Category", "Last Visit", "Net Spend (Rs.)"],
            rows=[
                [
                    f"#{c['rank']}",
                    str(c["customer_name"]),
                    str(c.get("customer_phone") or "-"),
                    str(c[_KEY_BILL_COUNT]),
                    str(c.get("relationship_tier") or "REGULAR"),
                    str(c.get("favorite_category") or "Fertilizer"),
                    str(c.get(_KEY_LAST_PURCHASE_DATE) or "-"),
                    f"{Decimal(str(c[_KEY_TOTAL_SPEND])):,.2f}",
                ]
                for c in lb_customers
            ],
            col_widths_mm=[12, 42, 26, 12, 20, 26, 22, 30],
            right_align_cols=[3, 7],
        )
        fname = build_pdf_filename("Customer_Leaderboard", shop.shop_name, from_date=from_date, to_date=to_date)
    else:
        q = db.query(Sale).options(selectinload(Sale.creator)).filter(Sale.shop_id == shop_id)
        if from_date and to_date:
            q = q.filter(
                Sale.sale_date >= _ist_start_to_utc_naive(from_date),
                Sale.sale_date <= _ist_end_to_utc_naive(to_date),
            )
        sales_list = q.order_by(Sale.sale_date.desc()).limit(500).all()
        tot_taxable = sum(Decimal(str(s.subtotal or 0)) for s in sales_list)
        tot_gst = sum(Decimal(str(s.gst_amount or 0)) for s in sales_list)
        tot_grand = sum(Decimal(str(s.grand_total or 0)) for s in sales_list)
        pdf_bytes = generate_structured_table_pdf(
            shop=shop,
            document_title="RETAIL SALES & TAX INVOICE REGISTER",
            subtitle=period_label,
            summary_metrics=[
                ("Invoices", str(len(sales_list))),
                ("Taxable Value", f"Rs.{tot_taxable:,.2f}"),
                ("Included GST", f"Rs.{tot_gst:,.2f}"),
                ("Net Sales Total", f"Rs.{tot_grand:,.2f}"),
            ],
            headers=["#", "Invoice No", "Date", "Farmer / Customer", "Billed By", "Mode", _COL_TAXABLE_RS, "Total (Rs.)"],
            rows=[
                [
                    str(idx),
                    s.invoice_number,
                    s.sale_date.strftime("%d/%m/%Y") if s.sale_date else "-",
                    s.customer_name or "Walk-in Farmer",
                    format_bill_issuer(getattr(s, "creator", None))["billed_by"] or "Shop Counter",
                    s.payment_method.value if hasattr(s.payment_method, "value") else str(s.payment_method or "CASH"),
                    f"{Decimal(str(s.subtotal or 0)):,.2f}",
                    f"{Decimal(str(s.grand_total or 0)):,.2f}",
                ]
                for idx, s in enumerate(sales_list, 1)
            ],
            col_widths_mm=[8, 30, 20, 38, 28, 18, 22, 26],
            right_align_cols=[6, 7],
        )
        fname = build_pdf_filename("Sales_Register", shop.shop_name, from_date=from_date, to_date=to_date)

    clean_fname = sanitize_download_filename(fname, fallback="NockBill_Report.pdf")
    disposition = "inline" if inline else "attachment"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'{disposition}; filename="{clean_fname}"'},
    )


def _resolve_accounting_date_range(
    from_date: Optional[date],
    to_date: Optional[date],
) -> Tuple[date, date, datetime, datetime]:
    """Normalize optional IST date bounds, defaulting to current IST month-to-date."""
    today_ist = datetime.now(_IST).date()
    start_d = from_date or today_ist.replace(day=1)
    end_d = to_date or today_ist
    if start_d > end_d:
        start_d, end_d = end_d, start_d
    return start_d, end_d, _ist_start_to_utc_naive(start_d), _ist_end_to_utc_naive(end_d)


def _query_accounting_records(
    db: Session,
    shop_id: int,
    dt_start: datetime,
    dt_end: datetime,
    include_sales: bool,
    include_purchases: bool,
    include_returns: bool,
    include_khata: bool,
) -> Tuple[List[Sale], List[Purchase], List[SalesReturn], List[KhataPayment]]:
    """Fetch tenant-scoped chronological vouchers within [dt_start, dt_end] for export."""
    sales_rows: List[Sale] = []
    purchase_rows: List[Purchase] = []
    return_rows: List[SalesReturn] = []
    khata_rows: List[KhataPayment] = []

    if include_sales:
        sales_rows = (
            db.query(Sale)
            .options(selectinload(Sale.items))
            .filter(Sale.shop_id == shop_id, Sale.sale_date >= dt_start, Sale.sale_date <= dt_end)
            .order_by(Sale.sale_date.asc(), Sale.id.asc())
            .all()
        )
    if include_purchases:
        purchase_rows = (
            db.query(Purchase)
            .options(selectinload(Purchase.items))
            .filter(
                Purchase.shop_id == shop_id,
                Purchase.purchase_date >= dt_start,
                Purchase.purchase_date <= dt_end,
            )
            .order_by(Purchase.purchase_date.asc(), Purchase.id.asc())
            .all()
        )
    if include_returns:
        return_rows = (
            db.query(SalesReturn)
            .options(selectinload(SalesReturn.items))
            .filter(
                SalesReturn.shop_id == shop_id,
                SalesReturn.return_date >= dt_start,
                SalesReturn.return_date <= dt_end,
            )
            .order_by(SalesReturn.return_date.asc(), SalesReturn.id.asc())
            .all()
        )
    if include_khata:
        khata_rows = (
            db.query(KhataPayment)
            .filter(
                KhataPayment.shop_id == shop_id,
                KhataPayment.created_at >= dt_start,
                KhataPayment.created_at <= dt_end,
            )
            .order_by(KhataPayment.created_at.asc(), KhataPayment.id.asc())
            .all()
        )
    return sales_rows, purchase_rows, return_rows, khata_rows


@router.get("/export/accounting/summary")
def get_accounting_export_summary(
    from_date: Optional[date] = Query(None, description="Start date (YYYY-MM-DD, IST)"),
    to_date: Optional[date] = Query(None, description="End date (YYYY-MM-DD, IST)"),
    db: Session = Depends(get_db),
    current_user: User = Depends(_REQUIRE_REPORTS_ACCESS),
):
    """Return voucher counts and Rs. totals per ledger category before CA export."""
    shop_id = get_user_shop_id(current_user)
    start_d, end_d, dt_start, dt_end = _resolve_accounting_date_range(from_date, to_date)
    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()

    sales_cnt, sales_tot = (
        db.query(func.count(Sale.id), func.coalesce(func.sum(Sale.grand_total), Decimal("0")))
        .filter(Sale.shop_id == shop_id, Sale.sale_date >= dt_start, Sale.sale_date <= dt_end)
        .first()
        or (0, Decimal("0"))
    )
    pur_cnt, pur_tot = (
        db.query(func.count(Purchase.id), func.coalesce(func.sum(Purchase.grand_total), Decimal("0")))
        .filter(Purchase.shop_id == shop_id, Purchase.purchase_date >= dt_start, Purchase.purchase_date <= dt_end)
        .first()
        or (0, Decimal("0"))
    )
    ret_cnt, ret_tot = (
        db.query(func.count(SalesReturn.id), func.coalesce(func.sum(SalesReturn.refund_grand_total), Decimal("0")))
        .filter(
            SalesReturn.shop_id == shop_id,
            SalesReturn.return_date >= dt_start,
            SalesReturn.return_date <= dt_end,
        )
        .first()
        or (0, Decimal("0"))
    )
    khata_rcpt_cnt, khata_rcpt_tot = (
        db.query(func.count(KhataPayment.id), func.coalesce(func.sum(KhataPayment.amount), Decimal("0")))
        .filter(
            KhataPayment.shop_id == shop_id,
            KhataPayment.ledger_type != "SUPPLIER",
            KhataPayment.created_at >= dt_start,
            KhataPayment.created_at <= dt_end,
        )
        .first()
        or (0, Decimal("0"))
    )
    sup_pay_cnt, sup_pay_tot = (
        db.query(func.count(KhataPayment.id), func.coalesce(func.sum(KhataPayment.amount), Decimal("0")))
        .filter(
            KhataPayment.shop_id == shop_id,
            KhataPayment.ledger_type == "SUPPLIER",
            KhataPayment.created_at >= dt_start,
            KhataPayment.created_at <= dt_end,
        )
        .first()
        or (0, Decimal("0"))
    )

    s_count = int(sales_cnt or 0)
    p_count = int(pur_cnt or 0)
    r_count = int(ret_cnt or 0)
    kr_count = int(khata_rcpt_cnt or 0)
    sp_count = int(sup_pay_cnt or 0)

    return {
        "from_date": start_d.isoformat(),
        "to_date": end_d.isoformat(),
        "shop_name": shop.shop_name if shop else "My Store",
        "gstin": (shop.gstin or "") if shop else "",
        "sales_count": s_count,
        "sales_total": float(Decimal(str(sales_tot or 0))),
        "purchases_count": p_count,
        "purchases_total": float(Decimal(str(pur_tot or 0))),
        "returns_count": r_count,
        "returns_total": float(Decimal(str(ret_tot or 0))),
        "khata_receipts_count": kr_count,
        "khata_receipts_total": float(Decimal(str(khata_rcpt_tot or 0))),
        "supplier_payouts_count": sp_count,
        "supplier_payouts_total": float(Decimal(str(sup_pay_tot or 0))),
        "total_vouchers": s_count + p_count + r_count + kr_count + sp_count,
    }


@router.get("/export/accounting")
def export_accounting_vouchers(
    export_format: Literal["tally_xml", "busy_excel"] = Query("tally_xml", alias="format"),
    from_date: Optional[date] = Query(None, description="Start date (YYYY-MM-DD, IST)"),
    to_date: Optional[date] = Query(None, description="End date (YYYY-MM-DD, IST)"),
    include_sales: bool = Query(True),
    include_purchases: bool = Query(True),
    include_returns: bool = Query(True),
    include_khata: bool = Query(True),
    db: Session = Depends(get_db),
    current_user: User = Depends(_REQUIRE_REPORTS_ACCESS),
):
    """Export double-entry Tally Prime (.xml) or Busy Accounting (.xlsx) vouchers."""
    shop_id = get_user_shop_id(current_user)
    start_d, end_d, dt_start, dt_end = _resolve_accounting_date_range(from_date, to_date)
    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()

    sales_rows, purchase_rows, return_rows, khata_rows = _query_accounting_records(
        db=db,
        shop_id=shop_id,
        dt_start=dt_start,
        dt_end=dt_end,
        include_sales=include_sales,
        include_purchases=include_purchases,
        include_returns=include_returns,
        include_khata=include_khata,
    )

    if export_format == "busy_excel":
        payload = generate_busy_accounting_excel(
            shop=shop,
            sales=sales_rows,
            purchases=purchase_rows,
            returns=return_rows,
            khata_payments=khata_rows,
            from_date=start_d,
            to_date=end_d,
        )
        fname = sanitize_download_filename(
            f"Busy_Accounting_Export_{start_d}_to_{end_d}.xlsx",
            fallback="Busy_Accounting_Export.xlsx",
        )
        media_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    else:
        payload = generate_tally_prime_xml(
            shop=shop,
            sales=sales_rows,
            purchases=purchase_rows,
            returns=return_rows,
            khata_payments=khata_rows,
            from_date=start_d,
            to_date=end_d,
        )
        fname = sanitize_download_filename(
            f"TallyPrime_Vouchers_{start_d}_to_{end_d}.xml",
            fallback="TallyPrime_Vouchers.xml",
        )
        media_type = "application/xml; charset=utf-8"

    return StreamingResponse(
        io.BytesIO(payload),
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


def _format_sample_names(names: List[str]) -> str:
    cleaned = [n.strip() for n in names if n and n.strip()]
    if not cleaned:
        return ""
    if len(cleaned) <= 3:
        return ", ".join(cleaned)
    return f"{', '.join(cleaned[:3])} +{len(cleaned) - 3} more"


def _make_notification(
    notif_id: str,
    title: str,
    message: str,
    severity: str,
    category: str,
    route: str,
    count: int,
    created_at: str,
) -> Dict[str, Any]:
    return {
        "id": notif_id,
        "title": title,
        "message": message,
        "severity": severity,
        "category": category,
        "route": route,
        "count": count,
        "created_at": created_at,
    }


def _collect_inventory_notifications(
    db: Session,
    shop_id: int,
    today: date,
    now_iso: str,
) -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    out_of_stock_prods = (
        db.query(Product.product_name)
        .filter(
            Product.shop_id == shop_id,
            Product.is_active == True,
            Product.current_stock <= 0,
        )
        .order_by(Product.product_name.asc())
        .all()
    )
    if out_of_stock_prods:
        sample = _format_sample_names([r[0] for r in out_of_stock_prods])
        items.append(
            _make_notification(
                notif_id="out-of-stock",
                title=f"{len(out_of_stock_prods)} SKU(s) Out of Stock",
                message=f"Zero stock remaining for: {sample}. Refill stock before counter rush.",
                severity=_SEV_CRITICAL,
                category=_NOTIF_CAT_INVENTORY,
                route=_ROUTE_INVENTORY,
                count=len(out_of_stock_prods),
                created_at=now_iso,
            )
        )

    current_ym = f"{today.year:04d}-{today.month:02d}"
    next_m = today.month + 3
    next_y = today.year + (next_m - 1) // 12
    next_m = ((next_m - 1) % 12) + 1
    limit_ym = f"{next_y:04d}-{next_m:02d}"

    batch_rows = (
        db.query(ProductBatch.product_id, ProductBatch.expiry_date, Product.product_name)
        .join(Product, Product.id == ProductBatch.product_id)
        .filter(
            Product.shop_id == shop_id,
            Product.is_active == True,
            ProductBatch.is_active == True,
            ProductBatch.current_stock > 0,
            ProductBatch.expiry_date.isnot(None),
            ProductBatch.expiry_date != "",
        )
        .all()
    )
    active_batch_pids = {
        pid
        for (pid,) in db.query(ProductBatch.product_id)
        .join(Product, Product.id == ProductBatch.product_id)
        .filter(Product.shop_id == shop_id, ProductBatch.is_active == True)
        .distinct()
        .all()
    }
    product_expiry_rows = (
        db.query(Product.id, Product.expiry_date, Product.product_name)
        .filter(
            Product.shop_id == shop_id,
            Product.is_active == True,
            Product.current_stock > 0,
            Product.expiry_date.isnot(None),
            Product.expiry_date != "",
        )
        .all()
    )

    expired_names: List[str] = []
    near_expiry_names: List[str] = []
    for _pid, exp_val, pname in batch_rows:
        exp_ym = (exp_val or "")[:7]
        if not exp_ym:
            continue
        if exp_ym <= current_ym:
            expired_names.append(pname)
        elif exp_ym <= limit_ym:
            near_expiry_names.append(pname)

    for pid, exp_val, pname in product_expiry_rows:
        if pid in active_batch_pids:
            continue
        exp_ym = (exp_val or "")[:7]
        if not exp_ym:
            continue
        if exp_ym <= current_ym:
            expired_names.append(pname)
        elif exp_ym <= limit_ym:
            near_expiry_names.append(pname)

    if expired_names:
        items.append(
            _make_notification(
                notif_id="expired-stock",
                title=f"{len(expired_names)} Expired Batch(es) in Stock",
                message=f"Segregate and remove expired batches from sale per FCO & Insecticides Act: {_format_sample_names(expired_names)}.",
                severity=_SEV_CRITICAL,
                category=_NOTIF_CAT_EXPIRY,
                route=_ROUTE_INVENTORY,
                count=len(expired_names),
                created_at=now_iso,
            )
        )

    if near_expiry_names:
        items.append(
            _make_notification(
                notif_id="near-expiry-stock",
                title=f"{len(near_expiry_names)} Batch(es) Expiring Within 90 Days",
                message=f"Prioritize FEFO clearance or distributor return for: {_format_sample_names(near_expiry_names)}.",
                severity=_SEV_WARNING,
                category=_NOTIF_CAT_EXPIRY,
                route=_ROUTE_INVENTORY,
                count=len(near_expiry_names),
                created_at=now_iso,
            )
        )

    low_stock_prods = (
        db.query(Product.product_name)
        .filter(
            Product.shop_id == shop_id,
            Product.is_active == True,
            Product.current_stock > 0,
            Product.current_stock <= Product.minimum_stock,
        )
        .order_by(Product.current_stock.asc())
        .all()
    )
    if low_stock_prods:
        items.append(
            _make_notification(
                notif_id="low-stock-watch",
                title=f"{len(low_stock_prods)} SKU(s) Below Reorder Buffer",
                message=f"Low stock alert for: {_format_sample_names([r[0] for r in low_stock_prods])}.",
                severity=_SEV_WARNING,
                category=_NOTIF_CAT_INVENTORY,
                route=_ROUTE_INVENTORY,
                count=len(low_stock_prods),
                created_at=now_iso,
            )
        )
    return items


def _collect_khata_notification(db: Session, shop_id: int, now_iso: str) -> Optional[Dict[str, Any]]:
    credit_sales_rows = (
        db.query(Sale.payment_method, Sale.grand_total, Sale.credit_amount, Sale.customer_phone)
        .filter(
            Sale.shop_id == shop_id,
            Sale.payment_method.in_([PaymentMethod.CREDIT, PaymentMethod.SPLIT]),
        )
        .all()
    )
    credit_billed = Decimal("0")
    credit_phones = set()
    for pm, g_total, c_amt, c_phone in credit_sales_rows:
        pm_val = pm.value if hasattr(pm, "value") else str(pm or "")
        amt = Decimal(str(c_amt or 0))
        if pm_val == "CREDIT" and amt <= Decimal("0"):
            amt = Decimal(str(g_total or 0))
        if amt > Decimal("0"):
            credit_billed += amt
            if c_phone and c_phone.strip():
                credit_phones.add(c_phone.strip())

    credit_repaid = db.query(func.coalesce(func.sum(KhataPayment.amount), Decimal("0"))).filter(
        KhataPayment.shop_id == shop_id,
        KhataPayment.ledger_type == "CUSTOMER",
    ).scalar() or Decimal("0")
    credit_returned = db.query(func.coalesce(func.sum(SalesReturn.refund_grand_total), Decimal("0"))).filter(
        SalesReturn.shop_id == shop_id,
        SalesReturn.refund_payment_method == PaymentMethod.CREDIT,
    ).scalar() or Decimal("0")
    net_due = credit_billed - Decimal(str(credit_repaid)) - Decimal(str(credit_returned))
    if net_due <= Decimal("0.50"):
        return None
    credit_customers = len(credit_phones)
    account_note = f" across {credit_customers} credit account(s)" if credit_customers else ""
    return _make_notification(
        notif_id="khata-credit-dues",
        title="Farmer Khata Credit Dues Pending",
        message=f"Rs. {net_due:,.2f} outstanding{account_note}. Send WhatsApp UPI payment reminders from Khata.",
        severity=_SEV_WARNING,
        category=_NOTIF_CAT_KHATA,
        route=_ROUTE_KHATA,
        count=max(int(credit_customers), 1),
        created_at=now_iso,
    )


def _collect_returns_notification(db: Session, shop_id: int, today: date, now_iso: str) -> Optional[Dict[str, Any]]:
    seven_days_ago_utc = _ist_start_to_utc_naive(today - timedelta(days=7))
    ret_count, ret_total = (
        db.query(
            func.count(SalesReturn.id),
            func.coalesce(func.sum(SalesReturn.refund_grand_total), Decimal("0")),
        )
        .filter(
            SalesReturn.shop_id == shop_id,
            SalesReturn.return_date >= seven_days_ago_utc,
        )
        .first()
        or (0, Decimal("0"))
    )
    if not ret_count:
        return None
    ret_amt = Decimal(str(ret_total or 0))
    return _make_notification(
        notif_id="recent-sales-returns",
        title=f"{ret_count} Sales Return(s) in Last 7 Days",
        message=f"Rs. {ret_amt:,.2f} credited/refunded across recent counter returns. Review credit adjustments.",
        severity=_SEV_INFO,
        category=_NOTIF_CAT_RETURNS,
        route=_ROUTE_RETURNS,
        count=int(ret_count),
        created_at=now_iso,
    )


def _collect_compliance_notification(db: Session, shop_id: int, now_iso: str) -> Optional[Dict[str, Any]]:
    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
    if not shop:
        return None
    missing_fields: List[str] = []
    if not (shop.gstin or "").strip():
        missing_fields.append("GSTIN")
    if not (shop.fertilizer_license_no or "").strip():
        missing_fields.append("Fertilizer License")
    if not (shop.pesticide_license_no or "").strip():
        missing_fields.append("Pesticide License")
    if not (shop.seed_license_no or "").strip():
        missing_fields.append("Seed License")
    if not (shop.upi_id or "").strip():
        missing_fields.append("UPI VPA")
    if not missing_fields:
        return None
    return _make_notification(
        notif_id="compliance-profile-watch",
        title="Complete Store Statutory & UPI Setup",
        message=f"Missing {', '.join(missing_fields)} for invoices and Form O compliance.",
        severity=_SEV_WARNING,
        category=_NOTIF_CAT_COMPLIANCE,
        route=_ROUTE_SETTINGS,
        count=len(missing_fields),
        created_at=now_iso,
    )


def _collect_sales_pulse_notification(db: Session, shop_id: int, today: date, now_iso: str) -> Dict[str, Any]:
    today_start = _ist_start_to_utc_naive(today)
    today_end = _ist_end_to_utc_naive(today)
    bills_count, gross_total = (
        db.query(
            func.count(Sale.id),
            func.coalesce(func.sum(Sale.grand_total), Decimal("0")),
        )
        .filter(
            Sale.shop_id == shop_id,
            Sale.sale_date >= today_start,
            Sale.sale_date <= today_end,
        )
        .first()
        or (0, Decimal("0"))
    )
    ret_today = db.query(func.coalesce(func.sum(SalesReturn.refund_grand_total), Decimal("0"))).filter(
        SalesReturn.shop_id == shop_id,
        SalesReturn.return_date >= today_start,
        SalesReturn.return_date <= today_end,
    ).scalar() or Decimal("0")
    net_today = Decimal(str(gross_total or 0)) - Decimal(str(ret_today or 0))
    if bills_count > 0:
        return _make_notification(
            notif_id="today-sales-pulse",
            title=f"Today's Counter Pulse: {bills_count} Bill(s)",
            message=f"Net counter revenue today is Rs. {net_today:,.2f}.",
            severity=_SEV_SUCCESS,
            category=_NOTIF_CAT_SALES,
            route=_ROUTE_DASHBOARD,
            count=int(bills_count),
            created_at=now_iso,
        )
    return _make_notification(
        notif_id="today-sales-pulse",
        title="Counter Ready for Today's Billing",
        message="No invoices billed yet today. Press F1 to start fast counter checkout.",
        severity=_SEV_INFO,
        category=_NOTIF_CAT_SALES,
        route=_ROUTE_POS,
        count=0,
        created_at=now_iso,
    )


@router.get("/notifications")
def store_notifications(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return actionable, tenant-scoped and RBAC-filtered notifications for the top-bar bell."""
    shop_id = get_user_shop_id(current_user)
    today_ist = datetime.now(_IST).date()
    now_iso = datetime.now(timezone.utc).isoformat()
    perms = get_effective_permissions(current_user)
    owner_flag = is_owner(current_user)

    notifications: List[Dict[str, Any]] = []
    if owner_flag or perms.get("inventory_view"):
        notifications.extend(_collect_inventory_notifications(db, shop_id, today_ist, now_iso))
    if owner_flag or perms.get("khata"):
        khata_notif = _collect_khata_notification(db, shop_id, now_iso)
        if khata_notif:
            notifications.append(khata_notif)
    if owner_flag or perms.get("returns"):
        ret_notif = _collect_returns_notification(db, shop_id, today_ist, now_iso)
        if ret_notif:
            notifications.append(ret_notif)
    if owner_flag:
        comp_notif = _collect_compliance_notification(db, shop_id, now_iso)
        if comp_notif:
            notifications.append(comp_notif)
    if owner_flag or perms.get("billing"):
        notifications.append(_collect_sales_pulse_notification(db, shop_id, today_ist, now_iso))

    unread_count = sum(1 for item in notifications if item["severity"] in (_SEV_CRITICAL, _SEV_WARNING))
    return {
        "unread_count": unread_count,
        "total_count": len(notifications),
        "generated_at": now_iso,
        "notifications": notifications,
    }
