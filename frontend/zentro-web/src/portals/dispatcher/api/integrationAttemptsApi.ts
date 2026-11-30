import { apiClient } from '@/shared/api/apiClient';

export type IntegrationAttempt = {
  id: string;
  eventId: string;
  parcelId: string;
  eventType: string;
  status: string;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: string | null;
  createdAt: string;
  updatedAt: string;
  trackingRef?: string;
  parcelStatus?: string;
  channel?: string;
  responseStatus?: number | null;
  merchantId?: string | null;
};

type HistoryResponse = {
  notifications: Array<IntegrationAttempt>;
  webhooks: Array<IntegrationAttempt>;
  page: number;
  size: number;
  totalNotifications: number;
  totalWebhooks: number;
};

export async function getIntegrationAttempts(page = 0, size = 25, signal?: AbortSignal): Promise<HistoryResponse> {
  const response = await apiClient.get<HistoryResponse>('/api/v1/admin/webhook-deliveries', { params: { page, size }, signal });
  return response.data;
}

export async function replayIntegrationWebhook(deliveryId: string) {
  await apiClient.post(`/api/v1/admin/webhook-deliveries/${encodeURIComponent(deliveryId)}/replay`);
}
