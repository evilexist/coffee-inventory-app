jest.mock('../../api/db', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../api/db/init', () => ({
  ensureAuthSchemaReady: jest.fn().mockResolvedValue(undefined),
  ensureBusinessSchemaReady: jest.fn().mockResolvedValue(undefined),
  ensureApplicationSchemaReady: jest.fn().mockResolvedValue(undefined)
}));

import sql from '../../api/db';
import tokensHandler from '../../api/auth/tokens';
import { createFakeDb, hashToken, FakeDb, FakeToken } from '../helpers/fakeDb';
import { createRequest, createResponse, signJwt } from '../helpers/http';

const sqlMock = sql as unknown as jest.Mock;

const USER = { id: 'user-1', username: 'alice', display_name: 'Alice', is_active: true };
const OTHER = { id: 'user-2', username: 'bob', display_name: 'Bob', is_active: true };

let db: FakeDb;

beforeEach(() => {
  db = createFakeDb();
  db.addUser(USER);
  db.addUser(OTHER);
  sqlMock.mockReset();
  sqlMock.mockImplementation(db.sql);
});

afterEach(() => {
  jest.restoreAllMocks();
});

function jwtAuthorization(user = USER): string {
  return `Bearer ${signJwt({ id: user.id, username: user.username })}`;
}

async function invoke(options: {
  method?: string;
  authorization?: string | null;
  query?: Record<string, any>;
  body?: any;
} = {}) {
  const hasAuth = Object.prototype.hasOwnProperty.call(options, 'authorization');
  const authorization = hasAuth ? options.authorization : jwtAuthorization();
  const req = createRequest({
    method: options.method ?? 'GET',
    authorization,
    query: options.query,
    body: options.body
  });
  const res = createResponse();
  await tokensHandler(req, res);
  return res;
}

function seedToken(overrides: Partial<FakeToken> = {}): FakeToken {
  return db.addToken({
    user_id: USER.id,
    name: 'Vers',
    ...overrides
  });
}

describe('GET /api/auth/tokens', () => {
  it('returns all own tokens sorted by created_at desc with expires_at, without hash or plaintext', async () => {
    db.addToken({
      id: 't-active',
      user_id: USER.id,
      name: 'Active',
      token_prefix: 'cb_ro_active1',
      created_at: new Date('2026-12-26T09:00:00.000Z')
    });
    db.addToken({
      id: 't-revoked',
      user_id: USER.id,
      name: 'Revoked',
      token_prefix: 'cb_ro_revoke',
      created_at: new Date('2026-12-25T09:00:00.000Z'),
      revoked_at: new Date('2026-12-25T10:00:00.000Z')
    });
    db.addToken({
      id: 't-expired',
      user_id: USER.id,
      name: 'Expired',
      token_prefix: 'cb_ro_expire',
      created_at: new Date('2026-12-24T09:00:00.000Z'),
      expires_at: new Date('2026-12-24T10:00:00.000Z')
    });
    db.addToken({
      id: 't-other',
      user_id: OTHER.id,
      name: 'Other',
      token_prefix: 'cb_ro_other1'
    });

    const res = await invoke({ method: 'GET' });

    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.success).toBe(true);
    expect(res.body.data.map((item: any) => item.id)).toEqual([
      't-active',
      't-revoked',
      't-expired'
    ]);
    expect(res.body.data[0]).toMatchObject({
      name: 'Active',
      token_prefix: 'cb_ro_active1',
      created_at: '2026-12-26T09:00:00.000Z',
      last_used_at: null,
      expires_at: null,
      revoked_at: null
    });
    expect(res.body.data[1].revoked_at).toBe('2026-12-25T10:00:00.000Z');
    expect(res.body.data[2].expires_at).toBe('2026-12-24T10:00:00.000Z');
    for (const item of res.body.data) {
      expect(item).not.toHaveProperty('token_hash');
      expect(item).not.toHaveProperty('token');
    }
    expect(JSON.stringify(res.body.data)).not.toContain('hash-');
  });
});

describe('POST /api/auth/tokens', () => {
  it('creates a never-expiring token, returns plaintext once, stores only hash and prefix', async () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const res = await invoke({ method: 'POST', body: { name: '  Vers  ' } });

    expect(res.statusCode).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.success).toBe(true);
    const created = res.body.data;
    expect(created.token).toMatch(/^cb_ro_[A-Za-z0-9_-]{43}$/);
    expect(created.token.length).toBe(49);
    expect(created.name).toBe('Vers');
    expect(created.token_prefix).toBe(created.token.slice(0, 12));
    expect(created.expires_at).toBeNull();
    expect(created.revoked_at).toBeNull();
    expect(created.last_used_at).toBeNull();
    expect(created).not.toHaveProperty('token_hash');

    expect(db.tokens).toHaveLength(1);
    const stored = db.tokens[0];
    expect(stored.token_hash).toBe(hashToken(created.token));
    expect(stored.token_prefix).toBe(created.token.slice(0, 12));
    expect(stored.expires_at).toBeNull();
    expect(JSON.stringify(stored)).not.toContain(created.token);
    expect(JSON.stringify(db.queries)).not.toContain(created.token);

    expect(logSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('accepts trimmed 1..50 char name and rejects invalid names/bodies with 400 VALIDATION_ERROR', async () => {
    const invalidBodies: any[] = [
      {},
      { name: '' },
      { name: '   ' },
      { name: 'a'.repeat(51) },
      { name: 123 },
      { name: null },
      [],
      '{bad json',
      '[]',
      42
    ];

    for (const body of invalidBodies) {
      const res = await invoke({ method: 'POST', body });
      expect(res.statusCode).toBe(400);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body.error_code).toBe('VALIDATION_ERROR');
      expect(typeof res.body.error).toBe('string');
    }
    expect(db.tokens).toHaveLength(0);

    const maxName = 'b'.repeat(50);
    const ok = await invoke({ method: 'POST', body: { name: `  ${maxName}  ` } });
    expect(ok.statusCode).toBe(201);
    expect(ok.body.data.name).toBe(maxName);
  });

  it('enforces 20 active (unrevoked, unexpired) tokens limit', async () => {
    // 19 active + 1 expired + 1 revoked = 19 active → still creatable
    for (let i = 0; i < 19; i += 1) {
      seedToken({ id: `active-${i}`, name: `Active ${i}` });
    }
    seedToken({
      id: 'expired',
      name: 'Expired',
      expires_at: new Date(db.now.getTime() - 1000)
    });
    seedToken({ id: 'revoked', name: 'Revoked', revoked_at: new Date(db.now) });

    const first = await invoke({ method: 'POST', body: { name: '第 20 个有效令牌' } });
    expect(first.statusCode).toBe(201);
    expect(db.tokens).toHaveLength(22);

    // 现在满 20 个有效：第 21 个返回 409
    const blocked = await invoke({ method: 'POST', body: { name: '第 21 个' } });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.headers['cache-control']).toBe('no-store');
    expect(blocked.body).toEqual({
      error: expect.any(String),
      error_code: 'TOKEN_LIMIT_REACHED'
    });
    expect(db.tokens).toHaveLength(22);

    // 吊销一个有效令牌后可再创建
    db.tokens.find(row => row.id === 'active-0')!.revoked_at = new Date(db.now);
    const afterRevoke = await invoke({ method: 'POST', body: { name: '吊销后再创建' } });
    expect(afterRevoke.statusCode).toBe(201);
    expect(db.tokens).toHaveLength(23);

    // 已过期（expires_at <= NOW()）不占名额；再次达到 20 后先等一个过期
    const expiredBoundary = db.tokens.find(row => row.id === first.body.data.id)!;
    expiredBoundary.expires_at = new Date(db.now);
    const afterExpire = await invoke({ method: 'POST', body: { name: '过期后再创建' } });
    expect(afterExpire.statusCode).toBe(201);
    expect(db.tokens).toHaveLength(24);
  });

  it('counts future expires_at tokens toward quota and does not count expires_at equal to NOW()', async () => {
    for (let i = 0; i < 19; i += 1) {
      seedToken({ id: `active-${i}` });
    }
    seedToken({ id: 'future', expires_at: new Date(db.now.getTime() + 1000) });
    seedToken({ id: 'boundary-now', expires_at: new Date(db.now.getTime()) });

    // 19 active + future = 20 → blocked
    const blocked = await invoke({ method: 'POST', body: { name: '超限' } });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.body.error_code).toBe('TOKEN_LIMIT_REACHED');

    // 改成已过期后释放名额
    db.tokens.find(row => row.id === 'future')!.expires_at = new Date(db.now.getTime() - 1);
    const created = await invoke({ method: 'POST', body: { name: '释放后' } });
    expect(created.statusCode).toBe(201);
  });
});

describe('DELETE /api/auth/tokens', () => {
  it('revokes own token once and keeps original revoked_at on repeat', async () => {
    const token = seedToken({ id: 't-revoke', name: '要吊销的令牌', token_hash: 'h1', token_prefix: 'cb_ro_123456' });

    const first = await invoke({ method: 'DELETE', query: { id: token.id } });
    expect(first.statusCode).toBe(200);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.body.success).toBe(true);
    expect(first.body.data.revoked_at).toBe(db.now.toISOString());
    expect(token.revoked_at?.toISOString()).toBe(db.now.toISOString());

    const originalRevokedAt = first.body.data.revoked_at;
    db.now = new Date(db.now.getTime() + 60 * 60 * 1000);
    token.last_used_at = new Date(db.now);
    const second = await invoke({ method: 'DELETE', query: { id: token.id } });
    expect(second.statusCode).toBe(200);
    expect(second.body.data.revoked_at).toBe(originalRevokedAt);
    expect(token.revoked_at?.toISOString()).toBe(originalRevokedAt);
  });

  it('returns 404 for another user token or unknown id and 400 for invalid id type', async () => {
    const other = db.addToken({ id: 't-other', user_id: OTHER.id, name: '别人的', token_hash: 'h2', token_prefix: 'cb_ro_other' });
    seedToken({ id: 't-mine', name: '我的', token_hash: 'h3', token_prefix: 'cb_ro_mine' });

    const otherRes = await invoke({ method: 'DELETE', query: { id: other.id } });
    expect(otherRes.statusCode).toBe(404);
    expect(otherRes.headers['cache-control']).toBe('no-store');
    expect(otherRes.body.error_code).toBe('TOKEN_NOT_FOUND');
    expect(other.revoked_at).toBeNull();

    const missingRes = await invoke({ method: 'DELETE', query: { id: 'not-exist' } });
    expect(missingRes.statusCode).toBe(404);
    expect(missingRes.body.error_code).toBe('TOKEN_NOT_FOUND');

    for (const query of [{}, { id: '' }, { id: '   ' }, { id: ['t-mine', 't-other'] }, { id: 123 }]) {
      const bad = await invoke({ method: 'DELETE', query });
      expect(bad.statusCode).toBe(400);
      expect(bad.body.error_code).toBe('VALIDATION_ERROR');
      expect(bad.headers['cache-control']).toBe('no-store');
    }
  });
});

describe('tokens endpoint security & method handling', () => {
  it('rejects cb_ro_ tokens on GET/POST/DELETE with 403 TOKEN_NOT_ALLOWED', async () => {
    const raw = `cb_ro_${'A'.repeat(43)}`;
    seedToken({ token: raw, id: 't-ro' });

    for (const method of ['GET', 'POST', 'DELETE']) {
      for (const bearer of [raw, `cb_ro_${'B'.repeat(43)}`]) {
        const res = await invoke({
          method,
          authorization: `Bearer ${bearer}`,
          query: { id: 't-ro' },
          body: { name: '恶意增发' }
        });
        expect(res.statusCode).toBe(403);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.body).toEqual({
          error: '只读令牌不能访问该接口',
          error_code: 'TOKEN_NOT_ALLOWED'
        });
      }
    }
    expect(db.tokens).toHaveLength(1);
  });

  it('rejects OPTIONS and unsupported methods with 405 without CORS headers, and keeps 401 bodies unchanged', async () => {
    const optionsRes = await invoke({ method: 'OPTIONS', authorization: null });
    expect(optionsRes.statusCode).toBe(405);
    expect(optionsRes.body).toEqual({ error: 'Method not allowed', error_code: 'METHOD_NOT_ALLOWED' });
    expect(optionsRes.headers['cache-control']).toBe('no-store');
    expect(optionsRes.headers['access-control-allow-origin']).toBeUndefined();
    expect(optionsRes.headers['access-control-allow-methods']).toBeUndefined();
    expect(optionsRes.headers['access-control-allow-headers']).toBeUndefined();
    expect(db.queries).toHaveLength(0);

    const putRes = await invoke({ method: 'PUT', authorization: null });
    expect(putRes.statusCode).toBe(405);
    expect(putRes.headers['cache-control']).toBe('no-store');
    expect(putRes.body.error_code).toBe('METHOD_NOT_ALLOWED');

    const noAuth = await invoke({ method: 'GET', authorization: null });
    expect(noAuth.statusCode).toBe(401);
    expect(noAuth.headers['cache-control']).toBe('no-store');
    expect(noAuth.body).toEqual({ error: '未提供认证令牌' });
    expect(Object.keys(noAuth.body)).toEqual(['error']);

    const badJwt = await invoke({ method: 'GET', authorization: 'Bearer not-a-jwt' });
    expect(badJwt.statusCode).toBe(401);
    expect(badJwt.body).toEqual({ error: '无效的认证令牌' });

    db.users.find(user => user.id === USER.id)!.is_active = false;
    const disabled = await invoke({ method: 'GET' });
    expect(disabled.statusCode).toBe(401);
    expect(disabled.body).toEqual({ error: '用户不存在或已禁用' });
  });
});
