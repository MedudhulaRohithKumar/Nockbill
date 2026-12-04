# Database Schema & Entity-Relationship Reference

This document specifies all **23 SQLAlchemy ORM tables**, **6 Python enums**, **composite multi-tenant constraints/indexes**, **monetary decimal precision rules**, and **database engine/migration internals** defined in:
- [models.py](file:///Users/pro/Desktop/ks/backend/app/models/models.py)
- [base.py](file:///Users/pro/Desktop/ks/backend/app/database/base.py)
- [migrations.py](file:///Users/pro/Desktop/ks/backend/app/database/migrations.py)

---

## 1. Entity-Relationship Diagram (ERD)

All business entities are strictly partitioned by `shop_id` (referencing `shop_settings.id`). Standalone operational tables support serverless rate limiting, password reset OTP verification, CAPTCHA replay defense, idempotency, and webhook deduplication.

```mermaid
erDiagram
    shop_settings ||--o{ users : "employs"
    shop_settings ||--o{ price_lists : "configures"
    shop_settings ||--o{ products : "owns"
    shop_settings ||--o{ sales : "issues"
    shop_settings ||--o{ purchases : "receives"
    shop_settings ||--o{ inventory_transactions : "tracks"
    shop_settings ||--o{ gst_transactions : "reports"
    shop_settings ||--o{ expenses : "incurs"
    shop_settings ||--o{ audit_logs : "records"
    shop_settings ||--o{ sales_returns : "credits"
    shop_settings ||--o{ khata_payments : "settles"
    shop_settings ||--o{ marketing_campaigns : "broadcasts"
    shop_settings ||--o{ idempotency_records : "deduplicates"
    shop_settings ||--o{ used_webhook_events : "verifies"

    users ||--o{ audit_logs : "performs"
    users ||--o{ password_reset_codes : "requests"
    users ||--o{ sales : "created_by"
    users ||--o{ purchases : "created_by"
    users ||--o{ expenses : "created_by"
    users ||--o{ sales_returns : "created_by"
    users ||--o{ khata_payments : "recorded_by"

    price_lists ||--o{ products : "prices"
    products ||--o{ product_batches : "stocks"
    products ||--o{ product_variants : "packs"
    products ||--o{ sale_items : "sold_in"
    products ||--o{ purchase_items : "purchased_in"
    products ||--o{ inventory_transactions : "moves"

    product_batches ||--o{ sale_items : "allocates_fefo"
    product_batches ||--o{ sales_return_items : "restocks"

    sales ||--o{ sale_items : "contains"
    sales ||--o{ sales_returns : "reversed_by"
    sales ||--o{ gst_transactions : "logs_tax"

    sale_items ||--o{ sales_return_items : "returned_item"
    sales_returns ||--o{ sales_return_items : "contains"
    purchases ||--o{ purchase_items : "contains"
```

---

## 2. Database Enumerations

Defined in [models.py](file:///Users/pro/Desktop/ks/backend/app/models/models.py#L17-L91):

| Enum Class | Values | Usage |
| :--- | :--- | :--- |
| `UserRole` | `OWNER`, `STAFF` | Hierarchical role (`OWNER` has full access; `STAFF` governed by `module_permissions` JSON) |
| `UnitType` | `ml`, `liter`, `Litre`, `Litres`, `gram`, `Grams`, `Kg`, `Bags`, `Packets`, `Pouches`, `Tons`, `Bottles`, `pcs`, `Pieces`, `Nos`, `Sets`, `Meters`, `Rolls`, `Punnets`, `Trays` | 20 standardized agro-retail units (`products.unit` migrated to `VARCHAR(30)`) |
| `PaymentMethod` | `CASH`, `UPI`, `CARD`, `CREDIT`, `SPLIT` | POS checkout payment modes & Sales Return refund modes (`SPLIT` extended on PostgreSQL) |
| `InventoryTxType` | `PURCHASE`, `SALE`, `RETURN`, `ADJUSTMENT`, `DAMAGE`, `EXPIRY` | Immutable stock movement ledger classification |
| `ExpenseCategory` | `RENT`, `ELECTRICITY`, `SALARY`, `TRANSPORTATION`, `INTERNET`, `MAINTENANCE`, `PACKAGING`, `OFFICE`, `OTHER` | Operating expense breakdown for P&L (`PACKAGING`, `OFFICE` extended in PostgreSQL) |
| `AuditAction` | `LOGIN`, `LOGOUT`, `PRODUCT_CREATE`, `PRODUCT_UPDATE`, `PRODUCT_DELETE`, `SALE_CREATE`, `SALE_RETURN`, `PURCHASE_CREATE`, `INVENTORY_ADJUST`, `EXPENSE_CREATE`, `EXPENSE_UPDATE`, `EXPENSE_DELETE`, `SETTINGS_UPDATE` | Security & compliance audit event classification |

---

## 3. Table Catalog (All 23 Tables)

### 3.1 Tenant, Identity & Audit Domain

#### 1. `shop_settings` (Tenant Root Entity)
Holds multi-tenant store identity, statutory agro licenses, bank/UPI details, sequential invoice counter, invoice template studio configuration, and subscription status.

| Column | Type | Nullable / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `Integer` PK | Not Null | **Tenant ID (`shop_id`)** |
| `shop_name` | `String(200)` | Not Null, `"My Fertilizer Shop"` | Store display name |
| `proprietor_name` | `String(200)` | Nullable | Owner/proprietor name |
| `address`, `address_line1`, `address_line2`, `city`, `state`, `pincode` | `Text` / `String` | Nullable | Store postal address |
| `phone`, `email`, `gstin` | `String(20/150/20)` | Nullable | Contact & GSTIN |
| `fertilizer_license_no`, `pesticide_license_no`, `seed_license_no` | `String(100)` | Nullable | FCO / Insecticides Act / Seeds Act licenses |
| `bank_name`, `bank_account_no`, `bank_ifsc`, `bank_branch`, `upi_id` | `String` | Nullable | Bank & UPI VPA for QR standees & invoices |
| `invoice_prefix`, `invoice_counter` | `String(10)` / `Integer` | `"INV"` / `1` | Per-shop atomic invoice numbering (row-locked on billing) |
| `logo_path`, `currency`, `default_gst_rate`, `thermal_print` | `Text`/`String(5)`/`Numeric(5,2)`/`Boolean` | `"INR"` / `18` / `False` | Store logo URI (or S3/upload path), currency, defaults |
| `terms_conditions` | `Text` | Nullable | Printed invoice T&C |
| `invoice_template`, `invoice_accent_color`, `invoice_header_tagline`, `invoice_footer_note`, `invoice_signature_label` | `String` | `"CLASSIC_GST"`, `"#15803d"`, etc. | Invoice Builder template styling |
| `invoice_show_logo`, `invoice_show_licenses`, `invoice_show_bank_details`, `invoice_show_batch_expiry`, `invoice_show_hsn` | `Boolean` | `True` | Visibility toggles for invoice PDFs & slips |
| `subscription_status`, `trial_used`, `subscription_expires_at` | `String(20)` / `Boolean` / `DateTime` | `"ACTIVE"`, `False`, Nullable | Server-enforced license status (`ACTIVE`, `PENDING`, `EXPIRED`, etc.) |
| `updated_at` | `DateTime` | `_utc_now` | Auto-updated UTC timestamp |

#### 2. `users`
| Column | Type | Constraints / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `Integer` PK | Indexed | User ID |
| `name` | `String(100)` | Not Null | Full display name |
| `username` | `String(50)` | Unique, Indexed, Not Null | Canonical lowercase login handle |
| `password_hash` | `String(256)` | Not Null | Bcrypt hash (cost factor 12, UTF-8 clamped 72 bytes) |
| `role` | `SAEnum(UserRole)` | Not Null, `STAFF` | `OWNER` or `STAFF` |
| `email`, `phone` | `String(150)` / `String(20)` | Nullable, Indexed | Login/OTP recovery identifiers |
| `google_sub` | `String(64)` | Unique, Nullable, Indexed | Verified Google OpenID subject |
| `email_verified` | `Boolean` | Not Null, `True` | Tracks email verification (false for unverified password signups) |
| `token_version` | `Integer` | Not Null, `1` | Incremented on logout / password reset to revoke active JWTs (`S6`) |
| `module_permissions` | `Text` | Nullable | JSON map of 11 module boolean flags (`null` → Billing + Inventory View only) |
| `shop_id` | `Integer` FK | → `shop_settings.id`, Not Null, Indexed | Tenant foreign key |
| `subscription_status`, `is_active` | `String(20)` / `Boolean` | `"ACTIVE"` / `True` | Status flags |
| `created_at`, `updated_at` | `DateTime` | `_utc_now` | Audit timestamps |

#### 3. `audit_logs`
| Column | Type | Constraints | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `Integer` PK | Auto-increment | Log sequence ID |
| `shop_id` | `Integer` FK | → `shop_settings.id`, Nullable, Indexed | Tenant scope |
| `user_id` | `Integer` FK | → `users.id`, Nullable | Acting user |
| `action` | `SAEnum(AuditAction)` | Not Null | Event action enum |
| `reference_id`, `reference_type` | `Integer` / `String(50)` | Nullable | Entity reference (`Sale`, `KhataPayment`, `ShopSettings`, etc.) |
| `description`, `ip_address` | `Text` / `String(45)` | Nullable | Event description & authoritative IPv4/IPv6 client IP |
| `created_at` | `DateTime` | `_utc_now`, Indexed | Event timestamp |

---

### 3.2 Catalog, Pricing & Batch Inventory Domain

#### 4. `price_lists`
| Column | Type | Constraints / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `Integer` PK | Indexed | Price list ID |
| `shop_id` | `Integer` FK | → `shop_settings.id`, Not Null, Indexed | Tenant isolation |
| `name`, `description` | `String(150)` / `String(500)` | Not Null (Indexed) / Nullable | Tiered rate card name (e.g., Wholesale / FPO Rate) |
| `adjustment_type` | `String(20)` | `"DISCOUNT"` (`DISCOUNT` or `INCREMENT`) | Price adjustment direction |
| `calculation_mode` | `String(20)` | `"PERCENTAGE"` (`PERCENTAGE` or `FIXED`) | Adjustment formula |
| `adjustment_value` | `Numeric(12, 2)` | Not Null, `0` | Percent or INR delta |
| `is_active`, `created_at`, `updated_at` | `Boolean` / `DateTime` | `True` / `_utc_now` | Active flag & timestamps |

#### 5. `products`
| Column | Type | Constraints / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `Integer` PK | Indexed | SKU ID |
| `shop_id` | `Integer` FK | → `shop_settings.id`, Not Null, Indexed | Tenant isolation |
| `product_code`, `product_name`, `company_name`, `trade_name` | `String(50/200)` | Indexed (`product_name` Not Null) | Technical molecule, manufacturer, and resolved brand Trade Name |
| `category` | `String(100)` | `"Fertilizer"`, Indexed | Canonical category (`Fertilizer`, `Pesticide`, `Seeds`, `Micronutrients`, `Bio-Fertilizer`, `Microgreens`, `Organic`, `Others`) |
| `batch_number`, `manufacture_date`, `expiry_date` | `String(100/10/10)` | Nullable | Synchronized with #1 priority FEFO/FIFO active batch |
| `net_content`, `unit` | `Numeric(10,3)` / `String(30)` | Nullable / `"Bags"` | Pack volume/weight and unit |
| `purchase_price`, `base_selling_price`, `selling_price` | `Numeric(12, 2)` | `0` / Nullable / Not Null | Landed cost, base MSRP/price before list adjustment, active selling price |
| `price_list_id` | `Integer` FK | → `price_lists.id` (`ON DELETE SET NULL`), Indexed | Assigned price list |
| `gst_rate` | `Numeric(5, 2)` | `18` | Statutory GST % slab |
| `current_stock`, `minimum_stock` | `Numeric(12, 3)` | `0` / `5` | Synchronized sum across active `product_batches` |
| `barcode`, `hsn_code` | `String(100)` / `String(50)` | Nullable | Auto-generated per-shop starting at `10001` or manufacturer EAN-13; HSN code |
| `category_attributes` | `Text` | Nullable | JSON metadata (germination %, FCO grade, CIB&RC registration, etc.) |
| `is_active`, `created_at`, `updated_at` | `Boolean` / `DateTime` | `True` / `_utc_now` | Soft-delete & timestamps |

**Composite Indexes on `products`:**
- `uq_product_shop_barcode`: UNIQUE `(shop_id, barcode)`
- `ix_product_name_company`: `(product_name, company_name)`
- `ix_product_shop_active`: `(shop_id, is_active)`
- `ix_product_shop_trade`: `(shop_id, trade_name)`
- `ix_product_shop_category`: `(shop_id, category)`

#### 6. `product_batches`
| Column | Type | Constraints / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `Integer` PK | Indexed | Batch ID |
| `product_id` | `Integer` FK | → `products.id` (`ON DELETE CASCADE`), Not Null, Indexed | Parent SKU |
| `batch_number` | `String(100)` | Not Null, Indexed | Lot/Batch code |
| `trade_name`, `company_name` | `String(200)` | Nullable | Batch-level trade/brand metadata |
| `manufacture_date`, `expiry_date` | `String(10)` | Nullable (`expiry_date` Indexed) | Used for FEFO sorting (nullable for hardware/`Others`) |
| `purchase_price`, `selling_price`, `mrp` | `Numeric(12, 2)` | `0` / Not Null / Nullable | Batch-specific landed cost & selling prices (cascaded on POS) |
| `current_stock`, `is_active`, `created_at` | `Numeric(12,3)`/`Boolean`/`DateTime` | `0` / `True` / `_utc_now` | Available batch quantity |

#### 7. `product_variants`
| Column | Type | Constraints / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `Integer` PK | Indexed | Variant ID |
| `product_id` | `Integer` FK | → `products.id` (`ON DELETE CASCADE`), Not Null, Indexed | Parent SKU |
| `variant_name`, `unit_size`, `unit` | `String(100)` / `Numeric(10,3)` / `String(30)` | Not Null | Pack configuration (e.g., `"250 ml"`, `250`, `"ml"`) |
| `purchase_price`, `selling_price`, `mrp`, `stock` | `Numeric(12,2)` / `Numeric(12,3)` | `0` / Not Null / Nullable / `0` | Pack pricing & stock |
| `barcode`, `is_active`, `created_at` | `String(100)`/`Boolean`/`DateTime` | Indexed / `True` / `_utc_now` | Variant scan barcode |

#### 8. `inventory_transactions`
| Column | Type | Constraints | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `Integer` PK | Indexed | Audit movement ID |
| `shop_id`, `product_id` | `Integer` FK | → `shop_settings.id`, `products.id`, Not Null, Indexed | Tenant & SKU link |
| `transaction_type` | `SAEnum(InventoryTxType)` | Not Null | `PURCHASE`, `SALE`, `RETURN`, `ADJUSTMENT`, `DAMAGE`, `EXPIRY` |
| `quantity`, `previous_stock`, `new_stock` | `Numeric(10,3)` / `Numeric(12,3)` | Not Null / `0` | Immutable before/after stock trail |
| `reference_id`, `reference_type` | `Integer` / `String(20)` | Nullable | Links to `SALE`, `PURCHASE`, `RETURN`, or `MANUAL` |
| `transaction_date`, `notes` | `DateTime` / `Text` | `_utc_now` (Indexed) / Nullable | Timestamp & audit reason |

---

### 3.3 POS Sales, Returns & Tax Domain

#### 9. `sales`
| Column | Type | Constraints / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `Integer` PK | Indexed | Sale ID |
| `shop_id` | `Integer` FK | → `shop_settings.id`, Not Null, Indexed | Tenant isolation |
| `invoice_number`, `idempotency_key` | `String(50)` / `String(100)` | Not Null / Nullable | Per-shop sequential invoice & retry key |
| `customer_name`, `customer_phone`, `customer_address`, `customer_aadhar`, `customer_gstin`, `customer_crops` | `String` | Nullable | Farmer profile & crop tags (comma-separated) |
| `is_interstate` | `Boolean` | `False` | Triggers IGST instead of CGST + SGST |
| `subtotal`, `total_discount`, `gst_amount`, `total_igst`, `round_off`, `grand_total` | `Numeric(14, 2)` / `Numeric(8,2)` | `0` | Exact tax-exclusive taxable subtotal, discounts, GST, round-off, grand total |
| `payment_method` | `SAEnum(PaymentMethod)` | `PaymentMethod.CASH` | `CASH`, `UPI`, `CARD`, `CREDIT`, `SPLIT` |
| `cash_paid`, `upi_paid`, `credit_amount` | `Numeric(14, 2)` | `0` | Split payment tender breakdown (`cash + upi + credit == grand_total`) |
| `vehicle_no`, `eway_bill_no`, `eway_bill_date`, `notes` | `String` / `DateTime` / `Text` | Nullable | E-Way Bill transport metadata & invoice notes |
| `sale_date`, `created_at`, `created_by` | `DateTime` / `Integer` FK | `_utc_now` (Indexed) / → `users.id` | Transaction timestamps & cashier attribution |

**Indexes on `sales`:**
- `uq_sale_shop_invoice`: UNIQUE `(shop_id, invoice_number)`
- `uq_sale_shop_idempotency`: UNIQUE `(shop_id, idempotency_key)`
- `ix_sale_shop_date`: `(shop_id, sale_date)`

#### 10. `sale_items`
| Column | Type | Constraints / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `Integer` PK | Indexed | Line item ID |
| `sale_id` | `Integer` FK | → `sales.id` (`ON DELETE CASCADE`), Not Null, Indexed | Parent invoice |
| `product_id`, `batch_id` | `Integer` FK | → `products.id` (Nullable) / `product_batches.id` (`ON DELETE SET NULL`) | Linked SKU and exact FEFO-allocated batch |
| `batch_number`, `product_name`, `company_name`, `trade_name`, `hsn_code`, `unit`, `net_content`, `manufacture_date`, `expiry_date` | `String` | Snapshots | Immutable product/batch snapshot at time of sale |
| `quantity`, `price`, `mrp`, `discount_percent`, `discount_amount`, `cost_price`, `gst_rate`, `gst_amount`, `total` | `Numeric` | Not Null / `0` | `cost_price` (`Numeric(12,2)`) freezes historical COGS for accurate P&L |

#### 11. `sales_returns` & 12. `sales_return_items`
- **`sales_returns`**: `id` PK, `shop_id` FK, `return_number` (`uq_sales_return_shop_number` unique per `(shop_id, return_number)`), `sale_id` FK → `sales.id` (`ON DELETE CASCADE`), `invoice_number`, `customer_name`, `customer_phone`, `refund_subtotal`, `refund_gst_amount`, `refund_grand_total`, `refund_payment_method` (`SAEnum(PaymentMethod)`), `reason`, `notes`, `return_date` (Indexed), `created_at`, `created_by` FK.
- **`sales_return_items`**: `id` PK, `sales_return_id` FK → `sales_returns.id` (`ON DELETE CASCADE`), `sale_item_id` FK, `product_id` FK, `batch_id` FK (`ON DELETE SET NULL`), `batch_number`, `product_name`, `company_name`, `net_content`, `returned_quantity` (`Numeric(10,3)`), `unit_price`, `cost_price` (immutable COGS reversal snapshot), `gst_rate`, `refund_taxable`, `refund_gst`, `refund_total`.

#### 13. `gst_transactions`
| Column | Type | Constraints | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `Integer` PK | Indexed | Slab tax entry ID |
| `shop_id`, `sale_id` | `Integer` FK | → `shop_settings.id`, `sales.id`, Not Null, Indexed | Tenant & invoice link |
| `invoice_number`, `taxable_amount`, `gst_rate`, `gst_amount`, `transaction_date` | `String(50)` / `Numeric` / `DateTime` | Not Null / Indexed date | Per-invoice GST rate bucket (0%, 5%, 12%, 18%, 28%) used for GSTR-1 & Step Functions reports |

---

### 3.4 Inward Supply, Expenses & Khata Domain

#### 14. `purchases` & 15. `purchase_items`
- **`purchases`**: `id` PK, `shop_id` FK (Not Null, Indexed), `supplier_name`, `supplier_gstin` (`String(20)`), `invoice_number`, `purchase_date` (Indexed), `subtotal`, `gst_amount`, `grand_total` (`Numeric(14,2)`), `notes`, `created_at`, `created_by` FK.
- **`purchase_items`**: `id` PK, `purchase_id` FK → `purchases.id` (`ON DELETE CASCADE`), `product_id` FK (Nullable for unlinked bills), `product_name`, `company_name`, `trade_name`, `unit`, `batch_number`, `expiry_date`, `quantity` (`Numeric(10,3)`), `purchase_price` (`Numeric(12,2)`), `gst_rate`, `total` (`Numeric(14,2)`). Index: `ix_purchase_items_purchase_id`.

#### 16. `expenses`
| Column | Type | Constraints | Purpose |
| :--- | :--- | :--- | :--- |
| `id`, `shop_id`, `expense_name`, `category` (`ExpenseCategory`), `amount` (`Numeric(12,2)`), `expense_date` (`Date`, Indexed), `payment_mode`, `description`, `created_at`, `created_by` | Standard shop operating expenses | Tenant-isolated | Used in P&L statement net profit calculation |

#### 17. `khata_payments`
| Column | Type | Constraints / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `Integer` PK | Indexed | Settlement ID |
| `shop_id` | `Integer` FK | → `shop_settings.id`, Not Null, Indexed | Tenant scope |
| `ledger_type` | `String(20)` | `"CUSTOMER"` or `"SUPPLIER"`, Indexed | Customer Udhar recovery vs Supplier payable payout |
| `party_name`, `party_phone`, `party_gstin` | `String` | `party_name` Not Null & Indexed | Party identity |
| `reference_id`, `reference_number` | `Integer` / `String(100)` | Nullable | Linked sale/purchase or voucher reference |
| `amount`, `payment_mode`, `notes`, `recorded_by`, `created_at` | `Numeric(14,2)` / `String(30)` / `Text` / FK / `DateTime` | `0` / `"CASH"` / Indexed `created_at` | Settlement ledger entry (exported as Tally Receipt/Payment) |

**Index on `khata_payments`:** `ix_khata_shop_ledger_phone` on `(shop_id, ledger_type, party_phone)`.

---

### 3.5 Marketing Domain

#### 18. `marketing_campaigns`
| Column | Type | Constraints / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `id`, `shop_id` (FK), `campaign_name`, `season` (`KHARIF`/`RABI`/`ZAID`/`GENERAL`), `target_crop`, `target_village`, `template_text` (`Text`), `total_recipients`, `sent_count`, `created_at` | Indexed `(shop_id, season)` via `ix_campaign_shop_season` | Tenant-isolated | English seasonal crop advisory & WhatsApp dispatch history |

---

### 3.6 Serverless Security, Anti-Replay & Idempotency Domain

Because AWS Lambda scales across ephemeral stateless containers, rate limiting, CAPTCHA nonces, OTP challenges, webhook deduping, and idempotency state are stored in the shared relational database:

| # | Table | PK / Unique Keys | Purpose |
| :--- | :--- | :--- | :--- |
| **19** | `password_reset_codes` | `id` PK, `user_id` FK (`CASCADE`), indexed `username`, `verified_token` | Persists bcrypt-hashed OTP (`code_hash`), retry counters (`attempts`, `reset_attempts`), verification status, and expiry across Lambda workers |
| **20** | `used_captcha_nonces` | `nonce` (`String(64)`) PK, `expires_at` (Indexed) | Consumed HMAC CAPTCHA nonces preventing CAPTCHA token replay |
| **21** | `rate_limit_events` | `id` PK, `ix_rate_limit_bucket_created` `(bucket, created_at)` | Sliding-window rate-limiter events; serialized via PostgreSQL `pg_advisory_xact_lock(hashtext(bucket))` & auto-pruned (>24h) |
| **22** | `used_webhook_events` | `payment_ref` (`String(120)`) PK, `shop_id` FK | Ensures subscription payment webhook events are applied at most once |
| **23** | `idempotency_records` | `id` PK, `uq_idempotency_shop_ep_key` UNIQUE `(shop_id, endpoint, idempotency_key)` | Caches HTTP status + JSON body inside a transaction savepoint for mutation replay safety |

---

## 4. Connection Management & Schema Migrations

### 4.1 Runtime Engine Configuration ([base.py](file:///Users/pro/Desktop/ks/backend/app/database/base.py))
- **PostgreSQL (Production / Docker)**: Uses `postgresql+psycopg2://` driver explicitly (`normalize_database_url`), `pool_pre_ping=True`, `pool_timeout=30`, `pool_recycle=1800`. When `AWS_LAMBDA_FUNCTION_NAME` is present, defaults to `pool_size=1, max_overflow=1` per container; otherwise `pool_size=5, max_overflow=10`.
- **SQLite (Local / CI Tests)**: Enables `PRAGMA journal_mode=WAL`, `PRAGMA synchronous=NORMAL`, `PRAGMA busy_timeout=30000`, `PRAGMA foreign_keys=ON`.

### 4.2 Idempotent Migration Pipeline ([migrations.py](file:///Users/pro/Desktop/ks/backend/app/database/migrations.py))
- Production sets `AUTO_MIGRATE_ON_STARTUP=false` so FastAPI cold starts take zero DDL locks. Migrations run post-deploy via `lambda_handler` `migrate_and_seed` action or `python -m app.database.migrations`.
- Execution steps inside `run_schema_migrations`:
  1. `_extend_postgres_enums(engine)` in `AUTOCOMMIT` (`ALTER TYPE ... ADD VALUE IF NOT EXISTS`).
  2. Acquire PostgreSQL transaction-scoped advisory lock `_MIGRATION_LOCK_KEY = 727_274_001` (`pg_advisory_xact_lock`) so concurrent runners never deadlock on DDL.
  3. `Base.metadata.create_all(bind=conn)` creates missing tables.
  4. `_add_missing_columns(conn)` appends additive columns from `COLUMN_MIGRATIONS` safely.
  5. `_drop_legacy_global_unique_indexes(conn, dialect)` replaces old table-wide unique indexes with per-shop composite unique constraints (`uq_product_shop_barcode`, `uq_sale_shop_invoice`, etc.).
  6. `_backfill_data(conn, dialect)` normalizes categories, units, defaults, nullable adjustments, and historical `sale_items.cost_price` snapshots using PostgreSQL `SAVEPOINT` wrappers (`begin_nested()`).
  7. Executes all 15 `INDEX_STATEMENTS` (`CREATE [UNIQUE] INDEX IF NOT EXISTS ...`).
