"""
Tally Prime (XML) & Busy Accounting (Excel .xlsx) Export Generators.

Generates double-entry balanced Tally Prime XML vouchers and CA-ready
multi-sheet Excel workbooks covering Sales, Purchases, Credit Notes
(Sales Returns), and Khata Receipts/Payouts.
"""
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
import io
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple
import xml.etree.ElementTree as ET

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from app.models.models import KhataPayment, Purchase, Sale, SalesReturn, ShopSettings
from app.utils.helpers import sanitize_excel_cell as _cell

_IST = timezone(timedelta(hours=5, minutes=30))
_TWO_PLACES = Decimal("0.01")
_ZERO = Decimal("0.00")

# Canonical Tally Ledger & Group Names
_LEDGER_SALES = "Sales Accounts"
_LEDGER_SALES_RETURN = "Sales Return Accounts"
_LEDGER_PURCHASE = "Purchase Accounts"
_LEDGER_CGST = "Output CGST"
_LEDGER_SGST = "Output SGST"
_LEDGER_IGST = "Output IGST"
_LEDGER_INPUT_GST = "Input GST"
_LEDGER_CASH = "Cash"
_LEDGER_UPI_BANK = "UPI / Bank"
_LEDGER_ROUND_OFF = "Round Off"

_GROUP_SALES = "Sales Accounts"
_GROUP_PURCHASE = "Purchase Accounts"
_GROUP_DUTIES = "Duties & Taxes"
_GROUP_CASH = "Cash-in-Hand"
_GROUP_BANK = "Bank Accounts"
_GROUP_INDIRECT_EXP = "Indirect Expenses"
_GROUP_DEBTORS = "Sundry Debtors"
_GROUP_CREDITORS = "Sundry Creditors"

_SYSTEM_LEDGER_NAMES = frozenset({
    _LEDGER_SALES,
    _LEDGER_SALES_RETURN,
    _LEDGER_PURCHASE,
    _LEDGER_CGST,
    _LEDGER_SGST,
    _LEDGER_IGST,
    _LEDGER_INPUT_GST,
    _LEDGER_CASH,
    _LEDGER_UPI_BANK,
    _LEDGER_ROUND_OFF,
})

# Tally XML Tags & Values (extracted for S1192 compliance)
_TAG_TALLYMESSAGE = "TALLYMESSAGE"
_TAG_LEDGER = "LEDGER"
_TAG_PARENT = "PARENT"
_TAG_VOUCHER = "VOUCHER"
_TAG_DATE = "DATE"
_TAG_VOUCHERTYPENAME = "VOUCHERTYPENAME"
_TAG_VOUCHERNUMBER = "VOUCHERNUMBER"
_TAG_PARTYLEDGERNAME = "PARTYLEDGERNAME"
_TAG_PARTYGSTIN = "PARTYGSTIN"
_TAG_NARRATION = "NARRATION"
_TAG_PERSISTEDVIEW = "PERSISTEDVIEW"
_TAG_ALLLEDGERENTRIES = "ALLLEDGERENTRIES.LIST"
_TAG_LEDGERNAME = "LEDGERNAME"
_TAG_ISDEEMEDPOSITIVE = "ISDEEMEDPOSITIVE"
_TAG_AMOUNT = "AMOUNT"

_ATTR_ACTION = "ACTION"
_ATTR_NAME = "NAME"
_ATTR_VCHTYPE = "VCHTYPE"
_ATTR_XMLNS_UDF = "xmlns:UDF"
_VAL_TALLY_UDF = "TallyUDF"
_VAL_YES = "Yes"
_VAL_NO = "No"
_VAL_CREATE = "Create"
_VAL_ACCOUNTING_VIEW = "Accounting Voucher View"

_VCH_SALES = "Sales"
_VCH_PURCHASE = "Purchase"
_VCH_CREDIT_NOTE = "Credit Note"
_VCH_RECEIPT = "Receipt"
_VCH_PAYMENT = "Payment"

_BANK_MODES = frozenset({
    "UPI",
    "CARD",
    "BANK",
    "BANK TRANSFER",
    "NEFT",
    "IMPS",
    "RTGS",
    "CHEQUE",
})

_DEFAULT_FARMER_PARTY = "Walk-in Farmer"
_DEFAULT_SUPPLIER_PARTY = "Agro Supplier"
_DEFAULT_SHOP_NAME = "Agro Input Store"

_DATE_FMT_HUMAN = "%d/%m/%Y"
_DATE_FMT_TALLY = "%Y%m%d"
_CURRENCY_FMT = "#,##0.00"
_MODE_CASH = "CASH"
_MODE_SPLIT = "SPLIT"
_MODE_CREDIT = "CREDIT"
_LEDGER_TYPE_CUSTOMER = "CUSTOMER"
_LEDGER_TYPE_SUPPLIER = "SUPPLIER"
_DASH = "-"
_REG_OUTPUT_TAX = "Output Tax"
_COL_DATE = "Date"
_COL_MOBILE = "Mobile"
_COL_TAXABLE_VALUE = "Taxable Value"
_COL_GRAND_TOTAL = "Grand Total"
_COL_NARRATION = "Narration"
_COL_CGST = "CGST"
_COL_SGST = "SGST"
_BRAND_HEX_GREEN = "1B5E20"
_ATTR_CUSTOMER_GSTIN = "customer_gstin"
_ATTR_SUPPLIER_GSTIN = "supplier_gstin"
_PUR_PREFIX = "PUR"

# Excel Styling Constants
_HEADER_FILL = PatternFill(start_color=_BRAND_HEX_GREEN, end_color=_BRAND_HEX_GREEN, fill_type="solid")
_SUBHEADER_FILL = PatternFill(start_color="E8F5E9", end_color="E8F5E9", fill_type="solid")
_WHITE_HEADER_FONT = Font(color="FFFFFF", bold=True, size=10)
_BOLD_FONT = Font(bold=True, size=10)
_TITLE_FONT = Font(bold=True, size=13, color=_BRAND_HEX_GREEN)
_THIN_SIDE = Side(style="thin", color="CBD5E1")
_THIN_BORDER = Border(left=_THIN_SIDE, right=_THIN_SIDE, top=_THIN_SIDE, bottom=_THIN_SIDE)


def _q2(val: Any) -> Decimal:
    """Safely convert numeric input to Decimal quantized to 2 decimal places."""
    if val is None or val == "":
        return _ZERO
    return Decimal(str(val)).quantize(_TWO_PLACES, rounding=ROUND_HALF_UP)


def _to_ist_dt(dt: Optional[datetime]) -> datetime:
    """Convert UTC-naive or timezone-aware datetime into IST (+05:30)."""
    if dt is None:
        return datetime.now(_IST)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc).astimezone(_IST)
    return dt.astimezone(_IST)


def _clean_line(val: Optional[str], fallback: str = "") -> str:
    """Collapse internal newlines and excessive whitespace for clean XML/Excel text."""
    if not val:
        return fallback
    collapsed = " ".join(str(val).split()).strip()
    return collapsed or fallback


def _enum_str(val: Any, default: str = _MODE_CASH) -> str:
    if val is None:
        return default
    raw = val.value if hasattr(val, "value") else str(val)
    return raw.strip().upper() or default


def _resolve_cash_or_bank_ledger(mode: Optional[str]) -> str:
    return _LEDGER_UPI_BANK if (mode or "").strip().upper() in _BANK_MODES else _LEDGER_CASH


def _party_ledger_name(name: Optional[str], phone: Optional[str], fallback: str) -> str:
    base = _clean_line(name) or fallback
    clean_phone = _clean_line(phone)
    label = f"{base} ({clean_phone})" if clean_phone else base
    if label in _SYSTEM_LEDGER_NAMES:
        return f"Party - {label}"
    return label


def _split_sale_tax(sale: Sale) -> Tuple[Decimal, Decimal, Decimal, Decimal, Decimal]:
    """Return exact (taxable, cgst, sgst, igst, round_off_adj) summing to grand_total."""
    grand = _q2(sale.grand_total)
    taxable = _q2(sale.subtotal)
    gst_total = _q2(sale.gst_amount)
    explicit_igst = _q2(getattr(sale, "total_igst", _ZERO))

    if bool(getattr(sale, "is_interstate", False)) or explicit_igst > _ZERO:
        igst = explicit_igst if explicit_igst > _ZERO else gst_total
        cgst = _ZERO
        sgst = _ZERO
    else:
        cgst = (gst_total / Decimal("2")).quantize(_TWO_PLACES, rounding=ROUND_HALF_UP)
        sgst = gst_total - cgst
        igst = _ZERO

    round_adj = grand - (taxable + cgst + sgst + igst)
    return taxable, cgst, sgst, igst, round_adj


def _split_sale_debit_legs(sale: Sale, party_ledger: str) -> List[Tuple[str, Decimal]]:
    """Compute debit legs summing exactly to sale.grand_total."""
    grand = _q2(sale.grand_total)
    if grand <= _ZERO:
        return []

    pm = _enum_str(sale.payment_method, _MODE_CASH)
    if pm == _MODE_SPLIT:
        cash_v = _q2(getattr(sale, "cash_paid", _ZERO))
        upi_v = _q2(getattr(sale, "upi_paid", _ZERO))
        credit_v = _q2(getattr(sale, "credit_amount", _ZERO))
        legs: List[Tuple[str, Decimal]] = []
        if cash_v > _ZERO:
            legs.append((_LEDGER_CASH, cash_v))
        if upi_v > _ZERO:
            legs.append((_LEDGER_UPI_BANK, upi_v))
        if credit_v > _ZERO:
            legs.append((party_ledger, credit_v))
        if not legs:
            return [(_LEDGER_CASH, grand)]
        diff = grand - sum(amt for _, amt in legs)
        if diff != _ZERO:
            last_name, last_amt = legs[-1]
            legs[-1] = (last_name, last_amt + diff)
        return legs

    if pm == _MODE_CREDIT:
        return [(party_ledger, grand)]
    return [(_resolve_cash_or_bank_ledger(pm), grand)]


def _split_return_tax(ret: SalesReturn) -> Tuple[Decimal, Decimal, Decimal, Decimal]:
    """Return exact (taxable, cgst, sgst, round_adj) summing to refund_grand_total."""
    refund_grand = _q2(ret.refund_grand_total)
    taxable = _q2(ret.refund_subtotal)
    gst_total = _q2(ret.refund_gst_amount)
    cgst = (gst_total / Decimal("2")).quantize(_TWO_PLACES, rounding=ROUND_HALF_UP)
    sgst = gst_total - cgst
    round_adj = refund_grand - (taxable + cgst + sgst)
    return taxable, cgst, sgst, round_adj


def _add_sub(parent: ET.Element, tag: str, text_val: Optional[str]) -> ET.Element:
    el = ET.SubElement(parent, tag)
    if text_val is not None:
        el.text = text_val
    return el


def _append_ledger_master(
    request_data: ET.Element,
    name: str,
    group_name: str,
    gstin: Optional[str] = None,
) -> None:
    msg = ET.SubElement(request_data, _TAG_TALLYMESSAGE, {_ATTR_XMLNS_UDF: _VAL_TALLY_UDF})
    ledger = ET.SubElement(msg, _TAG_LEDGER, {_ATTR_NAME: name, _ATTR_ACTION: _VAL_CREATE})
    _add_sub(ledger, _TAG_PARENT, group_name)
    if gstin:
        _add_sub(ledger, _TAG_PARTYGSTIN, gstin)


def _append_ledger_entry(voucher: ET.Element, ledger_name: str, signed_amount: Decimal) -> None:
    """Append a Tally ALLLEDGERENTRIES.LIST row (negative=Debit, positive=Credit)."""
    if signed_amount == _ZERO:
        return
    entry = ET.SubElement(voucher, _TAG_ALLLEDGERENTRIES)
    _add_sub(entry, _TAG_LEDGERNAME, ledger_name)
    _add_sub(entry, _TAG_ISDEEMEDPOSITIVE, _VAL_YES if signed_amount < _ZERO else _VAL_NO)
    _add_sub(entry, _TAG_AMOUNT, f"{signed_amount:.2f}")


def _build_balanced_voucher(
    request_data: ET.Element,
    vch_type: str,
    vch_date_str: str,
    vch_number: str,
    party_ledger: str,
    narration: str,
    entries: Sequence[Tuple[str, Decimal]],
    party_gstin: Optional[str] = None,
    reference: Optional[str] = None,
) -> None:
    """Emit a Tally VOUCHER only when entries are non-empty and strictly sum to 0.00."""
    non_zero = [(name, _q2(amt)) for name, amt in entries if _q2(amt) != _ZERO]
    if not non_zero:
        return

    imbalance = sum(amt for _, amt in non_zero)
    if imbalance != _ZERO:
        # Correct single-cent residual against the final entry so Tally never rejects a voucher.
        last_name, last_amt = non_zero[-1]
        non_zero[-1] = (last_name, last_amt - imbalance)

    msg = ET.SubElement(request_data, _TAG_TALLYMESSAGE, {_ATTR_XMLNS_UDF: _VAL_TALLY_UDF})
    voucher = ET.SubElement(msg, _TAG_VOUCHER, {_ATTR_VCHTYPE: vch_type, _ATTR_ACTION: _VAL_CREATE})
    _add_sub(voucher, _TAG_DATE, vch_date_str)
    _add_sub(voucher, _TAG_VOUCHERTYPENAME, vch_type)
    _add_sub(voucher, _TAG_VOUCHERNUMBER, vch_number)
    if reference:
        _add_sub(voucher, "REFERENCE", reference)
    _add_sub(voucher, _TAG_PARTYLEDGERNAME, party_ledger)
    if party_gstin:
        _add_sub(voucher, _TAG_PARTYGSTIN, party_gstin)
    _add_sub(voucher, _TAG_NARRATION, narration)
    _add_sub(voucher, _TAG_PERSISTEDVIEW, _VAL_ACCOUNTING_VIEW)

    for ledger_name, amt in non_zero:
        _append_ledger_entry(voucher, ledger_name, amt)


def _collect_party_ledgers(
    sales: Sequence[Sale],
    purchases: Sequence[Purchase],
    returns: Sequence[SalesReturn],
    khata_payments: Sequence[KhataPayment],
) -> Dict[str, Tuple[str, Optional[str]]]:
    """Collect unique customer/supplier ledgers with group and optional GSTIN."""
    parties: Dict[str, Tuple[str, Optional[str]]] = {}

    def _register(name: str, group: str, gstin: Optional[str] = None) -> None:
        clean_gstin = _clean_line(gstin) or None
        existing = parties.get(name)
        if existing is None or (clean_gstin and not existing[1]):
            parties[name] = (group, clean_gstin)

    for s in sales:
        p_name = _party_ledger_name(s.customer_name, s.customer_phone, _DEFAULT_FARMER_PARTY)
        _register(p_name, _GROUP_DEBTORS, getattr(s, _ATTR_CUSTOMER_GSTIN, None))
    for r in returns:
        p_name = _party_ledger_name(r.customer_name, r.customer_phone, _DEFAULT_FARMER_PARTY)
        _register(p_name, _GROUP_DEBTORS)
    for p in purchases:
        p_name = _party_ledger_name(p.supplier_name, None, _DEFAULT_SUPPLIER_PARTY)
        _register(p_name, _GROUP_CREDITORS, getattr(p, _ATTR_SUPPLIER_GSTIN, None))
    for k in khata_payments:
        is_supplier = _enum_str(k.ledger_type, _LEDGER_TYPE_CUSTOMER) == _LEDGER_TYPE_SUPPLIER
        fallback = _DEFAULT_SUPPLIER_PARTY if is_supplier else _DEFAULT_FARMER_PARTY
        group = _GROUP_CREDITORS if is_supplier else _GROUP_DEBTORS
        p_name = _party_ledger_name(k.party_name, k.party_phone, fallback)
        _register(p_name, group, getattr(k, "party_gstin", None))
    return parties


def _emit_system_and_party_ledgers(
    request_data: ET.Element,
    sales: Sequence[Sale],
    purchases: Sequence[Purchase],
    returns: Sequence[SalesReturn],
    khata_payments: Sequence[KhataPayment],
) -> None:
    system_ledgers = [
        (_LEDGER_SALES, _GROUP_SALES),
        (_LEDGER_SALES_RETURN, _GROUP_SALES),
        (_LEDGER_PURCHASE, _GROUP_PURCHASE),
        (_LEDGER_CGST, _GROUP_DUTIES),
        (_LEDGER_SGST, _GROUP_DUTIES),
        (_LEDGER_IGST, _GROUP_DUTIES),
        (_LEDGER_INPUT_GST, _GROUP_DUTIES),
        (_LEDGER_CASH, _GROUP_CASH),
        (_LEDGER_UPI_BANK, _GROUP_BANK),
        (_LEDGER_ROUND_OFF, _GROUP_INDIRECT_EXP),
    ]
    for name, group in system_ledgers:
        _append_ledger_master(request_data, name, group)

    parties = _collect_party_ledgers(sales, purchases, returns, khata_payments)
    for party_name, (group_name, gstin) in sorted(parties.items()):
        _append_ledger_master(request_data, party_name, group_name, gstin)


def generate_tally_prime_xml(
    shop: Optional[ShopSettings],
    sales: Sequence[Sale],
    purchases: Sequence[Purchase],
    returns: Sequence[SalesReturn],
    khata_payments: Sequence[KhataPayment],
    from_date: date,
    to_date: date,
) -> bytes:
    """
    Generate a well-formed, double-entry balanced Tally Prime XML import file.
    Every XML field is constructed via ElementTree so reserved characters are escaped.
    """
    shop_name = _clean_line(shop.shop_name if shop else None, _DEFAULT_SHOP_NAME)

    envelope = ET.Element("ENVELOPE")
    header = ET.SubElement(envelope, "HEADER")
    _add_sub(header, "TALLYREQUEST", "Import Data")

    body = ET.SubElement(envelope, "BODY")
    import_data = ET.SubElement(body, "IMPORTDATA")
    req_desc = ET.SubElement(import_data, "REQUESTDESC")
    _add_sub(req_desc, "REPORTNAME", "Vouchers")
    static_vars = ET.SubElement(req_desc, "STATICVARIABLES")
    _add_sub(static_vars, "SVCURRENTCOMPANY", shop_name)
    _add_sub(
        static_vars,
        "SVFROMDATE",
        from_date.strftime(_DATE_FMT_TALLY),
    )
    _add_sub(
        static_vars,
        "SVTODATE",
        to_date.strftime(_DATE_FMT_TALLY),
    )

    request_data = ET.SubElement(import_data, "REQUESTDATA")
    _emit_system_and_party_ledgers(request_data, sales, purchases, returns, khata_payments)

    for sale in sales:
        grand = _q2(sale.grand_total)
        if grand <= _ZERO:
            continue
        dt_ist = _to_ist_dt(sale.sale_date)
        party_name = _party_ledger_name(sale.customer_name, sale.customer_phone, _DEFAULT_FARMER_PARTY)
        pm = _enum_str(sale.payment_method, _MODE_CASH)
        debit_legs = _split_sale_debit_legs(sale, party_name)
        taxable, cgst, sgst, igst, round_adj = _split_sale_tax(sale)

        entries: List[Tuple[str, Decimal]] = [
            (ledger, -amt) for ledger, amt in debit_legs
        ]
        entries.extend([
            (_LEDGER_SALES, taxable),
            (_LEDGER_CGST, cgst),
            (_LEDGER_SGST, sgst),
            (_LEDGER_IGST, igst),
            (_LEDGER_ROUND_OFF, round_adj),
        ])
        primary_party = party_name if pm in (_MODE_CREDIT, _MODE_SPLIT) else debit_legs[0][0]
        narration = _clean_line(
            sale.notes,
            f"Retail invoice {sale.invoice_number} ({pm}) - {party_name}",
        )
        _build_balanced_voucher(
            request_data=request_data,
            vch_type=_VCH_SALES,
            vch_date_str=dt_ist.strftime(_DATE_FMT_TALLY),
            vch_number=_clean_line(sale.invoice_number, f"SALE-{sale.id}"),
            party_ledger=primary_party,
            party_gstin=_clean_line(getattr(sale, _ATTR_CUSTOMER_GSTIN, None)) or None,
            narration=narration,
            entries=entries,
        )

    for purchase in purchases:
        grand = _q2(purchase.grand_total)
        if grand <= _ZERO:
            continue
        dt_ist = _to_ist_dt(purchase.purchase_date)
        supplier_ledger = _party_ledger_name(purchase.supplier_name, None, _DEFAULT_SUPPLIER_PARTY)
        taxable = _q2(purchase.subtotal)
        input_gst = _q2(purchase.gst_amount)
        round_adj = grand - (taxable + input_gst)
        default_pur_no = f"{_PUR_PREFIX}-{purchase.id}"
        inv_ref = _clean_line(purchase.invoice_number, default_pur_no)
        entries = [
            (_LEDGER_PURCHASE, -taxable),
            (_LEDGER_INPUT_GST, -input_gst),
            (_LEDGER_ROUND_OFF, -round_adj),
            (supplier_ledger, grand),
        ]
        _build_balanced_voucher(
            request_data=request_data,
            vch_type=_VCH_PURCHASE,
            vch_date_str=dt_ist.strftime(_DATE_FMT_TALLY),
            vch_number=default_pur_no,
            reference=inv_ref,
            party_ledger=supplier_ledger,
            party_gstin=_clean_line(getattr(purchase, _ATTR_SUPPLIER_GSTIN, None)) or None,
            narration=_clean_line(purchase.notes, f"Stock inward against {inv_ref} from {supplier_ledger}"),
            entries=entries,
        )

    for ret in returns:
        refund_total = _q2(ret.refund_grand_total)
        if refund_total <= _ZERO:
            continue
        dt_ist = _to_ist_dt(ret.return_date)
        party_name = _party_ledger_name(ret.customer_name, ret.customer_phone, _DEFAULT_FARMER_PARTY)
        ref_mode = _enum_str(ret.refund_payment_method, _MODE_CASH)
        refund_ledger = party_name if ref_mode == _MODE_CREDIT else _resolve_cash_or_bank_ledger(ref_mode)
        taxable, cgst, sgst, round_adj = _split_return_tax(ret)
        entries = [
            (_LEDGER_SALES_RETURN, -taxable),
            (_LEDGER_CGST, -cgst),
            (_LEDGER_SGST, -sgst),
            (_LEDGER_ROUND_OFF, -round_adj),
            (refund_ledger, refund_total),
        ]
        _build_balanced_voucher(
            request_data=request_data,
            vch_type=_VCH_CREDIT_NOTE,
            vch_date_str=dt_ist.strftime(_DATE_FMT_TALLY),
            vch_number=_clean_line(ret.return_number, f"CN-{ret.id}"),
            reference=_clean_line(ret.invoice_number) or None,
            party_ledger=refund_ledger,
            narration=_clean_line(ret.reason, f"Credit Note against invoice {ret.invoice_number}"),
            entries=entries,
        )

    for kp in khata_payments:
        amt = _q2(kp.amount)
        if amt <= _ZERO:
            continue
        dt_ist = _to_ist_dt(kp.created_at)
        is_supplier = _enum_str(kp.ledger_type, _LEDGER_TYPE_CUSTOMER) == _LEDGER_TYPE_SUPPLIER
        party_name = _party_ledger_name(
            kp.party_name,
            kp.party_phone,
            _DEFAULT_SUPPLIER_PARTY if is_supplier else _DEFAULT_FARMER_PARTY,
        )
        settlement_ledger = _resolve_cash_or_bank_ledger(kp.payment_mode)
        if is_supplier:
            vch_type = _VCH_PAYMENT
            vch_no = _clean_line(kp.reference_number, f"PAY-{kp.id}")
            entries = [(party_name, -amt), (settlement_ledger, amt)]
        else:
            vch_type = _VCH_RECEIPT
            vch_no = _clean_line(kp.reference_number, f"RCPT-{kp.id}")
            entries = [(settlement_ledger, -amt), (party_name, amt)]
        _build_balanced_voucher(
            request_data=request_data,
            vch_type=vch_type,
            vch_date_str=dt_ist.strftime(_DATE_FMT_TALLY),
            vch_number=vch_no,
            party_ledger=party_name,
            party_gstin=_clean_line(kp.party_gstin) or None,
            narration=_clean_line(kp.notes, f"Khata {vch_type.lower()} via {_enum_str(kp.payment_mode)}"),
            entries=entries,
        )

    if hasattr(ET, "indent"):
        ET.indent(envelope, space="  ")
    return ET.tostring(envelope, encoding="utf-8", xml_declaration=True)


def _style_table_header(ws, row_idx: int, headers: Sequence[str]) -> None:
    for col_idx, heading in enumerate(headers, start=1):
        cell = ws.cell(row=row_idx, column=col_idx, value=heading)
        cell.font = _WHITE_HEADER_FONT
        cell.fill = _HEADER_FILL
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = _THIN_BORDER


def _append_styled_row(
    ws,
    values: Sequence[Any],
    numeric_cols: Iterable[int] = (),
) -> None:
    numeric_set = set(numeric_cols)
    row_idx = ws.max_row + 1
    for col_idx, raw_val in enumerate(values, start=1):
        val = float(raw_val) if isinstance(raw_val, Decimal) else _cell(raw_val)
        cell = ws.cell(row=row_idx, column=col_idx, value=val)
        cell.border = _THIN_BORDER
        if col_idx in numeric_set:
            cell.number_format = _CURRENCY_FMT
            cell.alignment = Alignment(horizontal="right")


def _autofit_columns(ws) -> None:
    for col in ws.columns:
        max_len = max(len(str(cell.value or "")) for cell in col)
        ws.column_dimensions[get_column_letter(col[0].column)].width = min(max(max_len + 4, 12), 38)


def generate_busy_accounting_excel(
    shop: Optional[ShopSettings],
    sales: Sequence[Sale],
    purchases: Sequence[Purchase],
    returns: Sequence[SalesReturn],
    khata_payments: Sequence[KhataPayment],
    from_date: date,
    to_date: date,
) -> bytes:
    """
    Generate a 5-sheet CA & Busy Accounting ready Excel workbook (.xlsx).
    Neutralizes formula injection on every text cell via sanitize_excel_cell.
    """
    wb = Workbook()
    shop_name = _clean_line(shop.shop_name if shop else None, _DEFAULT_SHOP_NAME)
    shop_gstin = _clean_line(shop.gstin if shop else None, "Unregistered")

    # Sheet 1: Summary
    ws_sum = wb.active
    ws_sum.title = "Summary"
    ws_sum["A1"] = _cell(f"{shop_name} — Busy Accounting & CA Statutory Export")
    ws_sum["A1"].font = _TITLE_FONT
    ws_sum.append(["Store GSTIN", _cell(shop_gstin)])
    ws_sum.append(["Accounting Period", f"{from_date.strftime(_DATE_FMT_HUMAN)} to {to_date.strftime(_DATE_FMT_HUMAN)}"])
    ws_sum.append(["Generated At (IST)", datetime.now(_IST).strftime("%d/%m/%Y %H:%M")])
    ws_sum.append([])

    _style_table_header(ws_sum, ws_sum.max_row + 1, ["Voucher Category", "Voucher Count", "Total Amount (Rs.)"])

    customer_receipts = [k for k in khata_payments if _enum_str(k.ledger_type, _LEDGER_TYPE_CUSTOMER) != _LEDGER_TYPE_SUPPLIER]
    supplier_payouts = [k for k in khata_payments if _enum_str(k.ledger_type, _LEDGER_TYPE_CUSTOMER) == _LEDGER_TYPE_SUPPLIER]

    sales_total = sum((_q2(s.grand_total) for s in sales), _ZERO)
    purchases_total = sum((_q2(p.grand_total) for p in purchases), _ZERO)
    returns_total = sum((_q2(r.refund_grand_total) for r in returns), _ZERO)
    receipts_total = sum((_q2(k.amount) for k in customer_receipts), _ZERO)
    payouts_total = sum((_q2(k.amount) for k in supplier_payouts), _ZERO)

    summary_rows = [
        ("Sales Vouchers", len(sales), sales_total),
        ("Purchase Vouchers", len(purchases), purchases_total),
        ("Credit Notes (Sales Returns)", len(returns), returns_total),
        ("Khata Receipts (Farmer Recovery)", len(customer_receipts), receipts_total),
        ("Supplier Payouts", len(supplier_payouts), payouts_total),
    ]
    for label, cnt, amt in summary_rows:
        _append_styled_row(ws_sum, [label, cnt, amt], numeric_cols=[3])

    total_cgst = sum((_split_sale_tax(s)[1] for s in sales), _ZERO)
    total_sgst = sum((_split_sale_tax(s)[2] for s in sales), _ZERO)
    total_igst = sum((_split_sale_tax(s)[3] for s in sales), _ZERO)
    total_input_gst = sum((_q2(p.gst_amount) for p in purchases), _ZERO)

    ws_sum.append([])
    _style_table_header(ws_sum, ws_sum.max_row + 1, ["GST Register Head", "Tax Component", "Amount (Rs.)"])
    for head, comp, amt in [
        (_REG_OUTPUT_TAX, _LEDGER_CGST, total_cgst),
        (_REG_OUTPUT_TAX, _LEDGER_SGST, total_sgst),
        (_REG_OUTPUT_TAX, _LEDGER_IGST, total_igst),
        ("Input Tax Credit", _LEDGER_INPUT_GST, total_input_gst),
    ]:
        _append_styled_row(ws_sum, [head, comp, amt], numeric_cols=[3])
    _autofit_columns(ws_sum)

    # Sheet 2: Sales_Vouchers
    ws_sales = wb.create_sheet("Sales_Vouchers")
    _style_table_header(
        ws_sales,
        1,
        [
            _COL_DATE,
            "Voucher No",
            "Party Name",
            _COL_MOBILE,
            "Party GSTIN",
            "Supply Type",
            "Payment Mode",
            "Cash Paid",
            "UPI Paid",
            "Khata Credit",
            _COL_TAXABLE_VALUE,
            _COL_CGST,
            _COL_SGST,
            "IGST",
            "Discount",
            "Round Off",
            _COL_GRAND_TOTAL,
            _COL_NARRATION,
        ],
    )
    for s in sales:
        dt_str = _to_ist_dt(s.sale_date).strftime(_DATE_FMT_HUMAN)
        taxable, cgst, sgst, igst, round_adj = _split_sale_tax(s)
        pm = _enum_str(s.payment_method, _MODE_CASH)
        cash_v = _q2(getattr(s, "cash_paid", _ZERO))
        upi_v = _q2(getattr(s, "upi_paid", _ZERO))
        cred_v = _q2(getattr(s, "credit_amount", _ZERO))
        if pm == _MODE_CASH and cash_v == _ZERO:
            cash_v = _q2(s.grand_total)
        elif pm in ("UPI", "CARD") and upi_v == _ZERO:
            upi_v = _q2(s.grand_total)
        elif pm == _MODE_CREDIT and cred_v == _ZERO:
            cred_v = _q2(s.grand_total)

        _append_styled_row(
            ws_sales,
            [
                dt_str,
                _clean_line(s.invoice_number, f"SALE-{s.id}"),
                _clean_line(s.customer_name, _DEFAULT_FARMER_PARTY),
                _clean_line(s.customer_phone, _DASH),
                _clean_line(getattr(s, _ATTR_CUSTOMER_GSTIN, None), _DASH),
                "Interstate" if bool(getattr(s, "is_interstate", False)) else "Intrastate",
                pm,
                cash_v,
                upi_v,
                cred_v,
                taxable,
                cgst,
                sgst,
                igst,
                _q2(s.total_discount),
                round_adj,
                _q2(s.grand_total),
                _clean_line(s.notes, f"Retail GST sale {s.invoice_number}"),
            ],
            numeric_cols=range(8, 18),
        )
    _autofit_columns(ws_sales)

    # Sheet 3: Purchase_Vouchers
    ws_pur = wb.create_sheet("Purchase_Vouchers")
    _style_table_header(
        ws_pur,
        1,
        [
            _COL_DATE,
            "Supplier Invoice No",
            "Supplier Name",
            "Supplier GSTIN",
            _COL_TAXABLE_VALUE,
            _LEDGER_INPUT_GST,
            _COL_GRAND_TOTAL,
            _COL_NARRATION,
        ],
    )
    for p in purchases:
        dt_str = _to_ist_dt(p.purchase_date).strftime(_DATE_FMT_HUMAN)
        _append_styled_row(
            ws_pur,
            [
                dt_str,
                _clean_line(p.invoice_number, f"{_PUR_PREFIX}-{p.id}"),
                _clean_line(p.supplier_name, _DEFAULT_SUPPLIER_PARTY),
                _clean_line(getattr(p, _ATTR_SUPPLIER_GSTIN, None), _DASH),
                _q2(p.subtotal),
                _q2(p.gst_amount),
                _q2(p.grand_total),
                _clean_line(p.notes, f"Stock purchase bill {p.invoice_number or p.id}"),
            ],
            numeric_cols=[5, 6, 7],
        )
    _autofit_columns(ws_pur)

    # Sheet 4: Credit_Notes
    ws_ret = wb.create_sheet("Credit_Notes")
    _style_table_header(
        ws_ret,
        1,
        [
            _COL_DATE,
            "Credit Note No",
            "Original Invoice No",
            "Farmer Name",
            _COL_MOBILE,
            "Refund Mode",
            _COL_TAXABLE_VALUE,
            _COL_CGST,
            _COL_SGST,
            "Refund Total",
            "Reason",
        ],
    )
    for r in returns:
        dt_str = _to_ist_dt(r.return_date).strftime(_DATE_FMT_HUMAN)
        taxable, cgst, sgst, _round_adj = _split_return_tax(r)
        _append_styled_row(
            ws_ret,
            [
                dt_str,
                _clean_line(r.return_number, f"CN-{r.id}"),
                _clean_line(r.invoice_number, _DASH),
                _clean_line(r.customer_name, _DEFAULT_FARMER_PARTY),
                _clean_line(r.customer_phone, _DASH),
                _enum_str(r.refund_payment_method, _MODE_CASH),
                taxable,
                cgst,
                sgst,
                _q2(r.refund_grand_total),
                _clean_line(r.reason, "Sales Return / Credit Adjustment"),
            ],
            numeric_cols=[7, 8, 9, 10],
        )
    _autofit_columns(ws_ret)

    # Sheet 5: Khata_Receipts_Payouts
    ws_khata = wb.create_sheet("Khata_Receipts_Payouts")
    _style_table_header(
        ws_khata,
        1,
        [
            _COL_DATE,
            "Voucher Type",
            "Ledger Type",
            "Party Name",
            _COL_MOBILE,
            "Party GSTIN",
            "Reference No",
            "Payment Mode",
            "Amount",
            "Notes",
        ],
    )
    for k in khata_payments:
        dt_str = _to_ist_dt(k.created_at).strftime(_DATE_FMT_HUMAN)
        is_supplier = _enum_str(k.ledger_type, _LEDGER_TYPE_CUSTOMER) == _LEDGER_TYPE_SUPPLIER
        _append_styled_row(
            ws_khata,
            [
                dt_str,
                _VCH_PAYMENT if is_supplier else _VCH_RECEIPT,
                _enum_str(k.ledger_type, _LEDGER_TYPE_CUSTOMER),
                _clean_line(k.party_name, _DEFAULT_SUPPLIER_PARTY if is_supplier else _DEFAULT_FARMER_PARTY),
                _clean_line(k.party_phone, _DASH),
                _clean_line(k.party_gstin, _DASH),
                _clean_line(k.reference_number, f"KHT-{k.id}"),
                _enum_str(k.payment_mode, _MODE_CASH),
                _q2(k.amount),
                _clean_line(k.notes, "Khata settlement entry"),
            ],
            numeric_cols=[9],
        )
    _autofit_columns(ws_khata)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
