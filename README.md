# GPS Part Specification Change Management (DMR)

Enterprise web application for managing GPS part specification and change point requests (based on `DMR1213.pdf`), built with React, TypeScript, Express, and Prisma (PostgreSQL).

---

## Key Capabilities

- **Authentication & Self-Service Activation (`AUTH_MODE=password`)**:
  - Employee ID + `scrypt`-salted password authentication stored in PostgreSQL.
  - Self-service first-time account activation and password reset via single-use, 15-minute SHA-256-hashed verification codes sent over company SMTP (5-attempt lockout + PostgreSQL rate limiting).
  - Opaque server-side sessions delivered via `HttpOnly`, `SameSite=Lax` cookie (`gps_session`) with Origin/Referer CSRF validation (and `Authorization: Bearer` support for API clients).
- **DMR Form, Part Master & Directory Integrations**:
  - **IT Part Master API** (`ApiGpsPartMasterService`): Server-proxied lookup (`GET /api/parts`) with TTL caching, stale-while-revalidate, and server-side validation on submission.
  - **IT Employee Details API** (`ApiEmployeeDirectoryService`): Live candidate search (`GET /api/employees?stage=...`) with dynamic stage eligibility rules and lazy PostgreSQL user/department sync.
  - **Company SMTP** (`CompanyEmailNotificationService`): Nodemailer transport (`oauth2`, `login`, or `relay`) with transient retries and `NotificationLog` audit history.
- **5-Stage Sequential Approval Workflow**:
  1. Requester's Department Manager
  2. Requester's Department HOD *(request details freeze after Stage 2 approval)*
  3. GPS Department TL & GL *(dual `ALL_REQUIRED` approval; assigns official `GPS+MM+YYYY+Serial` Change No. atomically on completion)*
  4. GPS Department Deputy Manager (DM)
  5. GPS Manager / HOD *(Final Approval)*
- **Exports & Auditability**:
  - DMR1213-layout A4 landscape PDF download (`GET /api/requests/:id/pdf`) and filtered `.xlsx` export (`GET /api/requests/export`).
  - Department-scoped visibility for non-GPS users, cross-department visibility for GPS/Admin roles, and full `AuditEvent` logging.

---

## Local Setup & Commands

```powershell
Copy-Item .env.example .env
# Configure DATABASE_URL, PART_MASTER_API_*, DIRECTORY_API_*, and SMTP_* in .env

npm run install:all
npm run db:generate
npm run db:migrate --prefix backend

# Run development servers
npm run dev:backend   # http://localhost:4000
npm run dev:frontend  # http://localhost:5173
```

### Verification

```powershell
npm test
npm run typecheck
npm run build
```

---

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/API.md](docs/API.md)
