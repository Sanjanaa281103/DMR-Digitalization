import { describe, expect, it } from 'vitest';
import { createIntegrationRegistry } from '../src/integrations/registry';
import { LocalDevRepository } from '../src/repositories/localDevRepository';
import { RequestService } from '../src/services/requestService';
import { AppError } from '../src/utils/errors';

describe('Mandatory Field Validation, Part Master Auto-Population & Excluded Sections', () => {
  it('enforces all confirmed mandatory fields on submit (Type, Location/Division, Line, Operation, Purpose, Changing Point, GPS Part Number, Present, Proposed)', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const integrations = createIntegrationRegistry(repo);
    const service = new RequestService(repo, integrations);
    const requester = (await repo.getUserById('user-req-assy'))!;

    await expect(
      service.submitNewOrDraft(
        {
          requestType: '',
          locationDivision: '',
          line: '',
          operation: '',
          purpose: '',
          changingPoint: '',
          requesterDeptId: requester.departmentId,
          requesterPicEmail: requester.email,
          items: [
            {
              gpsPartNumber: 'MOCK-GPS-001',
              itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
              presentValue: '',
              proposedValue: ''
            }
          ]
        },
        requester
      )
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: expect.objectContaining({
        requestType: 'Type is required.',
        locationDivision: 'Location/Division is required.',
        line: 'Line is required.',
        operation: 'Operation is required.',
        purpose: 'Purpose is required.',
        changingPoint: 'Changing Point is required.',
        'items.0.presentValue': 'Present value is required.',
        'items.0.proposedValue': 'Proposed value is required.'
      })
    });
  });

  it('accepts free-text Operation, Purpose, Changing Point, and editable Item Description while keeping Remarks optional', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const integrations = createIntegrationRegistry(repo);
    const service = new RequestService(repo, integrations);
    const requester = (await repo.getUserById('user-req-assy'))!;

    const submitted = await service.submitNewOrDraft(
      {
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-45 Torque Station',
        purpose: 'Custom line balancing improvement',
        changingPoint: 'Custom fixture clamp bracket swap',
        requesterDeptId: requester.departmentId,
        requesterPicEmail: requester.email,
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-002',
            itemDescriptionSpec: 'SAMPLE HINGE CONNECTOR HARD — Revised for Line Head',
            presentValue: '6 Nos',
            proposedValue: '12 Nos',
            remarks: null
          }
        ]
      },
      requester
    );

    expect(submitted.status).toBe('IN_APPROVAL');
    expect(submitted.changeNo).toBeNull();
    expect(submitted.items[0].itemDescriptionSpec).toBe(
      'SAMPLE HINGE CONNECTOR HARD — Revised for Line Head'
    );
    expect(submitted.items[0].proposedValue).toBe('12 Nos');
    expect(submitted.items[0].remarks).toBeNull();
  });

  it('rejects unknown GPS Part Numbers not present in the Part Master catalog', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const integrations = createIntegrationRegistry(repo);
    const service = new RequestService(repo, integrations);
    const requester = (await repo.getUserById('user-req-assy'))!;

    await expect(
      service.submitNewOrDraft(
        {
          requestType: 'Change',
          locationDivision: 'GD',
          line: 'Crank',
          operation: 'OP-10',
          purpose: 'Revision',
          changingPoint: 'Part update',
          requesterDeptId: requester.departmentId,
          requesterPicEmail: requester.email,
          items: [
            {
              gpsPartNumber: 'UNKNOWN-PART-999',
              itemDescriptionSpec: 'Unknown Part',
              presentValue: '10 Nos',
              proposedValue: '12 Nos'
            }
          ]
        },
        requester
      )
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: expect.objectContaining({
        'items.0.gpsPartNumber': expect.stringContaining('Part Master catalog')
      })
    });
  });

  it('rejects excluded DMR1213.pdf sections (partDetail, howToChange, oldPartTreatment)', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const integrations = createIntegrationRegistry(repo);
    const service = new RequestService(repo, integrations);
    const requester = (await repo.getUserById('user-req-assy'))!;

    try {
      await service.createDraft(
        {
          requesterDeptId: requester.departmentId,
          requesterPicEmail: requester.email,
          partDetail: { oldPart: 'X' },
          items: []
        },
        requester
      );
      expect.unreachable('Should have rejected excluded section');
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe('EXCLUDED_SECTION_REJECTED');
    }
  });

  it('prevents concurrent duplicate submissions, allows fresh subsequent submissions, and blocks resubmitting IN_APPROVAL requests', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const integrations = createIntegrationRegistry(repo);
    const service = new RequestService(repo, integrations);
    const requester = (await repo.getUserById('user-req-assy'))!;

    const validBody = {
      requestType: 'Change',
      locationDivision: 'GD',
      line: 'Head',
      operation: 'OP-10',
      purpose: 'New project requirement',
      changingPoint: 'Part specification revision',
      requesterDeptId: requester.departmentId,
      requesterPicEmail: requester.email,
      items: [
        {
          gpsPartNumber: 'MOCK-GPS-001',
          itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
          presentValue: '10 Nos',
          proposedValue: '20 Nos'
        }
      ]
    };

    const initialCount = (await repo.listRequests()).length;

    // 1. Concurrent double-submit with the same idempotency key creates only ONE request
    const [first, second] = await Promise.all([
      service.submitNewOrDraft(validBody, requester, undefined, 'idem-key-1'),
      service.submitNewOrDraft(validBody, requester, undefined, 'idem-key-1')
    ]);
    expect(first.id).toBe(second.id);
    expect(first.status).toBe('IN_APPROVAL');
    expect(await repo.listRequests()).toHaveLength(initialCount + 1);

    // 2. A fresh form submission with a new idempotency key succeeds without duplicate-submission error
    const nextRequest = await service.submitNewOrDraft(
      validBody,
      requester,
      undefined,
      'idem-key-2'
    );
    expect(nextRequest.id).not.toBe(first.id);
    expect(nextRequest.status).toBe('IN_APPROVAL');
    expect(await repo.listRequests()).toHaveLength(initialCount + 2);

    // 3. Attempting to resubmit a request already in IN_APPROVAL status is rejected (409 DUPLICATE_SUBMISSION)
    await expect(
      service.submitNewOrDraft(validBody, requester, first.id, 'idem-key-3')
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'DUPLICATE_SUBMISSION'
    });

    // Existing workflow state and record count remain untouched
    const reloaded = await service.getRequestById(first.id);
    expect(reloaded.status).toBe('IN_APPROVAL');
    expect(reloaded.currentStage).toBe(1);
    expect(await repo.listRequests()).toHaveLength(initialCount + 2);
  });
});
