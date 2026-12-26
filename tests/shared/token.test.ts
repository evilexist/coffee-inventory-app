import {
  READ_ONLY_TOKEN_LENGTH,
  READ_ONLY_TOKEN_PREFIX,
  generateReadOnlyToken,
  getReadOnlyTokenPrefix,
  getReadOnlyTokenStatus,
  hashReadOnlyToken,
  isReadOnlyToken,
  isReadOnlyTokenExpired,
  normalizeReadOnlyTokenName
} from '../../shared/token';

describe('shared/token', () => {
  it('generates cb_ro_ token with 43 base64url chars and total length 49', () => {
    const token = generateReadOnlyToken();
    expect(token.startsWith(READ_ONLY_TOKEN_PREFIX)).toBe(true);
    expect(token.length).toBe(READ_ONLY_TOKEN_LENGTH);
    expect(token.length).toBe(49);
    expect(token.slice(6)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(isReadOnlyToken(token)).toBe(true);
    expect(isReadOnlyToken('Bearer cb_ro_x')).toBe(false);
    expect(isReadOnlyToken(null)).toBe(false);
  });

  it('generates different tokens on repeated calls', () => {
    const a = generateReadOnlyToken();
    const b = generateReadOnlyToken();
    expect(a).not.toBe(b);
  });

  it('hashes stably with sha256 hex (64 chars)', () => {
    const token = 'cb_ro_fixed-token-for-hash-test';
    const hash = hashReadOnlyToken(token);
    expect(hash).toBe(hashReadOnlyToken(token));
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain(token);
  });

  it('uses first 12 chars as display prefix', () => {
    const token = 'cb_ro_4Kp9aB2cD3eF4gH5iJ6kL7mN8oP9qR0sT1uV2wX3yZ4';
    expect(getReadOnlyTokenPrefix(token)).toBe('cb_ro_4Kp9aB');
    expect(getReadOnlyTokenPrefix(token).length).toBe(12);
  });

  it('validates and trims token name', () => {
    expect(normalizeReadOnlyTokenName('  Vers  ')).toBe('Vers');
    expect(normalizeReadOnlyTokenName('a')).toBe('a');
    expect(normalizeReadOnlyTokenName('a'.repeat(50))).toBe('a'.repeat(50));
    expect(normalizeReadOnlyTokenName('')).toBeNull();
    expect(normalizeReadOnlyTokenName('   ')).toBeNull();
    expect(normalizeReadOnlyTokenName('a'.repeat(51))).toBeNull();
    expect(normalizeReadOnlyTokenName(123)).toBeNull();
    expect(normalizeReadOnlyTokenName(null)).toBeNull();
  });

  it('handles expiry boundary: null never expires, future active, past/equal expired', () => {
    const now = new Date('2026-12-26T10:00:00.000Z');
    expect(isReadOnlyTokenExpired(null, now)).toBe(false);
    expect(isReadOnlyTokenExpired(undefined, now)).toBe(false);
    expect(isReadOnlyTokenExpired(new Date(now.getTime() + 1000), now)).toBe(false);
    expect(isReadOnlyTokenExpired(new Date(now.getTime() - 1000), now)).toBe(true);
    expect(isReadOnlyTokenExpired(new Date(now.getTime()), now)).toBe(true);
    expect(isReadOnlyTokenExpired(now.toISOString(), now)).toBe(true);
  });

  it('status priority: revoked > expired > active', () => {
    const now = new Date('2026-12-26T10:00:00.000Z');
    expect(getReadOnlyTokenStatus({ revokedAt: null, expiresAt: null }, now)).toBe('active');
    expect(getReadOnlyTokenStatus({ revokedAt: null, expiresAt: new Date(now.getTime() + 1000) }, now)).toBe('active');
    expect(getReadOnlyTokenStatus({ revokedAt: null, expiresAt: new Date(now.getTime() - 1000) }, now)).toBe('expired');
    expect(getReadOnlyTokenStatus({ revokedAt: null, expiresAt: new Date(now.getTime()) }, now)).toBe('expired');
    expect(getReadOnlyTokenStatus({
      revokedAt: new Date(now.getTime() - 5000),
      expiresAt: new Date(now.getTime() - 1000)
    }, now)).toBe('revoked');
    expect(getReadOnlyTokenStatus({
      revokedAt: new Date(now.getTime() - 5000),
      expiresAt: new Date(now.getTime() + 1000)
    }, now)).toBe('revoked');
    expect(getReadOnlyTokenStatus({
      revoked_at: now.toISOString(),
      expires_at: null
    }, now)).toBe('revoked');
  });
});
