/**
 * Public tracking references issued by parcel-pricing-service (TrackingReferenceGenerator):
 * "ZT-" + 10 Crockford Base32 characters (0-9, A-Z without I, L, O, U), e.g. "ZT-7K3QX9M2PA".
 * The legacy "ZTR-" format is still accepted so older links and receipts keep working.
 */
const trackingNumberPattern = /^ZT-[0-9A-HJKMNP-TV-Z]{10}$/;
const legacyTrackingNumberPattern = /^ZTR-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/;

/** Finds a tracking reference inside free text (e.g. a chat message). */
export const TRACKING_NUMBER_IN_TEXT = /\bZTR?-[A-Za-z0-9]{10}\b/i;

export function normalizePublicTrackingNumber(value: string): string | undefined {
  const normalized = value.trim().toUpperCase();
  return trackingNumberPattern.test(normalized) || legacyTrackingNumberPattern.test(normalized)
    ? normalized
    : undefined;
}

export const TRACKING_NUMBER_HINT = 'Enter a valid tracking number, e.g. ZT-7K3QX9M2PA.';
