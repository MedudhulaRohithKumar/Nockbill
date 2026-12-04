# NockBill Solutions (Kisan Seva Kendra) — Engineering Documentation

> **Platform**: Agricultural Input & Fertilizer Shop Management, POS Billing, Batch Inventory, Farmer Khata, & GST ERP
> **Backend**: Python 3.13 · FastAPI · SQLAlchemy 2 · PostgreSQL 16.10 / SQLite WAL · Mangum AWS Lambda
> **Frontend**: React 18 · TypeScript · Vite 6 · Tailwind CSS · Recharts
> **Cloud Infrastructure**: AWS SAM / CloudFormation · CloudFront CDN · AWS Lambda (Container + Python SPA) · Amazon RDS · Amazon S3 · AWS Step Functions · Secrets Manager · SES & SNS

---

## Documentation Index

| Document | Scope | Primary Source References |
| :--- | :--- | :--- |
| [INFRASTRUCTURE.md](./INFRASTRUCTURE.md) | AWS Serverless topology, VPC/NAT networking, RDS PostgreSQL 16.10, S3 buckets & lifecycle rules, Secrets Manager, CloudFront CDN & CSP headers, Step Functions, CI/CD (`deploy.yml`, `sonarcloud.yml`), and local Docker Compose | [cloudformation_serverless.yaml](file:///Users/pro/Desktop/ks/infrastructure/cloudformation_serverless.yaml), [cloudfront_custom_domain.yaml](file:///Users/pro/Desktop/ks/infrastructure/cloudfront_custom_domain.yaml), [deploy.yml](file:///Users/pro/Desktop/ks/.github/workflows/deploy.yml) |
| [DATABASE_SCHEMA.md](./DATABASE_SCHEMA.md) | Full 23-table Entity-Relationship Diagram (ERD), Python enumerations, table-by-table columns/FKs/cascade rules/indexes, decimal precision, and idempotent schema migrations | [models.py](file:///Users/pro/Desktop/ks/backend/app/models/models.py), [migrations.py](file:///Users/pro/Desktop/ks/backend/app/database/migrations.py), [base.py](file:///Users/pro/Desktop/ks/backend/app/database/base.py) |
| [SYSTEM_DESIGN_HLD.md](./SYSTEM_DESIGN_HLD.md) | System requirements, High-Level Architecture diagram, domain subsystems, multi-tenant isolation boundaries, security & defense-in-depth architecture, scalability, and disaster recovery | [main.py](file:///Users/pro/Desktop/ks/backend/app/main.py), [security.py](file:///Users/pro/Desktop/ks/backend/app/middleware/security.py), [auth.py](file:///Users/pro/Desktop/ks/backend/app/utils/auth.py) |
| [SYSTEM_DESIGN_LLD.md](./SYSTEM_DESIGN_LLD.md) | Request/middleware pipeline, complete API endpoint catalog across all 16 routers, detailed algorithms & sequence diagrams (POS billing + FEFO/FIFO locking, Google OAuth HMAC bridge, Sales Returns, Tally/Busy export, Agri Doctor AI, Rate Limiting, Idempotency), and frontend module architecture | [sales.py](file:///Users/pro/Desktop/ks/backend/app/routers/sales.py), [accounting_export.py](file:///Users/pro/Desktop/ks/backend/app/reports/accounting_export.py), [agri_doctor_ai.py](file:///Users/pro/Desktop/ks/backend/app/services/agri_doctor_ai.py), [App.tsx](file:///Users/pro/Desktop/ks/frontend/src/App.tsx) |

### Related Repository Guides
- [design.md](file:///Users/pro/Desktop/ks/design.md) — UI/UX design system tokens, typography, responsive layout, and module UX specifications.
- [AWS_DEPLOYMENT_GUIDE.md](file:///Users/pro/Desktop/ks/infrastructure/AWS_DEPLOYMENT_GUIDE.md) — Step-by-step operator runbook for provisioning AWS credentials and deploying the SAM stacks.
- [AGENTS.md](file:///Users/pro/Desktop/ks/AGENTS.md) — Engineering security, SonarQube (`0` issues), >90% test coverage, and Trivy compliance standards.
