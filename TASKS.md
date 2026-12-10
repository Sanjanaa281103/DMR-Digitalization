# Project Tasks & Status (`TASKS.md`)

## Completed Functionality

- [x] **Employee Login Page Redesign**:
  - Clean dark navy and white Employee Login page (`Employee ID`, `Password`, Show/Hide Password control, `Forgot Password?`, `Sign In`, `First-time account activation`).
  - Removed the 8 mock-user role cards from the login screen.
- [x] **Mock Employee Authentication & Session Security (Dev Only)**:
  - Realistic fictional employee directory (`EMP1001`–`EMP9001`) separated from authentication credentials and workflow logic.
  - `crypto.scrypt` salted password hashing; no plain-text passwords stored or exposed in frontend code, logs, or API responses.
  - First-time login challenge + direct account activation requiring individual password setup (`>= 8` chars, letters & numbers).
  - Forgot Password & Reset Password flows using SHA-256-hashed verification codes and development email previews.
  - Authenticated backend session tokens (`Authorization: Bearer <token>`) stored hashed server-side; client-supplied employee IDs/role headers are rejected.
- [x] **Request Form & Sequential Approval Workflow (5 Stages after Submission)**:
  - Faithful to `DMR1213.pdf` with excluded sections blocked, Department & PIC Email in final Section C.
  - Stage 1 (`Requester's Dept Manager`) & Stage 2 (`Requester's Dept HOD`) routed from requester's selected department; Stage 3 (`GPS Dept TL/GL`), Stage 4 (`GPS Dept Deputy Manager (DM)`), and Stage 5 (`GPS Manager/HOD — Final Approval`) routed from configured GPS department mappings (`EMP3001`, `EMP3002`, `EMP3003`).
  - After Stage 5 approval, marks `FINAL_APPROVED`, records audit history, and logs Final Approved email preview for the requester.
  - Detailed approval-request email previews include request number, requester, department, request details, current stage, intended approver, recipient email, previous approval status, and configurable localhost dev link (`APP_BASE_URL`), with duplicate-notification prevention.
- [x] **Draft Change No. Fix, Form Refinement, Department Visibility & Admin RBAC**:
  - Drafts store `changeNo: null`, show `"Auto-generated upon submission"` on the Change No. field prior to submission (no `"Draft — Not Submitted"` text), use internal request IDs, and generate `GPS+MMYY+Serial` once upon successful submission with idempotency/double-submit protection.
  - Refined form to `Specification Change Information` with confirmed mandatory rules (`Type`, `Location/Division`, `Line`, `Operation`, text `Purpose`, text `Changing Point`, searchable `GPS Part Number` with read-only auto-populated `Item Description & Specification`, `Present`, `Requester's Department`, `Requester's PIC Email ID`) and left unverified `Proposed`/`Remarks` optional.
  - Added DMR1213.pdf Objective & Authorization/Evidence banner on Dashboard, aligned title (`GPS Part Spec Change & Change Point Information Sheet`), and removed dev warning clutter from Login/Header.
  - Enforced department-scoped visibility for non-GPS users vs cross-department visibility for authorized GPS users on backend & frontend.
  - Restricted `Dev / Admin Setup` and global notification/audit logs to `ADMIN` (`EMP9001`) on both frontend navigation/routes and backend API middleware (`403` for non-admin roles).
  - Kept `Create Request` as the single clear navigation entry.
- [x] **Docker-Free Persistence & Automated Tests**:
  - Verified with `changeNo.test.ts`, `validation.test.ts`, `workflow.test.ts`, `auth.test.ts`, `api.integration.test.ts`, and `pdf.test.ts`.
- [x] **Download Request as PDF (`DMR1213` Layout Reference)**:
  - Read-only `GET /api/requests/:id/pdf` endpoint powered by pure-JS `pdfkit` (no Docker or headless browser required) enforcing existing department/GPS visibility rules.
  - Renders A4 landscape DMR1213 layout with Specification Change Information, Requester metadata, multi-page Change Point Information table with repeating headers, 6-box DMR1213 sign-off strip, detailed approval history (roles, decisions, timestamps, rejection comments), and `Page X of Y` footers.
  - Added `Download PDF` button on Request Details and per-row `PDF` download action on the Request List (`My Requests`).

## Remaining Limitations (Not Production-Ready Until Connected)

- [ ] **PDF Typography & Branding Customization**: Uses standard PDF WinAnsi built-in fonts (`Helvetica`, `Courier`), so non-Latin scripts (e.g., Japanese/Kanji part notes) are normalized to `?` until a company Unicode TTF font is bundled; official company logo/stamp image can be embedded once provided by IT/Branding.

- [ ] **Production Authentication (Company SSO / Microsoft Entra ID)**: Disabled (`501 SSO_NOT_CONFIGURED`) until IT provides Tenant/Issuer URL, Client ID, and role/group claims. Shared/temporary dev passwords are blocked in production.
- [ ] **Approved Production Database**: Awaiting IT-provisioned Azure SQL / SQL Server or PostgreSQL database.
- [ ] **GPS Part Master API, HR Directory API & Company Email Delivery**: Currently backed by replaceable mock adapters.
- [ ] **Business Confirmation on Open Questions**: See [docs/OPEN_QUESTIONS.md](file:///c:/Users/Hp/OneDrive/Desktop/DMR/docs/OPEN_QUESTIONS.md).
