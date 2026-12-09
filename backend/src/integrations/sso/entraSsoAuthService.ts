import { AppError } from '../../utils/errors';
import { AuthSessionContext, IAuthService, LoginResult } from '../interfaces';

/**
 * Production SSO / Microsoft Entra ID Authentication Adapter Placeholder.
 *
 * Production authentication is NOT yet connected.
 * Once company IT provides:
 *   - SSO_ISSUER_URL (Microsoft Entra ID tenant issuer)
 *   - SSO_CLIENT_ID
 *   - Group/Role claim mapping
 * implement JWT/OIDC token verification here and map the verified identity
 * to IEmployeeDirectoryService.
 */
export class EntraSsoAuthService implements IAuthService {
  readonly adapterName = 'EntraSsoAuthService (Not Connected — Pending IT Config)';
  readonly mode = 'sso-oidc' as const;

  constructor(
    private readonly config: {
      issuerUrl?: string;
      clientId?: string;
    }
  ) {}

  isConfigured(): boolean {
    return Boolean(this.config.issuerUrl?.trim() && this.config.clientId?.trim());
  }

  private notConfigured(): never {
    throw new AppError(
      501,
      'Production authentication (Company SSO / Microsoft Entra ID) is disabled until IT configuration is supplied.',
      'SSO_NOT_CONFIGURED'
    );
  }

  async validateSession(_sessionToken: string): Promise<AuthSessionContext | null> {
    this.notConfigured();
  }

  async loginWithCredentials(_employeeId: string, _password: string): Promise<LoginResult> {
    this.notConfigured();
  }

  async activateAccount(): Promise<Extract<LoginResult, { status: 'AUTHENTICATED' }>> {
    this.notConfigured();
  }

  async requestPasswordReset(): Promise<{ message: string }> {
    this.notConfigured();
  }

  async resetPassword(): Promise<{ message: string }> {
    this.notConfigured();
  }

  async logout(): Promise<void> {
    return;
  }
}
