import { IDataRepository } from '../../repositories/types';
import { NotificationLogRecord } from '../../types/domain';
import { DispatchNotificationPayload, INotificationService } from '../interfaces';

/**
 * Development-only Email Preview & Notification Log Service.
 * Does NOT send real emails; writes structured preview records for inspection
 * in the Development/Admin Setup screen and API logs.
 * Replace with approved company SMTP / Graph API / Email Service adapter later.
 */
export class MockNotificationService implements INotificationService {
  readonly adapterName = 'MockNotificationService (DEV PREVIEW ONLY)';

  constructor(private readonly repo: IDataRepository) {}

  async send(payload: DispatchNotificationPayload): Promise<NotificationLogRecord> {
    return this.repo.createNotification({
      requestId: payload.requestId,
      changeNo: payload.changeNo,
      stageNumber: payload.stageNumber,
      eventType: payload.eventType,
      recipientEmail: payload.recipientEmail,
      recipientName: payload.recipientName,
      subject: payload.subject,
      messageBody: payload.messageBody,
      deliveryChannel: 'DEV_PREVIEW_LOG',
      status: 'LOGGED'
    });
  }

  async listLogs(filter?: {
    requestId?: string;
    recipientEmail?: string;
    eventType?: string;
    limit?: number;
  }): Promise<NotificationLogRecord[]> {
    return this.repo.listNotifications(filter);
  }
}
