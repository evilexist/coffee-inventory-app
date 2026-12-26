import type { ApiToken, ApiTokenStatus } from '../types';

const pad2 = (value: number) => (value < 10 ? `0${value}` : String(value));

function toTimestamp(value: string | null | undefined): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

/** 状态优先级：已吊销 > 已过期 > 有效；expires_at 为空表示永不过期 */
export function getApiTokenStatus(
  token: Pick<ApiToken, 'revoked_at' | 'expires_at'>,
  now: Date | string | number = Date.now()
): ApiTokenStatus {
  const revokedAt = toTimestamp(token.revoked_at);
  if (revokedAt !== null) return 'revoked';

  const expiresAt = toTimestamp(token.expires_at);
  if (expiresAt !== null) {
    const nowTime = now instanceof Date ? now.getTime() : new Date(now).getTime();
    if (!Number.isNaN(nowTime) && expiresAt <= nowTime) return 'expired';
  }
  return 'active';
}

export const API_TOKEN_STATUS_LABELS: Record<ApiTokenStatus, string> = {
  active: '有效',
  expired: '已过期',
  revoked: '已吊销'
};

/** 按 Asia/Shanghai（UTC+8）格式化为 YYYY-MM-DD HH:mm，避免依赖运行环境的本地时区 */
export function formatShanghaiDateTime(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const shanghai = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const year = shanghai.getUTCFullYear();
  const month = shanghai.getUTCMonth() + 1;
  const day = shanghai.getUTCDate();
  const hours = shanghai.getUTCHours();
  const minutes = shanghai.getUTCMinutes();
  return `${year}-${pad2(month)}-${pad2(day)} ${pad2(hours)}:${pad2(minutes)}`;
}

export function formatTokenExpiresAt(expiresAt: string | null | undefined): string {
  if (!expiresAt) return '永不过期';
  const formatted = formatShanghaiDateTime(expiresAt);
  return formatted ? `${formatted} 到期` : '永不过期';
}

export function formatTokenLastUsed(lastUsedAt: string | null | undefined): string {
  if (!lastUsedAt) return '从未使用';
  return formatShanghaiDateTime(lastUsedAt) || '从未使用';
}

export function formatTokenPrefix(tokenPrefix: string): string {
  return `${tokenPrefix}…`;
}
