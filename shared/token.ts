import { createHash, randomBytes, randomUUID } from 'crypto';

// 只读访问令牌（Auth Token）纯函数与生成工具。
// 注意：本文件必须放在 api/ 之外，避免被 vercel.json 的 api/**/*.ts 计为 Serverless Function。

export const READ_ONLY_TOKEN_PREFIX = 'cb_ro_';
/** 32 字节随机数的 base64url 编码长度（无填充） */
export const READ_ONLY_TOKEN_RANDOM_LENGTH = 43;
/** cb_ro_（6 字符）+ 43 字符 base64url = 49 字符 */
export const READ_ONLY_TOKEN_LENGTH = 49;
/** 列表辨认前缀长度：明文前 12 个字符（cb_ro_ + 6 个随机字符） */
export const READ_ONLY_TOKEN_DISPLAY_PREFIX_LENGTH = 12;
export const READ_ONLY_TOKEN_NAME_MAX_LENGTH = 50;
export const READ_ONLY_TOKEN_ACTIVE_LIMIT = 20;

export type ReadOnlyTokenStatus = 'active' | 'expired' | 'revoked';

type DateLike = Date | string | number | null | undefined;

function toTimestamp(value: DateLike): number | null {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  const time = date.getTime();
  return Number.isNaN(time) ? null : time;
}

/** 生成只读令牌明文：cb_ro_ + 32 字节密码学安全随机数的 base64url 编码，总长 49 字符 */
export function generateReadOnlyToken(): string {
  return `${READ_ONLY_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
}

/** 判断字符串是否以只读令牌前缀 cb_ro_ 开头 */
export function isReadOnlyToken(token: unknown): token is string {
  return typeof token === 'string' && token.startsWith(READ_ONLY_TOKEN_PREFIX);
}

/** 计算令牌明文的 SHA-256 哈希（十六进制 64 字符） */
export function hashReadOnlyToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** 取明文前 12 个字符作为列表辨认前缀（不含省略号） */
export function getReadOnlyTokenPrefix(token: string): string {
  return token.slice(0, READ_ONLY_TOKEN_DISPLAY_PREFIX_LENGTH);
}

/** 生成令牌记录 id */
export function generateReadOnlyTokenId(): string {
  return randomUUID();
}

/**
 * 校验并规范化令牌名称：必须是字符串，去首尾空格后长度 1–50。
 * 不合法返回 null。
 */
export function normalizeReadOnlyTokenName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  if (name.length < 1 || name.length > READ_ONLY_TOKEN_NAME_MAX_LENGTH) return null;
  return name;
}

/**
 * 过期判断：expires_at 为空表示永不过期；非空且 expires_at <= now 视为已过期。
 * 纯函数默认使用当前时间，调用方/数据库鉴权以数据库时钟为准。
 */
export function isReadOnlyTokenExpired(expiresAt: DateLike, now: DateLike = new Date()): boolean {
  const expiresTime = toTimestamp(expiresAt);
  if (expiresTime === null) return false;
  const nowTime = toTimestamp(now);
  if (nowTime === null) return false;
  return expiresTime <= nowTime;
}

/**
 * 状态优先级固定：已吊销 > 已过期 > 有效。
 */
export function getReadOnlyTokenStatus(
  token: { revokedAt?: DateLike; revoked_at?: DateLike; expiresAt?: DateLike; expires_at?: DateLike },
  now: DateLike = new Date()
): ReadOnlyTokenStatus {
  const revokedAt = token.revokedAt !== undefined ? token.revokedAt : token.revoked_at;
  if (toTimestamp(revokedAt) !== null) return 'revoked';
  const expiresAt = token.expiresAt !== undefined ? token.expiresAt : token.expires_at;
  if (isReadOnlyTokenExpired(expiresAt, now)) return 'expired';
  return 'active';
}
