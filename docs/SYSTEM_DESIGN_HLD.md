# System Design — High-Level Design (HLD)

## 1. System Overview & Core Objectives

**NockBill Solutions (Kisan Seva Kendra)** is a multi-tenant SaaS ERP & POS platform built specifically for Indian agricultural input dealers (Fertilizers, Pesticides, Seeds, Micronutrients, Bio-Fertilizers, Microgreens, Organics, and Farm Hardware).

### 1.1 Functional Pillars
1. **High-Speed Counter POS Billing**: Barcode scanning, item-level & bill-level discounts (owner-restricted), intrastate CGST+SGST vs interstate IGST calculation, **Split Payments** (`Cash + UPI + Partial Khata`), **Hold / Park Multi-Cart (`F9`)**, ESC/POS thermal slips, customizable A4 GST PDFs, and E-Way Bill JSON generation.
2. **Batch, Expiry & Regulatory Inventory**: FEFO (First-Expired, First-Out) and FIFO batch deduction, category-aware GST auto-defaults, manufacturer trade-name resolution, 1D Code-128 thermal barcode label printing, inward refill/purchase invoices, and Tesseract OCR invoice scanning.
3. **Farmer & Supplier Khata + Compliance**: Farmer credit (`Udhar`) ledger, supplier payable settlements, cashier end-of-day shift handover reconciliation, expiry clearance markdowns, statutory **Fertilizer Form-O / Stock-cum-Price Register**, and a POS Farmer Crop & Purchase History sidebar with 45-day active-molecule resistance watch.
4. **Statutory Reporting & Accounting Export**: Live IST GSTR-1 breakdown, P&L (using immutable sale-time COGS snapshots), Stock Valuation, live store notification bell feed, and one-click **Tally Prime (`.xml`)** & **Busy Accounting / CA Excel (`.xlsx`)** exports.
5. **Agri Doctor AI & Farmer Marketing**: Public agricultural Q&A widget plus tenant inventory-aware crop diagnosis powered by Gemini → Groq → Verified ICAR/CIB&RC KB with deterministic herbicide/chemical safety guardrails, and English-only WhatsApp seasonal broadcast segmentation.
6. **Multi-Tenant IAM & Staff RBAC**: Store Owner (root) vs IAM Staff accounts (`SHOP-XXXXX` login slug), granular 11-module permission toggles, Google OAuth Sign-In, email OTP password reset, and subscription gating.

### 1.2 Non-Functional Requirements (NFRs)

| Dimension | Architectural Guarantee |
| :--- | :--- |
| **Tenant Isolation** | Mandatory `shop_id` derivation from authenticated JWT/session (`get_user_shop_id` throws `403`, never falls back to Shop #1), S3 prefix isolation `shops/{shop_id}/`, per-shop unique barcode/invoice sequences. |
| **Financial & Inventory Integrity** | Exact `Decimal` arithmetic (`Numeric(14,2)` / `Numeric(12,3)`), server-derived prices & GST (clients cannot tamper prices), deadlock-free row-level locking (`SELECT ... FOR UPDATE`), and idempotent financial writes. |
| **Availability & Latency** | Stateless Lambda workers behind CloudFront edge caching for static assets; single-roundtrip SQL `GROUP BY` analytics; FEFO/FIFO sorted in memory over locked active batches. |
| **Security & Compliance** | Zero plaintext secrets in Lambda env vars, hybrid HttpOnly cookie + Bearer JWT with server revocation (`token_version`), CSRF & Trusted Types enforcement, distributed rate limiting, output neutralization (XML/PDF/HTML/Excel). |

---

## 2. High-Level System Architecture

```mermaid
flowchart LR
    subgraph Clients["Store & Farmer Touchpoints"]
        POS["Counter POS Browser (Desktop / Tablet / Mobile)"]
        Printer["Thermal 80mm / A4 Printer"]
        Scanner["USB Barcode Gun / Mobile Camera"]
    end

    subgraph Edge["Edge & Authentication"]
        CF["Amazon CloudFront CDN + Edge Security Headers"]
        GoogleGIS["Google Identity Services"]
    end

    subgraph ServerlessCompute["Serverless Application Tier"]
        FE["Frontend SPA Lambda (React 18 Vite Dist + Google OAuth HMAC Bridge)"]
        BE["FastAPI Backend Monolith (Mangum ASGI + 16 Domain Routers + ReportLab + Tesseract)"]
        SFN["AWS Step Functions (Monthly Reports & Deploy Warmup)"]
    end

    subgraph DataServices["Persistence & AWS Platform Services"]
        RDS[("RDS PostgreSQL 16.10 (Encrypted Multi-AZ Option)")]
        S3[("4 Encrypted S3 Buckets (Invoices, Purchases, GST, Stock)")]
        SM["AWS Secrets Manager"]
        SES["Amazon SES / SNS Alerts"]
    end

    subgraph ExternalAI["External AI Providers"]
        Gemini["Google Gemini 2.5 Flash"]
        Groq["Groq Llama 3.3 70B"]
    end

    POS -->|HTTPS| CF
    Scanner --> POS
    POS --> Printer
    CF -->|"/*, /assets/*"| FE
    CF -->|"/api/*, /uploads/*"| BE
    POS <-->|Sign-In Popup| GoogleGIS
    FE <-->|"/oauth/google-verify"| GoogleGIS
    BE -->|"SQLAlchemy / psycopg2"| RDS
    BE --> S3
    BE --> SM
    FE --> SM
    BE --> SES
    BE -.->|"Primary -> Fallback LLM"| Gemini
    BE -.->|"Fallback LLM"| Groq
    SFN --> BE
    SFN --> FE
    SFN --> SES
```

---

## 3. Logical Subsystems

| Subsystem | Responsibilities | Primary Modules |
| :--- | :--- | :--- |
| **Identity, Tenant & Billing Subscription** | Registration, captcha issuance/verification, login (`email`/`phone`/`GSTIN`/`SHOP-XXXXX` IAM), Google OAuth HMAC bridge verification, password reset OTPs, staff RBAC permissions, HMAC payment webhook activation & 402 enforcement | [auth.py](file:///Users/pro/Desktop/ks/backend/app/routers/auth.py), [utils/auth.py](file:///Users/pro/Desktop/ks/backend/app/utils/auth.py), [google_auth.py](file:///Users/pro/Desktop/ks/backend/app/utils/google_auth.py) |
| **Inventory, Batch & OCR Engine** | Multi-batch inward refills (`Purchase` + `ProductBatch`), FEFO/FIFO stock sync, price lists, duplicate checks, auto-barcodes, Code-128 labels, Tesseract image extraction | [products.py](file:///Users/pro/Desktop/ks/backend/app/routers/products.py), [purchases.py](file:///Users/pro/Desktop/ks/backend/app/routers/purchases.py), [inventory.py](file:///Users/pro/Desktop/ks/backend/app/routers/inventory.py), [ocr.py](file:///Users/pro/Desktop/ks/backend/app/routers/ocr.py), [stock_sync.py](file:///Users/pro/Desktop/ks/backend/app/utils/stock_sync.py) |
| **POS Billing & Sales Returns Engine** | Server-side price/discount/GST computation, split payments, atomic batch cascading, immutable `cost_price` capture, pro-rated returns & batch restock, ReportLab A4/thermal PDF invoices & S3 archival | [sales.py](file:///Users/pro/Desktop/ks/backend/app/routers/sales.py), [returns.py](file:///Users/pro/Desktop/ks/backend/app/routers/returns.py), [invoices.py](file:///Users/pro/Desktop/ks/backend/app/routers/invoices.py), [invoice_pdf.py](file:///Users/pro/Desktop/ks/backend/app/reports/invoice_pdf.py) |
| **Khata Ledger & Statutory Registers** | Customer Udhar & Supplier Payable aggregation, payments/payouts, Farmer History & 45-day resistance check, shift cash handover, Form-O register PDF, expiry clearance | [khata.py](file:///Users/pro/Desktop/ks/backend/app/routers/khata.py), [ledger_pdfs.py](file:///Users/pro/Desktop/ks/backend/app/reports/ledger_pdfs.py) |
| **Statutory Reports, Notifications & CA Export** | Dashboard KPIs, IST SQL `GROUP BY` analytics, GSTR-1/P&L/Stock PDF & Excel, E-Way Bill JSON, live notification bell collector, double-entry Tally Prime `.xml` & Busy `.xlsx` export | [reports.py](file:///Users/pro/Desktop/ks/backend/app/routers/reports.py), [accounting_export.py](file:///Users/pro/Desktop/ks/backend/app/reports/accounting_export.py), [eway_bill.py](file:///Users/pro/Desktop/ks/backend/app/routers/eway_bill.py) |
| **Agri Doctor AI & Marketing Hub** | Non-agro query firewall, dual LLM + KB synthesis, crop-safety molecule guardrails, seasonal English WhatsApp audience segmentation & dispatch tracking | [agri_doctor.py](file:///Users/pro/Desktop/ks/backend/app/routers/agri_doctor.py), [agri_doctor_ai.py](file:///Users/pro/Desktop/ks/backend/app/services/agri_doctor_ai.py), [campaigns.py](file:///Users/pro/Desktop/ks/backend/app/routers/campaigns.py) |

---

## 4. Key Architectural Decisions & Trade-Offs

### 4.1 Modular Monolith on AWS Lambda vs. Microservices
- **Decision**: Deploy a single cohesive **FastAPI modular monolith container (`BackendFunction`)** with 16 domain routers plus an asynchronous mode for Step Functions, paired with a separate lightweight **`FrontendFunction` (`python3.13`)**.
- **Rationale**: Eliminates inter-service network hops and distributed 2PC transactions across billing, batch deduction, Khata ledger, and GST generation — keeping POS checkouts strictly ACID inside a single PostgreSQL transaction. Moving Google `/oauth/google-verify` to `FrontendFunction` isolates public OAuth tokeninfo calls outside VPC NAT limits while keeping `BackendFunction` inside private subnets.

### 4.2 Tenant Isolation Strategy (Defense-in-Depth)
Every layer independently enforces tenant boundaries:
1. **Authentication Layer**: Every authenticated user carries a mandatory `shop_id` FK (`ShopSettings.id`). `get_user_shop_id()` rejects missing/invalid `shop_id` with HTTP `403`.
2. **Database Layer**: Every operational table includes `shop_id` (indexed); unique numbers (`barcode`, `invoice_number`, `return_number`, `idempotency_key`) are scoped per `(shop_id, ...)` composite indexes so shops never collide (`B1`).
3. **Storage & File Serving Layer**: S3 objects use `shops/{shop_id}/records/{record_id}/YYYY/MM/DD/{filename}`; local/API `/uploads/{filename}` routes verify shop ownership (`serve_tenant_upload`) with `Cache-Control: private` instead of a public unauthenticated directory mount (`M1`).
4. **Async Batch Jobs**: Step Functions tasks invoke `_resolve_target_shops()` and generate separate artifacts per `shop_id` (`C2`).

### 4.3 Security & Anti-Abuse Architecture
- **Hybrid Authentication + Revocation (`S6`)**: Tokens are issued as both **HttpOnly/Secure/SameSite=Lax** cookies (`access_token`) and JSON bearer tokens (for non-browser clients), never stored in `localStorage`/`sessionStorage` (`S8475`), and never accepted via `?token=` query params. Every JWT embeds `tv` (`user.token_version`), incremented atomically on `/logout` and password reset.
- **CSRF Defense (`SEC-05`)**: Any cookie-authenticated mutation (`POST`/`PUT`/`PATCH`/`DELETE`) without an explicit `Authorization: Bearer` header must pass `Sec-Fetch-Site` and `Origin`/`Referer` allowlist verification in `SecurityHeadersMiddleware`.
- **Origin Lock (`INF-01`)**: `X-Origin-Verify` shared header checked via `hmac.compare_digest` blocks direct hits bypassing CloudFront.
- **Stateless CAPTCHA + DB Anti-Replay**: Signed CAPTCHA images use HMAC-SHA256 (`nonce.expires_at.sig`); solving records `nonce` inside `used_captcha_nonces` so solved tokens cannot be replayed across Lambda containers.
- **Output Injection Prevention (`S3`, `S7`)**:
  - PDF/ReportLab: `escape_pdf_text()` escapes `& < > " '` and normalizes `₹` → `Rs.`.
  - Tally XML: `xml.etree.ElementTree` serializes nodes safely.
  - Excel Exports: `sanitize_excel_cell()` prefixes leading `=`, `+`, `-`, `@`, `\t`, `\r` with `'`.
  - Downloads: `sanitize_download_filename()` strips CR/LF, path separators, and quotes before `Content-Disposition`.

### 4.4 Timezone, Concurrency & Scalability
- **IST Calendar Consistency (`SD7`)**: All business reporting queries accept IST dates (`+05:30`), map `[00:00:00 IST, 23:59:59.999999 IST]` to UTC-naive DB ranges for index-friendly predicates, and aggregate daily/hourly series using PostgreSQL `INTERVAL '330 minutes'` / SQLite `'+5 hours', '+30 minutes'`.
- **SQL-Side Aggregation (`B5`/`B6`)**: Analytics (`GET /api/reports/analytics`) push revenue, GST, and immutable COGS (`SaleItem.cost_price`) sums into `GROUP BY` SQL queries rather than hydrating ORM lists in Python.
- **Connection Bounding & Upgrade Path**: Lambda workers hold `pool_size=1, max_overflow=1` (`~80–112` max connections on `db.t4g.micro`). When concurrency grows beyond ~40 simultaneous Lambda environments, attach **Amazon RDS Proxy** inside `PrivateSubnet1`/`PrivateSubnet2` (`DbSubnetGroup` and `DatabaseSecurityGroup` already allow intra-SG 5432 traffic).
- **Backup & Disaster Recovery**: Encrypted RDS snapshots (`DeletionPolicy: Snapshot`, configurable 7–35d automated backups, zero-data-loss encrypted migration workflow in `deploy.yml`), S3 versioning/lifecycle archival to Glacier (`SalesInvoicesBucket`), and idempotent post-deploy schema runner (`migrations.py`).
