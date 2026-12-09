import { env } from '../config/env';
import { IDataRepository } from '../repositories/types';
import {
  IApprovalMappingService,
  IAuthService,
  IEmployeeDirectoryService,
  IGpsPartMasterService,
  INotificationService
} from './interfaces';
import { MockApprovalMappingService } from './mock/mockApprovalMapping';
import { MockDevAuthService } from './mock/mockAuthService';
import { MockEmployeeDirectoryService } from './mock/mockEmployeeDirectory';
import { MockNotificationService } from './mock/mockNotificationService';
import { MockGpsPartMasterService } from './mock/mockPartMaster';
import { CompanyEmailNotificationService } from './smtp/companyEmailNotificationService';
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

  const ssoIssuerUrl = process.env.SSO_ISSUER_URL;
  const ssoClientId = process.env.SSO_CLIENT_ID;
  const ssoConfigured = Boolean(ssoIssuerUrl?.trim() && ssoClientId?.trim());

  const directory = new MockEmployeeDirectoryService(repo);
  const notifications: INotificationService =
    env.NOTIFICATION_ADAPTER === 'mock'
      ? new MockNotificationService(repo)
      : new CompanyEmailNotificationService();

  const auth: IAuthService =
    env.AUTH_MODE === 'sso-oidc'
      ? new EntraSsoAuthService({ issuerUrl: ssoIssuerUrl, clientId: ssoClientId })
      : new MockDevAuthService(repo, directory, notifications);

  return {
    partMaster: new MockGpsPartMasterService(repo),
    directory,
    approvalMapping: new MockApprovalMappingService(repo),
    auth,
    notifications,
    ssoConfigured
  };
}
