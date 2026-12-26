import type { VercelRequest, VercelResponse } from '@vercel/node';
import jwt from 'jsonwebtoken';
import sql from '../db';
import { ensureAuthSchemaReady } from '../db/init';
import { hashReadOnlyToken, isReadOnlyToken } from '../../shared/token';

// JWT密钥
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  console.error('❌ JWT_SECRET 环境变量未设置，请在 Vercel 控制台中配置');
}

export interface AuthenticateOptions {
  /** 仅显式 opt-in 的数据接口允许携带只读访问令牌（且仅允许 GET） */
  allowReadOnlyToken?: boolean;
}

async function authenticateReadOnlyToken(
  token: string,
  req: VercelRequest,
  res: VercelResponse
): Promise<string | null> {
  const tokenHash = hashReadOnlyToken(token);
  const rows = await sql`
    SELECT t.id AS token_id, t.user_id, u.is_active
    FROM api_tokens t
    JOIN users u ON u.id = t.user_id
    WHERE t.token_hash = ${tokenHash}
      AND t.revoked_at IS NULL
      AND (t.expires_at IS NULL OR t.expires_at > NOW())
    LIMIT 1
  `;

  if (rows.length === 0 || !rows[0].is_active) {
    // 不存在/已吊销/已过期/用户已禁用统一 401，不区分原因，且绝不回落到 jwt.verify
    res.status(401).json({ error: '无效的认证令牌' });
    return null;
  }

  if (req.method !== 'GET') {
    res.status(403).json({
      error: '只读令牌仅允许 GET 请求',
      error_code: 'READ_ONLY_TOKEN'
    });
    return null;
  }

  // 原子节流更新最近使用时间：必须 await，避免 Serverless 响应返回后实例冻结导致写入丢失
  try {
    await sql`
      UPDATE api_tokens
      SET last_used_at = NOW()
      WHERE id = ${rows[0].token_id}
        AND (last_used_at IS NULL OR last_used_at < NOW() - INTERVAL '1 hour')
    `;
  } catch (updateError) {
    console.error('更新令牌最近使用时间失败:', updateError);
  }

  return rows[0].user_id;
}

// 认证中间件：默认 JWT-only（默认拒绝 + 数据接口显式 opt-in 只读令牌）
export async function authenticate(
  req: VercelRequest,
  res: VercelResponse,
  options: AuthenticateOptions = {}
): Promise<string | null> {
  try {
    await ensureAuthSchemaReady();

    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: '未提供认证令牌' });
      return null;
    }

    const token = authHeader.substring(7);

    if (isReadOnlyToken(token)) {
      if (!options.allowReadOnlyToken) {
        res.status(403).json({
          error: '只读令牌不能访问该接口',
          error_code: 'TOKEN_NOT_ALLOWED'
        });
        return null;
      }

      return await authenticateReadOnlyToken(token, req, res);
    }

    if (!JWT_SECRET) {
      res.status(500).json({ error: '服务器配置错误：JWT密钥未设置' });
      return null;
    }

    try {
      const decoded = jwt.verify(token, JWT_SECRET) as { userId: string; username: string };

      // 检查用户是否存在且激活
      const user = await sql`
        SELECT id, username, is_active FROM users
        WHERE id = ${decoded.userId} AND username = ${decoded.username}
      `;

      if (user.length === 0 || !user[0].is_active) {
        res.status(401).json({ error: '用户不存在或已禁用' });
        return null;
      }

      return user[0].id;
    } catch (jwtError) {
      res.status(401).json({ error: '无效的认证令牌' });
      return null;
    }
  } catch (error) {
    console.error('认证失败:', error);
    res.status(500).json({ error: '认证服务错误' });
    return null;
  }
}
