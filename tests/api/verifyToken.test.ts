jest.mock('../../api/db', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../api/db/init', () => ({
  ensureAuthSchemaReady: jest.fn().mockResolvedValue(undefined),
  ensureBusinessSchemaReady: jest.fn().mockResolvedValue(undefined),
  ensureApplicationSchemaReady: jest.fn().mockResolvedValue(undefined)
}));

import sql from '../../api/db';
import verifyHandler from '../../api/auth/verify-token';
import { createFakeDb, FakeDb } from '../helpers/fakeDb';
import { createRequest, createResponse, signJwt } from '../helpers/http';

const sqlMock = sql as unknown as jest.Mock;

const USER = { id: 'user-1', username: 'alice', display_name: 'Alice', is_active: true };

let db: FakeDb;

beforeEach(() => {
  db = createFakeDb();
  db.addUser(USER);
  sqlMock.mockReset();
  sqlMock.mockImplementation(db.sql);
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function invoke(options: {
  method?: string;
  authorization?: string | null;
} = {}) {
  const hasAuth = Object.prototype.hasOwnProperty.call(options, 'authorization');
  const req = createRequest({
    method: options.method ?? 'POST',
    authorization: hasAuth
      ? options.authorization
      : `Bearer ${signJwt({ id: USER.id, username: USER.username })}`
  });
  const res = createResponse();
  await verifyHandler(req, res);
  return res;
}

describe('POST /api/auth/verify-token', () => {
  it('verifies a valid JWT and sets Cache-Control: no-store', async () => {
    const res = await invoke();

    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      success: true,
      user: { id: USER.id, username: USER.username, display_name: USER.display_name }
    });
  });

  it('rejects any cb_ro_ token (valid or forged) with 403 TOKEN_NOT_ALLOWED before JWT verification', async () => {
    for (const token of [`cb_ro_${'a'.repeat(43)}`, `cb_ro_${'b'.repeat(43)}`]) {
      const res = await invoke({ authorization: `Bearer ${token}` });
      expect(res.statusCode).toBe(403);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toEqual({
        error: '只读令牌不能访问该接口',
        error_code: 'TOKEN_NOT_ALLOWED'
      });
    }
    expect(db.queries).toHaveLength(0);
  });

  it('keeps 401 bodies unchanged for missing/invalid tokens and disabled/unknown users', async () => {
    const missing = await invoke({ authorization: null });
    expect(missing.statusCode).toBe(401);
    expect(missing.headers['cache-control']).toBe('no-store');
    expect(missing.body).toEqual({ error: '未提供认证令牌' });
    expect(Object.keys(missing.body)).toEqual(['error']);

    const invalid = await invoke({ authorization: 'Bearer bad-token' });
    expect(invalid.statusCode).toBe(401);
    expect(invalid.body).toEqual({ error: '无效的认证令牌' });

    const wrongUser = await invoke({
      authorization: `Bearer ${signJwt({ id: USER.id, username: 'nobody' })}`
    });
    expect(wrongUser.statusCode).toBe(401);
    expect(wrongUser.body).toEqual({ error: '用户不存在或已禁用' });

    db.users[0].is_active = false;
    const disabled = await invoke();
    expect(disabled.statusCode).toBe(401);
    expect(disabled.body).toEqual({ error: '用户不存在或已禁用' });
    expect(Object.keys(disabled.body)).toEqual(['error']);
  });

  it('returns 405 for non-POST methods with Cache-Control: no-store', async () => {
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const res = await invoke({ method, authorization: null });
      expect(res.statusCode).toBe(405);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toEqual({ error: 'Method not allowed' });
    }
    expect(db.queries).toHaveLength(0);
  });
});
