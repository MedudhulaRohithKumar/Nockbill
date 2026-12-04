# Infrastructure Architecture

This document describes the production **AWS Serverless** infrastructure (defined in AWS SAM / CloudFormation), **CDN & edge routing**, **CI/CD pipelines**, and **local Docker development environment** for **NockBill Solutions (Kisan Seva Kendra)**.

---

## 1. Production AWS Serverless Topology

Production runs as a two-stack AWS Serverless architecture in `ap-south-1` (Mumbai) with an optional global CloudFront CDN custom-domain layer (`nockbill.com`).

```mermaid
flowchart TD
    User["Farmer / Cashier / Admin Browser"] -->|HTTPS HTTP/2 & HTTP/3| Route53["Route 53 & ACM TLSv1.2_2021"]
    Route53 --> CF["Amazon CloudFront UnifiedDistribution"]

    CF -->|"/*, /assets/*, /images/* (GET/HEAD)"| FE["FrontendFunction Lambda (Python 3.13, 512MB, 15s)"]
    CF -->|"/api/*, /uploads/* (CachingDisabled + AllViewerExceptHostHeader)"| BE["BackendFunction Lambda Container (Python 3.13.18, 1024MB, 30s)"]

    FE -->|"/oauth/google-verify (Public Internet)"| GoogleOAuth["Google OAuth2 tokeninfo & userinfo"]
    FE -->|GetSecretValue| SM["AWS Secrets Manager (4 Secrets)"]

    subgraph VPC["ServerlessVpc (10.0.0.0/16)"]
        subgraph PubSub["PublicSubnet1 (10.0.101.0/24)"]
            IGW["Internet Gateway"]
            NAT["NAT Gateway + EIP"]
        end

        subgraph PrivSub["PrivateSubnet1 (10.0.1.0/24) & PrivateSubnet2 (10.0.2.0/24)"]
            BE
            RDS[("PostgreSqlInstance RDS PostgreSQL 16.10 gp3 Encrypted")]
            S3VPCE["S3 Gateway VPC Endpoint"]
        end

        BE -->|"TCP 5432 (LambdaSG -> DatabaseSG)"| RDS
        BE -->|Private AWS Backbone| S3VPCE
        BE -->|Outbound HTTPS via NAT| NAT
    end

    NAT --> IGW
    IGW -->|HTTPS| ExtAPIs["SES / Gemini 2.5 Flash / Groq Llama 3.3"]
    S3VPCE --> S3Data["4 Encrypted S3 Data Buckets"]
    S3Data -->|Server Access Logs| S3Logs["S3AccessLogsBucket (90d Expiry)"]
    CF -->|CDN Access Logs| CFLogs["CloudFrontAccessLogsBucket (90d Expiry)"]

    SFN_BE["BackendReportsStateMachine"] -->|Invoke Async Action| BE
    SFN_FE["FrontendDeployStateMachine"] -->|Invoke Warmup & Validate| FE
    SFN_BE --> SNS["ReportAlertTopic (Amazon SNS Email)"]
    SFN_FE --> SNS
```

**Core Templates:**
- Base Serverless Stack: [cloudformation_serverless.yaml](file:///Users/pro/Desktop/ks/infrastructure/cloudformation_serverless.yaml)
- Custom Domain & Edge CDN Stack: [cloudfront_custom_domain.yaml](file:///Users/pro/Desktop/ks/infrastructure/cloudfront_custom_domain.yaml)
- SAM Deploy Config (`ks-serverless-prod`, region `ap-south-1`): [samconfig.toml](file:///Users/pro/Desktop/ks/infrastructure/samconfig.toml)

---

## 2. Networking & Security Groups

Defined in [cloudformation_serverless.yaml](file:///Users/pro/Desktop/ks/infrastructure/cloudformation_serverless.yaml#L143-L333):

| Resource | Logical ID | Configuration | Purpose |
| :--- | :--- | :--- | :--- |
| **VPC** | `ServerlessVpc` | `10.0.0.0/16`, DNS hostnames & support enabled | Network boundary isolating compute and RDS |
| **Private Subnets** | `PrivateSubnet1`, `PrivateSubnet2` | `10.0.1.0/24` (AZ 0), `10.0.2.0/24` (AZ 1) | Multi-AZ placement for `DbSubnetGroup` and `BackendFunction` |
| **Public Subnet** | `PublicSubnet1` | `10.0.101.0/24` (`MapPublicIpOnLaunch: false`) | Hosts `NatGateway` and routes `0.0.0.0/0` → `InternetGateway` |
| **NAT Gateway** | `NatGateway` + `NatGatewayEip` | Conditional (`EnableNatGateway == 'true'`) | Outbound internet for VPC-attached `BackendFunction` (Secrets Manager, SES, Google OAuth, Gemini/Groq APIs) |
| **S3 Gateway Endpoint** | `S3GatewayEndpoint` | `com.amazonaws.${AWS::Region}.s3` attached to `PrivateRouteTable` | Keeps S3 uploads/downloads on AWS backbone with zero NAT data-processing cost |
| **Lambda SG** | `LambdaSecurityGroup` | All egress permitted (`0.0.0.0/0`) | Attached to `BackendFunction` ENIs |
| **Database SG** | `DatabaseSecurityGroup` | TCP `5432` ingress ONLY from `LambdaSecurityGroup` + self-ingress | Blocks direct external/public network access to RDS |

> **Why Google OAuth Verification Runs on `FrontendFunction`**:
> `FrontendFunction` lives outside the VPC with direct internet connectivity. When a browser signs in via Google Identity Services, `POST /oauth/google-verify` validates the token against `https://oauth2.googleapis.com/tokeninfo` directly, wraps the verified identity claims in a 120-second HMAC-SHA256 bridge payload signed with `GoogleBridgeSigningSecret` (`nockbill_gauth.<claims_b64>.<sig>`), and forwards it to `/api/auth/google` on `BackendFunction`.

---

## 3. Compute Layer (`AWS Lambda`)

### 3.1 Backend API & Async Worker (`BackendFunction`)
- **Function Name**: `ks-backend-api-{Environment}` (`AWS::Serverless::Function`, `PackageType: Image`)
- **Container Image** ([Dockerfile.lambda](file:///Users/pro/Desktop/ks/backend/Dockerfile.lambda)):
  - Base: `python:3.13.18-slim`
  - OS packages: `tesseract-ocr`, `tesseract-ocr-eng`, `libgl1`, `libglib2.0-0`
  - Runtime: `awslambdaric==3.0.0` + production Python wheels (`pytest`/`coverage` stripped)
  - Non-root execution: `useradd -m -u 1000 appuser`, `USER appuser` (`docker:S6585` compliant)
- **Sizing**: `1024 MB` memory, `30s` timeout, optional `ReservedConcurrentExecutions` (`BackendReservedConcurrency`, `0` = unreserved on free-tier accounts).
- **Execution Modes** ([lambda_handler.py](file:///Users/pro/Desktop/ks/backend/app/lambda_handler.py)):
  1. **HTTP Mode**: Mangum ASGI adapter (`Mangum(app, lifespan="off")`) invoked via `BackendFunctionUrl` (`AuthType: NONE`, protected at middleware level by `X-Origin-Verify` when configured + CORS + JWT/Cookie + CSRF checks).
  2. **Async Action Mode**: Invoked by AWS Step Functions / CLI (`action` key without HTTP fields): `warmup`, `migrate_and_seed`, `init_db`, `extract_monthly_summary`, `generate_gst_report_pdf`, `generate_stock_valuation_excel`.
- **Database Pool Tuning**: `DB_POOL_SIZE=1`, `DB_MAX_OVERFLOW=1` per Lambda execution environment to prevent exhausting `max_connections` on `db.t4g.micro`.
- **Production Guards**: `AUTO_MIGRATE_ON_STARTUP="false"`, `ENABLE_API_DOCS="false"`, `BACKEND_ENVIRONMENT="production"`, `SUBSCRIPTION_PAYMENT_MODE="live"`.

### 3.2 Frontend SPA & OAuth Bridge (`FrontendFunction`)
- **Function Name**: `ks-frontend-spa-{Environment}` (`Runtime: python3.13`, `Handler: lambda_handler.handler`)
- **Sizing**: `512 MB` memory, `15s` timeout.
- **Capabilities** ([frontend/lambda_handler.py](file:///Users/pro/Desktop/ks/frontend/lambda_handler.py)):
  - Serves `frontend/dist/` assets with SHA-256 `ETag` (`304 Not Modified`), `Cache-Control: public, max-age=31536000, immutable` for hashed `/assets/*`, `public, max-age=86400` for `/images/*` & `/captions/*`, and SPA `index.html` fallback for React Router paths (excluding unknown files/probes which return 404).
  - Enforces path traversal protection (`os.path.normpath`), strict CSP with `require-trusted-types-for 'script'`, HSTS preload, and exact-origin CORS allowlists.
  - Handles `POST /oauth/google-verify` and optional `/api/*` pass-through reverse proxy (`BACKEND_API_URL`) for direct Lambda URL testing before CloudFront.

---

## 4. Database, Object Storage & Secrets

### 4.1 Amazon RDS PostgreSQL (`PostgreSqlInstance`)
- **Identifier**: `ks-postgres-{Environment}-enc`
- **Engine**: PostgreSQL `16.10`, `gp3` storage (`DbAllocatedStorage`, default `20 GB`), `DbInstanceClass` (default `db.t4g.micro`).
- **Security & Durability**:
  - `PubliclyAccessible: false`, placed in `DbSubnetGroup` (`PrivateSubnet1`, `PrivateSubnet2`).
  - `StorageEncrypted: true` (supports `DbSnapshotIdentifier` for zero-data-loss encrypted migration).
  - `DeletionProtection: true` (prod default), `DeletionPolicy: Snapshot`, `UpdateReplacePolicy: Snapshot`.
  - `MultiAZ` parameter (`EnableMultiAz`), `BackupRetentionPeriod` (template default `7` days; CI/CD override variable `DB_BACKUP_RETENTION_DAYS`).

### 4.2 Amazon S3 Buckets (`AES256`, Public Access Blocked)

| Bucket Logical ID | Naming Pattern | Lifecycle Rules | Server Access Logging | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `SalesInvoicesBucket` | `ks-sales-invoices-{AccountId}-{Env}` | `STANDARD_IA` at 90d → `GLACIER` at 365d | `S3AccessLogsBucket` (`sales-invoices/`) | Customer GST tax invoice PDFs (`shops/{shop_id}/records/{sale_id}/YYYY/MM/DD/`) |
| `PurchaseBillsBucket` | `ks-purchase-bills-{AccountId}-{Env}` | `STANDARD_IA` at 90d | `S3AccessLogsBucket` (`purchase-bills/`) | Distributor inward purchase bill PDFs |
| `GstReportsBucket` | `ks-gst-reports-{AccountId}-{Env}` | `STANDARD_IA` at 180d | `S3AccessLogsBucket` (`gst-reports/`) | Monthly statutory GST summary PDFs |
| `StockReportsBucket` | `ks-stock-reports-{AccountId}-{Env}` | Standard retention | `S3AccessLogsBucket` (`stock-reports/`) | Monthly stock valuation `.xlsx` workbooks |
| `S3AccessLogsBucket` | `ks-s3-access-logs-{AccountId}-{Env}` | Expires after 90d | — | Audit access logs for all 4 data buckets |
| `CloudFrontAccessLogsBucket` | `ks-cf-access-logs-{AccountId}` | Expires after 90d | — | CloudFront distribution edge access logs (`cdn-access/`) |

### 4.3 Secrets Management (`AWS Secrets Manager`)
All runtime secrets are referenced via IAM-scoped `secretsmanager:GetSecretValue` ARNs and fetched at cold start ([secrets.py](file:///Users/pro/Desktop/ks/backend/app/config/secrets.py)):

| Secret Resource | Env Var Passed to Lambda | Contents / Generation | Consumers |
| :--- | :--- | :--- | :--- |
| `PostgreSqlSecret` | `DB_SECRET_ARN` | JSON (`username`, `password`, `host`, `port`, `dbname`) | `BackendFunction` |
| `JwtSigningSecret` | `JWT_SECRET_ARN` | 64-char generated secret (no punctuation) | `BackendFunction` |
| `GoogleBridgeSigningSecret` | `GOOGLE_BRIDGE_SECRET_ARN` | 64-char generated HMAC secret | `BackendFunction`, `FrontendFunction` |
| `PaymentWebhookSecret` | `PAYMENT_WEBHOOK_SECRET_ARN` | 64-char generated HMAC secret | `BackendFunction` |

---

## 5. Edge Routing, Caching & Security Headers (`CloudFront`)

Defined in [cloudfront_custom_domain.yaml](file:///Users/pro/Desktop/ks/infrastructure/cloudfront_custom_domain.yaml):

| Path Pattern | Target Origin | Cache Policy | Origin Request Policy | Allowed HTTP Methods |
| :--- | :--- | :--- | :--- | :--- |
| `/api/*` | `BackendApiOrigin` | `CachingDisabled` (`4135ea2d-6df8-47a0-a0da-92f2a2a5f3b5`) | `AllViewerExceptHostHeader` (`b689b0a8-53d0-40ab-baf2-68738e2966ac`) | `GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE` |
| `/uploads/*` | `BackendApiOrigin` | `CachingDisabled` | `AllViewerExceptHostHeader` | `GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE` |
| `/assets/*` | `FrontendSpaOrigin` | `StaticAssetCachePolicy` (`1h–1y`, Gzip + Brotli) | None | `GET, HEAD, OPTIONS` |
| `/images/*` | `FrontendSpaOrigin` | `StaticAssetCachePolicy` (`1h–1y`, Gzip + Brotli) | None | `GET, HEAD, OPTIONS` |
| `/*` (Default) | `FrontendSpaOrigin` | `SpaDocumentCachePolicy` (`Min=0, Default=0, Max=1y`, honors origin `Cache-Control`) | None | `GET, HEAD, OPTIONS` |

- **Origin Isolation (`INF-01`)**: Optional `OriginVerifySecret` is attached via `OriginCustomHeaders` (`X-Origin-Verify`) and verified using constant-time `hmac.compare_digest` in `SecurityHeadersMiddleware` (blocking direct origin bypasses except `/health`).
- **Response Headers (`EdgeSecurityHeadersPolicy`)**: Enforces `Strict-Transport-Security` (`max-age=31536000; includeSubDomains; preload`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, strict `Content-Security-Policy` (including `require-trusted-types-for 'script'`), and strips `Server`, `X-Powered-By`, and `x-amz-server-side-encryption`.

---

## 6. Async Orchestration (`Step Functions`) & Messaging (`SES` / `SNS`)

1. **`BackendReportsStateMachine`** ([step_functions_backend_reports.json](file:///Users/pro/Desktop/ks/infrastructure/step_functions_backend_reports.json)):
   - `ExtractMonthlyTransactions` (`extract_monthly_summary`, 3 retries w/ 2x backoff) → Parallel branch (`GenerateGstPdfAndUploadS3` + `GenerateStockValuationExcelAndUploadS3`) → `NotifyOwnerReportReady` via `ReportAlertTopic` (Amazon SNS email). Catches failures to `ReportGenerationFailed`.
   - Every action iterates per `shop_id` inside `_resolve_target_shops` so tenant reports are never cross-contaminated.
2. **`FrontendDeployStateMachine`** ([step_functions_frontend_deploy.json](file:///Users/pro/Desktop/ks/infrastructure/step_functions_frontend_deploy.json)):
   - `ValidateFrontendBundle` (`validate_bundle`) → `PrewarmFrontendContainers` (`warmup`) → `CheckCloudFrontConfigured` Choice → optional CDN cache invalidation step → SNS notification.
3. **Amazon SES**: Sends welcome emails, password reset 6-digit OTPs, and transaction notifications from `SES_SENDER_EMAIL` (`admin@nockbill.com`).

---

## 7. CI/CD Pipelines & Local Development

### 7.1 GitHub Actions Deployment ([deploy.yml](file:///Users/pro/Desktop/ks/.github/workflows/deploy.yml))
Triggered on push to `main` / `Dev` or manual `workflow_dispatch`:
1. **Frontend Build**: Node 24 LTS → `npm ci --ignore-scripts` → `npm run build` → verifies `frontend/dist/index.html`.
2. **SAM Validation & Build**: Python 3.13 + SAM CLI (`--proto "=https"`) → `sam validate --lint` → cleans up stuck `REVIEW_IN_PROGRESS` / `ROLLBACK_COMPLETE` stacks → `sam build`.
3. **Zero-Data-Loss Encrypted RDS Migration**: Detects legacy unencrypted `ks-postgres-{env}` instance if present, snapshots it, copies to KMS-encrypted snapshot (`alias/aws/rds`), and passes `DbSnapshotIdentifier` to restore into `ks-postgres-{env}-enc`.
4. **SAM Deploy**: Deploys stack `ks-serverless-{env}` with `CAPABILITY_IAM CAPABILITY_NAMED_IAM`.
5. **Post-Deploy Migrations**: Invokes `ks-backend-api-{env}` asynchronously/directly with `{"action":"migrate_and_seed"}` (holding PostgreSQL advisory lock `727274001`) so cold-start HTTP workers never contend on DDL.

### 7.2 Quality & Coverage CI ([sonarcloud.yml](file:///Users/pro/Desktop/ks/.github/workflows/sonarcloud.yml))
- Runs `python3 backend/tests/generate_coverage_xml.py` → outputs Cobertura [coverage.xml](file:///Users/pro/Desktop/ks/coverage.xml).
- Runs `node frontend/scripts/run_coverage.mjs` → outputs LCOV [lcov.info](file:///Users/pro/Desktop/ks/frontend/coverage/lcov.info).
- Submits both reports + sources (`backend/app,frontend/src`) to SonarQube Cloud.

### 7.3 Local Docker Compose ([docker-compose.yml](file:///Users/pro/Desktop/ks/docker-compose.yml))
- **`db`**: `postgres:15-alpine` (`fertilizer_shop` on port `5432`) with persistent `postgres_data` volume & `pg_isready` healthcheck.
- **`backend`**: Built from `backend/Dockerfile` (`uvicorn` on port `8000`, Tesseract OCR, mounted `./backend/app` and `~/.aws:ro`). When run without Docker, defaults to local SQLite WAL (`sqlite:///./fertilizer_db.sqlite3`).
- **`frontend`**: Built from `frontend/Dockerfile` (Vite dev server on port `5173`, proxying `/api` and `/uploads` to backend).
