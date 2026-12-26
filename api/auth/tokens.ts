import type { VercelRequest, VercelResponse } from '@vercel/node';
import sql from '../db';
import { authenticate } from './middleware';
import { ApiError } from '../../src/utils/error';
import {
  READ_ONLY_TOKEN_ACTIVE_LIMIT,
  generateReadOnlyToken,
  generateReadOnlyTokenId,
  getReadOnlyTokenPrefix,
  hashReadOnlyToken,
  normalizeReadOnlyTokenName
} from '../../shared/token';

function toIsoString(value: any): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function mapTokenRow(row: any) {
  return {
    id: row.id,
    name: row.name,
    token_prefix: row.token_prefix,
    created_at: toIsoString(row.created_at),
    last_used_at: toIsoString(row.last_used_at),
    expires_at: toIsoString(row.expires_at),
    revoked_at: toIsoString(row.revoked_at)
  };
}

function parseJsonBody(req: VercelRequest): Record<string, any> {
  const body: any = (req as any).body;
  if (body === undefined || body === null) return {};

  if (typeof body === 'string') {
    const text = body.trim();
    if (!text) return {};
    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ApiError(400, 'VALIDATION_ERROR', '请求体 JSON 格式错误');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ApiError(400, 'VALIDATION_ERROR', '请求体必须是 JSON 对象');
    }
    return parsed;
  }

  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(body)) {
    return parseJsonBody({ body: body.toString('utf8') } as VercelRequest);
  }

  if (typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'VALIDATION_ERROR', '请求体必须是 JSON 对象');
  }

  return body;
}

async function listTokens(userId: string, res: VercelResponse) {
  const rows = await sql`
    SELECT id, name, token_prefix, created_at, last_used_at, expires_at, revoked_at
    FROM api_tokens
    WHERE user_id = ${userId}
    ORDER BY created_at DESC, id DESC
  `;

  return res.status(200).json({
    success: true,
    data: rows.map(mapTokenRow)
  });
}

async function createToken(req: VercelRequest, res: VercelResponse, userId: string) {
  const body = parseJsonBody(req);
  const name = normalizeReadOnlyTokenName(body.name);
  if (!name) {
    throw new ApiError(400, 'VALIDATION_ERROR', '令牌名称必须为 1 到 50 个字符');
  }

  const countRows = await sql`
    SELECT COUNT(*)::int AS count
    FROM api_tokens
    WHERE user_id = ${userId}
      AND revoked_at IS NULL
      AND (expires_at IS NULL OR expires_at > NOW())
  `;
  const activeCount = Number(countRows?.[0]?.count ?? 0);
  if (activeCount >= READ_ONLY_TOKEN_ACTIVE_LIMIT) {
    throw new ApiError(
      409,
      'TOKEN_LIMIT_REACHED',
      `有效令牌数量已达上限（${READ_ONLY_TOKEN_ACTIVE_LIMIT} 个），请先吊销不再使用的令牌`
    );
  }

  const token = generateReadOnlyToken();
  const id = generateReadOnlyTokenId();
  const tokenHash = hashReadOnlyToken(token);
  const tokenPrefix = getReadOnlyTokenPrefix(token);

  const inserted = await sql`
    INSERT INTO api_tokens (id, user_id, name, token_hash, token_prefix, expires_at)
    VALUES (${id}, ${userId}, ${name}, ${tokenHash}, ${tokenPrefix}, NULL)
    RETURNING id, name, token_prefix, created_at, last_used_at, expires_at, revoked_at
  `;

  if (!inserted || inserted.length === 0) {
    throw new ApiError(500, 'CREATE_FAILED', '创建令牌失败');
  }

  return res.status(201).json({
    success: true,
    data: {
      ...mapTokenRow(inserted[0]),
      // 明文只在本次创建响应返回一次，不落日志、不进任何持久化存储
      token
    }
  });
}

async function revokeToken(req: VercelRequest, res: VercelResponse, userId: string) {
  const rawId = (req.query as any)?.id;
  if (typeof rawId !== 'string' || rawId.trim().length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'id 必须为字符串');
  }
  const id = rawId.trim();

  const updated = await sql`
    UPDATE api_tokens
    SET revoked_at = NOW()
    WHERE id = ${id}
      AND user_id = ${userId}
      AND revoked_at IS NULL
    RETURNING id, name, token_prefix, created_at, last_used_at, expires_at, revoked_at
  `;

  if (updated && updated.length > 0) {
    return res.status(200).json({ success: true, data: mapTokenRow(updated[0]) });
  }

  const existing = await sql`
    SELECT id, name, token_prefix, created_at, last_used_at, expires_at, revoked_at
    FROM api_tokens
    WHERE id = ${id} AND user_id = ${userId}
    LIMIT 1
  `;

  if (!existing || existing.length === 0) {
    throw new ApiError(404, 'TOKEN_NOT_FOUND', '令牌不存在或无权限');
  }

  // 本人已吊销：重复吊销返回 200，且保持原吊销时间不变
  return res.status(200).json({ success: true, data: mapTokenRow(existing[0]) });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'DELETE') {
    return res.status(405).json({ error: 'Method not allowed', error_code: 'METHOD_NOT_ALLOWED' });
  }

  // 令牌管理接口固定 JWT-only：默认 authenticate 对 cb_ro_ 返回 403 TOKEN_NOT_ALLOWED
  const userId = await authenticate(req, res);
  if (!userId) return;

  try {
    if (req.method === 'GET') {
      return await listTokens(userId, res);
    }
    if (req.method === 'POST') {
      return await createToken(req, res, userId);
    }
    return await revokeToken(req, res, userId);
  } catch (error: any) {
    if (error instanceof ApiError) {
      return res.status(error.status).json({
        error: error.message,
        error_code: error.code,
        details: error.details
      });
    }
    console.error('令牌接口错误:', error);
    return res.status(500).json({ error: 'Internal server error', error_code: 'INTERNAL_ERROR' });
  }
}
