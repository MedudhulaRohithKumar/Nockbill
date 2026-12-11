# NockBill Platform Owner Control Plane (`admin-console`)

Completely isolated management portal built exclusively for the company owner.
Never bundled into the customer frontend (`frontend/`) and shares **no** signing secrets, session cookies, or self-registration routes with customer tenants.

## Security Guarantees

1. **Zero Public Exposure / Edge Lock**:
   - Deploy on a dedicated private domain or VPN/Zero-Trust tunnel (Cloudflare Access, Tailscale, or AWS CloudFront + WAF IP allowlist + mTLS).
   - Set `ADMIN_ALLOWED_IPS` and `ADMIN_EDGE_ACCESS_SECRET` (`X-Admin-Edge-Secret` injected by CloudFront/Cloudflare) to block unauthorized traffic before authentication is even attempted.
2. **Single-Owner Phishing-Resistant Auth**:
   - No `/register` and no public password reset endpoints.
   - Requires Bcrypt password hash (`ADMIN_OWNER_PASSWORD_HASH`) + 6-digit RFC 6238 Authenticator **TOTP** (`ADMIN_TOTP_SECRET`).
   - Hard lockout after 3 failed login attempts (`429`) for 15 minutes.
   - Short-lived `HttpOnly; Secure; SameSite=Strict` cookies (`nockbill_owner_session`) signed with a dedicated `ADMIN_JWT_SECRET`.
3. **Step-Up TOTP Verification & Immutable Audit Log**:
   - Shop subscription overrides require a fresh TOTP code and mandatory reason note.
   - Every login, ticket reply, internal note, and shop mutation is written to `platform_audit_logs`.

## Generate Owner Password Hash & TOTP Secret

```bash
cd backend && .venv/bin/python -c '
import sys; sys.path.insert(0, "../admin-console/backend")
from admin_security import hash_owner_password, generate_totp_secret, build_otpauth_uri
sec = generate_totp_secret()
print("ADMIN_OWNER_PASSWORD_HASH=" + hash_owner_password("YOUR_STRONG_PASSWORD"))
print("ADMIN_TOTP_SECRET=" + sec)
print("OTP_URI=" + build_otpauth_uri(sec, "you@nockbill.com"))
'
```

## Run Locally (Separate Port `8090`)

```bash
PYTHONPATH=backend:admin-console/backend \
ADMIN_OWNER_EMAIL="you@nockbill.com" \
ADMIN_OWNER_PASSWORD_HASH="..." \
ADMIN_TOTP_SECRET="..." \
ADMIN_JWT_SECRET="$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))')" \
DATABASE_URL="sqlite:///./backend/nockbill.db" \
./backend/.venv/bin/uvicorn admin_main:app --host 127.0.0.1 --port 8090
```

Open `http://127.0.0.1:8090` to view customer support tickets from all shops, reply or add private notes, inspect shop dossiers, connect directly via WhatsApp / Phone / Email, and manage subscriptions.

---

## Deploy to AWS (`infrastructure/cloudformation_admin_portal.yaml`)

The Owner Admin Portal deploys as an **independent AWS SAM / CloudFormation stack** (`nockbill-admin-portal-prod`) with its own Lambda container (`admin-console/Dockerfile.lambda`), its own Secrets Manager credentials (`AdminJwtSigningSecret`, `AdminEdgeAccessSecret`, `AdminOwnerCredentialsSecret`), and a dedicated **CloudFront Distribution** forwarding `X-Admin-Edge-Secret`.

### 1. Configure GitHub Repository Secrets & Variables
In **GitHub -> Settings -> Secrets and variables -> Actions**:
- **Secrets (Required)**:
  - `ADMIN_OWNER_EMAIL` — your exclusive login email
  - `ADMIN_OWNER_PASSWORD_HASH` — bcrypt hash from the generator command above
  - `ADMIN_TOTP_SECRET` — Base32 TOTP secret (also scan `OTP_URI` in Google Authenticator / 1Password)
  - (Reuses your existing `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`)
- **Variables / Secrets (Optional Maximum Lockdown)**:
  - `ADMIN_ALLOWED_IPS` (Variable) — comma-separated static home/office IPs
  - `ADMIN_CUSTOM_DOMAIN` (Variable, e.g. `ops.nockbill.com`) + `ADMIN_ACM_CERT_ARN` (Secret, `us-east-1` ACM ARN)
  - `ADMIN_WAF_ACL_ARN` (Variable, optional `us-east-1` WAFv2 WebACL ARN)

### 2. Deploy with One Click (GitHub Actions)
Go to **Actions -> Deploy NockBill Owner Admin Portal to AWS -> Run workflow** (select `prod`), which runs `.github/workflows/deploy-admin-portal.yml`, connects privately into your existing `nockbill-serverless-prod` VPC + RDS PostgreSQL, and prints your `AdminPortalCloudFrontUrl`.

### 3. Or Deploy Manually via AWS SAM CLI

```bash
sam build --template-file infrastructure/cloudformation_admin_portal.yaml
sam deploy \
  --template-file .aws-sam/build/template.yaml \
  --stack-name nockbill-admin-portal-prod \
  --region ap-south-2 \
  --resolve-s3 \
  --resolve-image-repos \
  --capabilities CAPABILITY_IAM CAPABILITY_NAMED_IAM
```

