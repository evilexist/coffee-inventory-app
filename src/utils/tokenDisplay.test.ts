import {
  formatShanghaiDateTime,
  formatTokenExpiresAt,
  formatTokenLastUsed,
  formatTokenPrefix,
  getApiTokenStatus
} from './tokenDisplay';

describe('utils/tokenDisplay', () => {
  const now = new Date('2026-12-26T10:00:00.000Z');

  it('computes status priority revoked > expired > active', () => {
    expect(getApiTokenStatus({ revoked_at: null, expires_at: null }, now)).toBe('active');
    expect(getApiTokenStatus({ revoked_at: null, expires_at: '2030-01-01T00:00:00.000Z' }, now)).toBe('active');
    expect(getApiTokenStatus({ revoked_at: null, expires_at: '2026-12-26T09:59:59.000Z' }, now)).toBe('expired');
    expect(getApiTokenStatus({ revoked_at: null, expires_at: '2026-12-26T10:00:00.000Z' }, now)).toBe('expired');
    expect(getApiTokenStatus({ revoked_at: '2026-12-20T00:00:00.000Z', expires_at: '2030-01-01T00:00:00.000Z' }, now)).toBe('revoked');
    expect(getApiTokenStatus({ revoked_at: '2026-12-20T00:00:00.000Z', expires_at: '2020-01-01T00:00:00.000Z' }, now)).toBe('revoked');
  });

  it('formats UTC ISO timestamps in Asia/Shanghai', () => {
    expect(formatShanghaiDateTime('2026-12-26T09:20:00.000Z')).toBe('2026-12-26 17:20');
    expect(formatShanghaiDateTime('2026-12-31T16:05:00.000Z')).toBe('2027-01-01 00:05');
    expect(formatShanghaiDateTime(null)).toBe('');
    expect(formatShanghaiDateTime('not-a-date')).toBe('');
  });

  it('formats expires_at and last_used_at display text', () => {
    expect(formatTokenExpiresAt(null)).toBe('永不过期');
    expect(formatTokenExpiresAt('2027-01-01T00:00:00.000Z')).toBe('2027-01-01 08:00 到期');
    expect(formatTokenLastUsed(null)).toBe('从未使用');
    expect(formatTokenLastUsed('2026-12-26T09:20:00.000Z')).toBe('2026-12-26 17:20');
  });

  it('formats token prefix with ellipsis', () => {
    expect(formatTokenPrefix('cb_ro_4Kp9aB')).toBe('cb_ro_4Kp9aB…');
  });
});
