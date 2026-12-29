import { AppEnv, env } from '../config/env';
import { IDataRepository } from '../repositories/types';
import { AppError } from '../utils/errors';
import { ApiEmployeeDirectoryService } from './api/apiEmployeeDirectory';
import { ApiGpsPartMasterService } from './api/apiPartMaster';
import { RepositoryApprovalMappingService } from './approvalMappingService';
import { EmployeePasswordAuthService } from './auth/employeePasswordAuthService';
import {
  IAuthService,
  IEmployeeDirectoryService,
  IGpsPartMasterService,
  INotificationService
} from './interfaces';
import { MockEmployeeDirectoryService } from './mock/mockEmployeeDirectory';
import { MockNotificationService } from './mock/mockNotificationService';
import { IMockPartStore, MockGpsPartMasterService } from './mock/mockPartMaster';
import {
  createProductionIntegrationRegistry,
  IntegrationRegistry
} from './productionRegistry';
import { CompanyEmailNotificationService } from './smtp/companyEmailNotificationService';
import { buildSmtpConfig, validateSmtpTestMode } from './smtp/smtpConfig';

export { createProductionIntegrationRegistry, type IntegrationRegistry };

/**
 * Development/test integration registry.
 * Production runtime entrypoints call `createProductionIntegrationRegistry` directly
 * without loading any mock adapter modules.
 */
export function createIntegrationRegistry(
  repo: IDataRepository,
  currentEnv: AppEnv = env
): IntegrationRegistry {
  if (currentEnv.NODE_ENV === 'production') {
    return createProductionIntegrationRegistry(repo, currentEnv);
  }

  validateSmtpTestMode(currentEnv);

  const directory: IEmployeeDirectoryService =
    currentEnv.DIRECTORY_ADAPTER === 'api'
      ? new ApiEmployeeDirectoryService(repo, {
          apiUrl: currentEnv.DIRECTORY_API_URL,
          apiKey: currentEnv.DIRECTORY_API_KEY,
          timeoutMs: currentEnv.DIRECTORY_API_TIMEOUT_MS,
          cacheTtlMs: currentEnv.DIRECTORY_CACHE_TTL_MS,
          maxPages: currentEnv.DIRECTORY_API_MAX_PAGES
        })
      : new MockEmployeeDirectoryService(repo);

  let notifications: INotificationService;
  if (currentEnv.NOTIFICATION_ADAPTER === 'mock') {
    notifications = new MockNotificationService(repo);
  } else if (currentEnv.NOTIFICATION_ADAPTER === 'smtp') {
    notifications = new CompanyEmailNotificationService(repo, {
      config: buildSmtpConfig(currentEnv)
    });
  } else {
    throw new AppError(
      501,
      'NOTIFICATION_ADAPTER="api" is not implemented. Use "mock" for development previews or "smtp" for SMTP email delivery.',
      'UNSUPPORTED_NOTIFICATION_ADAPTER'
    );
  }

  const auth: IAuthService = new EmployeePasswordAuthService(repo, directory, notifications);

  let partMaster: IGpsPartMasterService;
  if (currentEnv.PART_MASTER_ADAPTER === 'api') {
    partMaster = new ApiGpsPartMasterService({
      apiUrl: currentEnv.PART_MASTER_API_URL,
      apiKey: currentEnv.PART_MASTER_API_KEY,
      timeoutMs: currentEnv.PART_MASTER_API_TIMEOUT_MS,
      cacheTtlMs: currentEnv.PART_MASTER_CACHE_TTL_MS,
      maxPages: currentEnv.PART_MASTER_API_MAX_PAGES
    });
  } else {
    const candidate = repo as unknown as Partial<IMockPartStore>;
    if (
      typeof candidate.listMockParts !== 'function' ||
      typeof candidate.getMockPartByNumber !== 'function' ||
      typeof candidate.upsertMockPart !== 'function'
    ) {
      throw new AppError(
        500,
        'PART_MASTER_ADAPTER="mock" requires LocalDevRepository and cannot be used with PostgreSQL repository.',
        'PART_MASTER_CONFIG_ERROR'
      );
    }
    partMaster = new MockGpsPartMasterService(candidate as IMockPartStore);
  }

  return {
    partMaster,
    directory,
    approvalMapping: new RepositoryApprovalMappingService(repo),
    auth,
    notifications
  };
}
