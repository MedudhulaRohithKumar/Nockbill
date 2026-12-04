# System Design — Low-Level Design (LLD)

This document details module internals, middleware execution order, API router contracts, locking/sorting algorithms, sequence diagrams, and frontend component architecture grounded directly in the source codebase.

---

## 1. Backend Request Pipeline & Layering

Incoming HTTP requests (local `uvicorn` or AWS Lambda Function URL via Mangum) pass sequentially through [main.py](file:///Users/pro/Desktop/ks/backend/app/main.py) and [security.py](file:///Users/pro/Desktop/ks/backend/app/middleware/security.py):

```mermaid
flowchart TD
    Req["Incoming HTTP Request"] --> CORS["CORSMiddleware (Explicit allow_origins, allow_credentials=True)"]
    CORS --> SecMW["SecurityHeadersMiddleware"]
    SecMW --> OriginChk{"ORIGIN_VERIFY_SECRET configured?"}
    OriginChk -->|"Mismatch & path != /health"| Reject403A["403 Forbidden (Direct origin blocked)"]
    OriginChk -->|"Match / Unset"| CsrfChk{"Cookie-only mutation? (POST/PUT/PATCH/DELETE)"}
    CsrfChk -->|"Cross-site / Untrusted Origin"| Reject403B["403 Forbidden (CSRF blocked)"]
    CsrfChk -->|"Pass / Bearer Header"| AuthDep["Depends(get_current_user / require_permission)"]
    AuthDep --> TokenExt["Extract Bearer Header OR access_token HttpOnly Cookie"]
    TokenExt --> JwtVer["Decode HS256 JWT + Check user.is_active + tv == user.token_version"]
    JwtVer --> SubGuard["_enforce_subscription_active()"]
    SubGuard -->|"Expired / Blocked Status"| Reject402["402 Payment Required"]
    SubGuard -->|"Active / Exempt Route"| RbacChk{"OWNER OR module_permissions[module] == True?"}
    RbacChk -->|"False"| Reject403C["403 Forbidden"]
    RbacChk -->|"True"| Router["FastAPI Router Handler + Pydantic v2 Validation"]
    Router --> Service["Service / Report / Export / Stock Sync Logic"]
    Service --> DB[("SQLAlchemy Session (get_db)")]
    DB --> RespHeaders["Attach CSP, HSTS, X-Frame-Options: DENY, Cache-Control, Strip Server"]
```

---

## 2. Complete API Endpoint Surface (16 Routers)

All business routers are prefixed `/api/<domain>` and mounted in [main.py](file:///Users/pro/Desktop/ks/backend/app/main.py#L47-L73).

| Router Prefix | Endpoints | Access Control / Auth Gate |
| :--- | :--- | :--- |
| `/api/auth` | `GET /captcha`, `POST /login`, `POST /register`, `POST /activate-subscription`, `POST /subscription-webhook`, `POST /forgot-password/{request,verify,reset}`, `POST /google`, `POST /logout`, `GET /session`, `GET /me`, `GET/POST /users`, `PUT/DELETE /users/{user_id}` | Public auth endpoints are DB rate-limited; `/users*` requires `OWNER`; webhook uses HMAC-SHA256 + `UsedWebhookEvent` replay guard |
| `/api/products` | `GET /resolve-trade-name`, `GET /check-duplicate`, `GET /by-barcode/{barcode}`, `GET /{product_id}/barcode-label.pdf`, `GET /recommend-refill`, `POST /refill`, `GET /search`, `GET ""`, `GET /{product_id}`, `POST ""`, `PUT /{product_id}`, `DELETE /{product_id}` | Read: `inventory_view`; Refill: `inventory_refill`; Create/Edit/Delete: `inventory_manage` |
| `/api/price-lists` | `GET ""`, `POST ""`, `PUT /{price_list_id}`, `POST /{price_list_id}/{assign,unassign}`, `DELETE /{price_list_id}` | `require_permission("price_lists")` |
| `/api/sales` | `POST ""`, `GET ""`, `GET /frequently-sold`, `GET /{sale_id}` | `require_permission("billing")` (bill-level discounts enforced `OWNER`-only) |
| `/api/returns` | `GET /lookup`, `POST ""`, `GET ""`, `GET /{return_id}`, `GET /{return_id}/pdf` | `require_permission("returns")` |
| `/api/purchases` | `POST ""`, `GET ""`, `GET /{purchase_id}`, `GET /{purchase_id}/pdf` | `require_permission("purchases")` |
| `/api/inventory` | `POST /adjust`, `GET /transactions`, `GET /low-stock` | Adjust: `inventory_manage`; Transactions & Low-stock: `inventory_view` |
| `/api/ocr` | `POST /extract` | Authenticated store user (Tesseract image scan + price/batch/date extraction) |
| `/api/khata` | `GET /customers`, `GET /customers/lookup`, `GET /suppliers`, `GET/POST /payments`, `GET /catalog-templates`, `POST /import-catalog`, `POST /expiry-clearance`, `GET /shift-handover`, `GET /compliance-register`, `GET /export/pdf` | `customers/lookup` allows `billing` or `khata` (powers POS Farmer Sidebar); Ledger/Handover/Form O require `khata` (`SUPPLIER` payouts restricted to `OWNER`) |
| `/api/campaigns` | `GET /templates`, `GET /segments`, `POST ""`, `GET ""`, `PUT /{campaign_id}/increment` | `require_permission("whatsapp_broadcast")` |
| `/api/reports` | `GET /gst`, `GET /stock`, `GET /profit-loss`, `GET /dashboard`, `GET /analytics`, `GET /export/pdf`, `GET /export/accounting/summary`, `GET /export/accounting`, `GET /notifications` | `/dashboard` & `/notifications`: any active authenticated user (notifications filtered per user permissions); all other report/export endpoints: `require_permission("reports")` |
| `/api/invoices` | `GET /{sale_id}/pdf`, `GET /{sale_id}/s3-url`, `GET /purchase/{purchase_id}/pdf`, `GET /purchase/{purchase_id}/s3-url` | `billing` / `purchases` / `OWNER` |
| `/api/eway-bill` | `POST /sales/{sale_id}/generate-json`, `PUT /sales/{sale_id}/number` | `require_permission("billing")` |
| `/api/expenses` | `GET ""`, `POST ""`, `PUT /{expense_id}`, `DELETE /{expense_id}` | `require_permission("expenses")` |
| `/api/settings` | `GET ""`, `PUT ""`, `POST /logo`, `DELETE /logo`, `GET /upi-qr`, `GET /test-slip.pdf`, `GET /upi-standee.pdf` | `GET ""` & `/upi-qr`: authenticated store user; mutations & PDF standee: `OWNER`-only |
| `/api/agri-doctor` | `POST /ask-public`, `POST /diagnose`, `GET /crops`, `GET /advisories`, `GET /recommend` | `/ask-public` is unauthenticated + IP rate-limited; `/diagnose`, `/crops`, `/advisories`, `/recommend` are tenant-authenticated |
| Root / Uploads | `GET /health`, `GET /`, `GET /uploads/{filename}`, `GET /api/uploads/{filename}` | `/uploads/*` strictly validates shop ownership (`serve_tenant_upload`) |

---

## 3. Core Algorithms & Sequence Flows

### 3.1 Authentication, Google OAuth Bridge & Staff RBAC

Because `BackendFunction` runs inside VPC private subnets, Google Sign-In uses a 2-hop cryptographic bridge between `FrontendFunction` (internet-facing) and `BackendFunction` ([frontend/lambda_handler.py](file:///Users/pro/Desktop/ks/frontend/lambda_handler.py#L246-L408) & [google_auth.py](file:///Users/pro/Desktop/ks/backend/app/utils/google_auth.py)):

```mermaid
sequenceDiagram
    actor User as Store Owner / User
    participant FE as Frontend SPA Lambda (/oauth/google-verify)
    participant Google as Google OAuth2 API
    participant BE as Backend FastAPI Lambda (/api/auth/google)
    participant DB as PostgreSQL RDS

    User->>Google: Complete Google Identity Sign-In
    Google-->>User: Google ID Token / Access Token
    User->>FE: POST /oauth/google-verify {credential}
    FE->>Google: GET /tokeninfo (+ /userinfo if access_token)
    Google-->>FE: Verified {sub, email, email_verified, aud, name}
    FE->>FE: Assert aud == GOOGLE_CLIENT_ID
    FE->>FE: Sign claims + exp(+120s) w/ HMAC-SHA256 (GoogleBridgeSigningSecret)
    FE-->>User: 200 {"verified_credential": "nockbill_gauth.<b64>.<sig>"}
    User->>BE: POST /api/auth/google {credential: "nockbill_gauth...", mode}
    BE->>BE: Constant-time HMAC verify + check exp & email_verified
    BE->>DB: Match User by google_sub (or verified email) & check ShopSettings
    DB-->>BE: User + ShopSettings
    BE-->>User: 200 Set-Cookie access_token (HttpOnly, SameSite=Lax) + TokenResponse
```

**Staff RBAC Permission Model ([utils/auth.py](file:///Users/pro/Desktop/ks/backend/app/utils/auth.py#L223-L256)):**
- `OWNER` always resolves `True` for all 11 permissions.
- `STAFF` defaults to `DEFAULT_STAFF_PERMISSIONS`:
  - Enabled by default: `billing: True`, `inventory_view: True`.
  - Disabled by default (Owner toggleable per user via `PUT /api/auth/users/{id}`): `inventory_manage`, `inventory_refill`, `returns`, `whatsapp_broadcast`, `khata`, `purchases`, `reports`, `expenses`, `price_lists`.
- Automatically grants `inventory_view: True` whenever `inventory_manage` or `inventory_refill` is enabled.

---

### 3.2 Atomic POS Billing, Locking & FEFO/FIFO Deduction (`POST /api/sales`)

Implemented in [sales.py](file:///Users/pro/Desktop/ks/backend/app/routers/sales.py#L335-L700) and [stock_sync.py](file:///Users/pro/Desktop/ks/backend/app/utils/stock_sync.py#L73-L160):

```mermaid
sequenceDiagram
    participant Client as POS Terminal
    participant API as sales.create_sale
    participant DB as PostgreSQL RDS

    Client->>API: POST /api/sales (items, payment_method, cash/upi/credit, idempotency_key)
    API->>API: Validate Khata/Split Phone rule & Owner-only bill discount
    API->>DB: Query Sale WHERE (shop_id, idempotency_key)
    alt Replay Hit
        DB-->>Client: Return serialized existing Sale
    end
    API->>DB: SELECT products WHERE shop_id & id IN sorted_ids ORDER BY id ASC FOR UPDATE
    API->>DB: SELECT product_batches WHERE product_id IN sorted_ids ORDER BY product_id, id ASC FOR UPDATE
    API->>API: Sort active batches per product via batch_rotation_sort_key()
    API->>API: Derive authoritative prices, discounts & CGST/SGST/IGST in Decimal
    API->>API: _resolve_payment_split() -> validate cash + upi + credit within Rs.1 of grand_total
    API->>DB: SELECT shop_settings WHERE id=shop_id FOR UPDATE -> increment invoice_counter
    API->>DB: INSERT Sale, SaleItems (w/ immutable cost_price), GstTransactions, InventoryTransactions
    API->>DB: Update ProductBatch.current_stock, Product.current_stock, sync priority batch
    API->>DB: COMMIT Transaction
    DB-->>Client: 201 Created SaleResponse
```

**Category-Aware Batch Rotation Key (`batch_rotation_sort_key`):**
Returns a 4-tuple `(is_expired, no_expiry_flag, normalized_expiry, batch_id)`:
1. **`Others` (Hardware / Sprayers / Tools)**: `(0, 1, "9999-12-31", id)` → strict **FIFO** (oldest batch `id` first).
2. **Expiry-bearing categories (`Fertilizer`, `Pesticide`, `Seeds`, `Micronutrients`, `Bio-Fertilizer`, `Microgreens`, `Organic`)**:
   - Unexpired batches (`is_expired=0`) strictly precede expired batches (`is_expired=1`).
   - Earliest `expiry_date` (`YYYY-MM` normalized to `YYYY-MM-28` for comparison) sells first (**FEFO**).
   - Batches without an expiry date fall back to FIFO after dated batches (`no_expiry_flag=1`).

---

### 3.3 Sales Return & Credit Note Reversal (`POST /api/returns`)

Implemented in [returns.py](file:///Users/pro/Desktop/ks/backend/app/routers/returns.py#L152-L460):
1. Checks idempotency (`returns.create` via `idempotency_records`).
2. Row-locks parent `Sale` first (`with_for_update()`), preventing race conditions from concurrent partial returns.
3. Queries cumulative previously returned quantities and rupees per `sale_item_id` so total refunded rupees can never exceed what the farmer originally paid (`FIN-01`, `FIN-02`).
4. Locks involved `Product` and `ProductBatch` rows in sorted ascending ID order, increments batch stock & product total stock, re-syncs the priority sellable batch, writes `InventoryTransaction(RETURN)`, and snapshots `cost_price` into `SalesReturnItem` for net P&L accuracy (`SD2`).

---

### 3.4 Tally Prime XML & Busy Accounting Excel Export

Implemented in [accounting_export.py](file:///Users/pro/Desktop/ks/backend/app/reports/accounting_export.py) and [reports.py](file:///Users/pro/Desktop/ks/backend/app/routers/reports.py#L1467-L1606):

- **Double-Entry Sign & Balance Invariant (`generate_tally_prime_xml`)**:
  - Tally convention: Debits carry `<ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>` with **negative** `<AMOUNT>`, Credits carry `No` with **positive** `<AMOUNT>`.
  - Every emitted `<VOUCHER>` asserts `sum(amounts) == Decimal("0.00")`. Any penny rounding difference between `taxable + CGST + SGST + IGST` and `grand_total` is posted cleanly to `<LEDGERNAME>Round Off</LEDGERNAME>`.
  - **SPLIT Sales**: `_split_sale_debit_legs()` emits separate debit entries for `Cash` (`-cash_paid`), `UPI / Bank` (`-upi_paid`), and the Farmer's `Sundry Debtors` ledger (`-credit_amount`).
  - Uses `xml.etree.ElementTree` + whitespace collapsing (`_clean_line`) so special characters (`&`, `<`, `>`) are safely escaped into `&amp;`, `&lt;`, `&gt;`.

- **Busy Accounting / CA Workbook (`generate_busy_accounting_excel`)**:
  - Generates 5 formatted worksheets via `openpyxl`: `Summary`, `Sales_Vouchers`, `Purchase_Vouchers`, `Credit_Notes`, `Khata_Receipts_Payouts`.
  - Every string cell passes through `sanitize_excel_cell()` in [helpers.py](file:///Users/pro/Desktop/ks/backend/app/utils/helpers.py#L354-L361), prefixing leading `=`, `+`, `-`, `@`, `\t`, or `\r` with `'` to neutralize formula injection.

---

### 3.5 Agri Doctor AI 3-Tier Engine & Crop-Safety Guardrails

Implemented in [agri_doctor_ai.py](file:///Users/pro/Desktop/ks/backend/app/services/agri_doctor_ai.py):

1. **Domain & Prompt-Injection Guardrail**: Rejects non-agricultural queries or system prompt leaks before calling external LLMs.
2. **Dual Free-Tier LLM Fallback Chain**:
   - Tier 1: **Google Gemini 2.5 Flash** (`GEMINI_API_KEY`, 12s timeout)
   - Tier 2: **Groq Llama 3.3 70B Versatile** (`GROQ_API_KEY`) on timeout/429/failure
   - Tier 3: **Verified ICAR / CIB&RC Offline Knowledge Base** (`app.data.agri_doctor_kb`)
3. **Deterministic Inventory Matching Safety Rules (`_match_shop_products`)**:
   - **Unexpired FEFO Gate**: Blocks expired batches (`expiry_date < today`) from recommendations.
   - **Herbicide Quarantine**: Never recommends herbicides (`Glyphosate`, `Paraquat`, `Pendimethalin`, `2,4-D`, etc.) when the farmer asks about an insect, fungus, or nutrient deficiency unless weed control is explicitly requested.
   - **Broadleaf 2,4-D Protection**: Blocks 2,4-D against sensitive broadleaf crops (`Cotton`, `Chilli`, `Tomato`, `Soybean`, etc.).
   - **Microgreens Chemical Ban**: Suppresses synthetic pesticides/fertilizers for microgreen queries, permitting organic/bio inputs only.

---

### 3.6 Multi-Worker Rate Limiting & Savepoint Idempotency

- **Rate Limiter ([rate_limit.py](file:///Users/pro/Desktop/ks/backend/app/utils/rate_limit.py))**:
  - Extracts authoritative IP (`get_client_ip`) trusting verified `CloudFront-Viewer-Address` or Mangum `requestContext.http.sourceIp` or rightmost proxy hop (never spoofing slot 0 of `X-Forwarded-For`).
  - On PostgreSQL, acquires `SELECT pg_advisory_xact_lock(hashtext(:b))`, prunes expired bucket events and global rows >24h old (`SD6`), and atomically inserts via `INSERT INTO rate_limit_events ... WHERE (SELECT COUNT(*) ...) < :lim`. Rejects overflow with HTTP `429` + `Retry-After`.
- **Idempotency Ledger ([idempotency.py](file:///Users/pro/Desktop/ks/backend/app/utils/idempotency.py))**:
  - `save_idempotent_response` inserts inside a SQLAlchemy nested savepoint (`with db.begin_nested():`); on concurrent `IntegrityError`, rolls back the savepoint and replays the winning transaction's cached JSON response (`get_idempotent_replay`).

---

## 4. Frontend Low-Level Architecture

### 4.1 Routing, Access Guards & Code Splitting ([App.tsx](file:///Users/pro/Desktop/ks/frontend/src/App.tsx) & [vite.config.ts](file:///Users/pro/Desktop/ks/frontend/vite.config.ts))
- **Vendor Manual Chunks**: Separates `react-vendor`, `recharts-vendor`, and `icons-vendor`; every page route is `React.lazy()` loaded with `<Suspense fallback={<RouteLoading />}>` to keep initial `/` landing bundle small.
- **Route Guards**:
  - `ProtectedRoute`: Checks auth session + redirects non-active/expired accounts (`PENDING`, `EXPIRED`, `SUSPENDED`, `CANCELLED`, `PAST_DUE`) to `/subscription`.
  - `PermissionRoute`: Validates `user.role === 'owner'` or `hasPermission(permission)`, redirecting unauthorized staff cleanly to `/dashboard`.
- **`RouteMetaSync`**: Synchronizes `document.title` and `<meta name="description">` on route transitions.

### 4.2 Context Providers & API Layer ([api/client.ts](file:///Users/pro/Desktop/ks/frontend/src/api/client.ts), [api/index.ts](file:///Users/pro/Desktop/ks/frontend/src/api/index.ts))
- **`AuthContext`**: Hydrates session via `GET /api/auth/session` (HttpOnly cookie); stores **zero** JWT tokens or credentials in `localStorage` / `sessionStorage`.
- **`ShopContext`**: Holds shop branding, custom invoice template settings, and statutory license flags.
- **`ToastContext`**: Centralized in-app toast queue (`showToast(message, type)` replacing native browser `alert()`/`confirm()`).

### 4.3 Specialized Client Mechanics
- **POS Multi-Cart & Farmer Intelligence ([BillingPage.tsx](file:///Users/pro/Desktop/ks/frontend/src/pages/BillingPage.tsx))**:
  - In-memory **Hold / Park Carts (`F9`)** allows parking multiple simultaneous farmer carts without losing scanned items or split tender state.
  - Typing a 10-digit mobile number triggers `khataApi.lookupCustomer(phone)` to populate the **Farmer Crop & History Sidebar** (active crops, Khata due, last 5 bills, and 45-day active-molecule resistance warnings).
- **Verified Binary File Downloads ([pdfExport.ts](file:///Users/pro/Desktop/ks/frontend/src/utils/pdfExport.ts))**:
  - Fetches PDFs as `Blob`, checks `%PDF-` magic header bytes before triggering an anchor download or new viewer tab (never invokes `window.print()` or `document.write()` which violate Trusted Types / CSP).
  - Accounting exports (`reportsApi.downloadAccountingExport`) parse `Content-Disposition` filename headers and revoke temporary object URLs after 60s.
