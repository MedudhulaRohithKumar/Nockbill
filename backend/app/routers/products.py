from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload
from sqlalchemy import or_, func, desc
from typing import List, Optional, Dict, Any
from decimal import Decimal
from datetime import datetime, timedelta, timezone
import json
import logging

from app.database.base import get_db
from app.models.models import (
    Product, ProductVariant, ProductBatch, User, AuditLog, AuditAction,
    InventoryTransaction, InventoryTxType, Purchase, PurchaseItem,
    Sale, SaleItem, ShopSettings
)
from app.schemas.schemas import ProductCreate, ProductUpdate, ProductResponse, ProductSearchResult, ProductRefillRequest
from app.utils.auth import get_current_user, get_user_shop_id, require_permission
from app.utils.errors import internal_server_error
from app.utils.helpers import resolve_trade_name, sanitize_download_filename, AGRO_TRADE_NAME_CATALOG
from app.utils.idempotency import get_idempotent_replay, resolve_idempotency_key, save_idempotent_response
from app.utils.stock_sync import (
    batch_rotation_sort_key,
    get_ordered_active_batches,
    normalize_category_name,
    resolve_category_gst_rate,
    sync_batch_stock_delta,
    sync_product_priority_batch,
    sync_variant_stock,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/products", tags=["Products"])

_ERR_PRODUCT_NOT_FOUND = "Product not found"

_UNIT_CANONICAL_MAP: Dict[str, str] = {
    "ml": "ml",
    "millilitre": "ml",
    "millilitres": "ml",
    "l": "Litre",
    "ltr": "Litre",
    "liter": "Litre",
    "liters": "Litre",
    "litre": "Litre",
    "litres": "Litre",
    "g": "Grams",
    "gm": "Grams",
    "gms": "Grams",
    "gram": "Grams",
    "grams": "Grams",
    "kg": "Kg",
    "kgs": "Kg",
    "kilogram": "Kg",
    "kilograms": "Kg",
    "bag": "Bags",
    "bags": "Bags",
    "packet": "Packets",
    "packets": "Packets",
    "pkt": "Packets",
    "pouch": "Pouches",
    "pouches": "Pouches",
    "ton": "Tons",
    "tons": "Tons",
    "tonne": "Tons",
    "tonnes": "Tons",
    "bottle": "Bottles",
    "bottles": "Bottles",
    "pc": "Pieces",
    "pcs": "Pieces",
    "piece": "Pieces",
    "pieces": "Pieces",
    "no": "Nos",
    "nos": "Nos",
    "set": "Sets",
    "sets": "Sets",
    "m": "Meters",
    "meter": "Meters",
    "meters": "Meters",
    "metre": "Meters",
    "metres": "Meters",
    "roll": "Rolls",
    "rolls": "Rolls",
    "punnet": "Punnets",
    "punnets": "Punnets",
    "tray": "Trays",
    "trays": "Trays",
}


def _normalize_unit(unit_raw: Any) -> str:
    """Normalize unit strings and legacy UnitType enums into canonical display labels."""
    if unit_raw is None:
        return "Bags"
    raw = unit_raw.value if hasattr(unit_raw, "value") else str(unit_raw)
    cleaned = raw.strip()
    if not cleaned:
        return "Bags"
    return _UNIT_CANONICAL_MAP.get(cleaned.lower(), cleaned[:30])


def _parse_category_attributes(raw: Optional[str]) -> Dict[str, Any]:
    """Parse JSON-encoded category_attributes column into a dictionary."""
    if not raw:
        return {}
    if isinstance(raw, dict):
        return raw
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else {}
    except (ValueError, TypeError):
        return {}


def _dump_category_attributes(attrs: Optional[Dict[str, Any]]) -> Optional[str]:
    """Serialize category_attributes dictionary into compact JSON for storage."""
    if not attrs:
        return None
    if isinstance(attrs, str):
        return attrs
    return json.dumps(attrs, ensure_ascii=False)


def _generate_code(db: Session, shop_id: int = 1, offset: int = 0) -> str:
    """Generate the next shop-scoped PRDxxxxx code using a bounded SQL MAX query."""
    max_code = (
        db.query(func.max(Product.product_code))
        .filter(
            Product.shop_id == shop_id,
            Product.product_code.like("PRD%"),
            func.length(Product.product_code) == 8,
        )
        .scalar()
    )
    next_num = 1
    if max_code and max_code.startswith("PRD"):
        try:
            next_num = int(max_code[3:]) + 1
        except ValueError:
            next_num = 1
    next_num += offset
    candidate = f"PRD{str(next_num).zfill(5)}"
    while db.query(Product.id).filter(Product.shop_id == shop_id, Product.product_code == candidate).first():
        next_num += 1
        candidate = f"PRD{str(next_num).zfill(5)}"
    return candidate


def _generate_barcode(db: Session, shop_id: int = 1, offset: int = 0) -> str:
    """Generate a shop-scoped sequential 5-digit barcode (10001, 10002...) via SQL MAX."""
    max_barcode = (
        db.query(func.max(Product.barcode))
        .filter(
            Product.shop_id == shop_id,
            Product.barcode.isnot(None),
            func.length(Product.barcode) == 5,
            Product.barcode >= "10001",
            Product.barcode <= "99999",
        )
        .scalar()
    )
    next_num = 10001
    if max_barcode and max_barcode.isdigit():
        next_num = max(10001, int(max_barcode) + 1)
    next_num += offset
    candidate = str(next_num)
    while db.query(Product.id).filter(Product.shop_id == shop_id, Product.barcode == candidate).first():
        next_num += 1
        candidate = str(next_num)
    return candidate


def serialize_product(p: Product) -> dict:
    unit_str = _normalize_unit(p.unit)
    barcode_val = p.barcode or str(10000 + p.id)
    hsn_val = p.hsn_code or ""

    active_variants = []
    if hasattr(p, "variants") and p.variants:
        for v in p.variants:
            if getattr(v, "is_active", True):
                active_variants.append({
                    "id": v.id,
                    "variant_name": v.variant_name,
                    "unit_size": float(v.unit_size),
                    "unit": v.unit,
                    "purchase_price": float(v.purchase_price or 0),
                    "cost_price": float(v.purchase_price or 0),
                    "selling_price": float(v.selling_price or 0),
                    "mrp": float(v.mrp or v.selling_price or 0),
                    "stock": float(v.stock or 0),
                    "barcode": v.barcode or f"{barcode_val}-{v.id}",
                })

    if not active_variants:
        size = float(p.net_content) if p.net_content is not None else 1.0
        active_variants = [{
            "id": 0,
            "variant_name": f"{size:g} {unit_str}",
            "unit_size": size,
            "unit": unit_str,
            "purchase_price": float(p.purchase_price or 0),
            "cost_price": float(p.purchase_price or 0),
            "selling_price": float(p.selling_price or 0),
            "mrp": float(p.selling_price or 0),
            "stock": float(p.current_stock or 0),
            "barcode": barcode_val,
        }]

    # Resolve Trade Name from (product_name, company_name) if not explicitly stored
    resolved_trade = getattr(p, "trade_name", None) or resolve_trade_name(p.product_name, p.company_name)

    # Multi-batch serialization with FIFO ordering
    active_batches = []
    if hasattr(p, "batches") and p.batches:
        for b in p.batches:
            if getattr(b, "is_active", True) and float(b.current_stock or 0) > 0:
                b_company = getattr(b, "company_name", None) or p.company_name
                b_trade = getattr(b, "trade_name", None) or resolve_trade_name(p.product_name, b_company, resolved_trade)
                active_batches.append({
                    "id": b.id,
                    "product_id": b.product_id,
                    "batch_number": b.batch_number,
                    "trade_name": b_trade,
                    "company_name": b_company,
                    "manufacture_date": b.manufacture_date,
                    "expiry_date": b.expiry_date,
                    "purchase_price": float(b.purchase_price or 0),
                    "selling_price": float(b.selling_price or 0),
                    "mrp": float(b.mrp or b.selling_price or 0),
                    "current_stock": float(b.current_stock or 0),
                    "is_active": b.is_active,
                })
        if not active_batches:
            for b in p.batches:
                if getattr(b, "is_active", True):
                    b_company = getattr(b, "company_name", None) or p.company_name
                    b_trade = getattr(b, "trade_name", None) or resolve_trade_name(p.product_name, b_company, resolved_trade)
                    active_batches.append({
                        "id": b.id,
                        "product_id": b.product_id,
                        "batch_number": b.batch_number,
                        "trade_name": b_trade,
                        "company_name": b_company,
                        "manufacture_date": b.manufacture_date,
                        "expiry_date": b.expiry_date,
                        "purchase_price": float(b.purchase_price or 0),
                        "selling_price": float(b.selling_price or 0),
                        "mrp": float(b.mrp or b.selling_price or 0),
                        "current_stock": float(b.current_stock or 0),
                        "is_active": b.is_active,
                    })

    if not active_batches:
        active_batches.append({
            "id": 0,
            "product_id": p.id,
            "batch_number": getattr(p, "batch_number", None) or p.product_code or f"BAT-{p.id}",
            "trade_name": resolved_trade,
            "company_name": p.company_name,
            "manufacture_date": p.manufacture_date,
            "expiry_date": p.expiry_date or "",
            "purchase_price": float(p.purchase_price or 0),
            "selling_price": float(p.selling_price or 0),
            "mrp": float(p.selling_price or 0),
            "current_stock": float(p.current_stock or 0),
            "is_active": True,
        })
    cat_val = getattr(p, "category", None)
    if not cat_val or (p.company_name and cat_val == p.company_name):
        cat_val = "Fertilizer"
    else:
        cat_val = normalize_category_name(cat_val)

    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    active_batches.sort(key=lambda x: batch_rotation_sort_key(x, cat_val, today_str))

    pl = getattr(p, "price_list", None)
    base_selling = float(
        p.base_selling_price
        if getattr(p, "base_selling_price", None) is not None and float(p.base_selling_price or 0) > 0
        else (p.selling_price or 0)
    )
    priority_batch = active_batches[0] if active_batches else None
    batch_val = (
        priority_batch["batch_number"]
        if (priority_batch and priority_batch.get("current_stock", 0) > 0)
        else (getattr(p, "batch_number", None) or (priority_batch["batch_number"] if priority_batch else ""))
    )
    priority_expiry = (
        ""
        if cat_val == "Others"
        else (
            priority_batch["expiry_date"]
            if (priority_batch and priority_batch.get("current_stock", 0) > 0 and priority_batch.get("expiry_date"))
            else (p.expiry_date or (priority_batch["expiry_date"] if priority_batch else "") or "")
        )
    )

    return {
        "id": p.id,
        "product_code": p.product_code,
        "product_name": p.product_name,
        "name": p.product_name,
        "company_name": p.company_name,
        "trade_name": resolved_trade,
        "category": cat_val,
        "net_content": float(p.net_content) if p.net_content is not None else None,
        "unit": unit_str,
        "purchase_price": float(p.purchase_price or 0),
        "cost_price": float(p.purchase_price or 0),
        "base_selling_price": base_selling,
        "selling_price": float(p.selling_price or 0),
        "price_list_id": getattr(p, "price_list_id", None),
        "price_list_name": pl.name if pl else None,
        "price_list_type": pl.adjustment_type if pl else None,
        "price_list_mode": pl.calculation_mode if pl else None,
        "price_list_value": float(pl.adjustment_value or 0) if pl else None,
        "price_list_active": bool(pl.is_active) if pl else False,
        "mrp": base_selling if base_selling > float(p.selling_price or 0) else float(p.selling_price or 0),
        "gst_rate": float(p.gst_rate or 0),
        "manufacture_date": p.manufacture_date,
        "expiry_date": priority_expiry or None,
        "batch_number": batch_val,
        "hsn_code": hsn_val,
        "barcode": barcode_val,
        "category_attributes": _parse_category_attributes(getattr(p, "category_attributes", None)),
        "current_stock": float(p.current_stock or 0),
        "minimum_stock": float(p.minimum_stock or 0),
        "min_stock_level": float(p.minimum_stock or 0),
        "variants": active_variants,
        "batches": active_batches,
        "is_active": p.is_active,
        "created_at": p.created_at.isoformat() if p.created_at else None,
        "updated_at": p.updated_at.isoformat() if p.updated_at else None,
    }


@router.get("/resolve-trade-name")
def resolve_product_trade_name(
    product_name: str = Query("", description="Technical / base product name"),
    company_name: str = Query("", description="Company / brand name"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Resolve Trade Name for a (product_name, company_name) pair.
    In Company A, Product B has Trade Name C; in Company D, Product B has Trade Name E.
    Checks shop's existing products first, then standard agro-chemical catalog.
    """
    shop_id = get_user_shop_id(current_user)
    p_clean = (product_name or "").strip()
    c_clean = (company_name or "").strip()

    existing_match = None
    related_mappings = []

    if p_clean:
        shop_products = db.query(Product).filter(
            Product.shop_id == shop_id,
            Product.is_active == True,
            Product.product_name.ilike(f"%{p_clean}%")
        ).limit(20).all()

        for sp in shop_products:
            sp_trade = sp.trade_name or resolve_trade_name(sp.product_name, sp.company_name)
            if sp.company_name and sp_trade:
                related_mappings.append({
                    "product_name": sp.product_name,
                    "company_name": sp.company_name,
                    "trade_name": sp_trade,
                    "source": "shop_inventory",
                })
            if c_clean and sp.company_name and sp.company_name.strip().lower() == c_clean.lower():
                existing_match = sp_trade

        # Also add catalog mappings for this product across companies
        p_low = p_clean.lower()
        for entry in AGRO_TRADE_NAME_CATALOG:
            if entry["product"].lower() in p_low or p_low in entry["product"].lower():
                if not any(
                    m["company_name"].lower() == entry["company"].lower() and m["trade_name"].lower() == entry["trade_name"].lower()
                    for m in related_mappings
                ):
                    related_mappings.append({
                        "product_name": entry["product"],
                        "company_name": entry["company"],
                        "trade_name": entry["trade_name"],
                        "source": "catalog",
                    })

    suggested = existing_match or resolve_trade_name(p_clean, c_clean)
    return {
        "product_name": p_clean,
        "company_name": c_clean,
        "suggested_trade_name": suggested or "",
        "related_company_trade_names": related_mappings[:12],
    }


@router.get("/check-duplicate")
def check_duplicate(
    name: str = Query(..., min_length=1),
    company: Optional[str] = None,
    trade_name: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Check if a product already exists before adding."""
    shop_id = get_user_shop_id(current_user)
    clean_name = name.strip()
    query = db.query(Product).options(
        selectinload(Product.variants),
        selectinload(Product.batches),
    ).filter(
        Product.shop_id == shop_id,
        Product.is_active == True,
        func.lower(Product.product_name) == clean_name.lower()
    )
    if company and company.strip():
        query = query.filter(func.lower(Product.company_name) == company.strip().lower())
    if trade_name and trade_name.strip():
        query = query.filter(func.lower(Product.trade_name) == trade_name.strip().lower())
    existing = query.first()
    if existing:
        return {
            "exists": True,
            "message": f"Product '{existing.product_name}' ({existing.trade_name or 'N/A'}) by '{existing.company_name or 'N/A'}' already exists (Stock: {existing.current_stock}). Please refill stock instead.",
            "product": serialize_product(existing)
        }
    return {"exists": False}


@router.get("/by-barcode/{barcode}")
def get_by_barcode(
    barcode: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Search product and specific packaging variant by barcode."""
    shop_id = get_user_shop_id(current_user)
    barcode_clean = barcode.strip()
    
    # 1. Match exact product barcode or code
    p = db.query(Product).options(
        selectinload(Product.variants),
        selectinload(Product.batches),
    ).filter(
        Product.shop_id == shop_id,
        Product.is_active == True,
        or_(
            Product.barcode == barcode_clean,
            Product.product_code == barcode_clean
        )
    ).first()
    if p:
        p_data = serialize_product(p)
        return {
            "found": True,
            "product": p_data,
            "matched_variant": p_data["variants"][0] if p_data["variants"] else None
        }

    # 2. Match variant barcode strictly within the authenticated tenant's shop (C1)
    variant = (
        db.query(ProductVariant)
        .join(Product, Product.id == ProductVariant.product_id)
        .options(
            selectinload(ProductVariant.product).selectinload(Product.variants),
            selectinload(ProductVariant.product).selectinload(Product.batches),
        )
        .filter(
            Product.shop_id == shop_id,
            Product.is_active == True,
            ProductVariant.barcode == barcode_clean,
            ProductVariant.is_active == True,
        )
        .first()
    )
    if variant and variant.product:
        prod_data = serialize_product(variant.product)
        matched_v = next((v for v in prod_data["variants"] if v["id"] == variant.id), None)
        return {
            "found": True,
            "product": prod_data,
            "matched_variant": matched_v or {
                "id": variant.id,
                "variant_name": variant.variant_name,
                "unit_size": float(variant.unit_size),
                "unit": variant.unit,
                "purchase_price": float(variant.purchase_price or 0),
                "cost_price": float(variant.purchase_price or 0),
                "selling_price": float(variant.selling_price or 0),
                "mrp": float(variant.mrp or variant.selling_price or 0),
                "stock": float(variant.stock or 0),
                "barcode": variant.barcode,
            },
        }

    # 3. Match batch number strictly within the authenticated tenant's shop (C1)
    batch = (
        db.query(ProductBatch)
        .join(Product, Product.id == ProductBatch.product_id)
        .options(
            selectinload(ProductBatch.product).selectinload(Product.variants),
            selectinload(ProductBatch.product).selectinload(Product.batches),
        )
        .filter(
            Product.shop_id == shop_id,
            Product.is_active == True,
            ProductBatch.batch_number == barcode_clean,
            ProductBatch.is_active == True,
        )
        .first()
    )
    if batch and batch.product:
        prod_data = serialize_product(batch.product)
        matched_b = next((b for b in prod_data["batches"] if b["id"] == batch.id), None)
        return {
            "found": True,
            "product": prod_data,
            "matched_variant": prod_data["variants"][0] if prod_data["variants"] else None,
            "matched_batch": matched_b,
        }

    raise HTTPException(status_code=404, detail="No product found matching this barcode")


@router.get("/{product_id}/barcode-label.pdf")
def get_barcode_label_pdf(
    product_id: int,
    label_size: str = Query("50x25", description="Label size: 50x25, 50x30, 38x25, 2x1inch, a4_sheet"),
    copies: int = Query(1, ge=1, le=100),
    include_shop: bool = Query(True),
    include_price: bool = Query(True),
    include_batch: bool = Query(False),
    batch_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Generate exact label-sized barcode PDF or A4 multi-label sheet."""
    shop_id = get_user_shop_id(current_user)
    product = db.query(Product).options(selectinload(Product.batches)).filter(
        Product.id == product_id,
        Product.shop_id == shop_id
    ).first()
    if not product:
        raise HTTPException(status_code=404, detail=_ERR_PRODUCT_NOT_FOUND)

    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
    shop_name = shop.shop_name if shop else "NockBill Solutions"

    batch_number = None
    expiry_date = None
    price = product.selling_price or Decimal("0")
    if batch_id:
        batch = db.query(ProductBatch).filter(
            ProductBatch.id == batch_id,
            ProductBatch.product_id == product.id
        ).first()
        if batch:
            batch_number = batch.batch_number
            expiry_date = batch.expiry_date
            if batch.selling_price and batch.selling_price > 0:
                price = batch.selling_price
    elif product.batches:
        ordered_batches = get_ordered_active_batches(db, product, lock=False)
        top_batch = ordered_batches[0] if ordered_batches else product.batches[0]
        batch_number = top_batch.batch_number
        expiry_date = top_batch.expiry_date
        if top_batch.selling_price and top_batch.selling_price > 0:
            price = top_batch.selling_price

    barcode_val = product.barcode or str(10000 + product.id)

    from app.reports.barcode_pdf import generate_barcode_label_pdf
    pdf_bytes = generate_barcode_label_pdf(
        product_name=product.product_name,
        barcode=barcode_val,
        price=price,
        gst_rate=product.gst_rate,
        shop_name=shop_name,
        company_name=product.company_name,
        net_content=str(product.unit.value) if hasattr(product.unit, 'value') else str(product.unit or ''),
        batch_number=batch_number,
        expiry_date=expiry_date,
        label_size=label_size,
        copies=copies,
        include_shop=include_shop,
        include_price=include_price,
        include_batch=include_batch,
    )

    clean_name = product.product_name.replace(" ", "_")[:20]
    filename = sanitize_download_filename(
        f"Barcode_{clean_name}_{barcode_val}.pdf",
        fallback=f"Barcode_{product.id}.pdf",
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"'}
    )


@router.get("/recommend-refill")
def get_refill_recommendations(
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Recommend products that need replenishment based on:
    1. Stock <= minimum_stock (Critical)
    2. High sales frequency / run rate in the last 30 days
    3. Days of stock remaining < 7 days
    Uses lightweight product projections without eager-loading nested variant/batch trees.
    """
    shop_id = get_user_shop_id(current_user)
    thirty_days_ago = datetime.now(timezone.utc) - timedelta(days=30)

    sales_stats = db.query(
        SaleItem.product_id,
        func.sum(SaleItem.quantity).label("units_sold"),
        func.count(SaleItem.id).label("times_sold"),
    ).join(Sale, Sale.id == SaleItem.sale_id).filter(
        Sale.shop_id == shop_id,
        Sale.sale_date >= thirty_days_ago,
    ).group_by(SaleItem.product_id).all()

    sales_map = {
        s.product_id: {
            "units_sold": float(s.units_sold or 0),
            "times_sold": int(s.times_sold or 0),
            "daily_velocity": float(s.units_sold or 0) / 30.0,
        }
        for s in sales_stats if s.product_id
    }

    sold_ids = list(sales_map.keys())
    candidate_filter = [
        Product.current_stock <= Product.minimum_stock,
        Product.current_stock <= 0,
    ]
    if sold_ids:
        candidate_filter.append(Product.id.in_(sold_ids))

    products = db.query(Product).filter(
        Product.shop_id == shop_id,
        Product.is_active == True,
        or_(*candidate_filter),
    ).all()
    recommendations = []

    for p in products:
        c_stock = float(p.current_stock or 0)
        m_stock = float(p.minimum_stock or 5)
        stat = sales_map.get(p.id, {"units_sold": 0.0, "times_sold": 0, "daily_velocity": 0.0})
        daily_vel = stat["daily_velocity"]

        if daily_vel > 0:
            days_left = round(c_stock / daily_vel, 1)
        else:
            days_left = 999 if c_stock > 0 else 0

        urgency = "LOW"
        reason = "Normal stock level"

        if c_stock == 0:
            urgency = "CRITICAL"
            reason = "Out of Stock! Immediate replenishment needed."
        elif c_stock <= m_stock:
            urgency = "CRITICAL"
            reason = f"Below minimum safety threshold ({c_stock} ≤ {m_stock})."
        elif days_left <= 7:
            urgency = "HIGH"
            reason = f"Fast-moving product! Estimated stock runs out in {days_left} days."
        elif days_left <= 15 or stat["times_sold"] >= 5:
            urgency = "MEDIUM"
            reason = f"High demand product with {days_left} days remaining."

        if urgency in ("CRITICAL", "HIGH", "MEDIUM"):
            rec_qty = max(m_stock * 2, round(daily_vel * 30 + m_stock - c_stock))
            if rec_qty <= 0:
                rec_qty = m_stock * 2

            unit_str = _normalize_unit(p.unit)
            trade_str = p.trade_name or resolve_trade_name(p.product_name, p.company_name)
            barcode_str = p.barcode or str(10000 + p.id)
            p_price = float(p.purchase_price or 0)
            s_price = float(p.selling_price or 0)
            lightweight_product = {
                "id": p.id,
                "product_code": p.product_code,
                "product_name": p.product_name,
                "name": p.product_name,
                "company_name": p.company_name,
                "trade_name": trade_str,
                "category": p.category or "Fertilizer",
                "unit": unit_str,
                "purchase_price": p_price,
                "cost_price": p_price,
                "selling_price": s_price,
                "mrp": s_price,
                "current_stock": c_stock,
                "minimum_stock": m_stock,
                "min_stock_level": m_stock,
                "barcode": barcode_str,
                "batch_number": p.batch_number or p.product_code or f"BAT-{p.id}",
                "expiry_date": p.expiry_date,
                "gst_rate": float(p.gst_rate or 0),
                "hsn_code": p.hsn_code or "",
                "is_active": bool(p.is_active),
            }
            recommendations.append({
                "product_id": p.id,
                "product_name": p.product_name,
                "company_name": p.company_name,
                "trade_name": trade_str,
                "current_stock": c_stock,
                "minimum_stock": m_stock,
                "unit": unit_str,
                "purchase_price": p_price,
                "selling_price": s_price,
                "barcode": barcode_str,
                "units_sold_30d": stat["units_sold"],
                "times_sold_30d": stat["times_sold"],
                "daily_velocity": round(daily_vel, 2),
                "sales_velocity_per_day": round(daily_vel, 2),
                "days_stock_remaining": days_left,
                "days_of_stock_left": days_left,
                "urgency": urgency,
                "reason": reason,
                "urgency_reason": reason,
                "recommended_refill_quantity": rec_qty,
                "suggested_refill_quantity": rec_qty,
                "product": lightweight_product,
            })

    priority_order = {"CRITICAL": 0, "HIGH": 1, "MEDIUM": 2, "LOW": 3}
    recommendations.sort(key=lambda x: (priority_order[x["urgency"]], x["days_stock_remaining"]))
    return recommendations[:limit]


@router.post("/refill")
def refill_stock(
    payload: ProductRefillRequest,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("inventory_refill")),
):
    """
    Refill stock for an existing product:
    - Increments current_stock
    - Updates purchase and selling prices if supplied
    - Updates batch and expiry if supplied
    - Creates InventoryTransaction and Purchase record
    """
    shop_id = get_user_shop_id(current_user)
    idem_key = resolve_idempotency_key(request, payload.idempotency_key)
    replay = get_idempotent_replay(db, shop_id, "products.refill", idem_key)
    if replay is not None:
        return replay

    product = db.query(Product).filter(
        Product.id == payload.product_id,
        Product.shop_id == shop_id
    ).with_for_update().first()
    if not product:
        raise HTTPException(status_code=404, detail=_ERR_PRODUCT_NOT_FOUND)

    qty = Decimal(str(payload.additional_quantity if payload.additional_quantity is not None else payload.quantity))
    prev_stock = product.current_stock or Decimal("0")
    product.current_stock = prev_stock + qty
    sync_variant_stock(db, product, qty)

    if payload.purchase_price is not None and payload.purchase_price > 0:
        product.purchase_price = Decimal(str(payload.purchase_price))

    if payload.selling_price is not None and payload.selling_price > 0:
        product.base_selling_price = Decimal(str(payload.selling_price))
        if product.price_list and product.price_list.is_active:
            from app.routers.price_lists import compute_adjusted_price
            product.selling_price = compute_adjusted_price(product.base_selling_price, product.price_list)
        else:
            product.selling_price = Decimal(str(payload.selling_price))

    # Resolve company_name and trade_name (combination of product_name + company_name)
    effective_company = (payload.company_name or "").strip() or product.company_name
    if payload.company_name and payload.company_name.strip():
        product.company_name = payload.company_name.strip()

    effective_trade_name = resolve_trade_name(
        product.product_name,
        effective_company,
        payload.trade_name or product.trade_name,
    )
    if effective_trade_name:
        product.trade_name = effective_trade_name

    supplied_batch = (payload.new_batch_number or payload.batch_number or "").strip()
    existing_batches = (
        db.query(ProductBatch)
        .filter(ProductBatch.product_id == product.id)
        .order_by(ProductBatch.id.asc())
        .with_for_update()
        .all()
    )

    canonical_cat = normalize_category_name(product.category)
    if prev_stock > Decimal("0") and not existing_batches:
        # Materialize the previously untracked opening shelf stock as its own batch so
        # adding a new batch keeps sum(batches.current_stock) == product.current_stock.
        opening_batch_no = (product.batch_number or product.product_code or f"BAT-{product.id}").strip()
        if supplied_batch and opening_batch_no.upper() == supplied_batch.upper():
            opening_batch_no = f"{opening_batch_no}-OPEN"
        open_sell = product.selling_price or Decimal("0")
        if open_sell <= Decimal("0"):
            open_sell = product.purchase_price or Decimal("1")
        opening_batch = ProductBatch(
            product_id=product.id,
            batch_number=opening_batch_no,
            trade_name=product.trade_name or effective_trade_name,
            company_name=product.company_name or effective_company,
            manufacture_date=product.manufacture_date[:10] if product.manufacture_date else None,
            expiry_date=None if canonical_cat == "Others" else (product.expiry_date[:10] if product.expiry_date else None),
            purchase_price=product.purchase_price or Decimal("0"),
            selling_price=open_sell,
            mrp=open_sell,
            current_stock=prev_stock,
            is_active=True,
        )
        db.add(opening_batch)
        db.flush()
        existing_batches.append(opening_batch)

    if supplied_batch:
        batch_no = supplied_batch
    elif prev_stock > Decimal("0") and existing_batches:
        # Product still has existing stock on shelf: create a distinct inward batch so older/expiring stock sells first (FIFO/FEFO)
        next_seq = len(existing_batches) + 1
        base_code = product.product_code or f"SKU{product.id}"
        batch_no = f"{base_code}-B{next_seq:02d}"
        while any((b.batch_number or "").strip().upper() == batch_no.upper() for b in existing_batches):
            next_seq += 1
            batch_no = f"{base_code}-B{next_seq:02d}"
    else:
        batch_no = product.batch_number or product.product_code or f"BAT-{product.id}"

    raw_mfg = (payload.manufacture_date or "").strip()
    mfg_dt = raw_mfg[:10] if raw_mfg else None
    raw_exp = (payload.new_expiry_date or payload.expiry_date or "").strip()
    fallback_exp = None if existing_batches else (product.expiry_date[:10] if product.expiry_date else None)
    expiry_dt = None if canonical_cat == "Others" else ((raw_exp[:10] if raw_exp else None) or fallback_exp)

    # Update or create ProductBatch for multi-batch tracking
    p_price = Decimal(str(payload.purchase_price)) if (payload.purchase_price is not None and Decimal(str(payload.purchase_price)) > 0) else (product.purchase_price or Decimal("0"))
    s_price_raw = Decimal(str(payload.selling_price)) if payload.selling_price is not None else None
    if s_price_raw is not None and s_price_raw > 0:
        s_price = s_price_raw
    else:
        s_price = product.selling_price or Decimal("0")
    # ProductBatch.selling_price is NOT NULL — ensure we never insert 0 or None
    if s_price <= Decimal("0"):
        s_price = p_price if p_price > 0 else Decimal("1")
    mrp_val = Decimal(str(payload.mrp)) if (payload.mrp is not None and Decimal(str(payload.mrp)) > 0) else s_price

    batch = next((b for b in existing_batches if (b.batch_number or "").strip().upper() == batch_no.upper()), None)

    if batch:
        batch.current_stock = (batch.current_stock or Decimal("0")) + qty
        if mfg_dt:
            batch.manufacture_date = mfg_dt
        if expiry_dt is not None or canonical_cat == "Others":
            batch.expiry_date = expiry_dt
        batch.purchase_price = p_price
        batch.selling_price = s_price
        batch.mrp = mrp_val
        batch.company_name = effective_company
        batch.trade_name = effective_trade_name
        batch.is_active = True
    else:
        batch = ProductBatch(
            product_id=product.id,
            batch_number=batch_no,
            trade_name=effective_trade_name,
            company_name=effective_company,
            manufacture_date=mfg_dt or (product.manufacture_date[:10] if product.manufacture_date else None),
            expiry_date=expiry_dt,
            purchase_price=p_price,
            selling_price=s_price,
            mrp=mrp_val,
            current_stock=qty,
            is_active=True
        )
        db.add(batch)

    db.flush()
    sync_product_priority_batch(db, product)

    # Create Inventory Transaction
    inv_tx = InventoryTransaction(
        shop_id=shop_id,
        product_id=product.id,
        transaction_type=InventoryTxType.PURCHASE,
        quantity=qty,
        previous_stock=prev_stock,
        new_stock=product.current_stock,
        reference_type="PURCHASE",
        notes=payload.notes or f"Stock refilled (+{qty} {product.unit.value if hasattr(product.unit, 'value') else product.unit}, Trade: {effective_trade_name or 'N/A'}, Batch: {batch_no}, Exp: {expiry_dt}) via Refill Stock feature"
    )
    db.add(inv_tx)
    db.flush()

    # Create Purchase voucher / bill
    unit_str = _normalize_unit(payload.unit or product.unit)
    gst_rate = product.gst_rate or Decimal("0")
    taxable = qty * p_price
    gst_amount = (taxable * gst_rate / Decimal("100")).quantize(Decimal("0.01"))
    total_val = taxable + gst_amount

    purchase = Purchase(
        shop_id=shop_id,
        supplier_name=payload.supplier_name or effective_company or "Stock Refill Supplier",
        invoice_number=payload.invoice_number or f"REF-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M')}-{product.id}",
        purchase_date=datetime.now(timezone.utc),
        subtotal=taxable,
        gst_amount=gst_amount,
        grand_total=total_val,
        notes=payload.notes or f"Quick Refill of {product.product_name} [{effective_trade_name or ''}] (Batch: {batch_no})",
        created_by=current_user.id
    )
    db.add(purchase)
    db.flush()

    purchase_item = PurchaseItem(
        purchase_id=purchase.id,
        product_id=product.id,
        product_name=product.product_name,
        company_name=effective_company,
        trade_name=effective_trade_name,
        unit=unit_str,
        batch_number=batch_no,
        expiry_date=expiry_dt,
        quantity=qty,
        purchase_price=p_price,
        gst_rate=gst_rate,
        total=total_val
    )
    db.add(purchase_item)

    db.add(AuditLog(
        user_id=current_user.id,
        shop_id=shop_id,
        action=AuditAction.INVENTORY_ADJUST,
        reference_id=product.id,
        reference_type="Product",
        description=f"Refilled {qty} units of {product.product_name}. Previous: {prev_stock}, New: {product.current_stock}"
    ))

    try:
        db.flush()
        resp_body = {
            "success": True,
            "message": f"Successfully refilled {qty} {unit_str} of {product.product_name}!",
            "product": serialize_product(product),
            "purchase_id": purchase.id,
        }
        concurrent_replay = save_idempotent_response(
            db, shop_id, "products.refill", idem_key, resp_body, status_code=200
        )
        if concurrent_replay is not None:
            return concurrent_replay
        db.commit()
    except Exception:
        db.rollback()
        raise internal_server_error(logger, "Failed to save stock refill")

    product = db.query(Product).options(
        selectinload(Product.variants),
        selectinload(Product.batches),
        selectinload(Product.price_list),
    ).filter(Product.id == product.id, Product.shop_id == shop_id).first()
    resp_body["product"] = serialize_product(product)
    return resp_body


@router.get("/search")
def search_products(
    q: str = Query(..., min_length=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    shop_id = get_user_shop_id(current_user)
    query = db.query(Product).options(
        selectinload(Product.variants),
        selectinload(Product.batches),
        selectinload(Product.price_list),
    ).filter(
        Product.shop_id == shop_id,
        Product.is_active == True
    )
    search = f"%{q.strip()}%"
    query = query.filter(
        or_(
            Product.product_name.ilike(search),
            Product.trade_name.ilike(search),
            Product.category.ilike(search),
            Product.product_code.ilike(search),
            Product.company_name.ilike(search),
            Product.barcode.ilike(search),
            Product.batch_number.ilike(search),
            Product.category_attributes.ilike(search),
            Product.batches.any(ProductBatch.batch_number.ilike(search)),
        )
    )
    products = query.limit(100).all()
    return [serialize_product(p) for p in products]


@router.get("")
def list_products(
    response: Response,
    skip: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=500),
    search: Optional[str] = None,
    category: Optional[str] = None,
    active_only: bool = True,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    shop_id = get_user_shop_id(current_user)
    base_query = db.query(Product).filter(Product.shop_id == shop_id)
    if active_only:
        base_query = base_query.filter(Product.is_active == True)
    if category and category.strip().upper() != "ALL":
        base_query = base_query.filter(Product.category.ilike(category.strip()))
    if search:
        like = f"%{search.strip()}%"
        base_query = base_query.filter(
            or_(
                Product.product_name.ilike(like),
                Product.trade_name.ilike(like),
                Product.category.ilike(like),
                Product.company_name.ilike(like),
                Product.barcode.ilike(like),
                Product.product_code.ilike(like),
                Product.batch_number.ilike(like),
                Product.category_attributes.ilike(like),
                Product.batches.any(ProductBatch.batch_number.ilike(like)),
            )
        )
    total_count = base_query.count()
    response.headers["X-Total-Count"] = str(total_count)
    products = (
        base_query.options(
            selectinload(Product.variants),
            selectinload(Product.batches),
            selectinload(Product.price_list),
        )
        .order_by(Product.product_name)
        .offset(skip)
        .limit(limit)
        .all()
    )
    return [serialize_product(p) for p in products]


@router.get("/{product_id}")
def get_product(
    product_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    shop_id = get_user_shop_id(current_user)
    product = db.query(Product).options(
        selectinload(Product.variants),
        selectinload(Product.batches),
        selectinload(Product.price_list),
    ).filter(
        Product.id == product_id,
        Product.shop_id == shop_id
    ).first()
    if not product:
        raise HTTPException(404, _ERR_PRODUCT_NOT_FOUND)
    return serialize_product(product)


@router.post("", status_code=201)
def create_product(
    payload: ProductCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("inventory_manage")),
):
    shop_id = get_user_shop_id(current_user)
    clean_name = payload.product_name.strip()
    clean_company = (payload.company_name or "").strip()

    # 1. Duplicate check: prevent duplicate product creation in same shop
    dup_query = db.query(Product).filter(
        Product.shop_id == shop_id,
        Product.is_active == True,
        func.lower(Product.product_name) == clean_name.lower()
    )
    if clean_company:
        dup_query = dup_query.filter(func.lower(Product.company_name) == clean_company.lower())
    existing = dup_query.first()

    if not existing and payload.barcode and payload.barcode.strip():
        existing = db.query(Product).filter(
            Product.shop_id == shop_id,
            Product.is_active == True,
            Product.barcode == payload.barcode.strip()
        ).first()

    if existing:
        unit_str = existing.unit.value if hasattr(existing.unit, "value") else str(existing.unit)
        raise HTTPException(
            status_code=409,
            detail={
                "message": f"Product '{existing.product_name}' by '{existing.company_name or 'N/A'}' already exists! Current Godown Stock: {existing.current_stock} {unit_str}. Please use 'Refill Stock' instead to manage stock under a single barcode.",
                "code": "PRODUCT_ALREADY_EXISTS",
                "existing_product": serialize_product(existing)
            }
        )

    # 2. Product code and Barcode generation scoped to shop, with IntegrityError retry on concurrent creation (B1/B9)
    user_supplied_barcode = bool(payload.barcode and payload.barcode.strip())
    valid_cols = {c.name for c in Product.__table__.columns}
    raw_dict = payload.model_dump()
    base_dict = {
        k: v for k, v in raw_dict.items()
        if k in valid_cols and k not in {"id", "created_at", "updated_at"}
    }
    canonical_cat = normalize_category_name(payload.category or "Fertilizer")
    base_dict["shop_id"] = shop_id
    base_dict["category"] = canonical_cat
    if base_dict.get("gst_rate") is None:
        base_dict["gst_rate"] = resolve_category_gst_rate(canonical_cat)
    if canonical_cat == "Others":
        base_dict["expiry_date"] = None
    base_dict["batch_number"] = payload.batch_number
    base_dict["base_selling_price"] = payload.selling_price
    base_dict["category_attributes"] = _dump_category_attributes(payload.category_attributes)
    if payload.hsn_code:
        base_dict["hsn_code"] = payload.hsn_code
    base_dict["unit"] = _normalize_unit(base_dict.get("unit"))

    product = None
    barcode = ""
    for attempt in range(5):
        code = payload.product_code if (payload.product_code and attempt == 0) else _generate_code(db, shop_id, offset=attempt)
        barcode = payload.barcode.strip() if user_supplied_barcode else _generate_barcode(db, shop_id, offset=attempt)
        p_dict = dict(base_dict)
        p_dict["product_code"] = code
        p_dict["barcode"] = barcode
        product = Product(**p_dict)
        db.add(product)
        try:
            db.flush()
            break
        except IntegrityError:
            db.rollback()
            if user_supplied_barcode or attempt == 4:
                raise HTTPException(
                    status_code=409,
                    detail="A product with this barcode or code already exists in your shop.",
                )

    # 4. Packaging variants creation (e.g. 250ml: Rs 500, 500ml: Rs 1000)
    unit_str = _normalize_unit(product.unit)
    if payload.variants and len(payload.variants) > 0:
        for idx, v_data in enumerate(payload.variants, 1):
            v_name = v_data.get("variant_name") or f"{v_data.get('unit_size', 1)} {v_data.get('unit', unit_str)}"
            v_barcode = v_data.get("barcode") or f"{barcode}-{idx}"
            var_obj = ProductVariant(
                product_id=product.id,
                variant_name=v_name,
                unit_size=Decimal(str(v_data.get("unit_size", product.net_content or 1))),
                unit=str(v_data.get("unit", unit_str)),
                purchase_price=Decimal(str(v_data.get("purchase_price", product.purchase_price or 0))),
                selling_price=Decimal(str(v_data.get("selling_price", product.selling_price or 0))),
                mrp=Decimal(str(v_data.get("mrp", product.selling_price or 0))),
                stock=Decimal(str(v_data.get("stock", product.current_stock or 0))),
                barcode=v_barcode
            )
            db.add(var_obj)
    else:
        # Default primary variant
        default_size = Decimal(str(product.net_content or 1))
        var_obj = ProductVariant(
            product_id=product.id,
            variant_name=f"{default_size:g} {unit_str}",
            unit_size=default_size,
            unit=unit_str,
            purchase_price=product.purchase_price or Decimal("0"),
            selling_price=product.selling_price,
            mrp=Decimal(str(payload.mrp)) if payload.mrp else product.selling_price,
            stock=product.current_stock or Decimal("0"),
            barcode=barcode
        )
        db.add(var_obj)

    # 5. Inventory transaction if starting stock > 0
    if product.current_stock and product.current_stock > 0:
        db.add(InventoryTransaction(
            shop_id=shop_id,
            product_id=product.id,
            transaction_type=InventoryTxType.PURCHASE,
            quantity=product.current_stock,
            previous_stock=Decimal("0"),
            new_stock=product.current_stock,
            reference_type="INITIAL",
            notes="Opening stock entry upon product creation"
        ))

    # 6. Create initial ProductBatch for tracking
    initial_selling = product.selling_price or Decimal("0")
    # ProductBatch.selling_price is NOT NULL — ensure a valid value
    if initial_selling <= Decimal("0"):
        initial_selling = product.purchase_price or Decimal("1")
    resolved_trade = product.trade_name or resolve_trade_name(product.product_name, product.company_name, payload.trade_name)
    product.trade_name = resolved_trade
    initial_batch = ProductBatch(
        product_id=product.id,
        batch_number=payload.batch_number or product.product_code or f"BAT-{product.id}",
        trade_name=resolved_trade,
        company_name=product.company_name,
        manufacture_date=product.manufacture_date,
        expiry_date=product.expiry_date or None,
        purchase_price=product.purchase_price or Decimal("0"),
        selling_price=initial_selling,
        mrp=Decimal(str(payload.mrp)) if payload.mrp else initial_selling,
        current_stock=product.current_stock or Decimal("0"),
        is_active=True
    )
    db.add(initial_batch)

    db.add(AuditLog(
        user_id=current_user.id, shop_id=shop_id, action=AuditAction.PRODUCT_CREATE,
        reference_id=product.id, reference_type="Product",
        description=f"Created product: {product.product_name} with barcode {barcode} for shop {shop_id}",
    ))
    db.commit()
    db.refresh(product)
    return serialize_product(product)


@router.put("/{product_id}")
def update_product(
    product_id: int,
    payload: ProductUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("inventory_manage")),
):
    shop_id = get_user_shop_id(current_user)
    product = db.query(Product).filter(
        Product.id == product_id,
        Product.shop_id == shop_id
    ).with_for_update().first()
    if not product:
        raise HTTPException(404, _ERR_PRODUCT_NOT_FOUND)

    prev_stock = product.current_stock or Decimal("0")
    valid_cols = {c.name for c in Product.__table__.columns}
    update_data = {
        k: v for k, v in payload.model_dump(exclude_unset=True).items()
        if k in valid_cols and k not in {"id", "created_at", "updated_at", "shop_id"}
    }
    if "category" in update_data and update_data["category"] is not None:
        canonical_cat = normalize_category_name(update_data["category"])
        update_data["category"] = canonical_cat
        if "gst_rate" not in update_data or update_data["gst_rate"] is None:
            update_data["gst_rate"] = resolve_category_gst_rate(canonical_cat)
        if canonical_cat == "Others":
            update_data["expiry_date"] = None
    if "unit" in update_data and update_data["unit"] is not None:
        update_data["unit"] = _normalize_unit(update_data["unit"])
    if "category_attributes" in update_data:
        update_data["category_attributes"] = _dump_category_attributes(update_data["category_attributes"])

    for field, value in update_data.items():
        if field == "barcode" and value:
            other = db.query(Product).filter(
                Product.shop_id == shop_id,
                Product.barcode == value,
                Product.id != product.id
            ).first()
            if other:
                raise HTTPException(400, "This barcode is already assigned to another product in your shop")
        setattr(product, field, value)

    if "current_stock" in update_data and update_data["current_stock"] is not None:
        new_stock_val = max(Decimal("0"), Decimal(str(update_data["current_stock"])))
        product.current_stock = new_stock_val
        stock_delta = new_stock_val - prev_stock
        if stock_delta != Decimal("0"):
            sync_batch_stock_delta(db, product, stock_delta)
            if payload.variants is None:
                sync_variant_stock(db, product, stock_delta)
            db.add(InventoryTransaction(
                shop_id=shop_id,
                product_id=product.id,
                transaction_type=InventoryTxType.ADJUSTMENT,
                quantity=stock_delta,
                previous_stock=prev_stock,
                new_stock=new_stock_val,
                reference_type="MANUAL",
                notes="Stock updated via product catalog edit",
            ))

    if "selling_price" in update_data and update_data["selling_price"] is not None:
        product.base_selling_price = Decimal(str(update_data["selling_price"]))
        if product.price_list and product.price_list.is_active:
            from app.routers.price_lists import compute_adjusted_price
            product.selling_price = compute_adjusted_price(product.base_selling_price, product.price_list)

    # Ensure trade_name stays resolved when product_name or company_name is updated
    product.trade_name = resolve_trade_name(
        product.product_name,
        product.company_name,
        payload.trade_name if payload.trade_name is not None else product.trade_name,
    )

    if payload.variants is not None:
        for old_v in product.variants:
            db.delete(old_v)
        unit_str = _normalize_unit(product.unit)
        for idx, v_data in enumerate(payload.variants, 1):
            v_name = v_data.get("variant_name") or f"{v_data.get('unit_size', 1)} {v_data.get('unit', unit_str)}"
            v_barcode = v_data.get("barcode") or f"{product.barcode or product.product_code}-{idx}"
            db.add(ProductVariant(
                product_id=product.id,
                variant_name=v_name,
                unit_size=Decimal(str(v_data.get("unit_size", product.net_content or 1))),
                unit=str(v_data.get("unit", unit_str)),
                purchase_price=Decimal(str(v_data.get("purchase_price", product.purchase_price or 0))),
                selling_price=Decimal(str(v_data.get("selling_price", product.selling_price or 0))),
                mrp=Decimal(str(v_data.get("mrp", product.selling_price or 0))),
                stock=Decimal(str(v_data.get("stock", product.current_stock or 0))),
                barcode=v_barcode
            ))

    product.updated_at = datetime.now(timezone.utc)
    db.add(AuditLog(
        user_id=current_user.id, shop_id=shop_id, action=AuditAction.PRODUCT_UPDATE,
        reference_id=product.id, reference_type="Product",
        description=f"Updated product: {product.product_name}",
    ))
    db.commit()
    db.refresh(product)
    return serialize_product(product)


@router.delete("/{product_id}", status_code=204)
def delete_product(
    product_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("inventory_manage")),
):
    shop_id = get_user_shop_id(current_user)
    product = db.query(Product).filter(
        Product.id == product_id,
        Product.shop_id == shop_id
    ).with_for_update().first()
    if not product:
        raise HTTPException(404, _ERR_PRODUCT_NOT_FOUND)
    product.is_active = False
    db.add(AuditLog(
        user_id=current_user.id, shop_id=shop_id, action=AuditAction.PRODUCT_DELETE,
        reference_id=product.id, reference_type="Product",
    ))
    db.commit()
