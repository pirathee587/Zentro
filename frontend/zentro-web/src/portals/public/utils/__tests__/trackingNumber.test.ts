import { describe, expect, it } from 'vitest';
import { normalizePublicTrackingNumber } from '../trackingNumber';

describe('normalizePublicTrackingNumber', () => {
  it('trims and normalizes valid tracking numbers', () => {
    expect(normalizePublicTrackingNumber(' zt-7k3qx9m2pa ')).toBe('ZT-7K3QX9M2PA');
    expect(normalizePublicTrackingNumber('ZT-HEQ0XFH79H')).toBe('ZT-HEQ0XFH79H');
  });

  it('still accepts legacy ZTR- references', () => {
    expect(normalizePublicTrackingNumber(' ztr-abcdefg234 ')).toBe('ZTR-ABCDEFG234');
  });

  it('rejects values outside the public tracking format', () => {
    expect(normalizePublicTrackingNumber('ZTR-ABCDEFG231')).toBeUndefined();
    expect(normalizePublicTrackingNumber('ZT-7K3QX9M2P')).toBeUndefined();
    expect(normalizePublicTrackingNumber('ZT-7K3QX9M2PU')).toBeUndefined();
    expect(normalizePublicTrackingNumber('')).toBeUndefined();
  });
});
