import { AppEnv, env } from '../config/env';
import { IDataRepository } from '../repositories/types';
import { AppError } from '../utils/errors';
import { ApiEmployeeDirectoryService } from './api/apiEmployeeDirectory';
import { ApiGpsPartMasterService } from './api/apiPartMaster';
import { RepositoryApprovalMappingService } from './approvalMappingService';
import { EmployeePasswordAuthService } from './auth/employeePasswordAuthService';
import {
  IApprovalMappingService,
  IAuthService,
  IEmployeeDirectoryService,
  IGpsPartMasterService,
  INotificationService
} from './interfaces';
import { CompanyEmailNotificationService } from './smtp/companyEmailNotificationService';
import { buildSmtpConfig, validateSmtpTestMode } from './smtp/smtpConfig';

export interface IntegrationRegistry {
  partMaster: IGpsPartMasterService;
  directory: IEmployeeDirectoryService;
  approvalMapping: IApprovalMappingService;
  auth: IAuthService;
  notifications: INotificationService;
}

export function assertProductionConfiguration(
  repo: IDataRepository,
  currentEnv: AppEnv
): void {
  if (currentEnv.AUTH_MODE !== 'password') {
    throw new Error(
      'SECURITY ERROR: Only AUTH_MODE="password" is supported in production.'
    );
  }
  if (currentEnv.DATA_STORE !== 'prisma' || repo.kind !== 'prisma') {
    throw new Error(
      'SECURITY ERROR: Mock local-json data store cannot be used in production. Configure DATA_STORE="prisma" with PostgreSQL.'
    );
  }
  if (currentEnv.DIRECTORY_ADAPTER === 'mock') {
    throw new Error(
      'SECURITY ERROR: DIRECTORY_ADAPTER="mock" cannot be used in production. Configure DIRECTORY_ADAPTER="api".'
    );
  }
  if (currentEnv.PART_MASTER_ADAPTER === 'mock') {
    throw new Error(
      'SECURITY ERROR: PART_MASTER_ADAPTER="mock" cannot be used in production. Configure PART_MASTER_ADAPTER="api".'
    );
  }
  if (currentEnv.NOTIFICATION_ADAPTER === 'mock') {
    throw new Error(
      'SECURITY ERROR: NOTIFICATION_ADAPTER="mock" cannot be used in production. Configure NOTIFICATION_ADAPTER="smtp".'
    );
  }
  validateSmtpTestMode(currentEnv);
}

/**
 * Production-only integration registry with zero mock-adapter imports or fallbacks.
 * Fails closed unless PostgreSQL repository, real directory API, real part-master API,
 * company SMTP, and password authentication are configured.
 */
export function createProductionIntegrationRegistry(
  repo: IDataRepository,
  currentEnv: AppEnv = env
): IntegrationRegistry {
  assertProductionConfiguration(repo, currentEnv);

  const directory = new ApiEmployeeDirectoryService(repo, {
    apiUrl: currentEnv.DIRECTORY_API_URL,
    apiKey: currentEnv.DIRECTORY_API_KEY,
    timeoutMs: currentEnv.DIRECTORY_API_TIMEOUT_MS,
    cacheTtlMs: currentEnv.DIRECTORY_CACHE_TTL_MS,
    maxPages: currentEnv.DIRECTORY_API_MAX_PAGES
  });

  if (currentEnv.NOTIFICATION_ADAPTER !== 'smtp') {
    throw new AppError(
      501,
      'NOTIFICATION_ADAPTER="api" is not implemented. Use "smtp" for production email delivery.',
      'UNSUPPORTED_NOTIFICATION_ADAPTER'
    );
  }
  const notifications = new CompanyEmailNotificationService(repo, {
    config: buildSmtpConfig(currentEnv)
  });

  const auth = new EmployeePasswordAuthService(repo, directory, notifications);

  const partMaster = new ApiGpsPartMasterService({
    apiUrl: currentEnv.PART_MASTER_API_URL,
    apiKey: currentEnv.PART_MASTER_API_KEY,
    timeoutMs: currentEnv.PART_MASTER_API_TIMEOUT_MS,
    cacheTtlMs: currentEnv.PART_MASTER_CACHE_TTL_MS,
    maxPages: currentEnv.PART_MASTER_API_MAX_PAGES
  });

  return {
    partMaster,
    directory,
    approvalMapping: new RepositoryApprovalMappingService(repo),
    auth,
    notifications
  };
}
