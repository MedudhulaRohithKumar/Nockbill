import enum
from datetime import datetime, timezone
from sqlalchemy import (
    Column, Integer, String, Float, Boolean, DateTime, Date,
    Text, ForeignKey, Enum as SAEnum, Numeric, BigInteger, Index
)
from sqlalchemy.orm import relationship
from app.database.base import Base


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


# ─── Enumerations ────────────────────────────────────────────────────────────

class UserRole(str, enum.Enum):
    OWNER = "OWNER"
    STAFF = "STAFF"


class UnitType(str, enum.Enum):
    ML = "ml"
    LITER = "liter"
    LITRE = "Litre"
    LITRES = "Litres"
    GRAM = "gram"
    GRAMS = "Grams"
    KG = "Kg"
    BAGS = "Bags"
    PACKETS = "Packets"
    POUCHES = "Pouches"
    TONS = "Tons"
    BOTTLES = "Bottles"
    PCS = "pcs"
    PIECES = "Pieces"
    NOS = "Nos"
    SETS = "Sets"
    METERS = "Meters"
    ROLLS = "Rolls"
    PUNNETS = "Punnets"
    TRAYS = "Trays"

    def __str__(self) -> str:
        return self.value


class PaymentMethod(str, enum.Enum):
    CASH = "CASH"
    UPI = "UPI"
    CARD = "CARD"
    CREDIT = "CREDIT"
    SPLIT = "SPLIT"


class InventoryTxType(str, enum.Enum):
    PURCHASE = "PURCHASE"
    SALE = "SALE"
    RETURN = "RETURN"
    ADJUSTMENT = "ADJUSTMENT"
    DAMAGE = "DAMAGE"
    EXPIRY = "EXPIRY"


class ExpenseCategory(str, enum.Enum):
    RENT = "RENT"
    ELECTRICITY = "ELECTRICITY"
    SALARY = "SALARY"
    TRANSPORTATION = "TRANSPORTATION"
    INTERNET = "INTERNET"
    MAINTENANCE = "MAINTENANCE"
    PACKAGING = "PACKAGING"
    OFFICE = "OFFICE"
    OTHER = "OTHER"


class AuditAction(str, enum.Enum):
    LOGIN = "LOGIN"
    LOGOUT = "LOGOUT"
    PRODUCT_CREATE = "PRODUCT_CREATE"
    PRODUCT_UPDATE = "PRODUCT_UPDATE"
    PRODUCT_DELETE = "PRODUCT_DELETE"
    SALE_CREATE = "SALE_CREATE"
    SALE_RETURN = "SALE_RETURN"
    PURCHASE_CREATE = "PURCHASE_CREATE"
    INVENTORY_ADJUST = "INVENTORY_ADJUST"
    EXPENSE_CREATE = "EXPENSE_CREATE"
    EXPENSE_UPDATE = "EXPENSE_UPDATE"
    EXPENSE_DELETE = "EXPENSE_DELETE"
    SETTINGS_UPDATE = "SETTINGS_UPDATE"


# ─── Models ──────────────────────────────────────────────────────────────────

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    username = Column(String(50), unique=True, nullable=False, index=True)
    password_hash = Column(String(256), nullable=False)
    role = Column(SAEnum(UserRole), default=UserRole.STAFF, nullable=False)
    email = Column(String(150), nullable=True, index=True)
    phone = Column(String(20), nullable=True, index=True)
    # Google account subject (stable id). Required before an existing account may be linked to Google.
    google_sub = Column(String(64), unique=True, nullable=True, index=True)
    # True once email ownership is verified (Google OAuth or email OTP); false on unverified password signup (SEC-03).
    email_verified = Column(Boolean, default=True, nullable=False)
    # Incremented on logout and password reset to immediately revoke all previously issued JWTs (S6).
    token_version = Column(Integer, default=1, nullable=False)
    # JSON map of per-module staff permissions; null falls back to default staff access (Billing + Inventory Read-Only).
    module_permissions = Column(Text, nullable=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    subscription_status = Column(String(20), default="ACTIVE")
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=_utc_now)
    updated_at = Column(DateTime, default=_utc_now, onupdate=_utc_now)

    audit_logs = relationship("AuditLog", back_populates="user")
    shop = relationship("ShopSettings")


class ShopSettings(Base):
    __tablename__ = "shop_settings"

    id = Column(Integer, primary_key=True, index=True)
    shop_name = Column(String(200), nullable=False, default="My Fertilizer Shop")
    proprietor_name = Column(String(200))
    address = Column(Text)
    address_line1 = Column(String(500))
    address_line2 = Column(String(500))
    city = Column(String(100))
    state = Column(String(100))
    pincode = Column(String(10))
    phone = Column(String(20))
    email = Column(String(150))
    gstin = Column(String(20))
    fertilizer_license_no = Column(String(100))
    pesticide_license_no = Column(String(100))
    seed_license_no = Column(String(100))
    bank_name = Column(String(200))
    bank_account_no = Column(String(50))
    bank_ifsc = Column(String(20))
    bank_branch = Column(String(200))
    upi_id = Column(String(100))
    invoice_prefix = Column(String(10), default="INV")
    invoice_counter = Column(Integer, default=1)
    logo_path = Column(Text)
    default_gst_rate = Column(Numeric(5, 2), default=18)
    currency = Column(String(5), default="INR")
    thermal_print = Column(Boolean, default=False)
    terms_conditions = Column(Text)
    invoice_template = Column(String(40), default="CLASSIC_GST")
    invoice_accent_color = Column(String(20), default="#15803d")
    invoice_header_tagline = Column(String(250))
    invoice_footer_note = Column(String(300), default="Thank you for your business! Visit again.")
    invoice_signature_label = Column(String(120), default="Authorized Signatory")
    invoice_show_logo = Column(Boolean, default=True)
    invoice_show_licenses = Column(Boolean, default=True)
    invoice_show_bank_details = Column(Boolean, default=True)
    invoice_show_batch_expiry = Column(Boolean, default=True)
    invoice_show_hsn = Column(Boolean, default=True)
    subscription_status = Column(String(20), default="ACTIVE")
    trial_used = Column(Boolean, default=False, nullable=False)
    subscription_expires_at = Column(DateTime, nullable=True)
    whatsapp_auto_send_invoice = Column(Boolean, default=True)
    whatsapp_phone_number_id = Column(String(100), nullable=True)
    whatsapp_access_token = Column(Text, nullable=True)
    whatsapp_api_version = Column(String(20), default="v21.0")
    updated_at = Column(DateTime, default=_utc_now, onupdate=_utc_now)


class PriceList(Base):
    __tablename__ = "price_lists"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    name = Column(String(150), nullable=False, index=True)
    description = Column(String(500), nullable=True)
    adjustment_type = Column(String(20), nullable=False, default="DISCOUNT")   # "DISCOUNT" or "INCREMENT"
    calculation_mode = Column(String(20), nullable=False, default="PERCENTAGE") # "PERCENTAGE" or "FIXED"
    adjustment_value = Column(Numeric(12, 2), nullable=False, default=0)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=_utc_now)
    updated_at = Column(DateTime, default=_utc_now, onupdate=_utc_now)

    products = relationship("Product", back_populates="price_list")


class Product(Base):
    __tablename__ = "products"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    product_code = Column(String(50), index=True)
    product_name = Column(String(200), nullable=False, index=True)
    company_name = Column(String(200), index=True)
    trade_name = Column(String(200), index=True, nullable=True)
    category = Column(String(100), default="Fertilizer", index=True)
    batch_number = Column(String(100), nullable=True, index=True)
    net_content = Column(Numeric(10, 3))
    unit = Column(String(30), default="Bags")
    purchase_price = Column(Numeric(12, 2), default=0)
    base_selling_price = Column(Numeric(12, 2), nullable=True)
    selling_price = Column(Numeric(12, 2), nullable=False)
    price_list_id = Column(Integer, ForeignKey("price_lists.id", ondelete="SET NULL"), nullable=True, index=True)
    gst_rate = Column(Numeric(5, 2), default=18)
    manufacture_date = Column(String(10))   # stored as YYYY-MM or YYYY-MM-DD (also Date of Test for Seeds)
    expiry_date = Column(String(10))        # stored as YYYY-MM or YYYY-MM-DD (also Valid Upto for Seeds)
    current_stock = Column(Numeric(12, 3), default=0)
    minimum_stock = Column(Numeric(12, 3), default=5)
    # Barcodes are unique PER SHOP (see uq_product_shop_barcode), never table-wide:
    # every tenant's sequential generator starts at 10001.
    barcode = Column(String(100), index=True, nullable=True)
    hsn_code = Column(String(50), nullable=True)
    category_attributes = Column(Text, nullable=True)  # JSON dict of category-specific compliance metadata
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=_utc_now)
    updated_at = Column(DateTime, default=_utc_now, onupdate=_utc_now)

    price_list = relationship("PriceList", back_populates="products")
    sale_items = relationship("SaleItem", back_populates="product")
    purchase_items = relationship("PurchaseItem", back_populates="product")
    inventory_transactions = relationship("InventoryTransaction", back_populates="product")
    variants = relationship("ProductVariant", back_populates="product", cascade="all, delete-orphan")
    batches = relationship("ProductBatch", back_populates="product", cascade="all, delete-orphan", order_by="ProductBatch.expiry_date.asc()")

    __table_args__ = (
        Index("ix_product_name_company", "product_name", "company_name"),
        Index("ix_product_shop_active", "shop_id", "is_active"),
        Index("ix_product_shop_trade", "shop_id", "trade_name"),
        Index("uq_product_shop_barcode", "shop_id", "barcode", unique=True),
    )


class ProductBatch(Base):
    __tablename__ = "product_batches"

    id = Column(Integer, primary_key=True, index=True)
    product_id = Column(Integer, ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True)
    batch_number = Column(String(100), nullable=False, index=True)
    trade_name = Column(String(200), nullable=True, index=True)
    company_name = Column(String(200), nullable=True)
    manufacture_date = Column(String(10))   # YYYY-MM or YYYY-MM-DD
    expiry_date = Column(String(10), nullable=True, index=True)  # nullable for non-expiring categories (SC7)
    purchase_price = Column(Numeric(12, 2), default=0)
    selling_price = Column(Numeric(12, 2), nullable=False)
    mrp = Column(Numeric(12, 2), nullable=True)
    current_stock = Column(Numeric(12, 3), default=0)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=_utc_now)

    product = relationship("Product", back_populates="batches")
    sale_items = relationship("SaleItem", back_populates="batch")


class ProductVariant(Base):
    __tablename__ = "product_variants"

    id = Column(Integer, primary_key=True, index=True)
    product_id = Column(Integer, ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True)
    variant_name = Column(String(100), nullable=False)   # e.g. "250 ml", "500 ml", "1 Liter", "50 kg"
    unit_size = Column(Numeric(10, 3), nullable=False)   # e.g. 250
    unit = Column(String(30), nullable=False)            # e.g. "ml", "liter", "gram", "kg", "Bags"
    purchase_price = Column(Numeric(12, 2), default=0)
    selling_price = Column(Numeric(12, 2), nullable=False)
    mrp = Column(Numeric(12, 2), nullable=True)
    stock = Column(Numeric(12, 3), default=0)
    barcode = Column(String(100), index=True, nullable=True)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=_utc_now)

    product = relationship("Product", back_populates="variants")


class Sale(Base):
    __tablename__ = "sales"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    invoice_number = Column(String(50), nullable=False, index=True)
    idempotency_key = Column(String(100), nullable=True, index=True)  # unique per shop via uq_sale_shop_idempotency
    customer_name = Column(String(200))
    customer_phone = Column(String(20))
    customer_address = Column(String(300), nullable=True)
    customer_aadhar = Column(String(20), nullable=True)
    customer_gstin = Column(String(20), nullable=True)
    is_interstate = Column(Boolean, default=False)
    subtotal = Column(Numeric(14, 2), default=0)
    total_discount = Column(Numeric(14, 2), default=0)
    gst_amount = Column(Numeric(14, 2), default=0)
    total_igst = Column(Numeric(14, 2), default=0)
    round_off = Column(Numeric(8, 2), default=0)
    grand_total = Column(Numeric(14, 2), default=0)
    payment_method = Column(SAEnum(PaymentMethod), default=PaymentMethod.CASH)
    cash_paid = Column(Numeric(14, 2), default=0)
    upi_paid = Column(Numeric(14, 2), default=0)
    credit_amount = Column(Numeric(14, 2), default=0)
    customer_crops = Column(String(250), nullable=True)
    vehicle_no = Column(String(30), nullable=True)
    eway_bill_no = Column(String(50), nullable=True)
    eway_bill_date = Column(DateTime, nullable=True)
    notes = Column(Text)
    sale_date = Column(DateTime, default=_utc_now, index=True)
    created_at = Column(DateTime, default=_utc_now)
    created_by = Column(Integer, ForeignKey("users.id"))

    items = relationship("SaleItem", back_populates="sale", cascade="all, delete-orphan")
    returns = relationship("SalesReturn", back_populates="sale", cascade="all, delete-orphan")
    gst_transactions = relationship("GstTransaction", back_populates="sale")
    creator = relationship("User")

    __table_args__ = (
        Index("ix_sale_shop_date", "shop_id", "sale_date"),
        Index("uq_sale_shop_invoice", "shop_id", "invoice_number", unique=True),
        Index("uq_sale_shop_idempotency", "shop_id", "idempotency_key", unique=True),
    )


class SaleItem(Base):
    __tablename__ = "sale_items"

    id = Column(Integer, primary_key=True, index=True)
    sale_id = Column(Integer, ForeignKey("sales.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=True, index=True)  # nullable: product may be deleted
    batch_id = Column(Integer, ForeignKey("product_batches.id", ondelete="SET NULL"), nullable=True)
    batch_number = Column(String(100), nullable=True)
    # Snapshot of product at time of sale
    product_name = Column(String(200), nullable=False)
    company_name = Column(String(200))
    trade_name = Column(String(200), nullable=True)
    hsn_code = Column(String(50), nullable=True)
    unit = Column(String(30), nullable=True)
    net_content = Column(String(50))
    quantity = Column(Numeric(10, 3), nullable=False)
    price = Column(Numeric(12, 2), nullable=False)      # per unit selling price
    mrp = Column(Numeric(12, 2), nullable=True)
    discount_percent = Column(Numeric(5, 2), default=0)
    discount_amount = Column(Numeric(14, 2), default=0)
    # Snapshot of the unit purchase cost at the moment of sale so historical P&L never
    # changes when the product is later refilled at a different rate.
    cost_price = Column(Numeric(12, 2), nullable=True)
    gst_rate = Column(Numeric(5, 2), default=0)
    gst_amount = Column(Numeric(14, 2), default=0)
    total = Column(Numeric(14, 2), default=0)           # including GST
    manufacture_date = Column(String(10))
    expiry_date = Column(String(10))

    sale = relationship("Sale", back_populates="items")
    product = relationship("Product", back_populates="sale_items")
    batch = relationship("ProductBatch", back_populates="sale_items")


class Purchase(Base):
    __tablename__ = "purchases"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    supplier_name = Column(String(200))
    supplier_gstin = Column(String(20), nullable=True)
    invoice_number = Column(String(100))
    purchase_date = Column(DateTime, default=_utc_now, index=True)
    subtotal = Column(Numeric(14, 2), default=0)
    gst_amount = Column(Numeric(14, 2), default=0)
    grand_total = Column(Numeric(14, 2), default=0)
    notes = Column(Text)
    created_at = Column(DateTime, default=_utc_now)
    created_by = Column(Integer, ForeignKey("users.id"))

    items = relationship("PurchaseItem", back_populates="purchase", cascade="all, delete-orphan")


class PurchaseItem(Base):
    __tablename__ = "purchase_items"

    id = Column(Integer, primary_key=True, index=True)
    purchase_id = Column(Integer, ForeignKey("purchases.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=True, index=True)  # nullable: never fall back to product_id=1 (SC4)
    product_name = Column(String(200))
    company_name = Column(String(200), nullable=True)
    trade_name = Column(String(200), nullable=True)
    unit = Column(String(30))
    batch_number = Column(String(100))
    expiry_date = Column(String(30))
    quantity = Column(Numeric(10, 3), nullable=False)
    purchase_price = Column(Numeric(12, 2), nullable=False)
    gst_rate = Column(Numeric(5, 2), default=0)
    total = Column(Numeric(14, 2), default=0)

    purchase = relationship("Purchase", back_populates="items")
    product = relationship("Product", back_populates="purchase_items")


class InventoryTransaction(Base):
    __tablename__ = "inventory_transactions"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False, index=True)
    transaction_type = Column(SAEnum(InventoryTxType), nullable=False)
    quantity = Column(Numeric(10, 3), nullable=False)
    previous_stock = Column(Numeric(12, 3), default=0)
    new_stock = Column(Numeric(12, 3), default=0)
    reference_id = Column(Integer)          # sale_id or purchase_id
    reference_type = Column(String(20))     # SALE | PURCHASE | MANUAL
    transaction_date = Column(DateTime, default=_utc_now, index=True)
    notes = Column(Text)

    product = relationship("Product", back_populates="inventory_transactions")


class GstTransaction(Base):
    __tablename__ = "gst_transactions"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    sale_id = Column(Integer, ForeignKey("sales.id"), nullable=False, index=True)
    invoice_number = Column(String(50), nullable=False)
    taxable_amount = Column(Numeric(14, 2), default=0)
    gst_rate = Column(Numeric(5, 2), default=0)
    gst_amount = Column(Numeric(14, 2), default=0)
    transaction_date = Column(DateTime, default=_utc_now, index=True)

    sale = relationship("Sale", back_populates="gst_transactions")


class Expense(Base):
    __tablename__ = "expenses"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    expense_name = Column(String(200), nullable=False)
    category = Column(SAEnum(ExpenseCategory), default=ExpenseCategory.OTHER)
    amount = Column(Numeric(12, 2), nullable=False)
    expense_date = Column(Date, nullable=False, index=True)
    payment_mode = Column(String(30), default="Cash")
    description = Column(Text)
    created_at = Column(DateTime, default=_utc_now)
    created_by = Column(Integer, ForeignKey("users.id"))


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    action = Column(SAEnum(AuditAction), nullable=False)
    reference_id = Column(Integer)
    reference_type = Column(String(50))
    description = Column(Text)
    ip_address = Column(String(45))
    created_at = Column(DateTime, default=_utc_now, index=True)

    user = relationship("User", back_populates="audit_logs")


class SalesReturn(Base):
    __tablename__ = "sales_returns"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    return_number = Column(String(50), nullable=False, index=True)
    sale_id = Column(Integer, ForeignKey("sales.id", ondelete="CASCADE"), nullable=False, index=True)
    invoice_number = Column(String(50), nullable=False, index=True)
    customer_name = Column(String(200))
    customer_phone = Column(String(20))
    refund_subtotal = Column(Numeric(14, 2), default=0)
    refund_gst_amount = Column(Numeric(14, 2), default=0)
    refund_grand_total = Column(Numeric(14, 2), default=0)
    refund_payment_method = Column(SAEnum(PaymentMethod), default=PaymentMethod.CASH)
    reason = Column(String(500))
    notes = Column(Text)
    return_date = Column(DateTime, default=_utc_now, index=True)
    created_at = Column(DateTime, default=_utc_now)
    created_by = Column(Integer, ForeignKey("users.id"))

    sale = relationship("Sale", back_populates="returns")
    items = relationship("SalesReturnItem", back_populates="sales_return", cascade="all, delete-orphan")
    creator = relationship("User")

    __table_args__ = (
        Index("uq_sales_return_shop_number", "shop_id", "return_number", unique=True),
    )


class SalesReturnItem(Base):
    __tablename__ = "sales_return_items"

    id = Column(Integer, primary_key=True, index=True)
    sales_return_id = Column(Integer, ForeignKey("sales_returns.id", ondelete="CASCADE"), nullable=False, index=True)
    sale_item_id = Column(Integer, ForeignKey("sale_items.id"), nullable=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=True)
    batch_id = Column(Integer, ForeignKey("product_batches.id", ondelete="SET NULL"), nullable=True)
    batch_number = Column(String(100), nullable=True)
    product_name = Column(String(200), nullable=False)
    company_name = Column(String(200))
    net_content = Column(String(50))
    returned_quantity = Column(Numeric(10, 3), nullable=False)
    unit_price = Column(Numeric(12, 2), nullable=False)
    cost_price = Column(Numeric(12, 2), nullable=True)  # Snapshot for COGS reversal (SD2)
    gst_rate = Column(Numeric(5, 2), default=0)
    refund_taxable = Column(Numeric(14, 2), default=0)
    refund_gst = Column(Numeric(14, 2), default=0)
    refund_total = Column(Numeric(14, 2), default=0)

    sales_return = relationship("SalesReturn", back_populates="items")
    product = relationship("Product")
    batch = relationship("ProductBatch")
    sale_item = relationship("SaleItem")


class PasswordResetCode(Base):
    """
    Persistent store for multi-worker serverless password resets.
    Ensures OTP verification survives across Lambda container recycles and cold starts.
    """
    __tablename__ = "password_reset_codes"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    username = Column(String(50), nullable=False, index=True)
    code_hash = Column(String(128), nullable=False)
    reset_secret = Column(String(128), nullable=True)
    verified_token = Column(String(128), nullable=True, index=True)
    verified = Column(Boolean, default=False)
    verified_at = Column(DateTime, nullable=True)
    attempts = Column(Integer, default=0)
    reset_attempts = Column(Integer, default=0)
    expires_at = Column(DateTime, nullable=False)
    created_at = Column(DateTime, default=_utc_now)

    user = relationship("User")


class UsedCaptchaNonce(Base):
    """Consumed CAPTCHA nonces. Shared by every Lambda worker so a solved CAPTCHA cannot be replayed."""
    __tablename__ = "used_captcha_nonces"

    nonce = Column(String(64), primary_key=True)
    expires_at = Column(DateTime, nullable=False, index=True)


class RateLimitEvent(Base):
    """One row per throttled action (login, register, OTP...) keyed by bucket, e.g. ``login:ip:1.2.3.4``."""
    __tablename__ = "rate_limit_events"

    id = Column(Integer, primary_key=True, index=True)
    bucket = Column(String(200), nullable=False, index=True)
    created_at = Column(DateTime, default=_utc_now, nullable=False, index=True)

    __table_args__ = (
        Index("ix_rate_limit_bucket_created", "bucket", "created_at"),
    )


class KhataPayment(Base):
    """
    Tenant-scoped Customer Udhar (Credit) repayments and Supplier Payable settlements.
    ledger_type: 'CUSTOMER' (repayment against CREDIT sales) or 'SUPPLIER' (payout against purchase bills).
    """
    __tablename__ = "khata_payments"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    ledger_type = Column(String(20), nullable=False, default="CUSTOMER", index=True)
    party_name = Column(String(200), nullable=False, index=True)
    party_phone = Column(String(20), nullable=True, index=True)
    party_gstin = Column(String(20), nullable=True)
    reference_id = Column(Integer, nullable=True)
    reference_number = Column(String(100), nullable=True)
    amount = Column(Numeric(14, 2), nullable=False, default=0)
    payment_mode = Column(String(30), nullable=False, default="CASH")
    notes = Column(String(300), nullable=True)
    recorded_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=_utc_now, nullable=False, index=True)

    __table_args__ = (
        Index("ix_khata_shop_ledger_phone", "shop_id", "ledger_type", "party_phone"),
    )


class MarketingCampaign(Base):
    """
    Tenant-scoped seasonal WhatsApp broadcast marketing campaigns.
    Tracks farmer segmentation, localized campaign templates, and dispatch status.
    """
    __tablename__ = "marketing_campaigns"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    campaign_name = Column(String(200), nullable=False)
    season = Column(String(50), default="KHARIF", nullable=False, index=True)  # KHARIF, RABI, ZAID, GENERAL
    target_crop = Column(String(100), nullable=True)
    target_village = Column(String(100), nullable=True)
    template_text = Column(Text, nullable=False)
    total_recipients = Column(Integer, default=0, nullable=False)
    sent_count = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime, default=_utc_now, nullable=False, index=True)

    __table_args__ = (
        Index("ix_campaign_shop_season", "shop_id", "season"),
    )


class UsedWebhookEvent(Base):
    """Deduplicates payment-gateway webhook deliveries across multi-worker Lambda (SEC-01)."""
    __tablename__ = "used_webhook_events"

    payment_ref = Column(String(120), primary_key=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    event_type = Column(String(60), nullable=False, default="payment.captured")
    created_at = Column(DateTime, default=_utc_now, nullable=False, index=True)


class IdempotencyRecord(Base):
    """Tenant-scoped idempotency ledger for financial/stock mutation endpoints (FIN-04)."""
    __tablename__ = "idempotency_records"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    endpoint = Column(String(80), nullable=False)
    idempotency_key = Column(String(120), nullable=False)
    status_code = Column(Integer, nullable=False, default=200)
    response_json = Column(Text, nullable=False)
    created_at = Column(DateTime, default=_utc_now, nullable=False, index=True)

    __table_args__ = (
        Index("uq_idempotency_shop_ep_key", "shop_id", "endpoint", "idempotency_key", unique=True),
    )


class WhatsAppPhoneStatus(Base):
    """
    Tenant-scoped tracking of phone numbers that failed WhatsApp delivery (non-WhatsApp / invalid).
    Allows counter staff to alert customers on their next visit and update their mobile number.
    """
    __tablename__ = "whatsapp_phone_statuses"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    phone = Column(String(20), nullable=False, index=True)
    customer_name = Column(String(200), nullable=True)
    status = Column(String(30), nullable=False, default="UNSUPPORTED", index=True)  # UNSUPPORTED | ACTIVE | REPLACED
    failure_reason = Column(String(300), nullable=True)
    error_code = Column(String(50), nullable=True)
    failed_count = Column(Integer, nullable=False, default=1)
    last_failed_at = Column(DateTime, nullable=True)
    replaced_by_phone = Column(String(20), nullable=True)
    resolved_at = Column(DateTime, nullable=True)
    updated_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=_utc_now, nullable=False)
    updated_at = Column(DateTime, default=_utc_now, onupdate=_utc_now)

    __table_args__ = (
        Index("uq_wa_phone_status_shop_phone", "shop_id", "phone", unique=True),
    )


class SupportTicket(Base):
    """Customer-raised support requests shared with the isolated NockBill Owner Control Plane."""
    __tablename__ = "support_tickets"

    id = Column(Integer, primary_key=True, index=True)
    ticket_number = Column(String(40), unique=True, nullable=False, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    requester_name = Column(String(200), nullable=False)
    requester_phone = Column(String(25), nullable=True)
    requester_email = Column(String(150), nullable=True)
    preferred_contact = Column(String(20), nullable=False, default="WHATSAPP")
    category = Column(String(40), nullable=False, default="BILLING")
    priority = Column(String(20), nullable=False, default="MEDIUM")
    status = Column(String(30), nullable=False, default="OPEN", index=True)
    subject = Column(String(200), nullable=False)
    description = Column(Text, nullable=False)
    unread_by_admin = Column(Boolean, nullable=False, default=True)
    unread_by_customer = Column(Boolean, nullable=False, default=False)
    last_message_at = Column(DateTime, default=_utc_now, nullable=False, index=True)
    resolved_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=_utc_now, nullable=False)
    updated_at = Column(DateTime, default=_utc_now, onupdate=_utc_now)

    messages = relationship(
        "SupportTicketMessage",
        back_populates="ticket",
        cascade="all, delete-orphan",
        order_by="SupportTicketMessage.created_at.asc()",
    )

    __table_args__ = (
        Index("ix_support_ticket_shop_status", "shop_id", "status"),
    )


class SupportTicketMessage(Base):
    """Conversation thread entries between a shop customer and the Platform Owner."""
    __tablename__ = "support_ticket_messages"

    id = Column(Integer, primary_key=True, index=True)
    ticket_id = Column(Integer, ForeignKey("support_tickets.id", ondelete="CASCADE"), nullable=False, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    sender_type = Column(String(20), nullable=False)  # CUSTOMER | PLATFORM_ADMIN
    sender_name = Column(String(150), nullable=False)
    message = Column(Text, nullable=False)
    is_internal_note = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=_utc_now, nullable=False)

    ticket = relationship("SupportTicket", back_populates="messages")


class PlatformAuditLog(Base):
    """Immutable audit log for every Platform Owner action in the separate Admin Portal."""
    __tablename__ = "platform_audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    admin_identity = Column(String(150), nullable=False)
    action = Column(String(80), nullable=False, index=True)
    target_type = Column(String(60), nullable=False)
    target_id = Column(String(80), nullable=True)
    shop_id = Column(Integer, nullable=True, index=True)
    ip_address = Column(String(64), nullable=True)
    reason = Column(String(300), nullable=True)
    details = Column(Text, nullable=True)
    created_at = Column(DateTime, default=_utc_now, nullable=False, index=True)


class PlatformAdminUser(Base):
    """Delegated Admin & Staff operators created by the Platform Owner inside the isolated Admin Portal."""
    __tablename__ = "platform_admin_users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(150), unique=True, nullable=False, index=True)
    full_name = Column(String(150), nullable=False)
    phone = Column(String(30), nullable=True)
    role = Column(String(30), nullable=False, default="STAFF")  # ADMIN | STAFF
    password_hash = Column(String(255), nullable=False)
    totp_secret = Column(String(512), nullable=True)  # Encrypted Fernet ciphertext (enc:v1:...)
    permissions = Column(Text, nullable=False, default="[]")  # JSON list of module keys
    is_active = Column(Boolean, nullable=False, default=True)
    created_by = Column(String(150), nullable=True)
    last_login_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=_utc_now, nullable=False)
    updated_at = Column(DateTime, default=_utc_now, onupdate=_utc_now)


class PaymentCheckoutLead(Base):
    """Captures real users who reached the Subscription Payment page and exited or failed before completing payment."""
    __tablename__ = "payment_checkout_leads"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    user_id = Column(Integer, nullable=True, index=True)
    shop_name = Column(String(200), nullable=False)
    contact_name = Column(String(150), nullable=False)
    phone = Column(String(30), nullable=True)
    email = Column(String(150), nullable=True)
    city = Column(String(100), nullable=True)
    state = Column(String(100), nullable=True)
    gstin = Column(String(30), nullable=True)
    plan_id = Column(String(80), nullable=True)
    plan_name = Column(String(150), nullable=True)
    plan_amount = Column(Numeric(12, 2), nullable=False, default=0)
    payment_method = Column(String(40), nullable=True)
    stage = Column(String(40), nullable=False, default="VIEWED_PAYMENT_PAGE", index=True)
    exit_reason = Column(String(300), nullable=True)
    followup_status = Column(String(30), nullable=False, default="NEW", index=True)
    assigned_staff_email = Column(String(150), nullable=True)
    followup_notes = Column(Text, nullable=True)
    last_contacted_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=_utc_now, nullable=False, index=True)
    updated_at = Column(DateTime, default=_utc_now, onupdate=_utc_now)

    __table_args__ = (
        Index("ix_payment_lead_shop_stage", "shop_id", "stage"),
    )


class PlatformPromoCode(Base):
    """Real platform subscription promo / referral codes managed in the Admin Portal."""
    __tablename__ = "platform_promo_codes"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(40), unique=True, nullable=False, index=True)
    discount_type = Column(String(20), nullable=False, default="PERCENT")  # PERCENT | FLAT
    discount_value = Column(Numeric(10, 2), nullable=False, default=0)
    max_redemptions = Column(Integer, nullable=True)
    redemptions_count = Column(Integer, nullable=False, default=0)
    attributed_revenue = Column(Numeric(12, 2), nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)
    expires_at = Column(DateTime, nullable=True)
    created_by = Column(String(150), nullable=True)
    created_at = Column(DateTime, default=_utc_now, nullable=False)


class SubscriptionPaymentRecord(Base):
    """Real subscription payment ledger for live MRR, 18% GST collection, and gateway reconciliation."""
    __tablename__ = "subscription_payment_records"

    id = Column(Integer, primary_key=True, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    plan_name = Column(String(150), nullable=False)
    base_amount = Column(Numeric(12, 2), nullable=False, default=0)
    gst_amount = Column(Numeric(12, 2), nullable=False, default=0)
    total_amount = Column(Numeric(12, 2), nullable=False, default=0)
    gateway = Column(String(40), nullable=False, default="UPI")
    payment_ref = Column(String(120), unique=True, nullable=True)
    status = Column(String(30), nullable=False, default="CAPTURED", index=True)
    promo_code = Column(String(40), nullable=True)
    created_at = Column(DateTime, default=_utc_now, nullable=False, index=True)


class PlatformAdminSession(Base):
    """Live authenticated operator sessions for the isolated Admin Portal (supports instant revocation)."""
    __tablename__ = "platform_admin_sessions"

    id = Column(Integer, primary_key=True, index=True)
    jti = Column(String(64), unique=True, nullable=False, index=True)
    admin_email = Column(String(150), nullable=False, index=True)
    admin_name = Column(String(150), nullable=False)
    role = Column(String(30), nullable=False, default="STAFF")
    ip_address = Column(String(64), nullable=True)
    user_agent = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=_utc_now, nullable=False)
    expires_at = Column(DateTime, nullable=False)
    revoked_at = Column(DateTime, nullable=True)


class PlatformWebhookEvent(Base):
    """Real webhook & integration delivery log for WhatsApp, Payment Gateways, and GSTN/E-Invoice."""
    __tablename__ = "platform_webhook_events"

    id = Column(Integer, primary_key=True, index=True)
    event_id = Column(String(80), nullable=False, index=True)
    provider = Column(String(30), nullable=False, index=True)  # WHATSAPP | PAYMENT | GSTN | SYSTEM
    event_type = Column(String(100), nullable=False)
    shop_id = Column(Integer, nullable=True, index=True)
    shop_name = Column(String(200), nullable=True)
    endpoint = Column(String(255), nullable=True)
    http_status = Column(Integer, nullable=False, default=200)
    latency_ms = Column(Integer, nullable=False, default=0)
    status = Column(String(30), nullable=False, default="DELIVERED", index=True)  # DELIVERED | FAILED | REPLAYED
    retry_count = Column(Integer, nullable=False, default=0)
    detail = Column(Text, nullable=True)
    created_at = Column(DateTime, default=_utc_now, nullable=False, index=True)


class PlatformBroadcast(Base):
    """Platform-wide or targeted in-app announcements published from the Owner Admin Portal."""
    __tablename__ = "platform_broadcasts"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(200), nullable=False)
    message = Column(Text, nullable=False)
    display_type = Column(String(30), nullable=False, default="TOP_BANNER")  # TOP_BANNER | BLOCKING_MODAL
    target_state = Column(String(100), nullable=False, default="ALL")
    target_plan = Column(String(40), nullable=False, default="ALL")
    status = Column(String(30), nullable=False, default="ACTIVE", index=True)  # ACTIVE | SCHEDULED | PAUSED | ENDED
    scheduled_for = Column(DateTime, nullable=True)
    created_by = Column(String(150), nullable=True)
    created_at = Column(DateTime, default=_utc_now, nullable=False, index=True)
    updated_at = Column(DateTime, default=_utc_now, onupdate=_utc_now)


class BroadcastReadReceipt(Base):
    """Per-shop read/acknowledgment receipts for platform broadcasts."""
    __tablename__ = "broadcast_read_receipts"

    id = Column(Integer, primary_key=True, index=True)
    broadcast_id = Column(Integer, ForeignKey("platform_broadcasts.id", ondelete="CASCADE"), nullable=False, index=True)
    shop_id = Column(Integer, ForeignKey("shop_settings.id"), nullable=False, index=True)
    acknowledged_at = Column(DateTime, default=_utc_now, nullable=False)

    __table_args__ = (
        Index("uq_broadcast_shop_receipt", "broadcast_id", "shop_id", unique=True),
    )


class PlatformSystemConfig(Base):
    """Global platform control-plane configuration flags (e.g. MFA-gated Maintenance Mode)."""
    __tablename__ = "platform_system_configs"

    key = Column(String(80), primary_key=True)
    value_json = Column(Text, nullable=False, default="{}")
    updated_by = Column(String(150), nullable=True)
    updated_at = Column(DateTime, default=_utc_now, onupdate=_utc_now, nullable=False)






