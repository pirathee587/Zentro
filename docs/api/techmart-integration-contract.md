# SwiftDrop merchant integration contract (TechMart)

Hand-off for the TechMart backend. Everything below is derived from the SwiftDrop source
(gateway + S2 API-key filters, `CreateMerchantOrderRequest`, S5 `WebhookSigner`, `WebhookHttpSender`,
`WebhookRetryPolicy`). Details: [merchant-orders.md](merchant-orders.md), [merchant-webhooks.md](merchant-webhooks.md),
[merchant-api-keys.md](merchant-api-keys.md).

## 1. Connection

| Item | Value |
|---|---|
| Production base URL | `https://zentro-production.indiasouthcentral.cloudapp.azure.com` |
| Authentication | Header `X-API-Key: zn_live_…` — **server side only** (env var / secret store; never in the browser, URLs or logs) |
| Do not combine | Sending `Authorization` together with `X-API-Key` returns `401` |
| Content type | `application/json` |
| Rate limit | 300 requests/min per client IP (gateway default); public tracking 30/min |

The key is issued in the SwiftDrop Merchant Portal → API keys (approved merchants only). It is shown once. Rotating
or revoking invalidates the old key immediately.

## 2. Create a delivery order

`POST /api/v1/merchant/orders`

```json
{
  "externalOrderRef": "TM-100245",
  "sender":    { "name": "TechMart Warehouse", "phone": "+94771234567", "address": "1 Galle Road", "city": "Colombo" },
  "recipient": { "name": "Customer Name",      "phone": "+94771234568", "address": "2 Kandy Road", "city": "Kandy" },
  "parcel":    { "weightKg": 1.5, "category": "GENERAL", "description": "Electronics" },
  "destinationType": "OTHER_DISTRICT",
  "isExpress": false,
  "notes": null
}
```

| Field | Rule |
|---|---|
| `externalOrderRef` | Required, ≤ 100 chars. **TechMart order number; the idempotency key.** |
| `sender`/`recipient.name` | Required, ≤ 100 |
| `phone` | Sri Lankan: `+94XXXXXXXXX` or `0XXXXXXXXX` |
| `address` | 8–255 chars |
| `city` | ≤ 100 (used for pricing) |
| `parcel.weightKg` | 0.1–20, max 4 decimals |
| `parcel.category` | Required, ≤ 40 |
| `parcel.description` | Optional, ≤ 255 |
| `destinationType` | Optional: `SAME_CITY` or `OTHER_DISTRICT` |
| `isExpress` | Optional boolean (default false) |
| `notes` | Optional, ≤ 500 |

Responses:

| Code | Meaning | TechMart action |
|---|---|---|
| `201` | Created. `Location: /api/v1/merchant/orders/{id}` | Store `id` and `trackingRef` on the TechMart order |
| `200` | Same `externalOrderRef` **and** identical body → original order returned | Treat as success (safe retry) |
| `400` | Validation error (RFC 7807 problem JSON) | Fix data; do not retry unchanged |
| `401` | Key missing / invalid / revoked | Alert; do not retry |
| `403` | Merchant not approved or suspended | Alert |
| `409` | `externalOrderRef` reused with different details | Do not retry; investigate |
| `422` | Order cannot be priced | Fix data |
| `429` / `502` / `503` | Rate limit or temporary outage | Retry with backoff, **same body and `externalOrderRef`** |

Success body (`MerchantOrderResponse`):

```json
{
  "id": "3f1c2b7e-8a4d-4c1e-9b2a-5d6e7f8a9b0c",
  "trackingRef": "ZT-7K2M9Q4XHD",
  "externalOrderRef": "TM-100245",
  "merchantId": "<merchant account id>",
  "status": "CREATED",
  "fee": 650.00, "currency": "LKR", "estimatedDays": 2,
  "createdAt": "2026-12-01T09:00:00Z",
  "sender": { "name": "…", "phone": "…", "address": "…", "city": "Colombo" },
  "recipient": { "name": "…", "phone": "…", "address": "…", "city": "Kandy" },
  "parcel": { "weightKg": 1.50, "category": "GENERAL", "size": null, "description": "Electronics" }
}
```

**Idempotency:** there is no separate `Idempotency-Key` header. Uniqueness is `(merchant, externalOrderRef)` and is
enforced by a database constraint, including concurrent retries.

## 3. Read orders and tracking

| Purpose | Request | Auth |
|---|---|---|
| List recent orders (newest first) | `GET /api/v1/merchant/orders?limit=1..100` (default 50) | `X-API-Key` |
| One order (status, fee, references) | `GET /api/v1/merchant/orders/{id}` — `id` is the SwiftDrop UUID; other merchants' ids return `404` | `X-API-Key` |
| Public tracking snapshot | `GET /api/v1/tracking/{trackingRef}` | none |
| Public status history | `GET /api/v1/tracking/{trackingRef}/events` | none |

Use webhooks for status changes; use the reads above only for reconciliation.

Parcel statuses: `CREATED → PICKED_UP → IN_TRANSIT → OUT_FOR_DELIVERY → DELIVERED`, or `FAILED` (with a reason).

## 4. Webhooks (SwiftDrop → TechMart)

Register the receiver URL in Merchant Portal → Webhooks. Rules: public **HTTPS**, no credentials in the URL, no private /
loopback / link-local addresses (checked again at send time against DNS rebinding), redirects are not followed.
Registering returns a **signing secret** (`whsec_…`) once; it is separate from the API key. Use **Send test event**
to verify the endpoint; it shows "Verified" only after a real `2xx`.

### Request

`POST <receiver URL>` with `Content-Type: application/json` and headers:

| Header | Value |
|---|---|
| `X-SwiftDrop-Event-Id` | Event UUID (same on every retry) |
| `X-SwiftDrop-Event-Type` | `parcel.created`, `parcel.status.updated`, or `webhook.test` |
| `X-SwiftDrop-Timestamp` | Unix seconds of this attempt |
| `X-SwiftDrop-Signature` | `sha256=` + lowercase hex HMAC-SHA256 |

Body (`parcel.status.updated`; `parcel.created` has `status`, `source`, `occurredAt`, `trackingRef`, `merchantId`):

```json
{
  "eventId": "6f1c2a0e-3b5d-4e8f-9a71-2c4d5e6f7a8b",
  "eventType": "parcel.status.updated",
  "aggregateId": "3f1c2b7e-8a4d-4c1e-9b2a-5d6e7f8a9b0c",
  "occurredAt": "2026-12-01T09:30:00Z",
  "payload": {
    "trackingRef": "ZT-7K2M9Q4XHD",
    "previousStatus": "PICKED_UP",
    "status": "IN_TRANSIT",
    "actorRole": "COURIER",
    "occurredAt": "2026-12-01T09:30:00Z",
    "merchantId": "<merchant account id>"
  }
}
```

`payload.failureReason` is present only when `status` is `FAILED`. `webhook.test` body:
`{"eventId":"…","eventType":"webhook.test","occurredAt":"…","payload":{"test":true}}`.

**Order mapping:** `aggregateId` = the order `id` returned by `POST /orders`; `payload.trackingRef` = its `trackingRef`.
The event does **not** carry `externalOrderRef` — look it up from the stored `id`/`trackingRef`.

### Signature verification

1. Read the **raw** body bytes before JSON parsing.
2. Reject if `|now − X-SwiftDrop-Timestamp| > 300 s` (replay window).
3. `expected = "sha256=" + hex(HMAC_SHA256(key = full whsec_… secret as UTF-8, message = "<timestamp>.<raw body>"))`.
4. Compare with `X-SwiftDrop-Signature` in constant time; mismatch → `401`.
5. Then de-duplicate on `X-SwiftDrop-Event-Id`; a duplicate gets `2xx` without reprocessing.
6. Ignore a status update whose `payload.occurredAt` is older than the latest one already applied to that order
   (defensive; SwiftDrop already sends events of one parcel in order).

### Acknowledgement, retry, timeout

- Respond `2xx` (body ignored) within **5 s** read timeout (2 s connect). Persist first, then respond.
- Retried: `408`, `429`, `5xx`, timeouts, network errors — exponential backoff 10 s, 20 s, 40 s … capped at 30 min,
  **8 attempts**, then `FAILED`. Other `4xx` and any `3xx` fail immediately.
- Delivery is at-least-once and ordered per parcel. Failed deliveries can be retried from the portal.

## 5. Not yet confirmed

- TechMart's receiver URL: to be registered after TechMart implements it.
- Production webhook delivery is switched on by the SwiftDrop operator (`WEBHOOKS_ENABLED=true` in the notification
  service's `secrets/s5.env`, with the existing `WEBHOOK_SECRET_KEY`); see [merchant-webhooks.md](merchant-webhooks.md#configuration).
  When it is first enabled, events from the last 48 hours are delivered, so de-duplicate on `X-SwiftDrop-Event-Id`.
