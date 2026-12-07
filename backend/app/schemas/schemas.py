import re
from pydantic import BaseModel, Field, field_validator, model_validator
from typing import Optional, List, Any, Dict
from datetime import datetime, date
from decimal import Decimal
from app.models.models import (
    UserRole, UnitType, PaymentMethod,
    InventoryTxType, ExpenseCategory, AuditAction
)
from app.utils.helpers import (
    sanitize_text,
    sanitize_code,
    validate_phone,
    validate_pincode,
    validate_ifsc,
    validate_gstin,
    resolve_trade_name,
)

_ERR_SELLING_PRICE_NEGATIVE = "Selling price cannot be negative"
_ERR_PURCHASE_PRICE_NEGATIVE = "Purchase price cannot be negative"

# ─── Auth ────────────────────────────────────────────────────────────────────

class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=100)
    password: str = Field(..., min_length=1, max_length=200)
    captcha_token: str = Field(..., min_length=10, description="Cryptographically signed server CAPTCHA token")
    captcha_code: str = Field(..., min_length=6, max_length=6, description="6-character CAPTCHA code")
    shop_account_id: Optional[str] = Field(
        default=None,
        max_length=100,
        description="Optional Shop Account ID (e.g. SHOP-00001) or shop alias for staff login",
    )

    @field_validator("username")
    @classmethod
    def clean_username(cls, v: str) -> str:
        cleaned = sanitize_text(v, max_length=100)
        if not cleaned:
            raise ValueError("Username is required")
        return cleaned

    @field_validator("captcha_code")
    @classmethod
    def clean_captcha_code(cls, v: str) -> str:
        cleaned = "".join(ch for ch in (v or "").strip().upper() if ch.isalnum())
        if len(cleaned) != 6:
            raise ValueError("CAPTCHA code must be exactly 6 alphanumeric characters")
        return cleaned

class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user_id: int
    username: str
    name: str
    email: Optional[str] = None
    phone: Optional[str] = None
    shop_name: Optional[str] = None
    role: UserRole
    subscription_status: Optional[str] = "ACTIVE"
    credentials: Optional[dict] = None
    module_permissions: Optional[Dict[str, bool]] = None

class UserCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    username: str = Field(..., min_length=3, max_length=50)
    password: str = Field(..., min_length=6, max_length=128)
    email: Optional[str] = None
    phone: Optional[str] = None
    role: UserRole = UserRole.STAFF
    module_permissions: Optional[Dict[str, bool]] = None

    @model_validator(mode="after")
    def sanitize_user_create(self) -> "UserCreate":
        self.name = sanitize_text(self.name, 100) or ""
        self.username = (sanitize_code(self.username, 50) or "").lower()
        if len(self.username) < 3:
            raise ValueError("Username must be at least 3 characters")
        self.email = sanitize_text(self.email, 150) if (self.email and self.email.strip()) else None
        self.phone = validate_phone(self.phone) if (self.phone and self.phone.strip()) else None
        return self


class UserUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    username: Optional[str] = Field(default=None, min_length=3, max_length=50)
    password: Optional[str] = Field(default=None, max_length=128)
    email: Optional[str] = Field(default=None, max_length=150)
    phone: Optional[str] = Field(default=None, max_length=20)
    role: Optional[UserRole] = Field(default=None)
    is_active: Optional[bool] = Field(default=None)
    module_permissions: Optional[Dict[str, bool]] = None

    @model_validator(mode="after")
    def sanitize_user_update(self) -> "UserUpdate":
        if self.name is not None:
            self.name = sanitize_text(self.name, 100) or ""
        if self.username is not None:
            self.username = (sanitize_code(self.username, 50) or "").lower()
            if len(self.username) < 3:
                raise ValueError("Username must be at least 3 characters")
        if self.password is not None:
            cleaned_pwd = self.password.strip()
            if cleaned_pwd and len(cleaned_pwd) < 6:
                raise ValueError("Password must be at least 6 characters")
            self.password = cleaned_pwd if cleaned_pwd else None
        if self.email is not None:
            self.email = sanitize_text(self.email, 150) if self.email.strip() else None
        if self.phone is not None:
            self.phone = validate_phone(self.phone) if self.phone.strip() else None
        return self


class UserResponse(BaseModel):
    id: int
    name: str
    username: str
    email: Optional[str] = None
    phone: Optional[str] = None
    role: UserRole
    shop_id: Optional[int] = None
    shop_account_id: Optional[str] = None
    subscription_status: Optional[str] = "ACTIVE"
    is_active: bool
    module_permissions: Optional[Dict[str, bool]] = None
    created_at: datetime

    class Config:
        from_attributes = True


class ShopRegistrationRequest(BaseModel):
    # Owner credentials
    owner_name: str = Field(..., min_length=1, max_length=100)
    username: str = Field(..., min_length=3, max_length=50)
    password: str = Field(..., min_length=6, max_length=128)
    email: Optional[str] = None
    phone: Optional[str] = None
    captcha_token: str = Field(..., min_length=10, description="Cryptographically signed server CAPTCHA token")
    captcha_code: str = Field(..., min_length=6, max_length=6, description="6-character CAPTCHA code")

    # Shop Info
    shop_name: str = Field(..., min_length=2, max_length=200)
    proprietor_name: Optional[str] = None
    address_line1: Optional[str] = None
    address_line2: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    pincode: Optional[str] = None
    gstin: Optional[str] = None
    fertilizer_license_no: Optional[str] = None
    pesticide_license_no: Optional[str] = None
    seed_license_no: Optional[str] = None
    bank_name: Optional[str] = None
    bank_account_no: Optional[str] = None
    bank_ifsc: Optional[str] = None
    bank_branch: Optional[str] = None
    upi_id: Optional[str] = None
    default_gst_rate: Optional[Decimal] = Decimal("18.00")
    invoice_prefix: Optional[str] = "INV"

    @field_validator("captcha_code")
    @classmethod
    def clean_register_captcha_code(cls, v: str) -> str:
        cleaned = "".join(ch for ch in (v or "").strip().upper() if ch.isalnum())
        if len(cleaned) != 6:
            raise ValueError("CAPTCHA code must be exactly 6 alphanumeric characters")
        return cleaned

    @model_validator(mode="after")
    def sanitize_registration(self) -> "ShopRegistrationRequest":
        self.owner_name = sanitize_text(self.owner_name, 100) or ""
        self.username = sanitize_code(self.username, 50) or ""
        self.shop_name = sanitize_text(self.shop_name, 200) or ""
        if len(self.shop_name) < 2:
            raise ValueError("Shop name must be at least 2 characters")
        self.proprietor_name = sanitize_text(self.proprietor_name, 150)
        self.address_line1 = sanitize_text(self.address_line1, 250)
        self.address_line2 = sanitize_text(self.address_line2, 250)
        self.city = sanitize_text(self.city, 100)
        self.state = sanitize_text(self.state, 100)
        self.phone = validate_phone(self.phone) if self.phone else None
        self.pincode = validate_pincode(self.pincode) if self.pincode else None
        self.gstin = validate_gstin(self.gstin) if self.gstin else None
        self.fertilizer_license_no = sanitize_code(self.fertilizer_license_no, 100)
        self.pesticide_license_no = sanitize_code(self.pesticide_license_no, 100)
        self.seed_license_no = sanitize_code(self.seed_license_no, 100)
        self.bank_name = sanitize_text(self.bank_name, 150)
        self.bank_account_no = sanitize_code(self.bank_account_no, 40)
        self.bank_ifsc = validate_ifsc(self.bank_ifsc) if self.bank_ifsc else None
        self.bank_branch = sanitize_text(self.bank_branch, 150)
        self.upi_id = sanitize_text(self.upi_id, 100)
        self.invoice_prefix = (sanitize_code(self.invoice_prefix, 10, uppercase=True) or "INV")
        return self


class RegistrationResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user_id: int
    username: str
    name: str
    email: Optional[str] = None
    phone: Optional[str] = None
    role: UserRole
    shop_name: str
    subscription_status: str
    credentials: dict


class SubscriptionPaymentRequest(BaseModel):
    plan_id: str
    plan_name: str
    amount: float
    payment_method: str = "UPI"
    payment_ref: str


class SubscriptionWebhookRequest(BaseModel):
    shop_id: int = Field(..., gt=0)
    payment_ref: str = Field(..., min_length=3, max_length=128)
    plan_name: str = Field(default="Standard", max_length=100)
    event: str = Field(default="payment.captured", max_length=64)



class ForgotPasswordRequest(BaseModel):
    identifier: str


class VerifyOtpRequest(BaseModel):
    identifier: str
    otp_code: str = Field(..., min_length=6, max_length=64)


class ResetPasswordRequest(BaseModel):
    identifier: str
    reset_token: str
    new_password: str = Field(..., min_length=6)


class GoogleAuthRequest(BaseModel):
    credential: str = Field(..., description="Google ID Token JWT returned by Google Identity Services or OAuth2 token")
    mode: Optional[str] = Field(
        default="auto",
        description="Auth flow intent: 'login' (do not auto-create), 'preflight' (check availability), 'register', or 'auto'",
    )
    owner_name: Optional[str] = Field(default=None, max_length=100, description="Owner / proprietor full name")
    username: Optional[str] = Field(default=None, max_length=50, description="Optional custom master username")
    password: Optional[str] = Field(default=None, max_length=128, description="Password for hybrid Google + email/password login")
    phone: Optional[str] = Field(default=None, max_length=20, description="Contact mobile phone number")
    shop_name: Optional[str] = Field(default=None, max_length=200, description="Shop / business name")
    proprietor_name: Optional[str] = Field(default=None, max_length=150, description="Proprietor display name on invoices")
    address_line1: Optional[str] = Field(default=None, max_length=250)
    address_line2: Optional[str] = Field(default=None, max_length=250)
    city: Optional[str] = Field(default=None, max_length=100)
    state: Optional[str] = Field(default=None, max_length=100)
    pincode: Optional[str] = Field(default=None, max_length=10)
    gstin: Optional[str] = Field(default=None, max_length=20, description="Optional GSTIN")
    invoice_prefix: Optional[str] = Field(default=None, max_length=10)
    fertilizer_license_no: Optional[str] = Field(default=None, max_length=100)
    pesticide_license_no: Optional[str] = Field(default=None, max_length=100)
    seed_license_no: Optional[str] = Field(default=None, max_length=100)
    bank_name: Optional[str] = Field(default=None, max_length=150)
    bank_account_no: Optional[str] = Field(default=None, max_length=40)
    bank_ifsc: Optional[str] = Field(default=None, max_length=20)
    bank_branch: Optional[str] = Field(default=None, max_length=150)
    upi_id: Optional[str] = Field(default=None, max_length=100)
    default_gst_rate: Optional[Decimal] = Field(default=None)

    @model_validator(mode="after")
    def sanitize_google_registration(self) -> "GoogleAuthRequest":
        self.owner_name = sanitize_text(self.owner_name, 100) if self.owner_name else None
        self.username = sanitize_code(self.username, 50) if self.username else None
        self.shop_name = sanitize_text(self.shop_name, 200) if self.shop_name else None
        self.proprietor_name = sanitize_text(self.proprietor_name, 150) if self.proprietor_name else None
        self.address_line1 = sanitize_text(self.address_line1, 250) if self.address_line1 else None
        self.address_line2 = sanitize_text(self.address_line2, 250) if self.address_line2 else None
        self.city = sanitize_text(self.city, 100) if self.city else None
        self.state = sanitize_text(self.state, 100) if self.state else None
        self.phone = validate_phone(self.phone) if (self.phone and self.phone.strip()) else None
        self.pincode = validate_pincode(self.pincode) if (self.pincode and self.pincode.strip()) else None
        self.gstin = validate_gstin(self.gstin) if (self.gstin and self.gstin.strip()) else None
        self.invoice_prefix = (
            sanitize_code(self.invoice_prefix, 10, uppercase=True)
            if (self.invoice_prefix and self.invoice_prefix.strip())
            else None
        )
        self.fertilizer_license_no = sanitize_code(self.fertilizer_license_no, 100) if self.fertilizer_license_no else None
        self.pesticide_license_no = sanitize_code(self.pesticide_license_no, 100) if self.pesticide_license_no else None
        self.seed_license_no = sanitize_code(self.seed_license_no, 100) if self.seed_license_no else None
        self.bank_name = sanitize_text(self.bank_name, 150) if self.bank_name else None
        self.bank_account_no = sanitize_code(self.bank_account_no, 40) if self.bank_account_no else None
        self.bank_ifsc = validate_ifsc(self.bank_ifsc) if (self.bank_ifsc and self.bank_ifsc.strip()) else None
        self.bank_branch = sanitize_text(self.bank_branch, 150) if self.bank_branch else None
        self.upi_id = sanitize_text(self.upi_id, 100) if self.upi_id else None
        return self



# ─── Shop Settings ───────────────────────────────────────────────────────────

_ALLOWED_INVOICE_TEMPLATES = {"CLASSIC_GST", "MODERN_CORPORATE", "COMPACT_RETAIL", "THERMAL_80MM"}


class ShopSettingsUpdate(BaseModel):
    shop_name: Optional[str] = None
    proprietor_name: Optional[str] = None
    address: Optional[str] = None
    address_line1: Optional[str] = None
    address_line2: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    pincode: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    gstin: Optional[str] = None
    fertilizer_license_no: Optional[str] = None
    pesticide_license_no: Optional[str] = None
    seed_license_no: Optional[str] = None
    bank_name: Optional[str] = None
    bank_account_no: Optional[str] = None
    bank_ifsc: Optional[str] = None
    bank_branch: Optional[str] = None
    upi_id: Optional[str] = None
    invoice_prefix: Optional[str] = None
    default_gst_rate: Optional[Decimal] = None
    currency: Optional[str] = None
    thermal_print: Optional[bool] = None
    logo_path: Optional[str] = None
    terms_conditions: Optional[str] = None
    invoice_template: Optional[str] = None
    invoice_accent_color: Optional[str] = None
    invoice_header_tagline: Optional[str] = None
    invoice_footer_note: Optional[str] = None
    invoice_signature_label: Optional[str] = None
    invoice_show_logo: Optional[bool] = None
    invoice_show_licenses: Optional[bool] = None
    invoice_show_bank_details: Optional[bool] = None
    invoice_show_batch_expiry: Optional[bool] = None
    invoice_show_hsn: Optional[bool] = None
    whatsapp_auto_send_invoice: Optional[bool] = None
    whatsapp_phone_number_id: Optional[str] = None
    whatsapp_access_token: Optional[str] = None
    whatsapp_api_version: Optional[str] = None

    @model_validator(mode="after")
    def sanitize_settings(self) -> "ShopSettingsUpdate":
        if self.shop_name is not None:
            self.shop_name = sanitize_text(self.shop_name, 200)
            if not self.shop_name or len(self.shop_name) < 2:
                raise ValueError("Shop name must be at least 2 characters")
        if self.proprietor_name is not None:
            self.proprietor_name = sanitize_text(self.proprietor_name, 150)
        if self.address is not None:
            self.address = sanitize_text(self.address, 500, allow_newlines=True)
        if self.address_line1 is not None:
            self.address_line1 = sanitize_text(self.address_line1, 250)
        if self.address_line2 is not None:
            self.address_line2 = sanitize_text(self.address_line2, 250)
        if self.city is not None:
            self.city = sanitize_text(self.city, 100)
        if self.state is not None:
            self.state = sanitize_text(self.state, 100)
        if self.pincode:
            self.pincode = validate_pincode(self.pincode)
        if self.phone:
            self.phone = validate_phone(self.phone)
        if self.gstin:
            self.gstin = validate_gstin(self.gstin)
        if self.bank_ifsc:
            self.bank_ifsc = validate_ifsc(self.bank_ifsc)
        if self.invoice_prefix is not None:
            self.invoice_prefix = sanitize_code(self.invoice_prefix, 10, uppercase=True) or "INV"
        if self.terms_conditions is not None:
            self.terms_conditions = sanitize_text(self.terms_conditions, 2000, allow_newlines=True)
        if self.invoice_template is not None:
            tpl = (self.invoice_template or "").strip().upper()
            self.invoice_template = tpl if tpl in _ALLOWED_INVOICE_TEMPLATES else "CLASSIC_GST"
        if self.invoice_accent_color is not None:
            raw_color = (self.invoice_accent_color or "").strip()
            if re.fullmatch(r"#[0-9a-fA-F]{6}", raw_color):
                self.invoice_accent_color = raw_color.lower()
            else:
                self.invoice_accent_color = "#15803d"
        if self.invoice_header_tagline is not None:
            self.invoice_header_tagline = sanitize_text(self.invoice_header_tagline, 250)
        if self.invoice_footer_note is not None:
            self.invoice_footer_note = sanitize_text(self.invoice_footer_note, 300)
        if self.invoice_signature_label is not None:
            self.invoice_signature_label = sanitize_text(self.invoice_signature_label, 120) or "Authorized Signatory"
        if self.whatsapp_phone_number_id is not None:
            self.whatsapp_phone_number_id = sanitize_code(self.whatsapp_phone_number_id, 100) or None
        if self.whatsapp_access_token is not None:
            self.whatsapp_access_token = self.whatsapp_access_token.strip()[:500] or None
        if self.whatsapp_api_version is not None:
            self.whatsapp_api_version = sanitize_code(self.whatsapp_api_version, 20) or "v21.0"
        return self

class ShopSettingsResponse(BaseModel):
    id: int
    shop_name: str
    proprietor_name: Optional[str] = None
    address: Optional[str] = None
    address_line1: Optional[str] = None
    address_line2: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    pincode: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    gstin: Optional[str] = None
    fertilizer_license_no: Optional[str] = None
    pesticide_license_no: Optional[str] = None
    seed_license_no: Optional[str] = None
    bank_name: Optional[str] = None
    bank_account_no: Optional[str] = None
    bank_ifsc: Optional[str] = None
    bank_branch: Optional[str] = None
    upi_id: Optional[str] = None
    invoice_prefix: str
    invoice_counter: int
    default_gst_rate: Decimal
    currency: str
    thermal_print: bool
    logo_path: Optional[str] = None
    terms_conditions: Optional[str] = None
    invoice_template: Optional[str] = "CLASSIC_GST"
    invoice_accent_color: Optional[str] = "#15803d"
    invoice_header_tagline: Optional[str] = None
    invoice_footer_note: Optional[str] = "Thank you for your business! Visit again."
    invoice_signature_label: Optional[str] = "Authorized Signatory"
    invoice_show_logo: Optional[bool] = True
    invoice_show_licenses: Optional[bool] = True
    invoice_show_bank_details: Optional[bool] = True
    invoice_show_batch_expiry: Optional[bool] = True
    invoice_show_hsn: Optional[bool] = True
    subscription_status: Optional[str] = "ACTIVE"
    whatsapp_auto_send_invoice: Optional[bool] = True
    whatsapp_phone_number_id: Optional[str] = None
    whatsapp_api_version: Optional[str] = "v21.0"
    whatsapp_token_configured: Optional[bool] = False

    class Config:
        from_attributes = True


# ─── Products ────────────────────────────────────────────────────────────────

_DEFAULT_CATEGORY = "Fertilizer"


def _sanitize_category_attributes(attrs: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Sanitize dynamic category-specific compliance attributes."""
    if attrs is None or not isinstance(attrs, dict):
        return None
    cleaned: Dict[str, Any] = {}
    for raw_key, raw_val in list(attrs.items())[:20]:
        key = sanitize_code(str(raw_key), 60)
        if not key:
            continue
        if raw_val is None:
            continue
        if isinstance(raw_val, (int, float, bool)):
            cleaned[key] = raw_val
        else:
            val_str = sanitize_text(str(raw_val), 200)
            if val_str:
                cleaned[key] = val_str
    return cleaned


def _sanitize_variants_list(variants: Optional[List[Dict[str, Any]]]) -> Optional[List[Dict[str, Any]]]:
    """Validate and sanitize packaging variants so negative prices/stock or oversized strings cannot be injected."""
    if variants is None:
        return None
    cleaned_list: List[Dict[str, Any]] = []
    for raw_v in variants[:50]:
        if not isinstance(raw_v, dict):
            continue
        unit_size = Decimal(str(raw_v.get("unit_size", 1) or 1))
        if unit_size <= Decimal("0"):
            raise ValueError("Variant unit_size must be greater than 0")
        p_price = Decimal(str(raw_v.get("purchase_price", raw_v.get("cost_price", 0)) or 0))
        s_price = Decimal(str(raw_v.get("selling_price", 0) or 0))
        mrp_val = Decimal(str(raw_v.get("mrp", s_price) or 0))
        stock_val = Decimal(str(raw_v.get("stock", 0) or 0))
        if p_price < Decimal("0") or s_price < Decimal("0") or mrp_val < Decimal("0") or stock_val < Decimal("0"):
            raise ValueError("Variant prices and stock cannot be negative")
        item: Dict[str, Any] = {
            "unit_size": unit_size,
            "unit": sanitize_text(str(raw_v.get("unit") or "Bags"), 30) or "Bags",
            "purchase_price": p_price,
            "selling_price": s_price,
            "mrp": mrp_val,
            "stock": stock_val,
        }
        v_name = sanitize_text(str(raw_v.get("variant_name") or ""), 100)
        if v_name:
            item["variant_name"] = v_name
        v_bc = sanitize_code(str(raw_v.get("barcode") or ""), 100)
        if v_bc:
            item["barcode"] = v_bc
        cleaned_list.append(item)
    return cleaned_list


def _coerce_numeric_net_content(raw: Any) -> Any:
    """Allow numeric or string values like '50 Kg' / '500 ml' for Product.net_content (SC8)."""
    if raw is None or isinstance(raw, (int, float, Decimal)):
        return raw
    s = str(raw).strip()
    if not s:
        return None
    import re
    m = re.search(r"\d+(?:\.\d+)?", s)
    return Decimal(m.group(0)) if m else None


class ProductCreate(BaseModel):
    product_code: Optional[str] = None
    product_name: str = Field(..., min_length=1, max_length=200)
    name: Optional[str] = None
    company_name: Optional[str] = None
    trade_name: Optional[str] = None
    category: Optional[str] = None
    net_content: Optional[Decimal] = None
    unit: Any = "Bags"
    purchase_price: Decimal = Decimal("0")
    cost_price: Optional[Decimal] = None
    selling_price: Decimal = Decimal("0")
    mrp: Optional[Decimal] = None
    gst_rate: Optional[Decimal] = None
    manufacture_date: Optional[str] = None  # YYYY-MM or YYYY-MM-DD
    expiry_date: Optional[str] = None        # YYYY-MM or YYYY-MM-DD
    batch_number: Optional[str] = None
    hsn_code: Optional[str] = None
    barcode: Optional[str] = None
    category_attributes: Optional[Dict[str, Any]] = None
    variants: Optional[List[Dict[str, Any]]] = None
    current_stock: Decimal = Decimal("0")
    minimum_stock: Decimal = Decimal("5")
    min_stock_level: Optional[Decimal] = None

    @model_validator(mode="before")
    @classmethod
    def normalize_product_create_aliases(cls, data: Any) -> Any:
        if isinstance(data, dict):
            data = dict(data)
            if not data.get("product_name") and data.get("name"):
                data["product_name"] = data["name"]
            if data.get("purchase_price") is None and data.get("cost_price") is not None:
                data["purchase_price"] = data["cost_price"]
            if data.get("minimum_stock") is None and data.get("min_stock_level") is not None:
                data["minimum_stock"] = data["min_stock_level"]
            if "net_content" in data:
                data["net_content"] = _coerce_numeric_net_content(data.get("net_content"))
        return data

    @model_validator(mode="after")
    def sanitize_and_validate_product(self) -> "ProductCreate":
        from app.utils.stock_sync import normalize_category_name, resolve_category_gst_rate

        self.product_name = sanitize_text(self.product_name or self.name, 200) or ""
        if not self.product_name:
            raise ValueError("Product name cannot be empty")
        self.name = self.product_name
        self.company_name = sanitize_text(self.company_name, 200)
        raw_cat = sanitize_text(self.category, 100) or _DEFAULT_CATEGORY
        self.category = normalize_category_name(raw_cat)
        if self.gst_rate is None:
            self.gst_rate = resolve_category_gst_rate(self.category)
        self.trade_name = resolve_trade_name(self.product_name, self.company_name, self.trade_name)
        self.product_code = sanitize_code(self.product_code, 50, uppercase=True) if self.product_code else None
        self.batch_number = sanitize_code(self.batch_number, 100) if self.batch_number else None
        self.hsn_code = sanitize_code(self.hsn_code, 50) if self.hsn_code else None
        self.barcode = sanitize_code(self.barcode, 100) if self.barcode else None
        self.manufacture_date = sanitize_code(self.manufacture_date, 10) if self.manufacture_date else None
        self.expiry_date = sanitize_code(self.expiry_date, 10) if self.expiry_date else None
        self.category_attributes = _sanitize_category_attributes(self.category_attributes)
        self.variants = _sanitize_variants_list(self.variants)
        if self.selling_price < Decimal("0"):
            raise ValueError(_ERR_SELLING_PRICE_NEGATIVE)
        if self.purchase_price < Decimal("0"):
            raise ValueError(_ERR_PURCHASE_PRICE_NEGATIVE)
        if self.cost_price is not None and self.cost_price < Decimal("0"):
            raise ValueError("Cost price cannot be negative")
        if self.mrp is not None and self.mrp < Decimal("0"):
            raise ValueError("MRP cannot be negative")
        if self.gst_rate < Decimal("0") or self.gst_rate > Decimal("100"):
            raise ValueError("GST rate must be between 0% and 100%")
        if self.current_stock < Decimal("0"):
            raise ValueError("Initial stock cannot be negative")
        if self.minimum_stock < Decimal("0"):
            raise ValueError("Minimum stock alert level cannot be negative")
        return self

class ProductUpdate(BaseModel):
    product_code: Optional[str] = None
    product_name: Optional[str] = None
    name: Optional[str] = None
    company_name: Optional[str] = None
    trade_name: Optional[str] = None
    category: Optional[str] = None
    net_content: Optional[Decimal] = None
    unit: Optional[Any] = None
    purchase_price: Optional[Decimal] = None
    cost_price: Optional[Decimal] = None
    selling_price: Optional[Decimal] = None
    mrp: Optional[Decimal] = None
    gst_rate: Optional[Decimal] = None
    manufacture_date: Optional[str] = None
    expiry_date: Optional[str] = None
    batch_number: Optional[str] = None
    hsn_code: Optional[str] = None
    barcode: Optional[str] = None
    category_attributes: Optional[Dict[str, Any]] = None
    variants: Optional[List[Dict[str, Any]]] = None
    minimum_stock: Optional[Decimal] = None
    min_stock_level: Optional[Decimal] = None
    current_stock: Optional[Decimal] = None
    is_active: Optional[bool] = None

    @model_validator(mode="before")
    @classmethod
    def normalize_product_update_aliases(cls, data: Any) -> Any:
        if isinstance(data, dict):
            data = dict(data)
            if "product_name" not in data and data.get("name") is not None:
                data["product_name"] = data["name"]
            if "purchase_price" not in data and data.get("cost_price") is not None:
                data["purchase_price"] = data["cost_price"]
            if "minimum_stock" not in data and data.get("min_stock_level") is not None:
                data["minimum_stock"] = data["min_stock_level"]
            if "net_content" in data:
                data["net_content"] = _coerce_numeric_net_content(data.get("net_content"))
        return data

    @model_validator(mode="after")
    def sanitize_product_update(self) -> "ProductUpdate":
        if self.product_code is not None:
            self.product_code = sanitize_code(self.product_code, 50, uppercase=True) or None
        if self.product_name is not None:
            self.product_name = sanitize_text(self.product_name, 200)
        if self.name is not None:
            self.name = sanitize_text(self.name, 200)
        if self.company_name is not None:
            self.company_name = sanitize_text(self.company_name, 200)
        if self.category is not None:
            from app.utils.stock_sync import normalize_category_name

            raw_cat = sanitize_text(self.category, 100) or _DEFAULT_CATEGORY
            self.category = normalize_category_name(raw_cat)
        if self.trade_name is not None:
            self.trade_name = sanitize_text(self.trade_name, 200)
        if self.batch_number is not None:
            self.batch_number = sanitize_code(self.batch_number, 100)
        if self.hsn_code is not None:
            self.hsn_code = sanitize_code(self.hsn_code, 50)
        if self.manufacture_date is not None:
            self.manufacture_date = sanitize_code(self.manufacture_date, 10) or None
        if self.expiry_date is not None:
            self.expiry_date = sanitize_code(self.expiry_date, 10) or None
        if self.category_attributes is not None:
            self.category_attributes = _sanitize_category_attributes(self.category_attributes)
        if self.variants is not None:
            self.variants = _sanitize_variants_list(self.variants)
        if self.selling_price is not None and self.selling_price < Decimal("0"):
            raise ValueError(_ERR_SELLING_PRICE_NEGATIVE)
        if self.purchase_price is not None and self.purchase_price < Decimal("0"):
            raise ValueError(_ERR_PURCHASE_PRICE_NEGATIVE)
        if self.cost_price is not None and self.cost_price < Decimal("0"):
            raise ValueError("Cost price cannot be negative")
        return self

class ProductBatchResponse(BaseModel):
    id: int
    product_id: int
    batch_number: str
    trade_name: Optional[str] = None
    company_name: Optional[str] = None
    manufacture_date: Optional[str] = None
    expiry_date: Optional[str] = None
    purchase_price: Decimal = Decimal("0")
    selling_price: Decimal = Decimal("0")
    mrp: Optional[Decimal] = None
    current_stock: Decimal = Decimal("0")
    is_active: bool = True

    class Config:
        from_attributes = True

class ProductResponse(BaseModel):
    id: int
    product_code: Optional[str] = None
    product_name: str
    name: Optional[str] = None
    company_name: Optional[str] = None
    trade_name: Optional[str] = None
    category: Optional[str] = None
    net_content: Optional[Decimal] = None
    unit: Any = "Bags"
    purchase_price: Decimal = Decimal("0")
    cost_price: Optional[Decimal] = None
    base_selling_price: Optional[Decimal] = None
    selling_price: Decimal = Decimal("0")
    price_list_id: Optional[int] = None
    price_list_name: Optional[str] = None
    mrp: Optional[Decimal] = None
    gst_rate: Decimal = Decimal("0")
    manufacture_date: Optional[str] = None
    expiry_date: Optional[str] = None
    batch_number: Optional[str] = None
    hsn_code: Optional[str] = None
    barcode: Optional[str] = None
    category_attributes: Optional[Dict[str, Any]] = None
    variants: Optional[List[Dict[str, Any]]] = None
    batches: Optional[List[ProductBatchResponse]] = None
    current_stock: Decimal = Decimal("0")
    minimum_stock: Decimal = Decimal("5")
    min_stock_level: Optional[Decimal] = None
    is_active: bool = True


# ─── Price Lists (Discount & Price Increase) ─────────────────────────────────

class PriceListCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    description: Optional[str] = None
    adjustment_type: str = Field(..., description="'DISCOUNT' or 'INCREMENT'")
    calculation_mode: str = Field("PERCENTAGE", description="'PERCENTAGE' or 'FIXED'")
    adjustment_value: Decimal = Field(..., gt=0)
    is_active: bool = True
    apply_to_all: bool = False
    product_ids: Optional[List[int]] = None

    @model_validator(mode="after")
    def validate_price_list(self) -> "PriceListCreate":
        self.name = sanitize_text(self.name, 150) or ""
        if len(self.name) < 2:
            raise ValueError("Price list name must be at least 2 characters")
        self.description = sanitize_text(self.description, 500) if self.description else None
        adj_type = (self.adjustment_type or "").strip().upper()
        if adj_type not in {"DISCOUNT", "INCREMENT"}:
            raise ValueError("adjustment_type must be 'DISCOUNT' or 'INCREMENT'")
        self.adjustment_type = adj_type

        calc_mode = (self.calculation_mode or "PERCENTAGE").strip().upper()
        if calc_mode not in {"PERCENTAGE", "FIXED"}:
            raise ValueError("calculation_mode must be 'PERCENTAGE' or 'FIXED'")
        self.calculation_mode = calc_mode

        if self.adjustment_value <= Decimal("0"):
            raise ValueError("Adjustment value must be greater than 0")
        if self.adjustment_type == "DISCOUNT" and self.calculation_mode == "PERCENTAGE" and self.adjustment_value >= Decimal("100"):
            raise ValueError("Percentage discount must be less than 100%")
        return self


class PriceListUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    adjustment_type: Optional[str] = None
    calculation_mode: Optional[str] = None
    adjustment_value: Optional[Decimal] = None
    is_active: Optional[bool] = None

    @model_validator(mode="after")
    def validate_price_list_update(self) -> "PriceListUpdate":
        if self.name is not None:
            self.name = sanitize_text(self.name, 150)
            if not self.name or len(self.name) < 2:
                raise ValueError("Price list name must be at least 2 characters")
        if self.description is not None:
            self.description = sanitize_text(self.description, 500)
        if self.adjustment_type is not None:
            adj_type = self.adjustment_type.strip().upper()
            if adj_type not in {"DISCOUNT", "INCREMENT"}:
                raise ValueError("adjustment_type must be 'DISCOUNT' or 'INCREMENT'")
            self.adjustment_type = adj_type
        if self.calculation_mode is not None:
            calc_mode = self.calculation_mode.strip().upper()
            if calc_mode not in {"PERCENTAGE", "FIXED"}:
                raise ValueError("calculation_mode must be 'PERCENTAGE' or 'FIXED'")
            self.calculation_mode = calc_mode
        if self.adjustment_value is not None and self.adjustment_value <= Decimal("0"):
            raise ValueError("Adjustment value must be greater than 0")
        return self


class PriceListAssignRequest(BaseModel):
    apply_to_all: bool = False
    product_ids: List[int] = Field(default_factory=list)


class PriceListUnassignRequest(BaseModel):
    unassign_all: bool = False
    product_ids: List[int] = Field(default_factory=list)

class ProductRefillRequest(BaseModel):
    product_id: int
    additional_quantity: Optional[Decimal] = None
    quantity: Optional[Decimal] = None
    unit: Optional[str] = None
    company_name: Optional[str] = None
    trade_name: Optional[str] = None
    purchase_price: Optional[Decimal] = None
    selling_price: Optional[Decimal] = None
    mrp: Optional[Decimal] = None
    new_batch_number: Optional[str] = None
    batch_number: Optional[str] = None
    manufacture_date: Optional[str] = None
    new_expiry_date: Optional[str] = None
    expiry_date: Optional[str] = None
    supplier_name: Optional[str] = None
    invoice_number: Optional[str] = None
    notes: Optional[str] = None
    idempotency_key: Optional[str] = None

    @model_validator(mode='before')
    @classmethod
    def normalize_refill_payload(cls, data: Any) -> Any:
        if isinstance(data, dict):
            # Support both quantity and additional_quantity
            qty = data.get('additional_quantity') if data.get('additional_quantity') is not None else data.get('quantity')
            if qty is not None:
                data['additional_quantity'] = qty
                data['quantity'] = qty
            # Support both batch_number and new_batch_number
            batch = data.get('new_batch_number') or data.get('batch_number')
            if batch is not None:
                data['new_batch_number'] = batch
                data['batch_number'] = batch
            # Support both expiry_date and new_expiry_date
            exp = data.get('new_expiry_date') or data.get('expiry_date')
            if exp is not None:
                data['new_expiry_date'] = exp
                data['expiry_date'] = exp
        return data

    @model_validator(mode='after')
    def validate_quantities(self) -> 'ProductRefillRequest':
        qty = self.additional_quantity if self.additional_quantity is not None else self.quantity
        if qty is None or qty <= Decimal("0"):
            raise ValueError("Refill inward quantity must be greater than 0")
        if self.additional_quantity is None:
            self.additional_quantity = qty
        if self.quantity is None:
            self.quantity = qty
        if self.purchase_price is not None and self.purchase_price < Decimal("0"):
            raise ValueError(_ERR_PURCHASE_PRICE_NEGATIVE)
        if self.selling_price is not None and self.selling_price < Decimal("0"):
            raise ValueError(_ERR_SELLING_PRICE_NEGATIVE)
        if self.mrp is not None and self.mrp < Decimal("0"):
            raise ValueError("MRP cannot be negative")
        self.company_name = sanitize_text(self.company_name, 200) if self.company_name else None
        self.trade_name = sanitize_text(self.trade_name, 200) if self.trade_name else None
        self.new_batch_number = sanitize_code(self.new_batch_number, 100) if self.new_batch_number else None
        self.batch_number = self.new_batch_number
        self.supplier_name = sanitize_text(self.supplier_name, 200) if self.supplier_name else None
        self.invoice_number = sanitize_code(self.invoice_number, 100) if self.invoice_number else None
        self.notes = sanitize_text(self.notes, 500) if self.notes else None
        return self

class ProductSearchResult(BaseModel):
    id: int
    product_name: str
    name: Optional[str] = None
    company_name: Optional[str] = None
    trade_name: Optional[str] = None
    category: Optional[str] = None
    net_content: Optional[Decimal] = None
    unit: Any = "Bags"
    selling_price: Decimal = Decimal("0")
    cost_price: Optional[Decimal] = None
    gst_rate: Decimal = Decimal("0")
    current_stock: Decimal = Decimal("0")
    expiry_date: Optional[str] = None
    batch_number: Optional[str] = None
    category_attributes: Optional[Dict[str, Any]] = None

    class Config:
        from_attributes = True


# ─── Sales ───────────────────────────────────────────────────────────────────

class SaleItemCreate(BaseModel):
    product_id: Optional[int] = None
    batch_id: Optional[int] = None
    batch_number: Optional[str] = None
    product_name: str
    company_name: Optional[str] = None
    trade_name: Optional[str] = None
    net_content: Optional[str] = None
    quantity: Decimal = Field(..., gt=0)
    price: Optional[Decimal] = None
    unit_price: Optional[Decimal] = None
    gst_rate: Decimal = Field(default=Decimal("0"), ge=0, le=100)
    manufacture_date: Optional[str] = None
    expiry_date: Optional[str] = None
    hsn_code: Optional[str] = None
    unit: Optional[str] = None
    mrp: Optional[Decimal] = None
    discount_percent: Optional[Decimal] = Field(default=Decimal("0"), ge=0, le=100)
    discount_amount: Optional[Decimal] = None
    taxable_amount: Optional[Decimal] = None
    cgst_amount: Optional[Decimal] = None
    sgst_amount: Optional[Decimal] = None
    igst_amount: Optional[Decimal] = None
    total_amount: Optional[Decimal] = None

    @model_validator(mode='before')
    @classmethod
    def normalize_sale_item(cls, data: Any) -> Any:
        if isinstance(data, dict):
            p = data.get('price') if data.get('price') is not None else data.get('unit_price')
            if p is not None:
                data['price'] = p
                data['unit_price'] = p
        return data

    @model_validator(mode='after')
    def validate_price(self) -> 'SaleItemCreate':
        p = self.price if self.price is not None else self.unit_price
        if p is None:
            p = Decimal("0")
        if p < Decimal("0"):
            raise ValueError("Item unit price cannot be negative")
        self.price = p
        self.unit_price = p
        self.product_name = sanitize_text(self.product_name, 200) or "Product"
        self.company_name = sanitize_text(self.company_name, 200) if self.company_name else None
        self.trade_name = sanitize_text(self.trade_name, 200) if self.trade_name else None
        return self

class SaleCreate(BaseModel):
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    customer_address: Optional[str] = None
    customer_aadhar: Optional[str] = None
    customer_gstin: Optional[str] = None
    payment_method: Optional[Any] = None
    payment_mode: Optional[str] = None
    is_interstate: Optional[bool] = False
    subtotal: Optional[Decimal] = None
    total_discount: Optional[Decimal] = None
    total_taxable: Optional[Decimal] = None
    total_cgst: Optional[Decimal] = None
    total_sgst: Optional[Decimal] = None
    total_igst: Optional[Decimal] = None
    round_off: Optional[Decimal] = None
    grand_total: Optional[Decimal] = None
    cash_paid: Optional[Decimal] = Field(default=None, ge=0)
    upi_paid: Optional[Decimal] = Field(default=None, ge=0)
    credit_amount: Optional[Decimal] = Field(default=None, ge=0)
    customer_crops: Optional[str] = Field(default=None, max_length=250)
    payment_details: Optional[str] = None
    vehicle_no: Optional[str] = None
    eway_bill_no: Optional[str] = None
    eway_bill_date: Optional[datetime] = None
    notes: Optional[str] = None
    idempotency_key: Optional[str] = None
    bill_discount_percent: Optional[Decimal] = Field(default=Decimal("0"), ge=0, le=100)
    bill_discount_amount: Optional[Decimal] = Field(default=Decimal("0"), ge=0)
    items: List[SaleItemCreate] = Field(..., min_length=1)

    @model_validator(mode='before')
    @classmethod
    def normalize_sale_payload(cls, data: Any) -> Any:
        if isinstance(data, dict):
            raw_method = data.get('payment_method') or data.get('payment_mode') or 'CASH'
            if isinstance(raw_method, str):
                m_upper = raw_method.strip().upper()
                if m_upper in [m.value for m in PaymentMethod]:
                    data['payment_method'] = PaymentMethod(m_upper)
                else:
                    data['payment_method'] = PaymentMethod.CASH
            elif isinstance(raw_method, PaymentMethod):
                data['payment_method'] = raw_method
            else:
                data['payment_method'] = PaymentMethod.CASH
        return data

    @model_validator(mode='after')
    def sanitize_sale(self) -> 'SaleCreate':
        self.customer_name = sanitize_text(self.customer_name, 150) if self.customer_name else "Walk-in Farmer"
        if self.customer_phone and self.customer_phone.strip():
            self.customer_phone = validate_phone(self.customer_phone)
        else:
            self.customer_phone = None
        if self.payment_method == PaymentMethod.CREDIT and not self.customer_phone:
            raise ValueError("Customer 10-digit mobile number is mandatory for Khata (Credit) bills.")
        self.customer_address = sanitize_text(self.customer_address, 300) if self.customer_address else None
        self.customer_gstin = validate_gstin(self.customer_gstin) if self.customer_gstin else None
        self.vehicle_no = sanitize_code(self.vehicle_no, 30) if self.vehicle_no else None
        self.eway_bill_no = sanitize_code(self.eway_bill_no, 50) if self.eway_bill_no else None
        self.notes = sanitize_text(self.notes, 500) if self.notes else None
        self.customer_crops = sanitize_text(self.customer_crops, 250) if self.customer_crops else None
        return self

class SaleItemResponse(BaseModel):
    id: int
    product_id: Optional[int] = None
    batch_id: Optional[int] = None
    batch_number: Optional[str] = None
    product_name: str
    company_name: Optional[str] = None
    trade_name: Optional[str] = None
    net_content: Optional[str] = None
    quantity: Decimal = Decimal("0")
    price: Decimal = Decimal("0")
    unit_price: Decimal = Decimal("0")
    cost_price: Optional[Decimal] = None
    mrp: Optional[Decimal] = None
    discount_percent: Optional[Decimal] = Decimal("0")
    discount_amount: Optional[Decimal] = Decimal("0")
    unit: Optional[str] = "Bags"
    hsn_code: Optional[str] = None
    gst_rate: Decimal = Decimal("0")
    gst_amount: Decimal = Decimal("0")
    taxable_amount: Decimal = Decimal("0")
    total_amount: Decimal = Decimal("0")
    total: Decimal = Decimal("0")
    manufacture_date: Optional[str] = None
    expiry_date: Optional[str] = None

    class Config:
        from_attributes = True

class SaleResponse(BaseModel):
    id: int
    invoice_number: str
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    customer_address: Optional[str] = None
    customer_aadhar: Optional[str] = None
    customer_gstin: Optional[str] = None
    subtotal: Decimal = Decimal("0")
    gst_amount: Decimal = Decimal("0")
    grand_total: Decimal = Decimal("0")
    payment_method: PaymentMethod = PaymentMethod.CASH
    payment_mode: Optional[str] = None
    cash_paid: Optional[Decimal] = Decimal("0")
    upi_paid: Optional[Decimal] = Decimal("0")
    credit_amount: Optional[Decimal] = Decimal("0")
    customer_crops: Optional[str] = None
    payment_details: Optional[str] = None
    vehicle_no: Optional[str] = None
    eway_bill_no: Optional[str] = None
    eway_bill_date: Optional[datetime] = None
    notes: Optional[str] = None
    sale_date: datetime
    invoice_date: Optional[str] = None
    total_taxable: Optional[Decimal] = None
    total_cgst: Optional[Decimal] = None
    total_sgst: Optional[Decimal] = None
    total_igst: Optional[Decimal] = Decimal("0")
    total_discount: Optional[Decimal] = Decimal("0")
    round_off: Optional[Decimal] = Decimal("0")
    status: Optional[str] = "Completed"
    created_by: Optional[int] = None
    created_by_name: Optional[str] = None
    created_by_username: Optional[str] = None
    created_by_role: Optional[str] = None
    billed_by: Optional[str] = None
    whatsapp_dispatch: Optional[Dict[str, Any]] = None
    items: List[SaleItemResponse] = []

    class Config:
        from_attributes = True

class SaleListResponse(BaseModel):
    id: int
    invoice_number: str
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    subtotal: Decimal = Decimal("0")
    gst_amount: Decimal = Decimal("0")
    grand_total: Decimal = Decimal("0")
    payment_method: PaymentMethod = PaymentMethod.CASH
    payment_mode: Optional[str] = None
    vehicle_no: Optional[str] = None
    eway_bill_no: Optional[str] = None
    sale_date: datetime
    invoice_date: Optional[str] = None
    total_taxable: Optional[Decimal] = None
    total_cgst: Optional[Decimal] = None
    total_sgst: Optional[Decimal] = None

    class Config:
        from_attributes = True


# ─── Purchases ───────────────────────────────────────────────────────────────

class PurchaseItemCreate(BaseModel):
    product_id: int
    product_name: Optional[str] = None
    company_name: Optional[str] = None
    trade_name: Optional[str] = None
    quantity: Decimal = Field(..., gt=0)
    purchase_price: Decimal = Field(..., ge=0)
    gst_rate: Decimal = Field(default=Decimal("0"), ge=0, le=100)

class PurchaseCreate(BaseModel):
    supplier_name: Optional[str] = None
    supplier_gstin: Optional[str] = None
    invoice_number: Optional[str] = None
    bill_number: Optional[str] = None
    purchase_date: Optional[datetime] = None
    bill_date: Optional[str] = None
    notes: Optional[str] = None
    items: List[PurchaseItemCreate] = Field(..., min_length=1)

class PurchaseItemResponse(BaseModel):
    id: int
    product_id: int
    product_name: Optional[str] = None
    company_name: Optional[str] = None
    trade_name: Optional[str] = None
    quantity: Decimal = Decimal("0")
    purchase_price: Decimal = Decimal("0")
    gst_rate: Decimal = Decimal("0")
    total: Decimal = Decimal("0")

    class Config:
        from_attributes = True

class PurchaseResponse(BaseModel):
    id: int
    supplier_name: Optional[str] = None
    supplier_gstin: Optional[str] = None
    invoice_number: Optional[str] = None
    bill_number: Optional[str] = None
    purchase_date: datetime
    bill_date: Optional[str] = None
    subtotal: Decimal = Decimal("0")
    gst_amount: Decimal = Decimal("0")
    total_tax: Optional[Decimal] = None
    grand_total: Decimal = Decimal("0")
    total_amount: Optional[Decimal] = None
    notes: Optional[str] = None
    items: List[PurchaseItemResponse] = []

    class Config:
        from_attributes = True


# ─── Inventory ───────────────────────────────────────────────────────────────

class InventoryAdjustRequest(BaseModel):
    product_id: int
    transaction_type: Optional[InventoryTxType] = InventoryTxType.ADJUSTMENT
    adjustment_type: Optional[str] = None
    quantity: Decimal
    notes: Optional[str] = None
    reason: Optional[str] = None

    @model_validator(mode="after")
    def sanitize_adjust(self) -> "InventoryAdjustRequest":
        raw_type = (
            self.adjustment_type
            or (self.transaction_type.value if hasattr(self.transaction_type, "value") else str(self.transaction_type or "ADJUSTMENT"))
        ).strip().upper()
        if self.quantity == Decimal("0"):
            raise ValueError("Adjustment quantity cannot be zero")
        if raw_type not in ("ADJUSTMENT", "AUDIT_CORRECTION") and self.quantity <= Decimal("0"):
            raise ValueError("Quantity must be greater than zero for non-adjustment transactions")
        self.notes = sanitize_text(self.notes, 500) if self.notes else None
        self.reason = sanitize_text(self.reason, 500) if self.reason else None
        return self

class InventoryTransactionResponse(BaseModel):
    id: int
    product_id: int
    transaction_type: InventoryTxType
    quantity: Decimal
    previous_stock: Decimal
    new_stock: Decimal
    reference_id: Optional[int] = None
    reference_type: Optional[str] = None
    transaction_date: datetime
    notes: Optional[str] = None

    class Config:
        from_attributes = True


# ─── Expenses ────────────────────────────────────────────────────────────────

class ExpenseCreate(BaseModel):
    expense_name: str = Field(..., min_length=1, max_length=200)
    category: ExpenseCategory = ExpenseCategory.OTHER
    amount: Decimal = Field(..., gt=0)
    expense_date: date
    payment_mode: Optional[str] = "Cash"
    description: Optional[str] = None

    @model_validator(mode="after")
    def sanitize_expense(self) -> "ExpenseCreate":
        self.expense_name = sanitize_text(self.expense_name, 200) or "Expense"
        self.description = sanitize_text(self.description, 500) if self.description else None
        self.payment_mode = sanitize_text(self.payment_mode, 30) or "Cash"
        return self

class ExpenseUpdate(BaseModel):
    expense_name: Optional[str] = None
    category: Optional[ExpenseCategory] = None
    amount: Optional[Decimal] = None
    expense_date: Optional[date] = None
    payment_mode: Optional[str] = None
    description: Optional[str] = None

class ExpenseResponse(BaseModel):
    id: int
    expense_name: str
    category: ExpenseCategory
    amount: Decimal
    expense_date: date
    payment_mode: Optional[str] = "Cash"
    description: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


# ─── OCR ─────────────────────────────────────────────────────────────────────

class OcrConfidence(BaseModel):
    product_name: float = 0.0
    net_content: float = 0.0
    unit: float = 0.0
    price: float = 0.0
    company_name: float = 0.0
    manufacture_date: float = 0.0
    expiry_date: float = 0.0
    gst_rate: float = 0.0
    batch_number: float = 0.0
    hsn_code: float = 0.0

class OcrResult(BaseModel):
    product_name: Optional[str] = None
    trade_name: Optional[str] = None
    batch_number: Optional[str] = None
    quantity: int = 1
    net_content: Optional[str] = None
    unit: Optional[str] = None
    price: Optional[float] = None
    mrp: Optional[float] = None
    selling_price: Optional[float] = None
    cost_price: Optional[float] = None
    hsn_code: Optional[str] = None
    company_name: Optional[str] = None
    manufacture_date: Optional[str] = None
    expiry_date: Optional[str] = None
    gst_rate: Optional[float] = None
    raw_text: Optional[str] = None
    confidence: OcrConfidence = OcrConfidence()
    matched_product: Optional[ProductResponse] = None


# ─── Reports ─────────────────────────────────────────────────────────────────

class DateRangeFilter(BaseModel):
    from_date: Optional[date] = None
    to_date: Optional[date] = None

class GstReportRow(BaseModel):
    transaction_date: datetime
    invoice_number: str
    taxable_amount: Decimal
    gst_rate: Decimal
    gst_amount: Decimal
    total: Decimal

class GstReportSummary(BaseModel):
    period: str
    total_sales: Decimal
    taxable_amount: Decimal
    total_taxable: Optional[Decimal] = None
    total_cgst: Optional[Decimal] = None
    total_sgst: Optional[Decimal] = None
    total_igst: Optional[Decimal] = None
    total_tax: Optional[Decimal] = None
    gst_5_sales: Decimal
    gst_5_amount: Decimal
    gst_18_sales: Decimal
    gst_18_amount: Decimal
    total_gst: Decimal
    gst_breakdown: Optional[List[Dict[str, Any]]] = None
    rows: List[GstReportRow] = []

class StockReportRow(BaseModel):
    product_id: int
    product_name: str
    company_name: Optional[str] = None
    net_content: Optional[str] = None
    opening_stock: Decimal
    purchased: Decimal
    sold: Decimal
    returned: Decimal
    damaged: Decimal
    current_stock: Decimal
    minimum_stock: Decimal
    stock_value: Decimal

class ProfitLossReport(BaseModel):
    period: str
    total_sales: Decimal
    cost_of_goods: Decimal
    gross_profit: Decimal
    total_expenses: Decimal
    net_profit: Decimal


# ─── Pagination ──────────────────────────────────────────────────────────────

class PaginatedResponse(BaseModel):
    total: int
    page: int
    page_size: int
    items: List[Any] = []


# ─── Sales Return Schemas ───────────────────────────────────────────────────

class SalesReturnItemCreate(BaseModel):
    sale_item_id: int
    returned_quantity: Decimal = Field(..., gt=0)

class SalesReturnCreate(BaseModel):
    sale_id: int
    invoice_number: str
    refund_payment_method: Optional[Any] = "CASH"
    reason: Optional[str] = "Customer return / unused stock"
    notes: Optional[str] = None
    idempotency_key: Optional[str] = None
    items: List[SalesReturnItemCreate] = Field(..., min_length=1)

    @model_validator(mode='before')
    @classmethod
    def normalize_return_payload(cls, data: Any) -> Any:
        if isinstance(data, dict):
            raw_method = data.get('refund_payment_method') or data.get('payment_mode') or 'CASH'
            if isinstance(raw_method, str):
                m_upper = raw_method.strip().upper()
                if m_upper in [m.value for m in PaymentMethod]:
                    data['refund_payment_method'] = PaymentMethod(m_upper)
                else:
                    data['refund_payment_method'] = PaymentMethod.CASH
            elif isinstance(raw_method, PaymentMethod):
                data['refund_payment_method'] = raw_method
            else:
                data['refund_payment_method'] = PaymentMethod.CASH
        return data

    @model_validator(mode='after')
    def reject_duplicate_sale_items(self) -> 'SalesReturnCreate':
        seen_ids: set[int] = set()
        for item in self.items:
            if item.sale_item_id in seen_ids:
                raise ValueError(
                    f"Duplicate sale_item_id {item.sale_item_id} in return payload; combine quantities into one line."
                )
            seen_ids.add(item.sale_item_id)
        if self.reason is not None:
            self.reason = sanitize_text(self.reason, 500)
        if self.notes is not None:
            self.notes = sanitize_text(self.notes, 500)
        return self

class SalesReturnItemResponse(BaseModel):
    id: int
    sales_return_id: int
    sale_item_id: Optional[int] = None
    product_id: Optional[int] = None
    batch_id: Optional[int] = None
    batch_number: Optional[str] = None
    product_name: str
    company_name: Optional[str] = None
    net_content: Optional[str] = None
    returned_quantity: Decimal
    unit_price: Decimal
    gst_rate: Decimal
    refund_taxable: Decimal
    refund_gst: Decimal
    refund_total: Decimal

    class Config:
        from_attributes = True

class SalesReturnResponse(BaseModel):
    id: int
    return_number: str
    sale_id: int
    invoice_number: str
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    refund_subtotal: Decimal
    refund_gst_amount: Decimal
    refund_grand_total: Decimal
    refund_payment_method: PaymentMethod = PaymentMethod.CASH
    reason: Optional[str] = None
    notes: Optional[str] = None
    return_date: datetime
    created_at: datetime
    items: List[SalesReturnItemResponse] = []

    class Config:
        from_attributes = True

class ReturnEligibleItem(BaseModel):
    sale_item_id: int
    product_id: Optional[int] = None
    batch_id: Optional[int] = None
    batch_number: Optional[str] = None
    product_name: str
    company_name: Optional[str] = None
    net_content: Optional[str] = None
    unit: Optional[str] = None
    sold_quantity: Decimal
    previously_returned_quantity: Decimal
    available_return_quantity: Decimal
    unit_price: Decimal
    gst_rate: Decimal
    total_price: Decimal

class InvoiceReturnLookupResponse(BaseModel):
    sale_id: int
    invoice_number: str
    sale_date: datetime
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    original_grand_total: Decimal
    original_payment_method: str
    items: List[ReturnEligibleItem]
    existing_returns_count: int


class WhatsAppUnsupportedRequest(BaseModel):
    phone: str = Field(..., min_length=10, max_length=20)
    customer_name: Optional[str] = Field(default=None, max_length=200)
    reason: Optional[str] = Field(default=None, max_length=300)
    error_code: Optional[str] = Field(default=None, max_length=50)


class CustomerPhoneUpdateRequest(BaseModel):
    old_phone: str = Field(..., min_length=10, max_length=20)
    new_phone: str = Field(..., min_length=10, max_length=20)
    customer_name: Optional[str] = Field(default=None, max_length=200)

    @model_validator(mode="after")
    def validate_phones(self) -> "CustomerPhoneUpdateRequest":
        old_clean = validate_phone(self.old_phone)
        new_clean = validate_phone(self.new_phone)
        if not old_clean or len(old_clean) < 10 or not new_clean or len(new_clean) < 10:
            raise ValueError("Both old and new mobile numbers must be valid 10-digit numbers.")
        if old_clean == new_clean:
            raise ValueError("New mobile number must be different from the old number.")
        self.old_phone = old_clean[-10:]
        self.new_phone = new_clean[-10:]
        if self.customer_name is not None:
            self.customer_name = sanitize_text(self.customer_name, 200)
        return self

