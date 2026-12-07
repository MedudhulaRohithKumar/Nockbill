import logging
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload
from sqlalchemy import func, desc
from typing import List, Optional
from decimal import Decimal
from datetime import datetime, timezone

from app.database.base import get_db
from app.models.models import (
    Sale, SaleItem, SalesReturn, SalesReturnItem, Product, ProductBatch,
    GstTransaction, InventoryTransaction, InventoryTxType, ShopSettings, AuditLog, AuditAction, User, PaymentMethod
)
from app.schemas.schemas import (
    SalesReturnCreate, SalesReturnResponse, InvoiceReturnLookupResponse,
    ReturnEligibleItem, SalesReturnItemResponse
)
from app.utils.auth import get_current_user, get_user_shop_id, require_permission
from app.utils.errors import internal_server_error
from app.utils.helpers import build_pdf_filename
from app.utils.idempotency import get_idempotent_replay, resolve_idempotency_key, save_idempotent_response
from app.utils.stock_sync import sync_batch_stock_delta, sync_product_priority_batch, sync_variant_stock
from app.reports.return_pdf import generate_sales_return_pdf

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/returns", tags=["Sales Returns"])


def _generate_return_number(db: Session, return_date: datetime, shop_id: int = 1, offset: int = 0) -> str:
    """Generate a tenant-scoped return number: RET-S{shop_id}-YYYYMM-XXXXX via SQL MAX (B9, TEN-01)."""
    prefix = f"RET-S{shop_id}-{return_date.strftime('%Y%m')}"
    max_num = (
        db.query(func.max(SalesReturn.return_number))
        .filter(SalesReturn.shop_id == shop_id, SalesReturn.return_number.like(f"{prefix}-%"))
        .scalar()
    )
    counter = 1
    if max_num:
        try:
            counter = int(max_num.rsplit("-", 1)[-1]) + 1
        except ValueError:
            counter = 1
    counter += offset
    while True:
        ret_num = f"{prefix}-{counter:05d}"
        exists = db.query(SalesReturn.id).filter(
            SalesReturn.shop_id == shop_id,
            SalesReturn.return_number == ret_num,
        ).first()
        if not exists:
            return ret_num
        counter += 1


@router.get("/lookup", response_model=InvoiceReturnLookupResponse)
def lookup_invoice_for_return(
    invoice_number: str = Query(..., description="Invoice number to look up"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Look up an invoice by invoice_number and determine return-eligible items
    with remaining quantities.
    """
    clean_inv = invoice_number.strip()
    if not clean_inv:
        raise HTTPException(status_code=400, detail="Please enter an invoice number")

    shop_id = get_user_shop_id(current_user)

    # Search for sale (exact or case-insensitive) within this shop
    sale = db.query(Sale).options(selectinload(Sale.items)).filter(
        Sale.shop_id == shop_id,
        func.lower(Sale.invoice_number) == clean_inv.lower()
    ).first()

    if not sale:
        # Also try searching by invoice ID if numeric
        if clean_inv.isdigit():
            sale = db.query(Sale).options(selectinload(Sale.items)).filter(
                Sale.id == int(clean_inv),
                Sale.shop_id == shop_id
            ).first()

    if not sale:
        raise HTTPException(
            status_code=404,
            detail=f"No bill found matching invoice number '{clean_inv}'"
        )

    # Get all previous returns for this sale
    existing_returns = db.query(SalesReturn).options(selectinload(SalesReturn.items)).filter(
        SalesReturn.sale_id == sale.id,
        SalesReturn.shop_id == shop_id
    ).all()
    
    # Calculate previously returned quantities per sale_item_id
    returned_totals: dict[int, Decimal] = {}
    for ret in existing_returns:
        for ret_item in ret.items:
            if ret_item.sale_item_id:
                returned_totals[ret_item.sale_item_id] = (
                    returned_totals.get(ret_item.sale_item_id, Decimal("0")) + ret_item.returned_quantity
                )

    eligible_items: List[ReturnEligibleItem] = []
    for item in sale.items:
        sold_qty = Decimal(str(item.quantity or 0))
        prev_ret_qty = returned_totals.get(item.id, Decimal("0"))
        avail_qty = max(Decimal("0"), sold_qty - prev_ret_qty)
        paid_line_total = Decimal(str(item.total or 0)).quantize(Decimal("0.01"))
        net_unit_price = (
            (paid_line_total / sold_qty).quantize(Decimal("0.01"))
            if sold_qty > Decimal("0") and paid_line_total >= Decimal("0")
            else Decimal(str(item.price or 0))
        )

        eligible_items.append(
            ReturnEligibleItem(
                sale_item_id=item.id,
                product_id=item.product_id,
                batch_id=item.batch_id,
                batch_number=item.batch_number,
                product_name=item.product_name,
                company_name=item.company_name,
                net_content=item.net_content,
                sold_quantity=sold_qty,
                previously_returned_quantity=prev_ret_qty,
                available_return_quantity=avail_qty,
                unit_price=net_unit_price,
                gst_rate=item.gst_rate,
                total_price=paid_line_total,
            )
        )

    pm_str = sale.payment_method.value if hasattr(sale.payment_method, "value") else str(sale.payment_method)

    return InvoiceReturnLookupResponse(
        sale_id=sale.id,
        invoice_number=sale.invoice_number,
        sale_date=sale.sale_date,
        customer_name=sale.customer_name,
        customer_phone=sale.customer_phone,
        original_grand_total=sale.grand_total,
        original_payment_method=pm_str,
        items=eligible_items,
        existing_returns_count=len(existing_returns),
    )


@router.post("", response_model=SalesReturnResponse, status_code=201)
def process_sales_return(
    payload: SalesReturnCreate,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("returns")),
):
    """
    Process a sales return:
    1. Validates that invoice exists and items have available return quantity.
    2. Restocks physical inventory for products and batches.
    3. Adds InventoryTransaction audit records.
    4. Calculates pro-rated net paid taxable refund, GST reversal, and grand total refund (FIN-01).
    5. Saves SalesReturn & SalesReturnItems atomically with idempotency protection (FIN-04).
    """
    if not payload.items:
        raise HTTPException(status_code=400, detail="No items selected for return")

    shop_id = get_user_shop_id(current_user)
    idem_key = resolve_idempotency_key(request, payload.idempotency_key)
    replay = get_idempotent_replay(db, shop_id, "returns.create", idem_key)
    if replay is not None:
        return replay

    # Row-lock parent Sale FIRST to serialize concurrent returns on the same invoice (SD1)
    sale = db.query(Sale).options(selectinload(Sale.items)).filter(
        Sale.id == payload.sale_id,
        Sale.shop_id == shop_id
    ).with_for_update().first()
    if not sale:
        raise HTTPException(status_code=404, detail="Original sale invoice not found")

    # Map sale items
    sale_item_map = {item.id: item for item in sale.items}

    # Calculate existing returned quantities AND cumulative refunded rupees per sale_item_id (FIN-01, FIN-02)
    existing_returns = db.query(SalesReturn).options(selectinload(SalesReturn.items)).filter(
        SalesReturn.sale_id == sale.id,
        SalesReturn.shop_id == shop_id
    ).all()
    returned_totals: dict[int, Decimal] = {}
    refunded_totals: dict[int, Decimal] = {}
    for ret in existing_returns:
        for ret_item in ret.items:
            if ret_item.sale_item_id:
                returned_totals[ret_item.sale_item_id] = (
                    returned_totals.get(ret_item.sale_item_id, Decimal("0")) + Decimal(str(ret_item.returned_quantity or 0))
                )
                refunded_totals[ret_item.sale_item_id] = (
                    refunded_totals.get(ret_item.sale_item_id, Decimal("0.00")) + Decimal(str(ret_item.refund_total or 0))
                )

    return_date = datetime.now(timezone.utc)
    return_number = _generate_return_number(db, return_date, shop_id)

    refund_subtotal = Decimal("0")
    refund_gst_amount = Decimal("0")
    refund_grand_total = Decimal("0")
    gst_reversal_buckets: dict[Decimal, dict[str, Decimal]] = {}

    created_return_items: List[SalesReturnItem] = []

    try:
        # Deadlock-free pre-locking of involved Product and ProductBatch rows in ascending ID order
        involved_product_ids = sorted({
            sale_item_map[req.sale_item_id].product_id
            for req in payload.items
            if req.sale_item_id in sale_item_map and sale_item_map[req.sale_item_id].product_id
        })
        locked_products = (
            db.query(Product)
            .filter(Product.shop_id == shop_id, Product.id.in_(involved_product_ids))
            .order_by(Product.id.asc())
            .with_for_update()
            .all()
        ) if involved_product_ids else []
        products_by_id = {p.id: p for p in locked_products}

        involved_batch_ids = sorted({
            sale_item_map[req.sale_item_id].batch_id
            for req in payload.items
            if req.sale_item_id in sale_item_map and sale_item_map[req.sale_item_id].batch_id
        })
        locked_batches = (
            db.query(ProductBatch)
            .join(Product, Product.id == ProductBatch.product_id)
            .filter(Product.shop_id == shop_id, ProductBatch.id.in_(involved_batch_ids))
            .order_by(ProductBatch.id.asc())
            .with_for_update(of=ProductBatch)
            .all()
        ) if involved_batch_ids else []
        batches_by_id = {b.id: b for b in locked_batches}

        # Validate and prepare items
        for req_item in payload.items:
            sale_item = sale_item_map.get(req_item.sale_item_id)
            if not sale_item:
                raise HTTPException(
                    status_code=400,
                    detail=f"Item ID {req_item.sale_item_id} does not belong to this invoice"
                )

            ret_qty = Decimal(str(req_item.returned_quantity))
            if ret_qty <= 0:
                continue

            prev_returned = returned_totals.get(sale_item.id, Decimal("0"))
            sold_qty = Decimal(str(sale_item.quantity or 0))
            available_qty = sold_qty - prev_returned

            if ret_qty > available_qty:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"Cannot return {ret_qty} units of '{sale_item.product_name}'. "
                        f"Only {available_qty} units remaining eligible for return."
                    )
                )
            returned_totals[sale_item.id] = prev_returned + ret_qty

            # Pro-rate refund strictly from actual net-of-discount paid line total (FIN-01)
            gst_rate = Decimal(str(sale_item.gst_rate or 0))
            nominal_unit_price = Decimal(str(sale_item.price or 0))
            paid_line_total = (
                Decimal(str(sale_item.total)).quantize(Decimal("0.01"))
                if sale_item.total is not None
                else (sold_qty * nominal_unit_price).quantize(Decimal("0.01"))
            )
            prev_refunded_amt = refunded_totals.get(sale_item.id, Decimal("0.00"))
            max_remaining_refund = max(Decimal("0.00"), paid_line_total - prev_refunded_amt)
            if (prev_returned + ret_qty) >= sold_qty:
                item_total = max_remaining_refund
            else:
                pro_rated = (
                    (paid_line_total * ret_qty / sold_qty).quantize(Decimal("0.01"))
                    if sold_qty > Decimal("0")
                    else Decimal("0.00")
                )
                item_total = min(pro_rated, max_remaining_refund)
            refunded_totals[sale_item.id] = prev_refunded_amt + item_total
            unit_price = (
                (item_total / ret_qty).quantize(Decimal("0.01"))
                if ret_qty > Decimal("0")
                else nominal_unit_price
            )

            if gst_rate > Decimal("0"):
                divisor = Decimal("1") + (gst_rate / Decimal("100"))
                item_taxable = (item_total / divisor).quantize(Decimal("0.01"))
                item_gst = item_total - item_taxable
            else:
                item_taxable = item_total
                item_gst = Decimal("0.00")

            refund_subtotal += item_taxable
            refund_gst_amount += item_gst
            refund_grand_total += item_total
            if gst_rate not in gst_reversal_buckets:
                gst_reversal_buckets[gst_rate] = {"taxable": Decimal("0"), "gst": Decimal("0")}
            gst_reversal_buckets[gst_rate]["taxable"] += item_taxable
            gst_reversal_buckets[gst_rate]["gst"] += item_gst

            # Snapshot item cost_price for accurate COGS reversal in P&L/Analytics (SD2)
            matched_product = products_by_id.get(sale_item.product_id) if sale_item.product_id else None
            effective_cost_price = (
                Decimal(str(sale_item.cost_price))
                if sale_item.cost_price is not None
                else (Decimal(str(matched_product.purchase_price or 0)) if matched_product else Decimal("0"))
            )

            # Restock Product using pre-locked map and keep variant stock synchronized (SD3)
            if matched_product:
                prev_stock = matched_product.current_stock or Decimal("0")
                matched_product.current_stock = prev_stock + ret_qty
                sync_variant_stock(db, matched_product, ret_qty, matched_price=nominal_unit_price)

                inv_tx = InventoryTransaction(
                    shop_id=shop_id,
                    product_id=matched_product.id,
                    transaction_type=InventoryTxType.RETURN,
                    quantity=ret_qty,
                    previous_stock=prev_stock,
                    new_stock=matched_product.current_stock,
                    reference_type="RETURN",
                    reference_id=sale.id,
                    notes=f"Sales Return #{return_number} from Invoice #{sale.invoice_number}"
                )
                db.add(inv_tx)

            # Restock Batch if applicable; never store unverified foreign batch_id (TEN-01, SD3)
            resolved_return_batch_id: Optional[int] = None
            if sale_item.batch_id and sale_item.batch_id in batches_by_id:
                batch = batches_by_id[sale_item.batch_id]
                batch.current_stock = (batch.current_stock or Decimal("0")) + ret_qty
                resolved_return_batch_id = batch.id
            elif matched_product:
                named_batch = None
                if sale_item.batch_number:
                    named_batch = (
                        db.query(ProductBatch)
                        .filter(
                            ProductBatch.product_id == matched_product.id,
                            ProductBatch.batch_number == sale_item.batch_number,
                        )
                        .with_for_update()
                        .first()
                    )
                if named_batch:
                    named_batch.current_stock = (named_batch.current_stock or Decimal("0")) + ret_qty
                    resolved_return_batch_id = named_batch.id
                else:
                    sync_batch_stock_delta(db, matched_product, ret_qty)

            if matched_product:
                db.flush()
                sync_product_priority_batch(db, matched_product)

            return_item = SalesReturnItem(
                sale_item_id=sale_item.id,
                product_id=sale_item.product_id if matched_product else None,
                batch_id=resolved_return_batch_id,
                batch_number=sale_item.batch_number,
                product_name=sale_item.product_name,
                company_name=sale_item.company_name,
                net_content=sale_item.net_content,
                returned_quantity=ret_qty,
                unit_price=unit_price,
                cost_price=effective_cost_price,
                gst_rate=gst_rate,
                refund_taxable=item_taxable,
                refund_gst=item_gst,
                refund_total=item_total,
            )
            created_return_items.append(return_item)

        if not created_return_items:
            raise HTTPException(status_code=400, detail="No valid return quantities entered")

        sales_return = None
        for attempt in range(5):
            candidate_ret_num = return_number if attempt == 0 else _generate_return_number(db, return_date, shop_id, offset=attempt)
            sales_return = SalesReturn(
                shop_id=shop_id,
                return_number=candidate_ret_num,
                sale_id=sale.id,
                invoice_number=sale.invoice_number,
                customer_name=sale.customer_name,
                customer_phone=sale.customer_phone,
                refund_subtotal=refund_subtotal,
                refund_gst_amount=refund_gst_amount,
                refund_grand_total=refund_grand_total,
                refund_payment_method=payload.refund_payment_method or PaymentMethod.CASH,
                reason=payload.reason or "Customer unused stock return",
                notes=payload.notes,
                return_date=return_date,
                created_by=current_user.id,
            )
            try:
                with db.begin_nested():
                    db.add(sales_return)
                    db.flush()
                return_number = candidate_ret_num
                break
            except IntegrityError:
                if attempt == 4:
                    raise

        for item in created_return_items:
            item.sales_return_id = sales_return.id
            db.add(item)

        # Record offsetting credit-note GstTransaction rows so GST filings deduct returns (SD2)
        for rate, bucket in gst_reversal_buckets.items():
            db.add(GstTransaction(
                shop_id=shop_id,
                sale_id=sale.id,
                invoice_number=return_number,
                taxable_amount=-bucket["taxable"].quantize(Decimal("0.01")),
                gst_rate=rate,
                gst_amount=-bucket["gst"].quantize(Decimal("0.01")),
                transaction_date=return_date,
            ))

        audit = AuditLog(
            shop_id=shop_id,
            user_id=current_user.id,
            action=AuditAction.SALE_RETURN,
            reference_id=sales_return.id,
            reference_type="sales_returns",
            description=f"Sales Return #{return_number} for Invoice #{sale.invoice_number} (Refund ₹{refund_grand_total})",
        )
        db.add(audit)

        db.flush()
        validated_resp = SalesReturnResponse.model_validate(sales_return)
        concurrent_replay = save_idempotent_response(
            db, shop_id, "returns.create", idem_key, validated_resp, status_code=201
        )
        if concurrent_replay is not None:
            return concurrent_replay
        db.commit()
        db.refresh(sales_return)
        return sales_return

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise internal_server_error(logger, "Failed to process sales return")


@router.get("", response_model=List[SalesReturnResponse])
def get_all_returns(
    search: Optional[str] = Query(None, description="Search by invoice number or return number"),
    limit: int = Query(50, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List recent sales returns."""
    shop_id = get_user_shop_id(current_user)
    query = db.query(SalesReturn).options(selectinload(SalesReturn.items)).filter(
        SalesReturn.shop_id == shop_id
    ).order_by(desc(SalesReturn.return_date))
    if search:
        s = f"%{search.strip()}%"
        query = query.filter(
            (SalesReturn.return_number.ilike(s)) |
            (SalesReturn.invoice_number.ilike(s)) |
            (SalesReturn.customer_name.ilike(s))
        )
    return query.limit(limit).all()


@router.get("/{return_id}", response_model=SalesReturnResponse)
def get_sales_return_by_id(
    return_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get details of a specific sales return."""
    shop_id = get_user_shop_id(current_user)
    sales_return = db.query(SalesReturn).options(selectinload(SalesReturn.items)).filter(
        SalesReturn.id == return_id,
        SalesReturn.shop_id == shop_id
    ).first()
    if not sales_return:
        raise HTTPException(status_code=404, detail="Sales return record not found")
    return sales_return


@router.get("/{return_id}/pdf")
def download_sales_return_pdf(
    return_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Download Credit Note / Sales Return PDF."""
    shop_id = get_user_shop_id(current_user)
    sales_return = db.query(SalesReturn).options(selectinload(SalesReturn.items)).filter(
        SalesReturn.id == return_id,
        SalesReturn.shop_id == shop_id
    ).first()
    if not sales_return:
        raise HTTPException(status_code=404, detail="Sales return record not found")

    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
    if not shop:
        shop = ShopSettings(shop_name="NockBill Solutions")

    pdf_bytes = generate_sales_return_pdf(sales_return, shop)
    filename = build_pdf_filename(
        "Credit_Note",
        shop.shop_name,
        identifier=sales_return.return_number or str(sales_return.id),
        generated_on=sales_return.return_date,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"'}
    )
