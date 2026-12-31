# REST API Documentation (`docs/API.md`)

Base URL: `/api`  
Protected endpoints require a verified backend session via the `HttpOnly` `gps_session` cookie (set on `/api/auth/login` and `/api/auth/activate`) or `Authorization: Bearer <sessionToken>`. Client-supplied employee IDs or role headers are ignored.

---

## 1. Health, Authentication, Activation & Password Reset

- `GET /api/health` — Returns `{ status, database, dataStore, authMode }`.
- `GET /api/auth/status` — Unauthenticated check returning `{ authMode: "password", passwordAuthEnabled: true }`.
- `POST /api/auth/login` — Body: `{ employeeId, password }`. Sets `gps_session` cookie and returns `{ status: "AUTHENTICATED", token, authMode: "password", user }`.
- `POST /api/auth/activate/request` — Body: `{ employeeId }`. Sends an individual, single-use 8-character activation code (15-minute expiry, 5 failed attempts lockout) via company SMTP; returns an enumeration-safe generic message.
- `POST /api/auth/activate` — Body: `{ employeeId, verificationCode, newPassword, confirmPassword }`. Validates the emailed code, stores an individual `scrypt`-hashed password (8–128 chars, letters + numbers), sets `gps_session` cookie, and signs the employee in.
- `POST /api/auth/forgot-password` — Body: `{ employeeId }`. Sends a single-use `PASSWORD_RESET` verification code via SMTP; returns an enumeration-safe generic message.
- `POST /api/auth/reset-password` — Body: `{ employeeId, verificationCode, newPassword, confirmPassword }`. Validates the code, updates the password hash, and revokes active sessions.
- `POST /api/auth/logout` *(authenticated)* — Revokes current backend session token and clears `gps_session`.
- `GET /api/auth/me` *(authenticated)* — Returns authenticated employee profile and capability flags.

---

## 2. Directory, Dropdown Options & GPS Part Master Lookup

- `GET /api/departments` — Lists departments with `approvalChainPreview`.
- `GET /api/employees` — Searches directory employees (supports `stage`, `role`, `requesterDeptId`, and `q` filters via `stageEligibility`).
- `GET /api/dropdown-options`, `POST /api/dropdown-options`, `DELETE /api/dropdown-options/:id` — Manages `DIVISION` and `LINE` dropdown options.
- `GET /api/parts?q=<search>` — Searches GPS parts via `IGpsPartMasterService`.
- `GET /api/parts/:partNumber` — Looks up a single GPS part.

---

## 3. Requests, Sequential Approval, Exports & Audit

- `GET /api/dashboard`, `GET /api/requests/next-change-no`, `GET /api/requests`
- `GET /api/requests/export` — Exports filtered visible requests to `.xlsx`.
- `GET /api/requests/:id` — Request details, Change Point rows, and Stages 1–5 timeline.
- `GET /api/requests/:id/pdf` — Generates and downloads a DMR1213-style A4 landscape PDF.
- `POST /api/requests/drafts`, `PUT /api/requests/:id/draft`, `PUT /api/requests/:id` *(Stage 1–2 approver edit)*, `POST /api/requests/:id/cancel`
- `POST /api/requests/submit`, `POST /api/requests/:id/submit` — Supports `x-idempotency-key`; validates mandatory fields and part numbers; initializes Stages 1–5 (`currentStage: 1`, `status: 'IN_APPROVAL'`).
- `POST /api/requests/:id/approve`, `POST /api/requests/:id/reject` — Sequential approval/rejection for Stages 1–5 (`expectedStage` 1..5); Stage 3 (`ALL_REQUIRED` for GPS TL & GL) atomically generates `Change No.`; Stage 5 marks `FINAL_APPROVED`.
- `GET /api/notifications`, `GET /api/audit-events`
- `GET /api/admin/setup`, `PUT /api/admin/mappings/:departmentId` *(ADMIN)*
