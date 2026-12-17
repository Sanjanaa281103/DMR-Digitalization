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

  it('accepts free-text Operation, Purpose, and Changing Point and keeps Remarks optional while auto-populating Item Description from Part Master', async () => {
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
            itemDescriptionSpec: 'Client provided value should be normalized from Part Master',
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
    expect(submitted.items[0].itemDescriptionSpec).toBe('SAMPLE HINGE CONNECTOR HARD [MOCK]');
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
});
