import { consumeAiQuota, getAiQuotaLimits } from '../../shared/ai-quota';

describe('shared/ai-quota', () => {
  it('reads limits from env with defaults and ignores invalid values', () => {
    expect(getAiQuotaLimits({} as any)).toEqual({ dailyLimit: 20, globalLimit: 100 });
    expect(getAiQuotaLimits({ AI_DAILY_LIMIT: '5', AI_GLOBAL_DAILY_LIMIT: '30' } as any)).toEqual({
      dailyLimit: 5,
      globalLimit: 30
    });
    expect(getAiQuotaLimits({ AI_DAILY_LIMIT: '0', AI_GLOBAL_DAILY_LIMIT: 'abc' } as any)).toEqual({
      dailyLimit: 20,
      globalLimit: 100
    });
  });

  it('passes user id and limits into the atomic SQL and returns on success', async () => {
    const sql = jest.fn(async () => [{ user_count: 2, global_count: 10, new_count: 3 }]);
    await consumeAiQuota(sql as any, 'user-1', {
      AI_DAILY_LIMIT: '7',
      AI_GLOBAL_DAILY_LIMIT: '50'
    } as any);
    expect(sql).toHaveBeenCalledTimes(1);
    const values = (sql.mock.calls[0] as any[]).slice(1);
    expect(values[0]).toBe('user-1');
    expect(values[1]).toBe('user-1');
    expect(values[2]).toBe(7);
    expect(values[3]).toBe(50);
  });

  it('throws DAILY_LIMIT_EXCEEDED when user count reached limit', async () => {
    const sql = jest.fn(async () => [{ user_count: 20, global_count: 30, new_count: null }]);
    await expect(consumeAiQuota(sql as any, 'user-1', {} as any)).rejects.toMatchObject({
      status: 429,
      code: 'DAILY_LIMIT_EXCEEDED'
    });
  });

  it('throws GLOBAL_LIMIT_EXCEEDED when global count reached limit', async () => {
    const sql = jest.fn(async () => [{ user_count: 1, global_count: 100, new_count: null }]);
    await expect(consumeAiQuota(sql as any, 'user-1', {} as any)).rejects.toMatchObject({
      status: 429,
      code: 'GLOBAL_LIMIT_EXCEEDED'
    });
  });
});
