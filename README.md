# GPS Part Specification Change Management Web Application

An enterprise web application for managing GPS part specification and change point requests, built from standard form `DMR1213.pdf`.

> **Development Authentication & Docker-Free Notice:**  
> This project runs **without Docker or Docker Compose** using a seeded local JSON store (`DATA_STORE=local-json`) and mock integration adapters. **Production authentication (Company SSO / Microsoft Entra ID), company email delivery, GPS Part Master API, and the production database are NOT yet connected.** Production auth remains disabled until IT provides the required configuration.

---

## Key Features Implemented

- **Employee Login, First-Time Activation & Password Reset**:
  - Clean dark navy and white Employee Login page (`Employee ID`, `Password`, Show/Hide Password control, `Forgot Password?` link, `Sign In` button, and `First-time account activation` option).
  - Backend stores only `crypto.scrypt` salted password hashes (never plain text) and issues opaque SHA-256-hashed backend session tokens (`Authorization: Bearer <token>`).
  - First-time login with the dev temporary password requires setting and confirming an individual password before accessing the application; subsequent logins require the individual password.
  - Forgot Password generates a mock verification code sent through the development email preview log (`DEV_PREVIEW_LOG`).
- **Form Faithful to `DMR1213.pdf`**:
  - **Specification Change Information**: Read-only `Change No.` (shows `"Auto-generated upon submission"` prior to submit; assigns `GPS+MMYY+Serial` **only upon successful submission**), mandatory `Type` (`Change` / `Disuse`), `Location/Division` (`GD` / `TNGA` / `Common`), `Line` (`Head` / `Block` / `Crank` / `Common`), text `Operation`, text `Purpose`, and text `Changing Point`.
  - **Change Point Information**: Editable table with auto-numbered `Sl. No.`, `Add Row`, searchable `GPS Part Number` dropdown connected to the Part Master service, auto-populated read-only `Item Description & Specification`, mandatory `Present`, optional `Proposed` and `Remarks`, and row removal.
  - **Requester Department & Approval Routing**: Mandatory `Requester's Department` (drives approval routing) and `Requester's PIC Email ID`.
  - **Excluded Sections Enforced**: `Part Details`, `How to Change`, and `Old Part Treatment` are excluded on both frontend and backend.
- **Department & GPS Visibility Scoping**:
  - Non-GPS department users see and access requests belonging to their own department (`requesterDeptId`), enforced on backend endpoints (`/api/dashboard`, `/api/requests`, `/api/requests/:id`, `/api/notifications`, `/api/audit-events`).
  - Authorized GPS department/role users and `ADMIN` can view requests across all departments.
- **Role-Based Navigation & Admin Restriction**:
  - Single `Create Request` navigation entry in the top navigation bar (no duplicate `New Request` / redundant buttons).
  - **Dev / Admin Setup** and global development email preview logs are restricted exclusively to `ADMIN` (`EMP9001`) on both frontend routes/nav and backend API endpoints (`403` for all non-admin roles).
- **Sequential Approval Workflow (5 Stages after submission)**:
  - Submission: Requester submits the request *(not an approval stage)*
  1. `Requester's Department Manager` *(from requester's selected department)*
  2. `Requester's Department HOD` *(from requester's selected department)*
  3. `GPS Department TL/GL` *(from GPS department mapping)*
  4. `GPS Department Deputy Manager (DM)` *(from GPS department mapping)*
  5. `GPS Manager/HOD — Final Approval` *(from GPS department mapping)*
  - After Stage 5 approval: request becomes **Final Approved** and the requester receives a development email preview.

---

## Development Mock Test Accounts

Seeded test employees live in the mock directory (`backend/src/repositories/seedData.ts`, separated from credential storage). All unactivated accounts use the development temporary password you explicitly configure in `DEV_TEMP_PASSWORD` inside your local `.env` file (along with `DEV_AUTH_SECRET` when `AUTH_MODE=mock-dev`). **Shared/temporary dev passwords are strictly blocked when `NODE_ENV=production`, and neither `DEV_*` setting is required when `AUTH_MODE=sso-oidc`.**

| Employee ID | Fictional Name | Official-Style Mock Email | Department | Role |
|---|---|---|---|---|
| `EMP1001` | Alex Carter | `alex.carter@gps-demo.invalid` | Engine Assembly (`ASSY`) | Requester |
| `EMP1002` | Priya Nair | `priya.nair@gps-demo.invalid` | Engine Assembly (`ASSY`) | Dept Manager (Stage 1 for `ASSY`) |
| `EMP1003` | Kenji Takahashi | `kenji.takahashi@gps-demo.invalid` | Engine Assembly (`ASSY`) | Dept HOD (Stage 2 for `ASSY`) |
| `EMP2001` | Elena Novak | `elena.novak@gps-demo.invalid` | Precision Machining (`MACH`) | Requester |
| `EMP2002` | Marcus Reed | `marcus.reed@gps-demo.invalid` | Precision Machining (`MACH`) | Dept Manager (Stage 1 for `MACH`) |
| `EMP2003` | Suresh Patel | `suresh.patel@gps-demo.invalid` | Precision Machining (`MACH`) | Dept HOD (Stage 2 for `MACH`) |
| `EMP3001` | Hana Sato | `hana.sato@gps-demo.invalid` | GPS Inventory & Planning (`GPS`) | GPS Dept TL/GL (Stage 3) |
| `EMP3002` | Ravi Verma | `ravi.verma@gps-demo.invalid` | GPS Inventory & Planning (`GPS`) | GPS Dept Deputy Manager (DM) (Stage 4) |
| `EMP3003` | Meera Kapoor | `meera.kapoor@gps-demo.invalid` | GPS Inventory & Planning (`GPS`) | GPS Manager/HOD (Stage 5 Final Approval) |
| `EMP9001` | David Chen | `david.chen@gps-demo.invalid` | GPS Inventory & Planning (`GPS`) | Dev Setup Admin (`ADMIN`, separate) |

---

## Setup & Running Locally (Docker-Free)

```powershell
Copy-Item .env.example .env
# Edit .env to set DEV_AUTH_SECRET and DEV_TEMP_PASSWORD (when AUTH_MODE=mock-dev)
npm install --prefix backend
npm install --prefix frontend
npm run db:generate

# Terminal 1 — Backend API (http://localhost:4000)
npm run dev:backend

# Terminal 2 — Frontend UI (http://localhost:5173)
npm run dev:frontend
```

---

## SMTP Email Notifications (IT Integration & Safe Testing)

By default, `NOTIFICATION_ADAPTER=mock` logs email previews to the database/local store (`DEV_PREVIEW_LOG`) without sending real emails.

When ready to send real emails via **Nodemailer** (`NOTIFICATION_ADAPTER=smtp`), configure the SMTP settings in `.env` (never commit `.env` or real credentials):

### 1. Required Configuration (from IT)

- **Proposed Microsoft 365 Transport & Sender Settings**:
  - `NOTIFICATION_ADAPTER=smtp` (keep `mock` on personal laptop / local development)
  - `SMTP_HOST=smtp.office365.com`
  - `SMTP_PORT=587`
  - `SMTP_SECURE=false` and `SMTP_REQUIRE_TLS=true` (STARTTLS)
  - `SMTP_FROM_ADDRESS=dmr-noreply@company.example`
  - `SMTP_FROM_NAME=DMR Digitalization`
- **Authentication Method (`SMTP_AUTH_METHOD`)** — Microsoft 365 typically disables basic username/password SMTP AUTH; IT must confirm one of:
  - `oauth2` (Microsoft Entra ID / M365 XOAUTH2): requires `SMTP_USER`, `SMTP_OAUTH_CLIENT_ID`, `SMTP_OAUTH_CLIENT_SECRET`, and either `SMTP_OAUTH_TENANT_ID` (client credentials with `https://outlook.office365.com/.default` permission) or `SMTP_OAUTH_REFRESH_TOKEN` / `SMTP_OAUTH_ACCESS_TOKEN` (leave blank/placeholders in `.env.example`).
  - `login`: requires `SMTP_USER` and `SMTP_PASS` with TLS (`SMTP_SECURE=true` or `SMTP_REQUIRE_TLS=true`).
  - `relay`: IP/connector-allowlisted SMTP relay (no username/password needed).

### 2. Safe Single-Recipient Testing (`SMTP_TEST_MODE`)

Seeded development employees use fictional `.invalid` email addresses (`@gps-demo.invalid`), which are **always blocked** from real SMTP delivery. To test SMTP end-to-end with seeded users in non-production environments on the company laptop:

- Set `SMTP_TEST_MODE=true` and `SMTP_TEST_RECIPIENT=tester@company.example` (blocked automatically if `NODE_ENV=production` or if `SMTP_TEST_RECIPIENT` is missing/invalid).
- All outgoing notifications (submission, Stages 1–5 approvals, final approval, rejection, password reset) are redirected exclusively to `SMTP_TEST_RECIPIENT` with a `[SMTP TEST]` subject prefix and the intended recipient, stage, Change Number, and notification type included in the message body.

---

## Running Tests & Builds

```powershell
npm test
npm run typecheck
npm run build
```

---

## Documentation Index

- [TASKS.md](file:///c:/Users/Hp/OneDrive/Desktop/DMR/TASKS.md)
- [docs/ARCHITECTURE.md](file:///c:/Users/Hp/OneDrive/Desktop/DMR/docs/ARCHITECTURE.md)
- [docs/API.md](file:///c:/Users/Hp/OneDrive/Desktop/DMR/docs/API.md)
- [docs/IT_INTEGRATION_CHECKLIST.md](file:///c:/Users/Hp/OneDrive/Desktop/DMR/docs/IT_INTEGRATION_CHECKLIST.md)
- [docs/IT_API_REQUIREMENTS.md](file:///c:/Users/Hp/OneDrive/Desktop/DMR/docs/IT_API_REQUIREMENTS.md)
- [docs/OPEN_QUESTIONS.md](file:///c:/Users/Hp/OneDrive/Desktop/DMR/docs/OPEN_QUESTIONS.md)
