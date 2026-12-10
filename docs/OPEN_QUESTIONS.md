# Open Questions & Documented Ambiguities (`docs/OPEN_QUESTIONS.md`)

1. **Change No. Serial Padding & Year Format (`DMR1213.pdf`)**:
   - Printed rule states `GPS+MMYY+Serial (Ex. GPS090615001)` (2-digit `YY`, 5-digit example `15001`). Handwritten sample shows `GPS 10 2026 1213` (4-digit `YYYY`, 4-digit serial `1213`).
   - Current implementation uses printed `GPS+MMYY+Serial` with 4-digit zero-padded serials (`GPS12260001`), incrementing per `MMYY` regardless of department. Confirm serial length, starting offset, and monthly vs annual reset policy.
2. **`Proposed` and `Remarks` Column Mandatory Status (`DMR1213.pdf`)**:
   - The PDF shows `*` on `Changing point` and handwritten `*` markers in the `Present` column, and the confirmed specification marks `Type`, `Location/Division`, `Line`, `Operation`, `Purpose`, `Changing Point`, `GPS Part Number`, `Present`, `Requester's Department`, and `Requester's PIC Email ID` as mandatory.
   - Neither `Proposed` nor `Remarks` has a verified `*` mandatory marker in `DMR1213.pdf` (`Remarks` is not a printed column in the PDF). Both are kept optional on submission so unverified mandatory constraints are not invented; confirm with business owners whether `Proposed` should be strictly required before go-live.
3. **Stage 4 & Stage 5 Role Alignment (Resolved)**:
   - Aligned with `DMR1213.pdf` bottom sign-off boxes and latest confirmation: Stage 3 = `GPS Department TL/GL`, Stage 4 = `GPS Department Deputy Manager (DM)`, Stage 5 = `GPS Manager/HOD — Final Approval`, followed by `Final Approved`.
4. **Rejection Behavior**:
   - Currently configured as `REJECTION_BEHAVIOR=stop` (halts workflow permanently). Configurable `return-for-correction` mode is supported in the backend model for future enablement.
