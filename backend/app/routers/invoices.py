"""
Invoice & Report download routes with AWS S3 date-wise storage and presigned URLs.
"""
import io
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse, RedirectResponse
from sqlalchemy.orm import Session, selectinload

from app.config.settings import settings
from app.database.base import get_db
from app.models.models import Sale, Purchase, ShopSettings, User
from app.reports.invoice_pdf import generate_invoice_pdf, generate_purchase_pdf
from app.reports.ledger_pdfs import generate_thermal_invoice_pdf
from app.reports.excel_export import export_gst_report_excel, export_stock_report_excel
from app.services.s3_service import (
    upload_report_to_s3,
    generate_presigned_download_url,
    check_report_exists_in_s3,
    build_date_wise_key,
    ReportCategory,
)
from app.services.whatsapp_service import send_invoice_pdf_via_whatsapp
from app.utils.auth import get_current_user, get_user_shop_id
from app.utils.helpers import build_pdf_filename

router = APIRouter(prefix="/api/invoices", tags=["Invoices"])
_DEFAULT_SHOP_NAME = "NockBill Solutions"


@router.get("/{sale_id}/pdf")
def download_invoice_pdf(
    sale_id: int,
    redirect_s3: bool = Query(False, description="Redirect to S3 presigned URL if S3 is enabled"),
    inline: bool = Query(True, description="Display inline in browser if true, or download if false"),
    regenerate: bool = Query(False, description="Force regenerate PDF to apply updated tax-inclusive calculations"),
    format: Optional[str] = Query(default=None, description="Optional layout format: 'a4' or 'thermal'"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    shop_id = get_user_shop_id(current_user)
    sale = (
        db.query(Sale)
        .options(selectinload(Sale.items), selectinload(Sale.creator))
        .filter(Sale.id == sale_id, Sale.shop_id == shop_id)
        .first()
    )
    if not sale:
        raise HTTPException(404, "Sale not found")
    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
    if not shop:
        shop = ShopSettings(shop_name=_DEFAULT_SHOP_NAME)

    req_fmt = (format or "").strip().lower()
    use_thermal = req_fmt == "thermal" or (
        req_fmt != "a4"
        and (
            (getattr(shop, "invoice_template", None) or "").strip().upper() == "THERMAL_80MM"
            or bool(getattr(shop, "thermal_print", False))
        )
    )
    if use_thermal:
        filename = build_pdf_filename(
            "Thermal_Slip_80mm",
            shop.shop_name,
            identifier=sale.invoice_number or str(sale.id),
            generated_on=sale.sale_date,
        )
        disposition = "inline" if inline else "attachment"
        pdf_bytes = generate_thermal_invoice_pdf(sale, shop)
        return StreamingResponse(
            io.BytesIO(pdf_bytes),
            media_type="application/pdf",
            headers={
                "Content-Disposition": f'{disposition}; filename="{filename}"',
                "Cache-Control": "private, max-age=300",
            },
        )

    filename = build_pdf_filename(
        "Tax_Invoice",
        shop.shop_name,
        identifier=sale.invoice_number or str(sale.id),
        generated_on=sale.sale_date,
    )
    file_date = sale.sale_date or datetime.now(timezone.utc)
    disposition = "inline" if inline else "attachment"

    # If S3 is enabled, upload to scoped customer folder and optionally redirect to presigned URL
    pdf_bytes: Optional[bytes] = None
    if settings.s3_enabled:
        key = build_date_wise_key(filename, file_date, shop_id=current_user.shop_id, record_id=sale.id)
        if regenerate or not check_report_exists_in_s3(key, ReportCategory.SALES_INVOICE):
            pdf_bytes = generate_invoice_pdf(sale, shop)
            upload_report_to_s3(
                file_bytes=pdf_bytes,
                filename=filename,
                category=ReportCategory.SALES_INVOICE,
                content_type="application/pdf",
                file_date=file_date,
                metadata={"sale_id": str(sale.id), "invoice_number": sale.invoice_number, "shop_id": str(current_user.shop_id)},
                shop_id=current_user.shop_id,
                record_id=sale.id,
                key_override=key,
            )

        if redirect_s3:
            presigned_url = generate_presigned_download_url(
                key=key,
                category=ReportCategory.SALES_INVOICE,
                filename_override=filename,
            )
            if presigned_url:
                return RedirectResponse(url=presigned_url, status_code=307)

    # Reuse already-rendered PDF bytes when S3 upload ran on this request (B7)
    if pdf_bytes is None:
        pdf_bytes = generate_invoice_pdf(sale, shop)
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'{disposition}; filename="{filename}"',
            "Cache-Control": "private, max-age=3600",
        },
    )


@router.get("/{sale_id}/s3-url")
def get_invoice_s3_url(
    sale_id: int,
    regenerate: bool = Query(False, description="Force regenerate PDF in S3"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Generate on-demand S3 presigned URL for an invoice."""
    shop_id = get_user_shop_id(current_user)
    sale = (
        db.query(Sale)
        .options(selectinload(Sale.items), selectinload(Sale.creator))
        .filter(Sale.id == sale_id, Sale.shop_id == shop_id)
        .first()
    )
    if not sale:
        raise HTTPException(404, "Sale not found")
    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
    if not shop:
        shop = ShopSettings(shop_name=_DEFAULT_SHOP_NAME)

    filename = build_pdf_filename(
        "Tax_Invoice",
        shop.shop_name,
        identifier=sale.invoice_number or str(sale.id),
        generated_on=sale.sale_date,
    )
    file_date = sale.sale_date or datetime.now(timezone.utc)
    key = build_date_wise_key(filename, file_date, shop_id=current_user.shop_id, record_id=sale.id)

    if regenerate or not check_report_exists_in_s3(key, ReportCategory.SALES_INVOICE):
        pdf_bytes = generate_invoice_pdf(sale, shop)
        upload_report_to_s3(
            file_bytes=pdf_bytes,
            filename=filename,
            category=ReportCategory.SALES_INVOICE,
            content_type="application/pdf",
            file_date=file_date,
            metadata={"sale_id": str(sale.id), "invoice_number": sale.invoice_number, "shop_id": str(current_user.shop_id)},
            shop_id=current_user.shop_id,
            record_id=sale.id,
            key_override=key,
        )

    presigned_url = generate_presigned_download_url(
        key=key,
        category=ReportCategory.SALES_INVOICE,
        filename_override=filename,
    )
    if not presigned_url:
        raise HTTPException(500, "S3 storage is not enabled or credentials unavailable.")

    return {
        "invoice_number": sale.invoice_number,
        "bucket": settings.s3_invoices_bucket,
        "key": key,
        "download_url": presigned_url,
        "expires_in_seconds": settings.s3_presigned_url_expire_seconds,
    }


@router.get("/purchase/{purchase_id}/pdf")
def download_purchase_pdf(
    purchase_id: int,
    redirect_s3: bool = Query(False, description="Redirect to S3 presigned URL if S3 is enabled"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    shop_id = get_user_shop_id(current_user)
    purchase = db.query(Purchase).options(selectinload(Purchase.items)).filter(Purchase.id == purchase_id, Purchase.shop_id == shop_id).first()
    if not purchase:
        raise HTTPException(404, "Purchase not found")
    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
    if not shop:
        shop = ShopSettings(shop_name=_DEFAULT_SHOP_NAME)

    inv_name = purchase.invoice_number or f"PO-{purchase.id}"
    filename = build_pdf_filename(
        "Purchase_Bill",
        shop.shop_name,
        identifier=inv_name,
        generated_on=purchase.purchase_date,
    )
    file_date = purchase.purchase_date or datetime.now(timezone.utc)

    pdf_bytes: Optional[bytes] = None
    if settings.s3_enabled:
        key = build_date_wise_key(filename, file_date, shop_id=current_user.shop_id, record_id=purchase.id)
        if not check_report_exists_in_s3(key, ReportCategory.PURCHASE_BILL):
            pdf_bytes = generate_purchase_pdf(purchase, shop)
            upload_report_to_s3(
                file_bytes=pdf_bytes,
                filename=filename,
                category=ReportCategory.PURCHASE_BILL,
                content_type="application/pdf",
                file_date=file_date,
                metadata={"purchase_id": str(purchase.id), "shop_id": str(current_user.shop_id)},
                shop_id=current_user.shop_id,
                record_id=purchase.id,
                key_override=key,
            )

        if redirect_s3:
            presigned_url = generate_presigned_download_url(
                key=key,
                category=ReportCategory.PURCHASE_BILL,
                filename_override=filename,
            )
            if presigned_url:
                return RedirectResponse(url=presigned_url, status_code=307)

    if pdf_bytes is None:
        pdf_bytes = generate_purchase_pdf(purchase, shop)
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "private, max-age=3600",
        },
    )


@router.get("/purchase/{purchase_id}/s3-url")
def get_purchase_s3_url(
    purchase_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Generate on-demand S3 presigned URL for a purchase bill."""
    shop_id = get_user_shop_id(current_user)
    purchase = db.query(Purchase).options(selectinload(Purchase.items)).filter(Purchase.id == purchase_id, Purchase.shop_id == shop_id).first()
    if not purchase:
        raise HTTPException(404, "Purchase not found")
    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
    if not shop:
        shop = ShopSettings(shop_name=_DEFAULT_SHOP_NAME)

    inv_name = purchase.invoice_number or f"PO-{purchase.id}"
    filename = build_pdf_filename(
        "Purchase_Bill",
        shop.shop_name,
        identifier=inv_name,
        generated_on=purchase.purchase_date,
    )
    file_date = purchase.purchase_date or datetime.now(timezone.utc)
    key = build_date_wise_key(filename, file_date, shop_id=current_user.shop_id, record_id=purchase.id)

    if not check_report_exists_in_s3(key, ReportCategory.PURCHASE_BILL):
        pdf_bytes = generate_purchase_pdf(purchase, shop)
        upload_report_to_s3(
            file_bytes=pdf_bytes,
            filename=filename,
            category=ReportCategory.PURCHASE_BILL,
            content_type="application/pdf",
            file_date=file_date,
            metadata={"purchase_id": str(purchase.id), "shop_id": str(current_user.shop_id)},
            shop_id=current_user.shop_id,
            record_id=purchase.id,
            key_override=key,
        )

    presigned_url = generate_presigned_download_url(
        key=key,
        category=ReportCategory.PURCHASE_BILL,
        filename_override=filename,
    )
    if not presigned_url:
        raise HTTPException(500, "S3 storage is not enabled or credentials unavailable.")

    return {
        "bill_number": inv_name,
        "bucket": settings.s3_purchases_bucket,
        "key": key,
        "download_url": presigned_url,
        "expires_in_seconds": settings.s3_presigned_url_expire_seconds,
    }


@router.post("/{sale_id}/send-whatsapp")
def dispatch_invoice_pdf_whatsapp(
    sale_id: int,
    force: bool = Query(True, description="Force retry even if previously flagged or auto-send disabled"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Send or retry sending an invoice PDF to the customer's mobile number via WhatsApp."""
    shop_id = get_user_shop_id(current_user)
    sale = (
        db.query(Sale)
        .options(selectinload(Sale.items), selectinload(Sale.creator))
        .filter(Sale.id == sale_id, Sale.shop_id == shop_id)
        .first()
    )
    if not sale:
        raise HTTPException(404, "Sale not found")
    shop = db.query(ShopSettings).filter(ShopSettings.id == shop_id).first()
    if not shop:
        shop = ShopSettings(id=shop_id, shop_name=_DEFAULT_SHOP_NAME)
    return send_invoice_pdf_via_whatsapp(db, sale, shop, force=force)
