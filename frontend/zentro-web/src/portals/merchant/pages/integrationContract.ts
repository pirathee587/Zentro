import { env } from '@/shared/config/env';

/**
 * Public merchant integration contract shown in the portal. Every value here mirrors the backend:
 * gateway + S2 MerchantApiKeyAuthentication filters, CreateMerchantOrderRequest, S5 WebhookSigner/WebhookHttpSender
 * and WebhookRetryPolicy. Keep in sync with docs/api/techmart-integration-contract.md.
 */
export const API_BASE_URL = env.VITE_API_BASE_URL.replace(/\/+$/, '');
export const ORDERS_URL = `${API_BASE_URL}/api/v1/merchant/orders`;

export const WEBHOOK_EVENTS = [
  { name: 'parcel.created', description: 'A delivery order was created for your store.' },
  { name: 'parcel.status.updated', description: 'The parcel moved to a new status (picked up, in transit, out for delivery, delivered or failed).' },
  { name: 'webhook.test', description: 'Sent only when you press “Send test event”. Not stored in delivery history.' },
] as const;

export const PARCEL_STATUSES = ['CREATED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED'] as const;

export const WEBHOOK_HEADERS = [
  { name: 'X-SwiftDrop-Event-Id', description: 'Unique event id (UUID). Store it and ignore repeats.' },
  { name: 'X-SwiftDrop-Event-Type', description: 'parcel.created, parcel.status.updated or webhook.test.' },
  { name: 'X-SwiftDrop-Timestamp', description: 'Unix seconds when this attempt was signed.' },
  { name: 'X-SwiftDrop-Signature', description: 'sha256=<hex HMAC-SHA256 of "<timestamp>.<raw body>">' },
] as const;

export const CREATE_ORDER_BODY = `{
  "externalOrderRef": "TM-100245",
  "sender":    { "name": "TechMart Warehouse", "phone": "+94771234567", "address": "1 Galle Road", "city": "Colombo" },
  "recipient": { "name": "Customer Name", "phone": "+94771234568", "address": "2 Kandy Road", "city": "Kandy" },
  "parcel":    { "weightKg": 1.5, "category": "GENERAL", "description": "Electronics" },
  "destinationType": "OTHER_DISTRICT",
  "isExpress": false
}`;

export const CREATE_ORDER_CURL = `curl -X POST "${ORDERS_URL}" \\
  -H "X-API-Key: $SWIFTDROP_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '${CREATE_ORDER_BODY.replace(/\n\s*/g, ' ')}'`;

export const LIST_ORDERS_CURL = `curl "${ORDERS_URL}?limit=50" \\
  -H "X-API-Key: $SWIFTDROP_API_KEY"`;

export const GET_ORDER_CURL = `curl "${ORDERS_URL}/<order id>" \\
  -H "X-API-Key: $SWIFTDROP_API_KEY"`;

export const TRACKING_CURL = `curl "${API_BASE_URL}/api/v1/tracking/<trackingRef>"
curl "${API_BASE_URL}/api/v1/tracking/<trackingRef>/events"`;

export const WEBHOOK_PAYLOAD_EXAMPLE = `{
  "eventId": "6f1c2a0e-3b5d-4e8f-9a71-2c4d5e6f7a8b",
  "eventType": "parcel.status.updated",
  "aggregateId": "<SwiftDrop order id returned when the order was created>",
  "occurredAt": "2026-12-01T09:30:00Z",
  "payload": {
    "trackingRef": "ZT-7K2M9Q4XHD",
    "previousStatus": "PICKED_UP",
    "status": "IN_TRANSIT",
    "actorRole": "COURIER",
    "occurredAt": "2026-12-01T09:30:00Z",
    "merchantId": "<your merchant account id>"
  }
}`;

export const SIGNATURE_VERIFICATION_NODE = `import crypto from 'node:crypto';

// Use the raw request body exactly as received (before JSON parsing).
export function verifySwiftDropWebhook(rawBody, headers, secret) {
  const timestamp = headers['x-swiftdrop-timestamp'];
  const signature = headers['x-swiftdrop-signature'] ?? '';
  if (!timestamp || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false; // replay window

  const expected = 'sha256=' + crypto
    .createHmac('sha256', secret)               // the full whsec_... secret, UTF-8
    .update(\`\${timestamp}.\${rawBody}\`, 'utf8')
    .digest('hex');
  const a = Buffer.from(signature), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}`;

export const RETRY_POLICY = [
  'Any 2xx response acknowledges the event. Respond within 5 seconds (connection timeout 2 seconds).',
  '408, 429, 5xx, timeouts and network errors are retried with exponential backoff: 10 s, 20 s, 40 s … up to 30 minutes, 8 attempts in total.',
  'Other 4xx responses and redirects (3xx) fail at once; redirects are never followed.',
  'Events for the same parcel are delivered in order: a later event waits until the earlier one succeeds or fails.',
  'Delivery is at-least-once. De-duplicate on X-SwiftDrop-Event-Id.',
] as const;

/** Client-side check matching the server rule (HTTPS, no credentials). The server also blocks private hosts. */
export function webhookUrlProblem(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return 'Enter a full URL, for example https://shop.example/webhooks/swiftdrop.';
  }
  if (url.protocol !== 'https:') return 'The endpoint must use HTTPS.';
  if (url.username || url.password) return 'Remove the user name or password from the URL.';
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return 'Use a public HTTPS endpoint, not localhost.';
  return null;
}
