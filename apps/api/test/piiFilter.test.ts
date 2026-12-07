import { describe, expect, it } from 'vitest';
import {
  assertAndStripPiiObject,
  sanitizeTextForFreeAi,
} from '../src/security/piiFilter.js';

describe('PII Privacy Filter (Section 6.2 & 8.3 #5)', () => {
  it('redacts emails, phone numbers, @telegram handles, and telegramId strings', () => {
    const raw =
      'Salom, men @aziz_dev, telefonim +998 90 123-45-67, email aziz@example.uz, telegram_id: 987654321. Think about weather.';
    const clean = sanitizeTextForFreeAi(raw, 'anon-uuid-1');

    expect(clean.sessionUuid).toBe('anon-uuid-1');
    expect(clean.redactionsCount).toBe(4);
    expect(clean.sanitizedText).not.toContain('@aziz_dev');
    expect(clean.sanitizedText).not.toContain('90 123-45-67');
    expect(clean.sanitizedText).not.toContain('aziz@example.uz');
    expect(clean.sanitizedText).not.toContain('987654321');
    expect(clean.sanitizedText).toContain('Think about weather.');
  });

  it('strips forbidden PII fields from structured payload objects', () => {
    const stripped = assertAndStripPiiObject({
      sessionUuid: 'uuid-123',
      telegramId: 12345678,
      phone: '+998901234567',
      fullName: 'Azizbek Karimov',
      transcript: 'Call me at +998901112233 about the truck load.',
    });

    expect(stripped).toEqual({
      sessionUuid: 'uuid-123',
      transcript: 'Call me at [REDACTED_PHONE] about the truck load.',
    });
  });
});
