import { consumeAiQuota, getAiQuotaLimits, getAiQuotaStatus } from '../../shared/ai-quota';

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

  it('reads quota status without consuming and computes remaining from user/global limits', async () => {
    const sql = jest.fn(async () => [{ user_count: 3, global_count: 7 }]);
    const status = await getAiQuotaStatus(sql as any, 'user-1', {
      AI_DAILY_LIMIT: '5',
      AI_GLOBAL_DAILY_LIMIT: '10'
    } as any);
    expect(sql).toHaveBeenCalledTimes(1);
    expect((sql.mock.calls[0] as any[])[1]).toBe('user-1');
    expect(status).toEqual({
      dailyLimit: 5,
      globalLimit: 10,
      userUsed: 3,
      globalUsed: 7,
      userRemaining: 2,
      globalRemaining: 3,
      remaining: 2
    });
  });

  it('uses the smaller of user and global remaining and never goes negative', async () => {
    const globalTight = await getAiQuotaStatus(
      jest.fn(async () => [{ user_count: 1, global_count: 99 }]) as any,
      'user-1',
      {} as any
    );
    expect(globalTight.remaining).toBe(1);
    expect(globalTight.userRemaining).toBe(19);
    expect(globalTight.globalRemaining).toBe(1);

    const exhausted = await getAiQuotaStatus(
      jest.fn(async () => [{ user_count: 25, global_count: 100 }]) as any,
      'user-1',
      {} as any
    );
    expect(exhausted.userRemaining).toBe(0);
    expect(exhausted.globalRemaining).toBe(0);
    expect(exhausted.remaining).toBe(0);

    const empty = await getAiQuotaStatus(
      jest.fn(async () => []) as any,
      'user-1',
      {} as any
    );
    expect(empty).toMatchObject({ userUsed: 0, globalUsed: 0, remaining: 20 });
  });
});
