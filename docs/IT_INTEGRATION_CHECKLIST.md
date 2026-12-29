# Company IT Integration Checklist (`docs/IT_INTEGRATION_CHECKLIST.md`)

This checklist tracks all infrastructure, security, and integration items that require company IT confirmation or provisioning before moving beyond local demonstration.

## 1. Database & Persistent Storage (Docker-Free Recommendation)
- **Workstation Observation**: `SQLCMD.EXE` (SQL Server Client SDK / ODBC 18) and `Microsoft SQL Server Management Studio 22` are already installed on the corporate laptop, while Docker and PostgreSQL are not installed (`sqllocaldb` is also absent).
- **Recommended IT-Permitted Option**:
  - **Production / Staging**: Provision an IT-managed **Azure SQL Database** (or on-premises **Microsoft SQL Server**) or an IT-approved **PostgreSQL** instance.
  - **Local Persistent Option (if needed without Docker)**: Request IT to either enable SQL Server LocalDB / Express on developer laptops or grant access to a shared Dev Azure SQL / SQL Server sandbox database.
  - **Code Readiness**: Prisma ORM (`backend/prisma/schema.prisma`) already isolates persistence behind `IDataRepository`. Switching to Azure SQL / SQL Server only requires setting `datasource db { provider = "sqlserver" }` and running Prisma migrations against the IT-provided connection string.
- [ ] Confirm approved database engine (Azure SQL / SQL Server vs PostgreSQL).
- [ ] Provision Dev, QA/UAT, and Production database instances and backup/retention policy (note `DMR1213.pdf` states **Retention period: 5 years**).
- [ ] Configure Managed Identity or Key Vault secret injection for `DATABASE_URL`.

## 2. Authentication (Employee ID + Password + SMTP Verification)
- [x] `AUTH_MODE=password` with `EmployeePasswordAuthService` uses `scrypt` password hashing, opaque server-side sessions, DB-backed rate limiting, and expiring single-use SMTP verification codes (5-attempt DB lockout).
- [x] **Important**: Directory synchronization (`IEmployeeDirectoryService`) creates unactivated accounts only and never activates or authenticates users. Shared temporary passwords are removed.
- [ ] Configure Express `trust proxy` if deploying behind Nginx / IIS / reverse proxy so rate-limit IP tracking reflects real client IPs (`X-Forwarded-For`).
- [ ] Set `NODE_ENV=production`, `DATA_STORE=prisma`, `NOTIFICATION_ADAPTER=smtp`, `DIRECTORY_ADAPTER=api`, `PART_MASTER_ADAPTER=api`, and `SMTP_TEST_MODE=false` in the hosted production environment.

## 3. GPS Part Master Integration
- [ ] Provide API endpoint, authentication method, rate limits, and exact field mapping for GPS Part Number & Item Description/Specification lookup.
- [ ] Confirm whether free-text part entry is prohibited once live API is connected.

## 4. Employee Directory & Approval Hierarchy
- [ ] Confirm authoritative source for employee departments, email IDs, Reporting Manager, HOD, and GPS TL/GL assignments (HR API, Entra ID manager graph, or IT-maintained mapping table).

## 5. Email / Notification Delivery
- [ ] Confirm approved outbound notification channel (internal SMTP relay, Microsoft Graph Mail API, or enterprise notification gateway).
- [ ] Provide sender address (`SMTP_FROM_ADDRESS`) and network/firewall allowlisting.

## 6. Hosting, Networking & Security Review
- [ ] Confirm internal hosting target (Azure App Service, IIS/Windows Server Node host, or internal VM).
- [ ] Confirm TLS termination, CORS origins (`FRONTEND_URL`), logging/SIEM integration, and 5-year audit retention compliance.
