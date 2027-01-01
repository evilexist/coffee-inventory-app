import { ApiError } from '../src/utils/error';

export const DEFAULT_AI_DAILY_LIMIT = 20;
export const DEFAULT_AI_GLOBAL_DAILY_LIMIT = 100;

export interface AiQuotaLimits {
  dailyLimit: number;
  globalLimit: number;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.floor(n);
}

export function getAiQuotaLimits(env: NodeJS.ProcessEnv = process.env): AiQuotaLimits {
  return {
    dailyLimit: parsePositiveInt(env.AI_DAILY_LIMIT, DEFAULT_AI_DAILY_LIMIT),
    globalLimit: parsePositiveInt(env.AI_GLOBAL_DAILY_LIMIT, DEFAULT_AI_GLOBAL_DAILY_LIMIT)
  };
}

/**
 * 原子占用一次识图/图片上传额度。
 * 按 Asia/Shanghai 自然日计数；识别与图片上传共用同一计数与上限。
 * 使用事务级 advisory lock 串行化当天配额更新，避免并发超发。
 */
export async function consumeAiQuota(
  sql: any,
  userId: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<{ dailyLimit: number; globalLimit: number }> {
  const { dailyLimit, globalLimit } = getAiQuotaLimits(env);

  const rows = await sql`
    WITH lock AS (
      SELECT pg_advisory_xact_lock(735012)
    ),
    today AS (
      SELECT (NOW() AT TIME ZONE 'Asia/Shanghai')::date AS usage_date
    ),
    current AS (
      SELECT
        COALESCE((
          SELECT u.count
          FROM ai_recognition_usage u
          JOIN today t ON u.usage_date = t.usage_date
          WHERE u.user_id = ${userId}
        ), 0)::int AS user_count,
        COALESCE((
          SELECT SUM(u.count)
          FROM ai_recognition_usage u
          JOIN today t ON u.usage_date = t.usage_date
        ), 0)::int AS global_count
    ),
    upserted AS (
      INSERT INTO ai_recognition_usage (user_id, usage_date, count, updated_at)
      SELECT ${userId}, t.usage_date, 1, CURRENT_TIMESTAMP
      FROM today t, current c, lock l
      WHERE c.user_count < ${dailyLimit}
        AND c.global_count < ${globalLimit}
      ON CONFLICT (user_id, usage_date) DO UPDATE
        SET count = ai_recognition_usage.count + 1,
            updated_at = CURRENT_TIMESTAMP
      RETURNING count
    )
    SELECT
      c.user_count,
      c.global_count,
      (SELECT count FROM upserted) AS new_count
    FROM current c
  `;

  const row = rows?.[0] || {};
  if (row.new_count === null || row.new_count === undefined) {
    const userCount = Number(row.user_count ?? 0);
    const globalCount = Number(row.global_count ?? 0);
    if (userCount >= dailyLimit) {
      throw new ApiError(
        429,
        'DAILY_LIMIT_EXCEEDED',
        `今日识图与图片上传次数已达上限（${dailyLimit} 次）`
      );
    }
    if (globalCount >= globalLimit) {
      throw new ApiError(429, 'GLOBAL_LIMIT_EXCEEDED', '今日服务总次数已达上限，请明天再试');
    }
    throw new ApiError(429, 'GLOBAL_LIMIT_EXCEEDED', '今日服务总次数已达上限，请明天再试');
  }

  return { dailyLimit, globalLimit };
}
