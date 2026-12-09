import { NotificationLogRecord } from '../../types/domain';
import { AppError } from '../../utils/errors';
import { DispatchNotificationPayload, INotificationService } from '../interfaces';

/**
 * Production Company Email Adapter Placeholder (SMTP / Microsoft Graph).
 *
 * Not yet connected. Configure SMTP_HOST / SMTP_FROM_ADDRESS or company
 * notification gateway credentials supplied by IT before enabling in production.
 */
export class CompanyEmailNotificationService implements INotificationService {
  readonly adapterName = 'CompanyEmailNotificationService (Not Connected — Pending IT Config)';

  async send(_payload: DispatchNotificationPayload): Promise<NotificationLogRecord> {
    throw new AppError(
      501,
      'Company email delivery adapter is not yet connected. Use NOTIFICATION_ADAPTER=mock for development previews.',
      'EMAIL_ADAPTER_NOT_CONFIGURED'
    );
  }

  async listLogs(): Promise<NotificationLogRecord[]> {
    return [];
  }
}
