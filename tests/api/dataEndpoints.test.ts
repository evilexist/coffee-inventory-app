jest.mock('../../api/db', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../api/db/init', () => ({
  ensureAuthSchemaReady: jest.fn().mockResolvedValue(undefined),
  ensureBusinessSchemaReady: jest.fn().mockResolvedValue(undefined),
  ensureApplicationSchemaReady: jest.fn().mockResolvedValue(undefined)
}));

import sql from '../../api/db';
import beansHandler from '../../api/beans';
import inventoryHandler from '../../api/inventory';
import tastingHandler from '../../api/tasting';
import statsHandler from '../../api/stats';
import { createFakeDb, FakeDb } from '../helpers/fakeDb';
import { createRequest, createResponse, signJwt } from '../helpers/http';

const sqlMock = sql as unknown as jest.Mock;

const USER = { id: 'user-1', username: 'alice', display_name: 'Alice', is_active: true };
const RAW_TOKEN = `cb_ro_${'a'.repeat(43)}`;

let db: FakeDb;

beforeEach(() => {
  db = createFakeDb();
  db.addUser(USER);
  db.addToken({ user_id: USER.id, name: 'Vers', token: RAW_TOKEN });
  sqlMock.mockReset();
  sqlMock.mockImplementation(db.sql);
});

afterEach(() => {
  jest.restoreAllMocks();
});

function tokenAuth(token = RAW_TOKEN): string {
  return `Bearer ${token}`;
}

function jwtAuthorization(user = USER): string {
  return `Bearer ${signJwt({ id: user.id, username: user.username })}`;
}

async function invoke(
  handler: (req: any, res: any) => Promise<any>,
  options: {
    method?: string;
    authorization?: string | null;
    query?: Record<string, any>;
    body?: any;
  } = {}
) {
  const hasAuth = Object.prototype.hasOwnProperty.call(options, 'authorization');
  const req = createRequest({
    method: options.method ?? 'GET',
    authorization: hasAuth ? options.authorization : tokenAuth(),
    query: options.query,
    body: options.body
  });
  const res = createResponse();
  await handler(req, res);
  return res;
}

const DATA_ENDPOINTS: Array<{
  name: string;
  handler: (req: any, res: any) => Promise<any>;
  query: Record<string, any>;
}> = [
  { name: 'beans', handler: beansHandler, query: { page: '1', limit: '5' } },
  { name: 'inventory', handler: inventoryHandler, query: { page: '1', limit: '5' } },
  { name: 'tasting', handler: tastingHandler, query: { page: '1', limit: '5' } },
  { name: 'stats', handler: statsHandler, query: { type: 'all' } }
];

describe('read-only token can GET the four data endpoints', () => {
  it('returns 200 for beans, inventory, tasting and stats with a valid token', async () => {
    db.beans.push({
      id: 'bean-active',
      user_id: USER.id,
      name: '耶加雪菲',
      stock: 100,
      deleted_at: null,
      created_at: new Date('2026-12-20T00:00:00.000Z')
    });

    const beans = await invoke(beansHandler, { query: { page: '1', limit: '5' } });
    expect(beans.statusCode).toBe(200);
    expect(beans.body.data).toHaveLength(1);
    expect(beans.body.data[0].id).toBe('bean-active');
    expect(beans.body.pagination).toEqual({
      page: 1,
      limit: 5,
      total: 1,
      totalPages: 1,
      hasMore: false
    });

    const inventory = await invoke(inventoryHandler, { query: { page: '1', limit: '5' } });
    expect(inventory.statusCode).toBe(200);
    expect(inventory.body.data).toEqual([]);
    expect(inventory.body.pagination.total).toBe(0);

    const tasting = await invoke(tastingHandler, { query: { page: '1', limit: '5' } });
    expect(tasting.statusCode).toBe(200);
    expect(tasting.body.data).toEqual([]);
    expect(tasting.body.pagination.total).toBe(0);

    const stats = await invoke(statsHandler, { query: { type: 'all' } });
    expect(stats.statusCode).toBe(200);
    expect(stats.body).toEqual({
      success: true,
      monthly: [],
      countries: [
        {
          country: '未知',
          beans: 1,
          activeBeans: 1,
          stockGrams: 100,
          outGrams: 0
        }
      ],
      depleted: []
    });
  });

  it('counts activeBeans as stock > 0 and not soft-deleted per country', async () => {
    const createdAt = new Date('2026-12-20T00:00:00.000Z');
    db.addUser({ id: 'user-2', username: 'bob', display_name: 'Bob', is_active: true });
    // 埃塞俄比亚：一支有库存、一支零库存、一支软删除（不计入）
    db.beans.push(
      { id: 'et-active', user_id: USER.id, name: 'A', origin_country: '埃塞俄比亚', stock: 100, deleted_at: null, created_at: createdAt },
      { id: 'et-empty', user_id: USER.id, name: 'B', origin_country: '埃塞俄比亚', stock: 0, deleted_at: null, created_at: createdAt },
      { id: 'et-deleted', user_id: USER.id, name: 'C', origin_country: '埃塞俄比亚', stock: 50, deleted_at: createdAt, created_at: createdAt },
      // 巴西：全部零库存
      { id: 'br-empty', user_id: USER.id, name: 'D', origin_country: '巴西', stock: 0, deleted_at: null, created_at: createdAt },
      // 其他用户的数据不混入
      { id: 'other-user', user_id: 'user-2', name: 'E', origin_country: '埃塞俄比亚', stock: 80, deleted_at: null, created_at: createdAt }
    );

    const res = await invoke(statsHandler, { query: { type: 'countries' } });
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual([
      {
        country: '埃塞俄比亚',
        beans: 2,
        activeBeans: 1,
        stockGrams: 100,
        outGrams: 0
      },
      {
        country: '巴西',
        beans: 1,
        activeBeans: 0,
        stockGrams: 0,
        outGrams: 0
      }
    ]);
  });

  it('allows includeDeleted=true on GET /api/beans and hides deleted beans by default', async () => {
    db.beans.push({
      id: 'bean-deleted',
      user_id: USER.id,
      name: '已删豆',
      stock: 0,
      deleted_at: new Date('2026-12-21T00:00:00.000Z'),
      created_at: new Date('2026-12-20T00:00:00.000Z')
    });

    const hidden = await invoke(beansHandler, { query: { id: 'bean-deleted' } });
    expect(hidden.statusCode).toBe(404);

    const included = await invoke(beansHandler, {
      query: { id: 'bean-deleted', includeDeleted: 'true' }
    });
    expect(included.statusCode).toBe(200);
    expect(included.body.id).toBe('bean-deleted');
    expect(
      db.queries.some(
        query =>
          query.text.includes('( ? or deleted_at is null)') &&
          query.values.includes(true)
      )
    ).toBe(true);
  });
});

describe('JWT read/write remains functional', () => {
  it('allows valid JWT GET on all four endpoints', async () => {
    for (const endpoint of DATA_ENDPOINTS) {
      const res = await invoke(endpoint.handler, {
        authorization: jwtAuthorization(),
        query: endpoint.query
      });
      expect(res.statusCode).toBe(200);
    }
  });

  it('allows valid JWT writes while write endpoints still validate payloads', async () => {
    const created = await invoke(beansHandler, {
      method: 'POST',
      authorization: jwtAuthorization(),
      body: { name: '新豆', stock: 0 }
    });
    expect(created.statusCode).toBe(201);
    expect(created.body.name).toBe('新豆');
    expect(created.body.user_id).toBe(USER.id);
    expect(db.beans).toHaveLength(1);
    expect(db.queries.some(query => query.text.startsWith('insert into coffee_beans'))).toBe(
      true
    );

    const inventoryInvalid = await invoke(inventoryHandler, {
      method: 'POST',
      authorization: jwtAuthorization(),
      body: {}
    });
    expect(inventoryInvalid.statusCode).toBe(400);
    expect(inventoryInvalid.body.error_code).toBe('VALIDATION_ERROR');

    const tastingInvalid = await invoke(tastingHandler, {
      method: 'POST',
      authorization: jwtAuthorization(),
      body: {}
    });
    expect(tastingInvalid.statusCode).toBe(400);
    expect(tastingInvalid.body.error_code).toBe('VALIDATION_ERROR');
  });
});

describe('read-only token cannot perform non-GET requests', () => {
  it('returns 403 READ_ONLY_TOKEN for every non-GET method on all four endpoints without writing data', async () => {
    db.beans.push({
      id: 'bean-active',
      user_id: USER.id,
      name: '耶加雪菲',
      stock: 100,
      deleted_at: null,
      created_at: new Date('2026-12-20T00:00:00.000Z')
    });
    const token = db.tokens[0];

    for (const endpoint of DATA_ENDPOINTS) {
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) {
        const res = await invoke(endpoint.handler, {
          method,
          query: { id: 'bean-active', ...endpoint.query },
          body: { amount: 10, name: '篡改' }
        });
        expect(res.statusCode).toBe(403);
        expect(res.body).toEqual({
          error: '只读令牌仅允许 GET 请求',
          error_code: 'READ_ONLY_TOKEN'
        });
      }
    }

    expect(token.last_used_at).toBeNull();
    expect(db.beans).toHaveLength(1);
    expect(db.beans[0].name).toBe('耶加雪菲');
    expect(db.beans[0].stock).toBe(100);
    expect(db.inventoryLogs).toHaveLength(0);
    expect(db.tastingRecords).toHaveLength(0);
    expect(
      db.queries.some(
        query =>
          query.text.startsWith('insert ') ||
          query.text.startsWith('update coffee_beans') ||
          query.text.startsWith('delete ')
      )
    ).toBe(false);
  });

  it('returns 401 for forged, revoked, expired and disabled-user tokens on non-GET requests', async () => {
    const expiresNow = new Date(db.now);
    const expiredPast = new Date(db.now.getTime() - 1000);

    db.addUser({ id: 'user-disabled', username: 'disabled', display_name: 'D', is_active: false });
    const revokedToken = `cb_ro_${'r'.repeat(43)}`;
    const expiredToken = `cb_ro_${'e'.repeat(43)}`;
    const boundaryToken = `cb_ro_${'b'.repeat(43)}`;
    const disabledToken = `cb_ro_${'d'.repeat(43)}`;
    const forgedToken = `cb_ro_${'f'.repeat(43)}`;

    db.addToken({
      user_id: USER.id,
      name: 'Revoked',
      token: revokedToken,
      revoked_at: new Date(db.now.getTime() - 1000)
    });
    db.addToken({
      user_id: USER.id,
      name: 'Expired',
      token: expiredToken,
      expires_at: expiredPast
    });
    db.addToken({
      user_id: USER.id,
      name: 'Boundary',
      token: boundaryToken,
      expires_at: expiresNow
    });
    db.addToken({
      user_id: 'user-disabled',
      name: 'Disabled',
      token: disabledToken
    });

    for (const token of [revokedToken, expiredToken, boundaryToken, disabledToken, forgedToken]) {
      for (const endpoint of DATA_ENDPOINTS) {
        const res = await invoke(endpoint.handler, {
          method: 'POST',
          authorization: tokenAuth(token),
          query: { id: 'bean-active', ...endpoint.query },
          body: { name: 'x' }
        });
        expect(res.statusCode).toBe(401);
        expect(res.body).toEqual({ error: '无效的认证令牌' });
      }

      const getRes = await invoke(statsHandler, {
        query: { type: 'all' },
        authorization: tokenAuth(token)
      });
      expect(getRes.statusCode).toBe(401);
      expect(getRes.body).toEqual({ error: '无效的认证令牌' });
    }
  });
});

describe('/api/stats method/auth ordering contract', () => {
  it('keeps 405 for non-GET with valid JWT, no Authorization, or invalid JWT', async () => {
    for (const authorization of [jwtAuthorization(), null, 'Bearer invalid.jwt']) {
      const res = await invoke(statsHandler, {
        method: 'POST',
        authorization,
        body: {}
      });
      expect(res.statusCode).toBe(405);
      expect(res.body).toEqual({ error: 'Method not allowed' });
    }
    expect(db.queries).toHaveLength(0);

    const putNoAuth = await invoke(statsHandler, { method: 'PUT', authorization: null });
    expect(putNoAuth.statusCode).toBe(405);
    expect(db.queries).toHaveLength(0);
  });

  it('returns 403 READ_ONLY_TOKEN for valid token non-GET and 401 for invalid cb_ro_ token non-GET', async () => {
    const validRes = await invoke(statsHandler, {
      method: 'POST',
      authorization: tokenAuth(),
      body: {}
    });
    expect(validRes.statusCode).toBe(403);
    expect(validRes.body.error_code).toBe('READ_ONLY_TOKEN');

    const forgedRes = await invoke(statsHandler, {
      method: 'POST',
      authorization: tokenAuth(`cb_ro_${'z'.repeat(43)}`),
      body: {}
    });
    expect(forgedRes.statusCode).toBe(401);
    expect(forgedRes.body).toEqual({ error: '无效的认证令牌' });
  });
});

describe('CORS headers are not added by API handlers', () => {
  it('does not set Access-Control-* headers on inventory/tasting responses or preflight', async () => {
    for (const handler of [inventoryHandler, tastingHandler]) {
      const res = await invoke(handler, { query: { page: '1', limit: '5' } });
      expect(res.statusCode).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      expect(res.headers['access-control-allow-methods']).toBeUndefined();
      expect(res.headers['access-control-allow-headers']).toBeUndefined();

      const preflight = await invoke(handler, { method: 'OPTIONS', authorization: null });
      expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
      expect(preflight.headers['access-control-allow-methods']).toBeUndefined();
      expect(preflight.headers['access-control-allow-headers']).toBeUndefined();
    }
  });
});
