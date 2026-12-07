import io
import logging
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session, selectinload
from typing import List, Optional, Any
from pydantic import BaseModel, Field, model_validator
from decimal import Decimal
from datetime import datetime, timezone
from app.database.base import get_db
from app.models.models import (
    Purchase, PurchaseItem, Product, ProductBatch,
    InventoryTransaction, InventoryTxType,
    AuditLog, AuditAction, User, ShopSettings
)
from app.reports.invoice_pdf import generate_purchase_pdf
from app.utils.auth import get_current_user, get_user_shop_id, require_permission
from app.utils.errors import internal_server_error
from app.utils.helpers import (
    build_pdf_filename,
    sanitize_text,
    sanitize_code,
    validate_gstin,
    resolve_trade_name,
)
from app.utils.idempotency import get_idempotent_replay, resolve_idempotency_key, save_idempotent_response
from app.utils.stock_sync import normalize_category_name, sync_product_priority_batch, sync_variant_stock

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/purchases", tags=["Purchases"])


# ── Flexible Item Schema ────────────────────────────────────────────────────
class FlexPurchaseItem(BaseModel):
    product_id: Optional[int] = None
    product_name: Optional[str] = None
    company_name: Optional[str] = None
    trade_name: Optional[str] = None
    batch_number: Optional[str] = None
    expiry_date: Optional[str] = None
    quantity: Decimal = Field(default=Decimal("1"), gt=0)
    purchase_price: Decimal = Field(default=Decimal("0"), ge=0)
    selling_price: Optional[Decimal] = None
    mrp: Optional[Decimal] = None
    gst_rate: Decimal = Field(default=Decimal("0"), ge=0, le=100)
    total_amount: Optional[Decimal] = None
    taxable_amount: Optional[Decimal] = None
    cgst_amount: Optional[Decimal] = None
    sgst_amount: Optional[Decimal] = None
    igst_amount: Optional[Decimal] = None


class FlexPurchaseCreate(BaseModel):
    supplier_name: Optional[str] = None
    supplier_gstin: Optional[str] = None
    invoice_number: Optional[str] = None
    bill_number: Optional[str] = None   # alias from frontend
    purchase_date: Optional[Any] = None
    bill_date: Optional[str] = None     # alias from frontend
    notes: Optional[str] = None
    idempotency_key: Optional[str] = None
    total_amount: Optional[Decimal] = None   # pre-computed from frontend
    total_tax: Optional[Decimal] = None
    items: List[FlexPurchaseItem] = Field(..., min_length=1)

    @model_validator(mode="before")
    @classmethod
    def normalize(cls, data: Any) -> Any:
        if isinstance(data, dict):
            # Unify invoice_number / bill_number
            if not data.get("invoice_number") and data.get("bill_number"):
                data["invoice_number"] = data["bill_number"]
            # Unify purchase_date / bill_date
            if not data.get("purchase_date") and data.get("bill_date"):
                data["purchase_date"] = data["bill_date"]
        return data

    @model_validator(mode="after")
    def sanitize_purchase(self) -> "FlexPurchaseCreate":
        self.supplier_name = sanitize_text(self.supplier_name, 200) if self.supplier_name else None
        self.supplier_gstin = validate_gstin(self.supplier_gstin) if self.supplier_gstin else None
        self.invoice_number = sanitize_code(self.invoice_number, 100) if self.invoice_number else None
        self.notes = sanitize_text(self.notes, 500) if self.notes else None
        return self


def _upsert_inward_purchase_batch(
    db: Session,
    product: Product,
    purchase_id: int,
    prev_stock: Decimal,
    qty: Decimal,
    purchase_price: Decimal,
    selling_price_raw: Optional[Decimal],
    mrp_raw: Optional[Decimal],
    raw_batch_number: Optional[str],
    raw_expiry_date: Optional[str],
    company_name: str,
    trade_name: Optional[str],
) -> str:
    """Create or increment a ProductBatch for an inward purchase while preserving FEFO/FIFO separation."""
    canonical_cat = normalize_category_name(product.category)
    supplied_exp = None if canonical_cat == "Others" else ((raw_expiry_date or "").strip()[:10] or None)
    supplied_batch = (raw_batch_number or "").strip()

    existing_batches = (
        db.query(ProductBatch)
        .filter(ProductBatch.product_id == product.id, ProductBatch.is_active == True)
        .order_by(ProductBatch.id.asc())
        .with_for_update()
        .all()
    )

    # Seed an opening batch row first if legacy product has on-hand stock but zero ProductBatch rows
    if prev_stock > Decimal("0") and not existing_batches:
        open_sell = product.selling_price or purchase_price or Decimal("1")
        if open_sell <= Decimal("0"):
            open_sell = Decimal("1")
        opening_batch = ProductBatch(
            product_id=product.id,
            batch_number=product.batch_number or product.product_code or f"BAT-{product.id}",
            trade_name=product.trade_name or trade_name,
            company_name=product.company_name or company_name,
            manufacture_date=product.manufacture_date[:10] if product.manufacture_date else None,
            expiry_date=None if canonical_cat == "Others" else (product.expiry_date[:10] if product.expiry_date else None),
            purchase_price=product.purchase_price or purchase_price,
            selling_price=open_sell,
            mrp=product.base_selling_price or open_sell,
            current_stock=prev_stock,
            is_active=True,
        )
        db.add(opening_batch)
        db.flush()
        existing_batches.append(opening_batch)

    taken_upper = {(b.batch_number or "").strip().upper() for b in existing_batches}
    if supplied_batch:
        eff_batch_no = supplied_batch
        matched_same_no = next(
            (b for b in existing_batches if (b.batch_number or "").strip().upper() == supplied_batch.upper()),
            None,
        )
        # Never overwrite an existing batch that carries a distinct non-empty expiry date
        if (
            matched_same_no is not None
            and supplied_exp
            and matched_same_no.expiry_date
            and matched_same_no.expiry_date[:10] != supplied_exp
        ):
            base_tagged = f"{supplied_batch}-{supplied_exp[:7]}"
            eff_batch_no = base_tagged
            suffix_idx = 2
            while eff_batch_no.upper() in taken_upper:
                eff_batch_no = f"{base_tagged}-{suffix_idx}"
                suffix_idx += 1
    elif prev_stock > Decimal("0") and existing_batches:
        next_seq = len(existing_batches) + 1
        base_code = product.product_code or f"SKU{product.id}"
        eff_batch_no = f"{base_code}-B{next_seq:02d}"
        while eff_batch_no.upper() in taken_upper:
            next_seq += 1
            eff_batch_no = f"{base_code}-B{next_seq:02d}"
    else:
        eff_batch_no = product.batch_number or product.product_code or f"PUR-{purchase_id}-{product.id}"

    existing_batch = next(
        (b for b in existing_batches if (b.batch_number or "").strip().upper() == eff_batch_no.upper()),
        None,
    )
    if existing_batch:
        existing_batch.current_stock = (existing_batch.current_stock or Decimal("0")) + qty
        existing_batch.purchase_price = purchase_price
        existing_batch.company_name = company_name
        existing_batch.trade_name = trade_name
        if supplied_exp and canonical_cat != "Others":
            existing_batch.expiry_date = supplied_exp
        if selling_price_raw:
            existing_batch.selling_price = selling_price_raw
        if mrp_raw:
            existing_batch.mrp = mrp_raw
    else:
        sell_price = selling_price_raw or mrp_raw or product.selling_price or purchase_price
        if sell_price <= 0:
            sell_price = purchase_price if purchase_price > 0 else Decimal("1")
        fallback_exp = (
            None
            if (canonical_cat == "Others" or existing_batches)
            else (product.expiry_date[:10] if product.expiry_date else None)
        )
        new_batch = ProductBatch(
            product_id=product.id,
            batch_number=eff_batch_no,
            trade_name=trade_name,
            company_name=company_name,
            expiry_date=supplied_exp or fallback_exp,
            purchase_price=purchase_price,
            selling_price=sell_price,
            mrp=mrp_raw or sell_price,
            current_stock=qty,
            is_active=True,
        )
        db.add(new_batch)
    return eff_batch_no


def _resolve_product(db: Session, item: FlexPurchaseItem, shop_id: int = 1, prelocked_map: Optional[dict] = None) -> Optional[Product]:
    """Find product by id or name within current shop."""
    if item.product_id:
        if prelocked_map and item.product_id in prelocked_map:
            return prelocked_map[item.product_id]
        return db.query(Product).filter(
            Product.id == item.product_id,
            Product.shop_id == shop_id
        ).with_for_update().first()
    if item.product_name:
        return db.query(Product).filter(
            Product.shop_id == shop_id,
            Product.is_active == True,
            Product.product_name.ilike(f"%{item.product_name.strip()}%")
        ).with_for_update().first()
    return None


def serialize_purchase(p: Purchase) -> dict:
    b_date = p.purchase_date.strftime("%Y-%m-%d") if p.purchase_date else ""
    return {
        "id": p.id,
        "supplier_name": p.supplier_name or "Supplier Depot",
        "supplier_gstin": getattr(p, "supplier_gstin", None) or "",
        "invoice_number": p.invoice_number or f"INV-PUR-{p.id}",
        "bill_number": p.invoice_number or f"INV-PUR-{p.id}",
        "purchase_date": p.purchase_date.isoformat() if p.purchase_date else None,
        "bill_date": b_date,
        "subtotal": float(p.subtotal or 0),
        "gst_amount": float(p.gst_amount or 0),
        "total_tax": float(p.gst_amount or 0),
        "grand_total": float(p.grand_total or 0),
        "total_amount": float(p.grand_total or 0),
        "status": "Received",
        "notes": p.notes or "",
        "items": [
            {
                "id": it.id,
                "product_id": it.product_id,
                "product_name": it.product_name or (
                    it.product.product_name if getattr(it, "product", None)
                    else (f"Product #{it.product_id}" if it.product_id else "Unlinked Item")
                ),
                "company_name": getattr(it, "company_name", None) or "",
                "trade_name": getattr(it, "trade_name", None) or "",
                "unit": it.unit or "",
                "batch_number": it.batch_number or "",
                "expiry_date": it.expiry_date or "",
                "quantity": float(it.quantity or 0),
                "purchase_price": float(it.purchase_price or 0),
                "gst_rate": float(it.gst_rate or 0),
                "total_amount": float(it.total or 0),
                "total": float(it.total or 0),
            }
            for it in (p.items or [])
        ]
    }


@router.post("", status_code=201)
def create_purchase(
    payload: FlexPurchaseCreate,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("purchases")),
):
    try:
        shop_id = get_user_shop_id(current_user)
        idem_key = resolve_idempotency_key(request, payload.idempotency_key)
        replay = get_idempotent_replay(db, shop_id, "purchases.create", idem_key)
        if replay is not None:
            return replay

        subtotal = Decimal("0")
        total_gst = Decimal("0")

        # Parse purchase date
        p_date = datetime.now(timezone.utc)
        if payload.purchase_date:
            raw = str(payload.purchase_date)
            for fmt in ["%Y-%m-%d", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M:%S.%f"]:
                try:
                    p_date = datetime.strptime(raw[:19], fmt[:len(raw[:19])])
                    break
                except Exception:
                    continue

        # Pre-lock all involved Product rows in ascending ID order to prevent AB-BA deadlocks
        product_ids = sorted({item.product_id for item in payload.items if item.product_id})
        locked_products = (
            db.query(Product)
            .filter(Product.shop_id == shop_id, Product.id.in_(product_ids))
            .order_by(Product.id.asc())
            .with_for_update()
            .all()
        ) if product_ids else []
        prelocked_map = {p.id: p for p in locked_products}

        purchase = Purchase(
            shop_id=shop_id,
            supplier_name=payload.supplier_name,
            supplier_gstin=payload.supplier_gstin,
            invoice_number=payload.invoice_number or payload.bill_number,
            purchase_date=p_date,
            notes=payload.notes,
            created_by=current_user.id,
        )

        db.add(purchase)
        db.flush()  # get purchase.id

        for item_data in payload.items:
            qty = Decimal(str(item_data.quantity or 1))
            price = Decimal(str(item_data.purchase_price or 0))
            gst_rate = Decimal(str(item_data.gst_rate or 0))
            taxable = qty * price
            gst_amount = (taxable * gst_rate / 100).quantize(Decimal("0.01"))
            total = taxable + gst_amount
            subtotal += taxable
            total_gst += gst_amount

            # Try to find matching product in this shop; never fall back to product_id=1 (SC4)
            product = _resolve_product(db, item_data, shop_id, prelocked_map)
            if item_data.product_id and not product:
                raise HTTPException(
                    status_code=404,
                    detail=f"Product ID {item_data.product_id} not found in your shop",
                )
            p_name = item_data.product_name or (product.product_name if product else "Unknown Product")
            c_name = item_data.company_name or (product.company_name if product else payload.supplier_name)
            t_name = resolve_trade_name(
                p_name,
                c_name,
                item_data.trade_name or (product.trade_name if product else None),
            )

            p_item = PurchaseItem(
                purchase_id=purchase.id,
                product_id=product.id if product else None,
                product_name=p_name,
                company_name=c_name,
                trade_name=t_name,
                unit=str(product.unit.value if hasattr(product.unit, "value") else product.unit) if product else "Bags",
                batch_number=item_data.batch_number,
                expiry_date=item_data.expiry_date,
                quantity=qty,
                purchase_price=price,
                gst_rate=gst_rate,
                total=total,
            )
            db.add(p_item)

            # Update product stock if product found
            if product:
                prev_stock = product.current_stock or Decimal("0")
                product.current_stock = prev_stock + qty
                product.purchase_price = price
                if t_name:
                    product.trade_name = t_name
                if item_data.company_name and item_data.company_name.strip():
                    product.company_name = item_data.company_name.strip()

                # Keep ProductVariant stock synchronized with inward purchase (SD3)
                sync_variant_stock(db, product, qty)

                # Always create/update a ProductBatch separately when stock or expiry differs so FIFO/FEFO stays accurate
                eff_batch_no = _upsert_inward_purchase_batch(
                    db=db,
                    product=product,
                    purchase_id=purchase.id,
                    prev_stock=prev_stock,
                    qty=qty,
                    purchase_price=price,
                    selling_price_raw=item_data.selling_price,
                    mrp_raw=item_data.mrp,
                    raw_batch_number=item_data.batch_number,
                    raw_expiry_date=item_data.expiry_date,
                    company_name=c_name,
                    trade_name=t_name,
                )
                p_item.batch_number = eff_batch_no
                if normalize_category_name(product.category) == "Others":
                    p_item.expiry_date = None
                db.flush()
                sync_product_priority_batch(db, product)

                inv_tx = InventoryTransaction(
                    shop_id=shop_id,
                    product_id=product.id,
                    transaction_type=InventoryTxType.PURCHASE,
                    quantity=qty,
                    previous_stock=prev_stock,
                    new_stock=product.current_stock,
                    reference_id=purchase.id,
                    reference_type="PURCHASE",
                    notes=f"Inward purchase batch={eff_batch_no}",
                )
                db.add(inv_tx)

        purchase.subtotal = subtotal.quantize(Decimal("0.01"))
        purchase.gst_amount = total_gst.quantize(Decimal("0.01"))
        purchase.grand_total = (subtotal + total_gst).quantize(Decimal("0.01"))

        db.add(AuditLog(
            user_id=current_user.id,
            shop_id=shop_id,
            action=AuditAction.PURCHASE_CREATE,
            reference_id=purchase.id,
            reference_type="Purchase",
        ))

        db.flush()
        serialized = serialize_purchase(purchase)
        concurrent_replay = save_idempotent_response(
            db, shop_id, "purchases.create", idem_key, serialized, status_code=201
        )
        if concurrent_replay is not None:
            return concurrent_replay
        db.commit()
        return serialized

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise internal_server_error(logger, "Failed to save purchase")


@router.get("")
def list_purchases(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    shop_id = get_user_shop_id(current_user)
    purchases = db.query(Purchase).options(
        selectinload(Purchase.items)
    ).filter(
        Purchase.shop_id == shop_id
    ).order_by(Purchase.purchase_date.desc()).offset(skip).limit(limit).all()
    return [serialize_purchase(p) for p in purchases]


@router.get("/{purchase_id}")
def get_purchase(
    purchase_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    shop_id = get_user_shop_id(current_user)
    purchase = db.query(Purchase).options(
        selectinload(Purchase.items)
    ).filter(
        Purchase.id == purchase_id,
        Purchase.shop_id == shop_id
    ).first()
    if not purchase:
        raise HTTPException(404, "Purchase not found")
    return serialize_purchase(purchase)


@router.get("/{purchase_id}/pdf")
def download_purchase_pdf(
    purchase_id: int,
    inline: bool = Query(True, description="Display inline in browser if true, or download if false"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    shop_id = get_user_shop_id(current_user)
    purchase = db.query(Purchase).options(selectinload(Purchase.items)).filter(
        Purchase.id == purchase_id,
        Purchase.shop_id == shop_id
    ).first()
    if not purchase:
        raise HTTPException(404, "Purchase not found")
    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
    if not shop:
        shop = ShopSettings(shop_name="NockBill Solutions")

    pdf_bytes = generate_purchase_pdf(purchase, shop)
    inv_name = purchase.invoice_number or f"PO-{purchase.id}"
    filename = build_pdf_filename(
        "Purchase_Bill",
        shop.shop_name,
        identifier=inv_name,
        generated_on=purchase.purchase_date,
    )
    disposition = "inline" if inline else "attachment"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'{disposition}; filename="{filename}"'},
    )
