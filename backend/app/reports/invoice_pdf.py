"""
Invoice PDF generation using ReportLab.
Supports both A4 and thermal (80mm wide) layouts.
"""
import base64
from io import BytesIO
from decimal import Decimal
import re
from typing import List
from urllib.parse import quote
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.platypus import (
    SimpleDocTemplate, Table, TableStyle, Paragraph,
    Spacer, HRFlowable, Image as RLImage
)
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_RIGHT, TA_LEFT
from reportlab.lib.colors import HexColor
from app.utils.helpers import escape_pdf_text as _esc, format_bill_issuer


GREEN = HexColor("#1B5E20")
LIGHT_GREEN = HexColor("#E8F5E9")
DARK_TEXT = HexColor("#212121")

styles = getSampleStyleSheet()


def _resolve_accent_color(shop) -> HexColor:
    raw = (getattr(shop, "invoice_accent_color", None) or "").strip()
    if re.fullmatch(r"#[0-9a-fA-F]{6}", raw):
        return HexColor(raw)
    return GREEN


def _build_logo_flowable(shop):
    show_logo = getattr(shop, "invoice_show_logo", True)
    logo_val = getattr(shop, "logo_path", None)
    if show_logo is False or not logo_val:
        return None
    try:
        raw_str = str(logo_val).strip()
        if raw_str.startswith("data:image/") and ";base64," in raw_str:
            b64_part = raw_str.split(";base64,", 1)[1]
            img_bytes = base64.b64decode(b64_part)
            return RLImage(BytesIO(img_bytes), width=28 * mm, height=14 * mm, kind="proportional")
    except Exception:
        return None
    return None


def _build_upi_qr_flowable(shop, grand_total: Decimal, inv_num: str):
    if getattr(shop, "invoice_show_bank_details", True) is False:
        return None
    vpa = (getattr(shop, "upi_id", None) or "").strip()
    if not vpa:
        return None
    try:
        sname = (getattr(shop, "shop_name", None) or "NockBill Shop").strip()[:80]
        upi_uri = (
            f"upi://pay?pa={quote(vpa, safe='@._-')}&pn={quote(sname)}"
            f"&am={grand_total:.2f}&tn={quote(inv_num[:40])}&cu=INR"
        )
        qr_widget = QrCodeWidget(upi_uri)
        b = qr_widget.getBounds()
        w = max(b[2] - b[0], 1.0)
        h = max(b[3] - b[1], 1.0)
        size = 24 * mm
        d = Drawing(size, size, transform=[size / w, 0, 0, size / h, 0, 0])
        d.add(qr_widget)
        return d
    except Exception:
        return None


_DEFAULT_SHOP_NAME = "NockBill Solutions"
_POWERED_BY_NOCKBILL = "Powered by NockBill"
_TAX_INVOICE_HTML = "<b>TAX INVOICE</b>"
_GRAND_TOTAL_LABEL = "GRAND TOTAL:"
_DEFAULT_FOOTER_NOTE = "Thank you for shopping with us! Wishing you a prosperous harvest."
_DEFAULT_TERMS = (
    "1. Certified quality products.<br/>"
    "2. Goods once sold will not be returned without bill.<br/>"
    "3. Subject to local jurisdiction."
)


def _header_style(size=14, bold=True, color=GREEN, align=TA_CENTER):
    return ParagraphStyle(
        "custom",
        parent=styles["Normal"],
        fontSize=size,
        textColor=color,
        fontName="Helvetica-Bold" if bold else "Helvetica",
        alignment=align,
        spaceAfter=2,
    )


def _build_invoice_header_elements(shop, template_id: str, accent_color: HexColor, inv_num: str, s_date_str: str) -> List:
    """Build shop-first header elements styled according to the selected invoice template."""
    header_els: List = []
    shop_name = _esc(getattr(shop, "shop_name", None) or _DEFAULT_SHOP_NAME)
    tagline = (getattr(shop, "invoice_header_tagline", None) or "").strip()
    addr_line = getattr(shop, "address", None) or ", ".join(
        p for p in [getattr(shop, "address_line1", None), getattr(shop, "city", None), getattr(shop, "state", None)] if p
    )
    contact_parts = []
    if getattr(shop, "phone", None):
        contact_parts.append(f"Phone: {_esc(shop.phone)}")
    if getattr(shop, "gstin", None):
        contact_parts.append(f"GSTIN: {_esc(shop.gstin)}")
    if getattr(shop, "invoice_show_licenses", True) is not False:
        if getattr(shop, "fertilizer_license_no", None):
            contact_parts.append(f"Fert Lic: {_esc(shop.fertilizer_license_no)}")
        if getattr(shop, "pesticide_license_no", None):
            contact_parts.append(f"Pest Lic: {_esc(shop.pesticide_license_no)}")
        if getattr(shop, "seed_license_no", None):
            contact_parts.append(f"Seed Lic: {_esc(shop.seed_license_no)}")
    contact_line = " | ".join(contact_parts)

    logo_flowable = _build_logo_flowable(shop)

    if template_id == "MODERN_CORPORATE":
        banner_lines = [Paragraph(shop_name, _header_style(17, color=colors.white, align=TA_LEFT))]
        if tagline:
            banner_lines.append(Paragraph(_esc(tagline), _header_style(8.5, bold=False, color=colors.whitesmoke, align=TA_LEFT)))
        if addr_line:
            banner_lines.append(Paragraph(_esc(addr_line), _header_style(8.5, bold=False, color=colors.whitesmoke, align=TA_LEFT)))
        if contact_line:
            banner_lines.append(Paragraph(contact_line, _header_style(8, bold=False, color=colors.whitesmoke, align=TA_LEFT)))

        if logo_flowable is not None:
            logo_flowable.hAlign = "CENTER"
            banner_row = [[logo_flowable, banner_lines, Paragraph(_TAX_INVOICE_HTML, _header_style(11, color=colors.white, align=TA_RIGHT))]]
            col_w = [30 * mm, 120 * mm, 35 * mm]
        else:
            banner_row = [[banner_lines, Paragraph(_TAX_INVOICE_HTML, _header_style(11, color=colors.white, align=TA_RIGHT))]]
            col_w = [145 * mm, 40 * mm]
        banner_tbl = Table(banner_row, colWidths=col_w)
        banner_tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), accent_color),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ("TOPPADDING", (0, 0), (-1, -1), 7),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ]))
        header_els.append(banner_tbl)
        header_els.append(Spacer(1, 5))
        return header_els

    if template_id == "COMPACT_RETAIL":
        left_stack = [Paragraph(shop_name, _header_style(15, color=accent_color, align=TA_LEFT))]
        if tagline:
            left_stack.append(Paragraph(_esc(tagline), _header_style(8, bold=False, color=colors.dimgrey, align=TA_LEFT)))
        if addr_line:
            left_stack.append(Paragraph(_esc(addr_line), _header_style(8, bold=False, color=DARK_TEXT, align=TA_LEFT)))
        if contact_line:
            left_stack.append(Paragraph(contact_line, _header_style(7.5, bold=False, color=DARK_TEXT, align=TA_LEFT)))
        right_stack = [
            Paragraph(_TAX_INVOICE_HTML, _header_style(11, color=accent_color, align=TA_RIGHT)),
            Paragraph(f"No: {_esc(inv_num)}", _header_style(8.5, bold=True, color=DARK_TEXT, align=TA_RIGHT)),
            Paragraph(_esc(s_date_str), _header_style(8, bold=False, color=colors.dimgrey, align=TA_RIGHT)),
        ]
        split_tbl = Table([[left_stack, right_stack]], colWidths=["68%", "32%"])
        split_tbl.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP")]))
        header_els.append(split_tbl)
        header_els.append(HRFlowable(width="100%", thickness=1, color=accent_color, spaceAfter=4))
        return header_els

    # CLASSIC_GST (default): Shop name strictly first, then tagline/address/GSTIN/licenses, then TAX INVOICE
    if logo_flowable is not None:
        logo_flowable.hAlign = "CENTER"
        header_els.append(logo_flowable)
        header_els.append(Spacer(1, 2))
    header_els.append(Paragraph(shop_name, _header_style(18, color=accent_color)))
    if tagline:
        header_els.append(Paragraph(_esc(tagline), _header_style(8.5, bold=False, color=colors.dimgrey)))
    if addr_line:
        header_els.append(Paragraph(_esc(addr_line), _header_style(9, bold=False, color=DARK_TEXT)))
    if contact_line:
        header_els.append(Paragraph(contact_line, _header_style(8.5, bold=False, color=DARK_TEXT)))
    header_els.append(HRFlowable(width="100%", thickness=1.5, color=accent_color, spaceAfter=4))
    header_els.append(Paragraph("<b>TAX INVOICE / RETAIL BILL</b>", _header_style(11.5, bold=True, color=accent_color)))
    header_els.append(Spacer(1, 4))
    return header_els


def _format_item_description(item, show_batch: bool, show_hsn: bool) -> str:
    parts = [str(item.product_name or "")]
    if getattr(item, "company_name", None):
        parts.append(str(item.company_name))
    meta = []
    if show_batch and getattr(item, "batch_number", None):
        meta.append(f"Batch: {item.batch_number}")
    if show_batch and getattr(item, "expiry_date", None):
        meta.append(f"Exp: {item.expiry_date}")
    if show_hsn and getattr(item, "hsn_code", None):
        meta.append(f"HSN: {item.hsn_code}")
    if meta:
        parts.append(" | ".join(meta))
    return "\n".join(parts)


def generate_invoice_pdf(sale, shop) -> bytes:
    """
    Generate a PDF invoice for the given sale.
    Supports CLASSIC_GST, MODERN_CORPORATE, COMPACT_RETAIL, and THERMAL_80MM templates.
    Returns raw PDF bytes.
    """
    template_id = (getattr(shop, "invoice_template", None) or "CLASSIC_GST").strip().upper()
    if template_id == "THERMAL_80MM":
        from app.reports.ledger_pdfs import generate_thermal_invoice_pdf
        return generate_thermal_invoice_pdf(sale, shop)

    margin = (7 * mm) if template_id == "COMPACT_RETAIL" else (10 * mm)
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=margin,
        rightMargin=margin,
        topMargin=margin,
        bottomMargin=margin,
    )

    accent_color = _resolve_accent_color(shop)
    inv_num = sale.invoice_number or f"KSK-{sale.sale_date.strftime('%Y%m') if sale.sale_date else '202609'}-{sale.id:05d}"
    s_date_str = sale.sale_date.strftime('%d/%m/%Y %I:%M %p') if sale.sale_date else "-"
    elements = _build_invoice_header_elements(shop, template_id, accent_color, inv_num, s_date_str)

    # ── Unique Billing Details ────────────────────────────────
    pm_str = sale.payment_method.value if hasattr(sale.payment_method, "value") else str(sale.payment_method)
    cash_p = Decimal(str(getattr(sale, "cash_paid", 0) or 0)).quantize(Decimal("0.01"))
    upi_p = Decimal(str(getattr(sale, "upi_paid", 0) or 0)).quantize(Decimal("0.01"))
    credit_p = Decimal(str(getattr(sale, "credit_amount", 0) or 0)).quantize(Decimal("0.01"))
    if pm_str.upper() == "SPLIT":
        split_parts = []
        if cash_p > Decimal("0"):
            split_parts.append(f"Cash Rs. {cash_p:,.2f}")
        if upi_p > Decimal("0"):
            split_parts.append(f"UPI Rs. {upi_p:,.2f}")
        if credit_p > Decimal("0"):
            split_parts.append(f"Khata Rs. {credit_p:,.2f}")
        pm_display = " + ".join(split_parts) if split_parts else "SPLIT"
        status_tag = "(PARTIAL KHATA)" if credit_p > Decimal("0") else "(PAID)"
        status_color = "#B45309" if credit_p > Decimal("0") else "#2E7D32"
    elif sale.notes and ("Split Payment:" in sale.notes or "Payment Split:" in sale.notes):
        pm_display = sale.notes.replace("Payment Split:", "").replace("Split Payment:", "").strip()
        status_tag = "(KHATA DUE)" if pm_str.upper() == "CREDIT" else "(PAID)"
        status_color = "#B45309" if pm_str.upper() == "CREDIT" else "#2E7D32"
    else:
        pm_display = pm_str
        status_tag = "(KHATA DUE)" if pm_str.upper() == "CREDIT" else "(PAID)"
        status_color = "#B45309" if pm_str.upper() == "CREDIT" else "#2E7D32"

    issuer_label = format_bill_issuer(getattr(sale, "creator", None))["billed_by"] or "Shop Counter"
    invoice_data = [
        [
            Paragraph(f"<b>Bill / Invoice No:</b> <font color='#1B5E20'><b>{_esc(inv_num)}</b></font>", styles["Normal"]),
            Paragraph(f"<b>Date &amp; Time:</b> {_esc(s_date_str)}", _header_style(9, align=TA_RIGHT, bold=False, color=DARK_TEXT)),
        ],
        [
            Paragraph(f"<b>Customer Name:</b> {_esc(sale.customer_name or 'Walk-in Farmer')}", styles["Normal"]),
            Paragraph(f"<b>Phone:</b> {_esc(sale.customer_phone or '-')}", _header_style(9, align=TA_RIGHT, bold=False, color=DARK_TEXT)),
        ],
        [
            Paragraph(f"<b>Payment Mode:</b> {_esc(pm_display)} <font color='{status_color}'>{status_tag}</font>", styles["Normal"]),
            Paragraph(f"<b>Billed By:</b> {_esc(issuer_label)} | <b>Ref:</b> #{sale.id:05d}", _header_style(9, align=TA_RIGHT, bold=False, color=DARK_TEXT)),
        ],
    ]

    if getattr(sale, "eway_bill_no", None) or getattr(sale, "vehicle_no", None):
        ewb_part = f"<b>E-Way Bill:</b> <font color='#15803d'>{_esc(sale.eway_bill_no)}</font>" if getattr(sale, "eway_bill_no", None) else ""
        veh_part = f"<b>Vehicle No:</b> {_esc(sale.vehicle_no)}" if getattr(sale, "vehicle_no", None) else ""
        invoice_data.append([
            Paragraph(ewb_part or veh_part, styles["Normal"]),
            Paragraph(veh_part if (ewb_part and veh_part) else "", _header_style(9, align=TA_RIGHT, bold=False, color=DARK_TEXT)),
        ])

    elements.append(Table(invoice_data, colWidths=["55%", "45%"]))
    elements.append(Spacer(1, 6))
    elements.append(HRFlowable(width="100%", thickness=0.5, color=colors.grey, spaceAfter=4))

    # ── Line Items ───────────────────────────────────────────
    show_batch = getattr(shop, "invoice_show_batch_expiry", True) is not False
    show_hsn = getattr(shop, "invoice_show_hsn", False) is True
    headers = ["#", "Product Description", "Net Content", "Qty", "Price (Rs.)", "GST%", "GST (Rs.)", "Total (Rs.)"]
    rows = [headers]
    computed_subtotal = Decimal("0")
    computed_gst = Decimal("0")
    computed_grand_total = Decimal("0")

    for i, item in enumerate(sale.items, 1):
        desc_text = _format_item_description(item, show_batch, show_hsn)
        qty = Decimal(str(item.quantity or 0))
        unit_p = Decimal(str(item.price or 0))
        gst_r = Decimal(str(item.gst_rate or 0))

        # Selling price is tax-inclusive. Ensure line total does not add GST on top.
        nominal_gross = (qty * unit_p).quantize(Decimal("0.01"))
        raw_total = Decimal(str(item.total or 0)).quantize(Decimal("0.01")) if item.total else nominal_gross
        line_total = min(raw_total, nominal_gross) if raw_total > nominal_gross else raw_total

        if gst_r > Decimal("0"):
            divisor = Decimal("1") + (gst_r / Decimal("100"))
            line_taxable = (line_total / divisor).quantize(Decimal("0.01"))
            line_gst = line_total - line_taxable
        else:
            line_taxable = line_total
            line_gst = Decimal("0.00")

        computed_subtotal += line_taxable
        computed_gst += line_gst
        computed_grand_total += line_total

        item_disc = Decimal(str(getattr(item, "discount_amount", 0) or 0)).quantize(Decimal("0.01"))
        total_cell = f"Rs. {line_total:,.2f}" if item_disc <= Decimal("0") else f"Rs. {line_total:,.2f}\n(-Rs. {item_disc:,.2f})"

        rows.append([
            str(i),
            desc_text,
            item.net_content or "-",
            str(item.quantity),
            f"Rs. {unit_p:,.2f}",
            f"{gst_r}%",
            f"Rs. {line_gst:,.2f}",
            total_cell,
        ])

    item_table = Table(
        rows,
        colWidths=[8 * mm, 55 * mm, 25 * mm, 12 * mm, 22 * mm, 15 * mm, 22 * mm, 22 * mm],
        repeatRows=1,
    )
    zebra_bg = colors.HexColor("#F8FAFC") if template_id == "MODERN_CORPORATE" else LIGHT_GREEN
    item_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), accent_color),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("ALIGN", (3, 0), (-1, -1), "RIGHT"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, zebra_bg]),
        ("GRID", (0, 0), (-1, -1), 0.3, colors.lightgrey),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    elements.append(item_table)
    elements.append(Spacer(1, 3))
    elements.append(Paragraph(
        "<font size='7' color='#555555'><i>* All product prices are inclusive of GST. GST amount indicates the statutory tax component included in the price.</i></font>",
        styles["Normal"]
    ))
    elements.append(Spacer(1, 4))

    # ── Totals & Tax Split ────────────────────────────────────
    effective_subtotal = computed_subtotal if computed_subtotal > Decimal("0") else (sale.subtotal or Decimal("0"))
    effective_gst = computed_gst if computed_gst > Decimal("0") else (sale.gst_amount or Decimal("0"))
    effective_grand_total = computed_grand_total if computed_grand_total > Decimal("0") else (sale.grand_total or Decimal("0"))
    total_discount = Decimal(str(getattr(sale, "total_discount", 0) or 0)).quantize(Decimal("0.01"))

    totals = []
    if total_discount > Decimal("0"):
        totals.append(["", "", "", "", "", "", "Total Discount (-):", f"-Rs. {total_discount:,.2f}"])

    is_interstate = bool(getattr(sale, "is_interstate", False))
    if is_interstate:
        totals.extend([
            ["", "", "", "", "", "", "Taxable Amount:", f"Rs. {effective_subtotal:,.2f}"],
            ["", "", "", "", "", "", "IGST (100%):", f"Rs. {effective_gst:,.2f}"],
            ["", "", "", "", "", "", "CGST / SGST:", "Rs. 0.00"],
            ["", "", "", "", "", "", "Total GST:", f"Rs. {effective_gst:,.2f}"],
            ["", "", "", "", "", "", _GRAND_TOTAL_LABEL, f"Rs. {effective_grand_total:,.2f}"],
        ])
    else:
        cgst = (effective_gst / Decimal("2")).quantize(Decimal("0.01"))
        sgst = effective_gst - cgst
        totals.extend([
            ["", "", "", "", "", "", "Taxable Amount:", f"Rs. {effective_subtotal:,.2f}"],
            ["", "", "", "", "", "", "CGST (50%):", f"Rs. {cgst:,.2f}"],
            ["", "", "", "", "", "", "SGST (50%):", f"Rs. {sgst:,.2f}"],
            ["", "", "", "", "", "", "Total GST:", f"Rs. {effective_gst:,.2f}"],
            ["", "", "", "", "", "", _GRAND_TOTAL_LABEL, f"Rs. {effective_grand_total:,.2f}"],
        ])

    grand_idx = len(totals) - 1
    totals_table = Table(
        totals,
        colWidths=[8 * mm, 55 * mm, 25 * mm, 12 * mm, 22 * mm, 15 * mm, 35 * mm, 22 * mm],
    )
    totals_table.setStyle(TableStyle([
        ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ("FONTNAME", (6, grand_idx), (7, grand_idx), "Helvetica-Bold"),
        ("FONTSIZE", (6, grand_idx), (7, grand_idx), 9.5),
        ("ALIGN", (6, 0), (7, -1), "RIGHT"),
        ("LINEABOVE", (6, grand_idx), (7, grand_idx), 1, accent_color),
        ("TEXTCOLOR", (6, grand_idx), (7, grand_idx), accent_color),
    ]))
    elements.append(totals_table)

    # ── Explicit Payment & Split Payment Breakdown ────────────
    pm_upper = pm_str.upper()
    eff_cash = cash_p
    eff_upi = upi_p
    eff_credit = credit_p
    if (eff_cash + eff_upi + eff_credit) <= Decimal("0.00"):
        if pm_upper == "CASH":
            eff_cash = effective_grand_total
        elif pm_upper == "UPI":
            eff_upi = effective_grand_total
        elif pm_upper == "CREDIT":
            eff_credit = effective_grand_total

    received_today = (eff_cash + eff_upi).quantize(Decimal("0.01"))
    payment_rows = [
        [
            Paragraph("<b>Payment &amp; Settlement Details</b>", _header_style(8, bold=True, color=colors.white, align=TA_LEFT)),
            Paragraph(f"<b>{_esc(pm_display)}</b>", _header_style(8, bold=True, color=colors.white, align=TA_RIGHT)),
        ],
    ]
    if eff_cash > Decimal("0.00"):
        payment_rows.append([Paragraph("Cash Paid", styles["Normal"]), Paragraph(f"Rs. {eff_cash:,.2f}", _header_style(8.5, bold=True, color=DARK_TEXT, align=TA_RIGHT))])
    if eff_upi > Decimal("0.00"):
        payment_rows.append([Paragraph("UPI Paid", styles["Normal"]), Paragraph(f"Rs. {eff_upi:,.2f}", _header_style(8.5, bold=True, color=DARK_TEXT, align=TA_RIGHT))])
    if eff_credit > Decimal("0.00"):
        payment_rows.append([Paragraph("Khata (Credit Due)", styles["Normal"]), Paragraph(f"Rs. {eff_credit:,.2f}", _header_style(8.5, bold=True, color=colors.HexColor("#B45309"), align=TA_RIGHT))])
    if eff_cash <= Decimal("0.00") and eff_upi <= Decimal("0.00") and eff_credit <= Decimal("0.00"):
        payment_rows.append([Paragraph(f"Paid via {_esc(pm_display)}", styles["Normal"]), Paragraph(f"Rs. {effective_grand_total:,.2f}", _header_style(8.5, bold=True, color=DARK_TEXT, align=TA_RIGHT))])
    else:
        payment_rows.append([
            Paragraph("<b>Total Received Today</b>", styles["Normal"]),
            Paragraph(f"<b>Rs. {received_today:,.2f}</b>", _header_style(8.5, bold=True, color=colors.HexColor("#166534"), align=TA_RIGHT)),
        ])
    if eff_credit > Decimal("0.00"):
        payment_rows.append([
            Paragraph("<b>Balance Added to Khata</b>", styles["Normal"]),
            Paragraph(f"<b>Rs. {eff_credit:,.2f}</b>", _header_style(8.5, bold=True, color=colors.HexColor("#B45309"), align=TA_RIGHT)),
        ])

    payment_table = Table(payment_rows, colWidths=["62%", "38%"])
    payment_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), accent_color),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("BACKGROUND", (0, 1), (-1, -1), colors.HexColor("#F8FAFC")),
        ("GRID", (0, 0), (-1, -1), 0.35, colors.lightgrey),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))
    elements.append(Spacer(1, 6))
    elements.append(payment_table)

    elements.append(Spacer(1, 12))

    # ── Terms, Bank Details & Authorized Signatory ────────────
    raw_terms = getattr(shop, "terms_conditions", None)
    if raw_terms:
        terms_html = "<br/>".join(_esc(line) for line in str(raw_terms).splitlines() if line.strip())
    else:
        terms_html = _DEFAULT_TERMS

    bank_html = ""
    if getattr(shop, "invoice_show_bank_details", True) is not False and getattr(shop, "bank_account_no", None):
        bank_parts = [
            f"Bank: {_esc(shop.bank_name or '-')}",
            f"A/C: {_esc(shop.bank_account_no)}",
        ]
        if getattr(shop, "bank_ifsc", None):
            bank_parts.append(f"IFSC: {_esc(shop.bank_ifsc)}")
        if getattr(shop, "upi_id", None):
            bank_parts.append(f"UPI: {_esc(shop.upi_id)}")
        bank_html = f"<br/><br/><b>Bank / UPI Details:</b><br/>{' | '.join(bank_parts)}"

    sig_label = _esc(getattr(shop, "invoice_signature_label", None) or "Authorized Signatory")
    footer_note = _esc(getattr(shop, "invoice_footer_note", None) or _DEFAULT_FOOTER_NOTE)
    signatory_html = (
        f"For <b>{_esc(shop.shop_name or _DEFAULT_SHOP_NAME)}</b><br/><br/><br/><b>{sig_label}</b>"
    )

    qr_amt = upi_p if (pm_str.upper() == "SPLIT" and upi_p > Decimal("0")) else effective_grand_total
    qr_flowable = _build_upi_qr_flowable(shop, qr_amt, inv_num)
    if qr_flowable is not None:
        footer_data = [[
            Paragraph(f"<b>Terms &amp; Conditions:</b><br/>{terms_html}{bank_html}", _header_style(7, bold=False, color=colors.dimgrey, align=TA_LEFT)),
            qr_flowable,
            Paragraph(signatory_html, _header_style(8, bold=False, color=DARK_TEXT, align=TA_RIGHT)),
        ]]
        footer_table = Table(footer_data, colWidths=["52%", "18%", "30%"])
    else:
        footer_data = [[
            Paragraph(f"<b>Terms &amp; Conditions:</b><br/>{terms_html}{bank_html}", _header_style(7, bold=False, color=colors.dimgrey, align=TA_LEFT)),
            Paragraph(signatory_html, _header_style(8, bold=False, color=DARK_TEXT, align=TA_RIGHT)),
        ]]
        footer_table = Table(footer_data, colWidths=["60%", "40%"])
    elements.append(footer_table)
    elements.append(Spacer(1, 8))
    elements.append(HRFlowable(width="100%", thickness=0.5, color=colors.grey))
    elements.append(Paragraph(footer_note, _header_style(8, bold=False, color=colors.grey)))
    elements.append(Paragraph(_POWERED_BY_NOCKBILL, _header_style(7.5, bold=True, color=colors.grey)))

    doc.build(elements)
    return buf.getvalue()


def generate_purchase_pdf(purchase, shop) -> bytes:
    """
    Generate a PDF for an inward purchase bill / goods receipt note.
    Returns raw PDF bytes.
    """
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=10 * mm,
        rightMargin=10 * mm,
        topMargin=10 * mm,
        bottomMargin=10 * mm,
    )

    elements = []

    # ── Shop Header ──────────────────────────────────────────
    elements.append(Paragraph(_esc(shop.shop_name or _DEFAULT_SHOP_NAME), _header_style(18)))
    if shop.address:
        elements.append(Paragraph(_esc(shop.address), _header_style(9, bold=False, color=DARK_TEXT)))
    if shop.phone:
        elements.append(Paragraph(f"Phone: {_esc(shop.phone)}", _header_style(9, bold=False, color=DARK_TEXT)))
    if shop.gstin:
        elements.append(Paragraph(f"GSTIN: {_esc(shop.gstin)}", _header_style(9, bold=False, color=DARK_TEXT)))

    elements.append(HRFlowable(width="100%", thickness=1, color=HexColor("#1565C0"), spaceAfter=4))
    elements.append(Paragraph("<b>GOODS INWARD &amp; PURCHASE RECEIPT</b>", _header_style(12, bold=True, color=HexColor("#1565C0"))))
    elements.append(Spacer(1, 4))

    # ── Bill Details ──────────────────────────────────────────
    p_date = purchase.purchase_date.strftime('%d/%m/%Y %I:%M %p') if purchase.purchase_date else "-"
    inv_num = purchase.invoice_number or f"PO-{purchase.id}"
    supp_name = purchase.supplier_name or "Direct Supplier / Depot"

    purchase_data = [
        [
            Paragraph(f"<b>Inward / Bill No:</b> {_esc(inv_num)}", styles["Normal"]),
            Paragraph(f"<b>Date:</b> {_esc(p_date)}", _header_style(9, align=TA_RIGHT)),
        ],
        [
            Paragraph(f"<b>Supplier:</b> {_esc(supp_name)}", styles["Normal"]),
            Paragraph("<b>Type:</b> Stock Refill / Inward Entry", _header_style(9, align=TA_RIGHT)),
        ]
    ]

    elements.append(Table(purchase_data, colWidths=["55%", "45%"]))
    elements.append(Spacer(1, 6))
    elements.append(HRFlowable(width="100%", thickness=0.5, color=colors.grey, spaceAfter=4))

    # ── Items Table ───────────────────────────────────────────
    headers = ["#", "Product Name", "Unit / Batch", "Qty", "Cost Price", "GST%", "Total (Rs.)"]
    rows = [headers]
    for i, item in enumerate(purchase.items, 1):
        p_name = item.product_name or (item.product.product_name if getattr(item, "product", None) else f"Product #{item.product_id}")
        u_info = f"{item.unit or ''}"
        if item.batch_number:
            u_info += f"\nB: {item.batch_number}"
        if item.expiry_date:
            u_info += f" Exp: {item.expiry_date}"

        rows.append([
            str(i),
            p_name,
            u_info.strip() or "-",
            str(item.quantity),
            f"Rs. {item.purchase_price:,.2f}",
            f"{item.gst_rate}%",
            f"Rs. {item.total:,.2f}",
        ])

    item_table = Table(
        rows,
        colWidths=[8 * mm, 60 * mm, 35 * mm, 16 * mm, 23 * mm, 16 * mm, 22 * mm],
        repeatRows=1,
    )
    item_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), HexColor("#1565C0")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("ALIGN", (3, 0), (-1, -1), "RIGHT"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, HexColor("#E3F2FD")]),
        ("GRID", (0, 0), (-1, -1), 0.3, colors.lightgrey),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    elements.append(item_table)
    elements.append(Spacer(1, 6))

    # ── Totals ───────────────────────────────────────────────
    totals = [
        ["", "", "", "", "", "Subtotal:", f"Rs. {purchase.subtotal:,.2f}"],
        ["", "", "", "", "", "GST Amount:", f"Rs. {purchase.gst_amount:,.2f}"],
        ["", "", "", "", "", "GRAND TOTAL:", f"Rs. {purchase.grand_total:,.2f}"],
    ]
    totals_table = Table(
        totals,
        colWidths=[8 * mm, 60 * mm, 35 * mm, 16 * mm, 18 * mm, 21 * mm, 22 * mm],
    )
    totals_table.setStyle(TableStyle([
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("FONTNAME", (4, 2), (6, 2), "Helvetica-Bold"),
        ("ALIGN", (4, 0), (6, -1), "RIGHT"),
        ("LINEABOVE", (4, 2), (6, 2), 1, HexColor("#1565C0")),
        ("TEXTCOLOR", (4, 2), (6, 2), HexColor("#1565C0")),
    ]))
    elements.append(totals_table)

    if purchase.notes:
        elements.append(Spacer(1, 6))
        elements.append(Paragraph(f"<b>Notes:</b> {_esc(purchase.notes)}", styles["Normal"]))

    elements.append(Spacer(1, 14))
    elements.append(HRFlowable(width="100%", thickness=0.5, color=colors.grey))
    elements.append(Paragraph(
        f"Stock verified and entered into {_esc(shop.shop_name or 'NockBill Solutions')} inventory.",
        _header_style(9, bold=False, color=colors.grey),
    ))

    doc.build(elements)
    return buf.getvalue()

