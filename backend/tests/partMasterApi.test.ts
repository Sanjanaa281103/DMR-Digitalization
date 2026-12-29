import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { ApiGpsPartMasterService } from '../src/integrations/api/apiPartMaster';
import { MockGpsPartMasterService } from '../src/integrations/mock/mockPartMaster';
import { createIntegrationRegistry } from '../src/integrations/registry';
import { LocalDevRepository } from '../src/repositories/localDevRepository';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

async function activateAndGetToken(
  app: ReturnType<typeof createApp>,
  repo: LocalDevRepository,
  employeeId: string,
  newPassword: string
): Promise<string> {
  const reqRes = await request(app).post('/api/auth/activate/request').send({ employeeId });
  expect(reqRes.status).toBe(200);
  const logs = await repo.listNotifications({ eventType: 'ACCOUNT_ACTIVATION' });
  const targetLog =
    logs.find((n) => n.messageBody.includes(`Employee ID: ${employeeId}`)) ?? logs[0];
  const match = targetLog?.messageBody.match(/Activation Code:\s*([A-Z0-9]{8})/);
  expect(match).not.toBeNull();
  const res = await request(app).post('/api/auth/activate').send({
    employeeId,
    verificationCode: match![1],
    newPassword,
    confirmPassword: newPassword
  });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

describe('ApiGpsPartMasterService & Real Part Master Integration', () => {
  it('validates required URL and Bearer token configuration', () => {
    expect(
      () => new ApiGpsPartMasterService({ apiUrl: '', apiKey: 'token-123' })
    ).toThrow(/PART_MASTER_API_URL is required/);

    expect(
      () => new ApiGpsPartMasterService({ apiUrl: 'ftp://bad-host/parts', apiKey: 'token-123' })
    ).toThrow(/valid HTTP\/HTTPS URL/);

    expect(
      () =>
        new ApiGpsPartMasterService({
          apiUrl: 'http://partmaster-api.company.invalid:5081/API_PART_DETAILS?page=1',
          apiKey: ''
        })
    ).toThrow(/PART_MASTER_API_KEY is required/);
  });

  it('sends GET with Bearer token, maps PARTNO/PART_DESCRIPTION/SPECIFICATION/LOCATION, and caches results', async () => {
    const secretToken = 'super-secret-it-token-999';
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        data: [
          {
            PARTNO: 'GPS-9001',
            PART_DESCRIPTION: 'O-RING SEAL',
            SPECIFICATION: 'VITON 25MM',
            LOCATION: 'GD-LINE1'
          },
          {
            PARTNO: 'GPS-9002',
            PART_DESCRIPTION: 'BOLT M8',
            SPECIFICATION: 'BOLT M8',
            LOCATION: 'TNGA'
          },
          {
            PARTNO: 'GPS-9003',
            PART_DESCRIPTION: '',
            SPECIFICATION: 'STEEL WASHER 10MM',
            LOCATION: ''
          }
        ]
      })
    );

    const adapter = new ApiGpsPartMasterService({
      apiUrl: 'http://partmaster-api.company.invalid:5081/API_PART_DETAILS?api_type=from_query&type=json&db_conn_id=1',
      apiKey: secretToken,
      cacheTtlMs: 60_000,
      fetchFn: fetchMock as unknown as typeof fetch
    });

    const all = await adapter.searchParts();
    expect(all).toHaveLength(3);
    expect(all[0]).toEqual({
      gpsPartNumber: 'GPS-9001',
      descriptionSpec: 'O-RING SEAL',
      description: 'O-RING SEAL',
      specification: 'VITON 25MM',
      location: 'GD-LINE1',
      category: 'GD-LINE1',
      defaultUnit: '',
      source: 'company-api'
    });
    expect(all[1].descriptionSpec).toBe('BOLT M8');
    expect(all[1].category).toBe('TNGA');
    expect(all[2].descriptionSpec).toBe('STEEL WASHER 10MM');
    expect(all[2].category).toBe('GPS');

    // Verify GET + Bearer header
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).toContain('/API_PART_DETAILS');
    expect(calledInit.method).toBe('GET');
    expect((calledInit.headers as Record<string, string>).Authorization).toBe(
      `Bearer ${secretToken}`
    );

    // Search filter + single lookup reuse cache (still 1 fetch call)
    const filtered = await adapter.searchParts('o-ring');
    expect(filtered.map((p) => p.gpsPartNumber)).toEqual(['GPS-9001']);

    const exact = await adapter.getPartByNumber('gps-9001');
    expect(exact?.gpsPartNumber).toBe('GPS-9001');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('handles multi-page responses, empty pages, and duplicate-page stops safely', async () => {
    // 1. Page-based pagination stopping on empty data array
    const pagedFetch = vi.fn(async (url: string) => {
      const page = new URL(url).searchParams.get('page');
      if (page === '1') {
        return jsonResponse({
          data: [{ PARTNO: 'P-1', PART_DESCRIPTION: 'Part 1', SPECIFICATION: 'Spec 1', LOCATION: 'L1' }]
        });
      }
      if (page === '2') {
        return jsonResponse({
          data: [{ PARTNO: 'P-2', PART_DESCRIPTION: 'Part 2', SPECIFICATION: 'Spec 2', LOCATION: 'L2' }]
        });
      }
      return jsonResponse({ data: [] });
    });

    const pagedAdapter = new ApiGpsPartMasterService({
      apiUrl: 'http://partmaster-api.company.invalid:5081/API_PART_DETAILS?api_type=from_query&type=json&page=1&db_conn_id=1',
      apiKey: 'token-1',
      cacheTtlMs: 0,
      fetchFn: pagedFetch as unknown as typeof fetch
    });

    const pagedItems = await pagedAdapter.searchParts();
    expect(pagedItems.map((p) => p.gpsPartNumber)).toEqual(['P-1', 'P-2']);
    expect(pagedFetch).toHaveBeenCalledTimes(3);

    // 2. If server ignores `?page=` and repeats the same rows, stop immediately on page 2
    const repeatFetch = vi.fn(async () =>
      jsonResponse({
        data: [{ PARTNO: 'ONLY-1', PART_DESCRIPTION: 'Only Part', SPECIFICATION: 'S', LOCATION: 'L' }]
      })
    );
    const repeatAdapter = new ApiGpsPartMasterService({
      apiUrl: 'http://partmaster-api.company.invalid:5081/API_PART_DETAILS?page=1',
      apiKey: 'token-2',
      cacheTtlMs: 0,
      fetchFn: repeatFetch as unknown as typeof fetch
    });
    const repeatItems = await repeatAdapter.searchParts();
    expect(repeatItems).toHaveLength(1);
    expect(repeatFetch).toHaveBeenCalledTimes(2);
  });

  it('handles empty responses, auth errors, HTTP errors, timeouts, and invalid JSON without leaking secrets', async () => {
    const secret = 'TOP_SECRET_API_KEY_VALUE';

    // Empty data
    const emptyAdapter = new ApiGpsPartMasterService({
      apiUrl: 'http://partmaster-api.company.invalid:5081/API_PART_DETAILS',
      apiKey: secret,
      fetchFn: vi.fn(async () => jsonResponse({ data: [] })) as unknown as typeof fetch
    });
    expect(await emptyAdapter.searchParts()).toEqual([]);
    expect(await emptyAdapter.getPartByNumber('NONE')).toBeNull();

    // Object-valued SPECIFICATION ({}) must normalize cleanly to empty/undefined, never "[object Object]"
    const objSpecAdapter = new ApiGpsPartMasterService({
      apiUrl: 'http://partmaster-api.company.invalid:5081/API_PART_DETAILS?api_type=from_query&type=json&page=1&db_conn_id=1',
      apiKey: secret,
      cacheTtlMs: 60_000,
      fetchFn: vi.fn(async (url: string) => {
        const page = new URL(url).searchParams.get('page');
        if (page === '1') {
          return jsonResponse({
            data: [
              {
                PARTNO: 'XSFT35',
                PART_DESCRIPTION: 'MASK, FF-41 (YELLOW)',
                LOCATION: 'SAFETY',
                SPECIFICATION: {}
              }
            ]
          });
        }
        return jsonResponse({ data: [] });
      }) as unknown as typeof fetch
    });
    const objSpecParts = await objSpecAdapter.searchParts();
    expect(objSpecParts).toEqual([
      {
        gpsPartNumber: 'XSFT35',
        descriptionSpec: 'MASK, FF-41 (YELLOW)',
        description: 'MASK, FF-41 (YELLOW)',
        specification: undefined,
        location: 'SAFETY',
        category: 'SAFETY',
        defaultUnit: '',
        source: 'company-api'
      }
    ]);

    // 401 auth failure
    const authFailAdapter = new ApiGpsPartMasterService({
      apiUrl: 'http://partmaster-api.company.invalid:5081/API_PART_DETAILS',
      apiKey: secret,
      fetchFn: vi.fn(async () => jsonResponse({ error: 'Unauthorized' }, 401)) as unknown as typeof fetch
    });
    await expect(authFailAdapter.searchParts()).rejects.toMatchObject({
      statusCode: 502,
      code: 'PART_MASTER_AUTH_ERROR'
    });

    // HTTP 500 server error
    const httpErrAdapter = new ApiGpsPartMasterService({
      apiUrl: 'http://partmaster-api.company.invalid:5081/API_PART_DETAILS',
      apiKey: secret,
      fetchFn: vi.fn(async () => jsonResponse({ error: 'Internal' }, 500)) as unknown as typeof fetch
    });
    await expect(httpErrAdapter.searchParts()).rejects.toMatchObject({
      statusCode: 502,
      code: 'PART_MASTER_UNAVAILABLE'
    });

    // Invalid non-JSON response
    const badJsonAdapter = new ApiGpsPartMasterService({
      apiUrl: 'http://partmaster-api.company.invalid:5081/API_PART_DETAILS',
      apiKey: secret,
      fetchFn: vi.fn(async () => new Response('<html>502 Bad Gateway</html>', { status: 200 })) as unknown as typeof fetch
    });
    await expect(badJsonAdapter.searchParts()).rejects.toMatchObject({
      statusCode: 502,
      code: 'PART_MASTER_INVALID_RESPONSE'
    });

    // Timeout followed by Retry recovery
    const timeoutErr = new Error('The operation timed out');
    timeoutErr.name = 'TimeoutError';
    const retryFetch = vi
      .fn()
      .mockRejectedValueOnce(timeoutErr)
      .mockResolvedValueOnce(
        jsonResponse({
          data: [
            {
              PARTNO: 'XSFT35',
              PART_DESCRIPTION: 'MASK, FF-41 (YELLOW)',
              LOCATION: 'SAFETY',
              SPECIFICATION: {}
            }
          ]
        })
      );
    const timeoutAdapter = new ApiGpsPartMasterService({
      apiUrl: 'http://partmaster-api.company.invalid:5081/API_PART_DETAILS',
      apiKey: secret,
      cacheTtlMs: 60_000,
      fetchFn: retryFetch as unknown as typeof fetch
    });
    await expect(timeoutAdapter.searchParts()).rejects.toMatchObject({
      statusCode: 504,
      code: 'PART_MASTER_TIMEOUT'
    });
    const recoveredParts = await timeoutAdapter.searchParts();
    expect(recoveredParts.map((p) => p.gpsPartNumber)).toEqual(['XSFT35']);

    // Invalid response structure
    const badShapeAdapter = new ApiGpsPartMasterService({
      apiUrl: 'http://partmaster-api.company.invalid:5081/API_PART_DETAILS',
      apiKey: secret,
      fetchFn: vi.fn(async () => jsonResponse({ status: 'ok' })) as unknown as typeof fetch
    });
    await expect(badShapeAdapter.searchParts()).rejects.toMatchObject({
      statusCode: 502,
      code: 'PART_MASTER_INVALID_RESPONSE'
    });
  });

  it('powers GET /api/parts and validates request submission against real API parts while preserving mock mode', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const integrations = createIntegrationRegistry(repo);

    // Default test env keeps mock adapter intact
    expect(integrations.partMaster).toBeInstanceOf(MockGpsPartMasterService);

    // Swap in ApiGpsPartMasterService just as PART_MASTER_ADAPTER=api does
    const apiFetchMock = vi.fn(async (url: string) => {
      const page = new URL(url).searchParams.get('page');
      if (page === '1') {
        return jsonResponse({
          data: [
            {
              PARTNO: 'IT-PART-100',
              PART_DESCRIPTION: 'CYLINDER HEAD GASKET',
              SPECIFICATION: 'MLS 3-LAYER',
              LOCATION: 'GD'
            }
          ]
        });
      }
      return jsonResponse({ data: [] });
    });

    integrations.partMaster = new ApiGpsPartMasterService({
      apiUrl: 'http://partmaster-api.company.invalid:5081/API_PART_DETAILS?page=1',
      apiKey: 'api-token-test',
      cacheTtlMs: 0,
      fetchFn: apiFetchMock as unknown as typeof fetch
    });

    const app = createApp(repo, integrations);
    const reqToken = await activateAndGetToken(app, repo, 'EMP1001', 'PartApiPass1');

    // Dropdown API endpoint returns mapped real parts without exposing API key
    const partsRes = await request(app)
      .get('/api/parts')
      .set('Authorization', `Bearer ${reqToken}`);
    expect(partsRes.status).toBe(200);
    expect(partsRes.body.adapter).toContain('ApiGpsPartMasterService');
    expect(partsRes.body.parts).toEqual([
      {
        gpsPartNumber: 'IT-PART-100',
        descriptionSpec: 'CYLINDER HEAD GASKET',
        description: 'CYLINDER HEAD GASKET',
        specification: 'MLS 3-LAYER',
        location: 'GD',
        category: 'GD',
        defaultUnit: '',
        source: 'company-api'
      }
    ]);
    expect(JSON.stringify(partsRes.body)).not.toContain('api-token-test');

    // Submitting a request with a requestor-edited description saves the edited value on the request only
    const editedDescription = 'CYLINDER HEAD GASKET — Custom Line Variant';
    const submitOk = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10',
        purpose: 'New project requirement',
        changingPoint: 'Part specification revision',
        items: [
          {
            gpsPartNumber: 'IT-PART-100',
            itemDescriptionSpec: editedDescription,
            presentValue: '10',
            proposedValue: '20'
          }
        ]
      });
    expect(submitOk.status).toBe(201);
    expect(submitOk.body.request.items[0].gpsPartNumber).toBe('IT-PART-100');
    expect(submitOk.body.request.items[0].itemDescriptionSpec).toBe(editedDescription);

    // Reopening the saved request retains the edited description
    const reopened = await request(app)
      .get(`/api/requests/${submitOk.body.request.id}`)
      .set('Authorization', `Bearer ${reqToken}`);
    expect(reopened.status).toBe(200);
    expect(reopened.body.request.items[0].itemDescriptionSpec).toBe(editedDescription);

    // Saving & editing a draft also retains the edited description on reopen
    const draftRes = await request(app)
      .post('/api/requests/drafts')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Change',
        items: [
          {
            gpsPartNumber: 'IT-PART-100',
            itemDescriptionSpec: 'Draft Custom Description',
            presentValue: '5',
            proposedValue: '10'
          }
        ]
      });
    expect(draftRes.status).toBe(201);
    const reopenedDraft = await request(app)
      .get(`/api/requests/${draftRes.body.request.id}`)
      .set('Authorization', `Bearer ${reqToken}`);
    expect(reopenedDraft.status).toBe(200);
    expect(reopenedDraft.body.request.items[0].itemDescriptionSpec).toBe(
      'Draft Custom Description'
    );

    // Selecting the same part for another request still fetches the original master data from the API
    const freshPartsRes = await request(app)
      .get('/api/parts/IT-PART-100')
      .set('Authorization', `Bearer ${reqToken}`);
    expect(freshPartsRes.status).toBe(200);
    expect(freshPartsRes.body.part.descriptionSpec).toBe('CYLINDER HEAD GASKET');

    // Confirm the external GPS Part Master API was only ever queried via GET (never modified)
    for (const call of apiFetchMock.mock.calls as unknown as [string, RequestInit][]) {
      expect(call[1].method).toBe('GET');
    }

    // Unknown part number is rejected by backend Part Master validation
    const submitBad = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10',
        purpose: 'New project requirement',
        changingPoint: 'Part specification revision',
        items: [
          {
            gpsPartNumber: 'NON-EXISTENT-PART',
            itemDescriptionSpec: 'Fake',
            presentValue: '10',
            proposedValue: '20'
          }
        ]
      });
    expect(submitBad.status).toBe(400);
    expect(submitBad.body.code).toBe('VALIDATION_ERROR');
  });
});
