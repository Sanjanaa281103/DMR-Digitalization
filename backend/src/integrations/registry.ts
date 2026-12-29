import { env } from '../config/env';
import { IDataRepository } from '../repositories/types';
import {
  IApprovalMappingService,
  IAuthService,
  IEmployeeDirectoryService,
  IGpsPartMasterService,
  INotificationService
} from './interfaces';
import { AppError } from '../utils/errors';
import { ApiEmployeeDirectoryService } from './api/apiEmployeeDirectory';
import { ApiGpsPartMasterService } from './api/apiPartMaster';
import { RepositoryApprovalMappingService } from './approvalMappingService';
import { MockDevAuthService } from './mock/mockAuthService';
import { MockEmployeeDirectoryService } from './mock/mockEmployeeDirectory';
import { MockNotificationService } from './mock/mockNotificationService';
import { MockGpsPartMasterService } from './mock/mockPartMaster';
import { CompanyEmailNotificationService } from './smtp/companyEmailNotificationService';
import { validateSmtpTestMode } from './smtp/smtpConfig';
import { EntraSsoAuthService } from './sso/entraSsoAuthService';

export interface IntegrationRegistry {
  partMaster: IGpsPartMasterService;
  directory: IEmployeeDirectoryService;
  approvalMapping: IApprovalMappingService;
  auth: IAuthService;
  notifications: INotificationService;
  ssoConfigured: boolean;
}

export function createIntegrationRegistry(repo: IDataRepository): IntegrationRegistry {
  if (env.NODE_ENV === 'production' && env.AUTH_MODE === 'mock-dev') {
    throw new Error(
      'SECURITY ERROR: AUTH_MODE="mock-dev" cannot be used in production. Configure company SSO/OIDC.'
    );
  }

  validateSmtpTestMode(env);

  const ssoIssuerUrl = process.env.SSO_ISSUER_URL;
  const ssoClientId = process.env.SSO_CLIENT_ID;
  const ssoConfigured = Boolean(ssoIssuerUrl?.trim() && ssoClientId?.trim());

  const directory: IEmployeeDirectoryService =
    env.DIRECTORY_ADAPTER === 'api'
      ? new ApiEmployeeDirectoryService(repo)
      : new MockEmployeeDirectoryService(repo);
  let notifications: INotificationService;
  if (env.NOTIFICATION_ADAPTER === 'mock') {
    notifications = new MockNotificationService(repo);
  } else if (env.NOTIFICATION_ADAPTER === 'smtp') {
    notifications = new CompanyEmailNotificationService(repo);
  } else {
    throw new AppError(
      501,
      'NOTIFICATION_ADAPTER="api" is not implemented. Use "mock" for development previews or "smtp" for SMTP email delivery.',
      'UNSUPPORTED_NOTIFICATION_ADAPTER'
    );
  }

  const auth: IAuthService =
    env.AUTH_MODE === 'sso-oidc'
      ? new EntraSsoAuthService({ issuerUrl: ssoIssuerUrl, clientId: ssoClientId })
      : new MockDevAuthService(repo, directory, notifications);

  const partMaster: IGpsPartMasterService =
    env.PART_MASTER_ADAPTER === 'api'
      ? new ApiGpsPartMasterService()
      : new MockGpsPartMasterService(repo);

  return {
    partMaster,
    directory,
    approvalMapping: new RepositoryApprovalMappingService(repo),
    auth,
    notifications,
    ssoConfigured
  };
}
