# IT API & Integration Requirements (`docs/IT_API_REQUIREMENTS.md`)

All external dependencies are isolated behind TypeScript interfaces in `backend/src/integrations/interfaces.ts` and `frontend/src/services/partCatalogService.ts` so mock implementations can be swapped without rewriting application or UI logic.

---

## 1. GPS Part Master API (`IGpsPartMasterService`)

| Item | Details |
|---|---|
| **Production Implementation** | `ApiGpsPartMasterService` (`backend/src/integrations/api/apiPartMaster.ts`); test/dev double `MockGpsPartMasterService` (`mock/mockPartMaster.ts`, excluded in production). |
| **Expected Capabilities** | Search parts by part number/description; fetch single part details by `gpsPartNumber` |
| **Expected Output Fields** | `gpsPartNumber`, `descriptionSpec`, `category`, `defaultUnit`, `isActive` |
| **Confirmed vs Assumed** | **Confirmed**: Columns `GPS Part Number` and `Item Description & Specification` from `DMR1213.pdf`. **Assumed**: `category` and `defaultUnit` metadata fields; exact API endpoint, pagination, and auth scheme (OAuth2 client credentials vs API key) are unknown. |
| **Questions for IT** | 1. What is the base URL, auth mechanism, and SLA of the GPS Part Master service?<br>2. Does the API enforce plant/location filtering (`GD`, `TNGA`, `Common`)?<br>3. Should obsolete (`Disuse`) requests be able to select inactive parts? |

---

## 2. Employee & Department Directory (`IEmployeeDirectoryService`)

| Item | Details |
|---|---|
| **Production Implementation** | `ApiEmployeeDirectoryService` (`backend/src/integrations/api/apiEmployeeDirectory.ts`); test/dev double `MockEmployeeDirectoryService` (`mock/mockEmployeeDirectory.ts`, excluded in production). |
| **Expected Capabilities** | List departments, resolve user profile (`employeeCode`, `displayName`, `email`, `departmentId`) |
| **Confirmed vs Assumed** | **Confirmed**: Prompt requires `Requester's department` and `Requester's PIC email ID`. **Assumed**: `employeeCode`, `systemRole`, and department codes (`ASSY`, `MACH`, `GPS`). |
| **Questions for IT** | 1. Should directory data sync from Entra ID / Microsoft Graph or an HR REST API?<br>2. Are department codes standardized across plants? |

---

## 3. Approval Mapping Service (`IApprovalMappingService`)

| Item | Details |
|---|---|
| **Production Implementation** | `RepositoryApprovalMappingService` (`backend/src/integrations/approvalMappingService.ts`) backed by PostgreSQL `ApprovalMapping`. |
| **Expected Capabilities** | Given `departmentId`, resolve `deptManagerId`, `deptHodId` (Stages 1–2) and GPS department `gpsTlGlId`, `gpsDmId`, `gpsHodId` (Stages 3–5) |
| **Confirmed vs Assumed** | **Confirmed**: Exact 5-stage sequence (Dept Mgr -> Dept HOD -> GPS TL/GL -> GPS DM -> GPS Mgr/HOD -> Final Approved). **Assumed**: 1:1 department-to-approver mapping; actual org charts may depend on Line or Location (`GD`/`TNGA`). |
| **Questions for IT** | 1. Is Manager/HOD derived from the requester's reporting line in HR/Entra ID or maintained in an admin matrix?<br>2. Is GPS TL/GL global or assigned per Division/Line? |

---

## 4. Authentication (`IAuthService`)

| Item | Details |
|---|---|
| **Production Implementation** | `EmployeePasswordAuthService` (`backend/src/integrations/auth/employeePasswordAuthService.ts`) — Employee ID + `scrypt` password credentials stored in PostgreSQL (`AUTH_MODE=password`), self-service single-use SMTP email activation & password reset (15-min expiry, 5-attempt DB lockout), DB-backed rate limiting, opaque server-side sessions. |
| **Security Boundary** | `IEmployeeDirectoryService` (Employee IDs, names, emails, departments) is strictly separated from `IAuthService`; directory lookups never activate an account or substitute for authentication. |
| **Operational Notes** | Configure Express `trust proxy` if hosted behind IIS / Nginx / load balancer so per-IP rate limiting reads the true client IP (`X-Forwarded-For`). |

---

## 5. Email / Notification Service (`INotificationService`)

| Item | Details |
|---|---|
| **Production Implementation** | `CompanyEmailNotificationService` (`backend/src/integrations/smtp/companyEmailNotificationService.ts`); test/dev double `MockNotificationService` (`mock/mockNotificationService.ts`, excluded in production). |
| **Expected Capabilities** | Send transactional emails for submission, stage approval request, stage completion, rejection, and final approval |
| **Questions for IT** | 1. Approved transport (SMTP relay vs Microsoft Graph vs internal notification API)?<br>2. Approved `From` address and HTML email template standards? |
