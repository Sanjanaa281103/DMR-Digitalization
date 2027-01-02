import { z } from 'zod';
import {
  cleanDropdownOptionLabel,
  MANAGED_DROPDOWN_FIELDS,
  REQUEST_TYPES
} from '../types/domain';

const emptyToNull = (val: unknown) => {
  if (typeof val === 'string' && val.trim() === '') return null;
  return val;
};

const emptyToUndefined = (val: unknown) => {
  if (val === null || val === undefined) return undefined;
  if (typeof val === 'string' && val.trim() === '') return undefined;
  return val;
};

const normalizeRequestTypeInput = (val: unknown) => {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if (!trimmed) return trimmed;
  const lower = trimmed.toLowerCase();
  if (lower === 'change' || lower === 'change (modification)') return 'Change';
  if (lower === 'disuse' || lower === 'disuse (obsolete)') return 'Disuse';
  return trimmed;
};

export const createDropdownOptionSchema = z.object({
  fieldKey: z.enum(MANAGED_DROPDOWN_FIELDS, {
    required_error: 'Dropdown field key is required.',
    invalid_type_error: 'Select a valid dropdown field (DIVISION or LINE).'
  }),
  value: z
    .string({ required_error: 'Option value is required.' })
    .transform((v) => cleanDropdownOptionLabel(v))
    .refine((v) => v.length >= 1, 'Option value is required.')
    .refine((v) => v.length <= 60, 'Option value must be 60 characters or fewer.')
    .refine(
      (v) => /[A-Za-z0-9]/.test(v) && !/[\x00-\x1F\x7F]/.test(v),
      'Option value must contain letters or numbers and no control characters.'
    )
});

export const draftChangePointItemSchema = z.object({
  gpsPartNumber: z.string().trim().max(80).default(''),
  itemDescriptionSpec: z.string().trim().max(300).default(''),
  presentValue: z.string().trim().max(250).default(''),
  proposedValue: z.string().trim().max(250).default(''),
  remarks: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null))
});

export const submitChangePointItemSchema = z.object({
  gpsPartNumber: z.string().trim().min(1, 'GPS Part Number is required.'),
  itemDescriptionSpec: z.string().trim().min(1, 'Item Description & Specification is required.').max(300),
  presentValue: z.string().trim().min(1, 'Present value is required.'),
  proposedValue: z.string().trim().min(1, 'Proposed value is required.').max(250),
  remarks: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null))
});

const stageApproversSchema = z
  .record(
    z.enum(['1', '2', '3', '3_TL', '3_GL', '4', '5']),
    z.string().trim().min(1, 'Select a valid employee.')
  )
  .optional();

export const draftRequestSchema = z.object({
  requestType: z.preprocess(
    (v) => emptyToNull(normalizeRequestTypeInput(v)),
    z.enum(REQUEST_TYPES).nullable().optional()
  ),
  locationDivision: z
    .string()
    .trim()
    .max(60)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? cleanDropdownOptionLabel(v) : null)),
  line: z
    .string()
    .trim()
    .max(60)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? cleanDropdownOptionLabel(v) : null)),
  operation: z
    .string()
    .trim()
    .max(200)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  purpose: z
    .string()
    .trim()
    .max(300)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  purposeOtherDetail: z
    .string()
    .trim()
    .max(300)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  changingPoint: z
    .string()
    .trim()
    .max(300)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  requesterDeptId: z.string().trim().default(''),
  requesterPicEmail: z
    .string()
    .trim()
    .refine(
      (v) => v === '' || z.string().email().safeParse(v).success,
      "Requester's PIC email ID must be a valid email address"
    )
    .default(''),
  items: z.array(draftChangePointItemSchema).max(200, 'At most 200 Change Point rows are allowed per request.').default([]),
  stageApprovers: stageApproversSchema
});

/**
 * Submission Validation Schema:
 * - Enforces all confirmed mandatory fields: Type, Location/Division, Line, Operation, Purpose,
 *   Changing Point, Requester's Department, Requester's PIC Email ID, and at least one Change Point row
 *   with GPS Part Number, Item Description & Specification (from Part Master), Present, and Proposed values.
 * - Remarks remains optional.
 */
export const submitRequestSchema = z.object({
  requestType: z.preprocess(
    (v) => emptyToUndefined(normalizeRequestTypeInput(v)),
    z.enum(REQUEST_TYPES, {
      required_error: 'Type is required.',
      invalid_type_error: 'Select a valid Type.'
    })
  ),
  locationDivision: z.preprocess(
    emptyToUndefined,
    z
      .string({
        required_error: 'Location/Division is required.',
        invalid_type_error: 'Select a valid Location/Division.'
      })
      .trim()
      .min(1, 'Location/Division is required.')
      .max(60, 'Location/Division must be 60 characters or fewer.')
      .transform((v) => cleanDropdownOptionLabel(v))
  ),
  line: z.preprocess(
    emptyToUndefined,
    z
      .string({
        required_error: 'Line is required.',
        invalid_type_error: 'Select a valid Line.'
      })
      .trim()
      .min(1, 'Line is required.')
      .max(60, 'Line must be 60 characters or fewer.')
      .transform((v) => cleanDropdownOptionLabel(v))
  ),
  operation: z
    .string({ required_error: 'Operation is required.' })
    .trim()
    .min(1, 'Operation is required.')
    .max(200),
  purpose: z
    .string({ required_error: 'Purpose is required.' })
    .trim()
    .min(1, 'Purpose is required.')
    .max(300),
  purposeOtherDetail: z
    .string()
    .trim()
    .max(300)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  changingPoint: z
    .string({ required_error: 'Changing Point is required.' })
    .trim()
    .min(1, 'Changing Point is required.')
    .max(300),
  requesterDeptId: z.string().trim().min(1, "Requester's Department is required."),
  requesterPicEmail: z
    .string()
    .trim()
    .min(1, "Requester's PIC Email ID is required.")
    .email("Requester's PIC Email ID must be a valid email address."),
  items: z
    .array(submitChangePointItemSchema)
    .min(1, 'At least one Change Point Information row is required before submission.')
    .max(200, 'At most 200 Change Point rows are allowed per request.'),
  stageApprovers: stageApproversSchema
});

/**
 * Approver Edit Validation Schema (Stages 1 & 2):
 * Reuses the exact same business field and item validation rules as submitRequestSchema,
 * while excluding requester identity/routing fields which must remain immutable.
 */
export const approverEditRequestSchema = submitRequestSchema.omit({
  requesterDeptId: true,
  requesterPicEmail: true
});

export const approveActionSchema = z.object({
  expectedStage: z.number().int().min(1).max(5).optional(),
  nextApproverEmployeeCode: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  nextGpsTlEmployeeCode: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  nextGpsGlEmployeeCode: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  nextApproverEmployeeCodes: z
    .array(z.string().trim().min(1))
    .optional()
    .transform((arr) => (arr && arr.length > 0 ? arr : undefined)),
  comments: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null))
});

export const rejectActionSchema = z.object({
  expectedStage: z.number().int().min(1).max(5).optional(),
  comments: z
    .string({ required_error: 'Rejection comments are mandatory.' })
    .trim()
    .min(1, 'Rejection comments are mandatory.')
    .max(1000)
});

export function zodErrorsToFieldMap(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_form';
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}
