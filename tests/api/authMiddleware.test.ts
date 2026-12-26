jest.mock('../../api/db', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../api/db/init', () => ({
  ensureAuthSchemaReady: jest.fn().mockResolvedValue(undefined),
  ensureBusinessSchemaReady: jest.fn().mockResolvedValue(undefined),
  ensureApplicationSchemaReady: jest.fn().mockResolvedValue(undefined)
}));

import jwt from 'jsonwebtoken';
import sql from '../../api/db';
import { authenticate } from '../../api/auth/middleware';
import { createFakeDb, FakeDb, FakeToken } from '../helpers/fakeDb';
import { createRequest, createResponse, signJwt } from '../helpers/http';

const sqlMock = sql as unknown as jest.Mock;

const USER = { id: 'user-1', username: 'alice', display_name: 'Alice', is_active: true };
const RAW_TOKEN = `cb_ro_${'a'.repeat(43)}`;
const RAW_TOKEN_2 = `cb_ro_${'b'.repeat(43)}`;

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

function seedToken(overrides: Partial<FakeToken> = {}): FakeToken {
  return db.addToken({
    user_id: USER.id,
    name: 'Vers',
    token: RAW_TOKEN,
    ...overrides
  });
}

async function callAuth(
  options: {
    method?: string;
    authorization?: string | null;
  },
  authOptions?: { allowReadOnlyToken?: boolean }
) {
  const req = createRequest(options);
  const res = createResponse();
  const result =
    authOptions === undefined
      ? await authenticate(req, res)
      : await authenticate(req, res, authOptions);
  return { result, res };
}

describe('authenticate default deny', () => {
  it('rejects cb_ro_ tokens by default with 403 TOKEN_NOT_ALLOWED before any DB lookup', async () => {
    seedToken();

    for (const token of [RAW_TOKEN, `cb_ro_${'z'.repeat(43)}`]) {
      const { result, res } = await callAuth({ method: 'GET', authorization: `Bearer ${token}` });
      expect(result).toBeNull();
      expect(res.statusCode).toBe(403);
      expect(res.body).toEqual({
        error: '只读令牌不能访问该接口',
        error_code: 'TOKEN_NOT_ALLOWED'
      });
    }
    expect(db.queries).toHaveLength(0);
  });
});

describe('authenticate with allowReadOnlyToken: true', () => {
  const allow = { allowReadOnlyToken: true };

  it('accepts never-expiring token (expires_at NULL) even when created long ago and updates last_used_at', async () => {
    const token = seedToken({
      created_at: new Date('2020-01-01T00:00:00.000Z'),
      expires_at: null
    });

    const { result, res } = await callAuth(
      { method: 'GET', authorization: `Bearer ${RAW_TOKEN}` },
      allow
    );

    expect(result).toBe(USER.id);
    expect(res.body).toBeUndefined();
    expect(res.statusCode).toBe(200);
    expect(token.last_used_at?.toISOString()).toBe(db.now.toISOString());

    expect(db.queries).toHaveLength(2);
    const lookup = db.queries[0];
    const update = db.queries[1];
    expect(lookup.text).toContain('t.revoked_at is null');
    expect(lookup.text).toContain('(t.expires_at is null or t.expires_at > now())');
    expect(lookup.values[0]).toMatch(/^[a-f0-9]{64}$/);
    expect(update.text).toContain('set last_used_at = now()');
    expect(update.text).toContain(
      "(last_used_at is null or last_used_at < now() - interval '1 hour')"
    );
    expect(update.values).toEqual([token.id]);
    expect(JSON.stringify(lookup.values)).not.toContain(RAW_TOKEN);
  });

  it('accepts token with future expires_at', async () => {
    seedToken({ expires_at: new Date(db.now.getTime() + 60 * 1000) });

    const { result, res } = await callAuth(
      { method: 'GET', authorization: `Bearer ${RAW_TOKEN}` },
      allow
    );
    expect(result).toBe(USER.id);
    expect(res.statusCode).toBe(200);
  });

  it('rejects expired, boundary-expired, revoked, disabled-user, missing-user and forged tokens with 401 only { error }', async () => {
    const scenarios: Array<{ label: string; setup: () => string }> = [
      {
        label: 'expired past',
        setup: () => {
          seedToken({ token: RAW_TOKEN_2, expires_at: new Date(db.now.getTime() - 1) });
          return RAW_TOKEN_2;
        }
      },
      {
        label: 'expired equal now',
        setup: () => {
          seedToken({ token: RAW_TOKEN_2, expires_at: new Date(db.now.getTime()) });
          return RAW_TOKEN_2;
        }
      },
      {
        label: 'revoked',
        setup: () => {
          seedToken({ token: RAW_TOKEN_2, revoked_at: new Date(db.now.getTime() - 1000) });
          return RAW_TOKEN_2;
        }
      },
      {
        label: 'disabled user',
        setup: () => {
          db.users[0].is_active = false;
          seedToken({ token: RAW_TOKEN_2 });
          return RAW_TOKEN_2;
        }
      },
      {
        label: 'missing user',
        setup: () => {
          db.addToken({
            user_id: 'ghost-user',
            name: 'Ghost',
            token: RAW_TOKEN_2
          });
          return RAW_TOKEN_2;
        }
      },
      {
        label: 'forged unknown cb_ro_',
        setup: () => `cb_ro_${'x'.repeat(43)}`
      }
    ];

    for (const scenario of scenarios) {
      db = createFakeDb();
      db.addUser({ ...USER });
      sqlMock.mockReset();
      sqlMock.mockImplementation(db.sql);
      const token = scenario.setup();
      const verifySpy = jest.spyOn(jwt, 'verify');
      const { result, res } = await callAuth(
        { method: 'GET', authorization: `Bearer ${token}` },
        allow
      );

      expect(result).toBeNull();
      expect(res.statusCode).toBe(401);
      expect(res.body).toEqual({ error: '无效的认证令牌' });
      expect(Object.keys(res.body)).toEqual(['error']);
      expect(verifySpy).not.toHaveBeenCalled();
      verifySpy.mockRestore();
      const updates = db.queries.filter(query =>
        query.text.startsWith('update api_tokens')
      );
      expect(updates).toHaveLength(0);
    }
  });

  it('rejects all non-GET methods for a valid token with 403 READ_ONLY_TOKEN and does not update last_used_at', async () => {
    const token = seedToken();
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) {
      const { result, res } = await callAuth(
        { method, authorization: `Bearer ${RAW_TOKEN}` },
        allow
      );
      expect(result).toBeNull();
      expect(res.statusCode).toBe(403);
      expect(res.body).toEqual({
        error: '只读令牌仅允许 GET 请求',
        error_code: 'READ_ONLY_TOKEN'
      });
    }
    expect(token.last_used_at).toBeNull();
    expect(db.queries.every(query => query.text.includes('from api_tokens t'))).toBe(true);
  });

  it('returns 401 (not 403) for non-GET requests with invalid/revoked/expired cb_ro_ tokens', async () => {
    db.addToken({
      user_id: USER.id,
      name: 'revoked',
      token: RAW_TOKEN_2,
      revoked_at: new Date(db.now.getTime() - 1000)
    });
    const forged = `cb_ro_${'y'.repeat(43)}`;
    const expired = `cb_ro_${'c'.repeat(43)}`;
    seedToken({
      token: expired,
      expires_at: new Date(db.now.getTime() - 1000)
    });

    for (const token of [forged, RAW_TOKEN_2, expired]) {
      for (const method of ['POST', 'DELETE']) {
        const { result, res } = await callAuth(
          { method, authorization: `Bearer ${token}` },
          allow
        );
        expect(result).toBeNull();
        expect(res.statusCode).toBe(401);
        expect(res.body).toEqual({ error: '无效的认证令牌' });
      }
    }
  });

  it('catches last_used_at update failure without failing authentication or logging plaintext', async () => {
    seedToken();
    db.failNextTokenUpdate = true;
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const { result, res } = await callAuth(
      { method: 'GET', authorization: `Bearer ${RAW_TOKEN}` },
      allow
    );

    expect(result).toBe(USER.id);
    expect(res.body).toBeUndefined();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(RAW_TOKEN);
    expect(db.tokens[0].last_used_at).toBeNull();
  });

  it('awaits last_used_at update before resolving', async () => {
    const token = seedToken();
    let releaseGate!: () => void;
    db.tokenUpdateGate = new Promise<void>(resolve => {
      releaseGate = resolve;
    });

    let settled = false;
    const pending = callAuth(
      { method: 'GET', authorization: `Bearer ${RAW_TOKEN}` },
      allow
    ).then(outcome => {
      settled = true;
      return outcome;
    });

    await new Promise<void>(resolve => setImmediate(resolve));
    expect(settled).toBe(false);
    releaseGate();
    const { result } = await pending;
    expect(settled).toBe(true);
    expect(result).toBe(USER.id);
    expect(token.last_used_at?.toISOString()).toBe(db.now.toISOString());
  });

  it('throttles last_used_at updates to once per hour using the database clock', async () => {
    const token = seedToken({ last_used_at: null });
    const firstNow = new Date(db.now);

    await callAuth({ method: 'GET', authorization: `Bearer ${RAW_TOKEN}` }, allow);
    expect(token.last_used_at?.toISOString()).toBe(firstNow.toISOString());

    db.now = new Date(firstNow.getTime() + 30 * 60 * 1000);
    await callAuth({ method: 'GET', authorization: `Bearer ${RAW_TOKEN}` }, allow);
    expect(token.last_used_at?.toISOString()).toBe(firstNow.toISOString());

    db.now = new Date(firstNow.getTime() + 59 * 60 * 1000);
    await callAuth({ method: 'GET', authorization: `Bearer ${RAW_TOKEN}` }, allow);
    expect(token.last_used_at?.toISOString()).toBe(firstNow.toISOString());

    db.now = new Date(firstNow.getTime() + 61 * 60 * 1000);
    await callAuth({ method: 'GET', authorization: `Bearer ${RAW_TOKEN}` }, allow);
    expect(token.last_used_at?.toISOString()).toBe(db.now.toISOString());

    const updateCalls = db.queries.filter(query =>
      query.text.startsWith('update api_tokens set last_used_at')
    );
    expect(updateCalls).toHaveLength(4);
    expect(db.queries.filter(query => query.text.includes('api_tokens t'))).toHaveLength(4);
  });
});

describe('authenticate JWT behavior', () => {
  it('allows valid JWT for GET and non-GET and returns user id', async () => {
    const auth = `Bearer ${signJwt({ id: USER.id, username: USER.username })}`;
    for (const method of ['GET', 'POST']) {
      const { result, res } = await callAuth({ method, authorization: auth });
      expect(result).toBe(USER.id);
      expect(res.body).toBeUndefined();
    }
  });

  it('rejects missing/invalid JWT, mismatched username and disabled users with existing 401 bodies', async () => {
    const missing = await callAuth({ method: 'GET' });
    expect(missing.res.statusCode).toBe(401);
    expect(missing.res.body).toEqual({ error: '未提供认证令牌' });
    expect(Object.keys(missing.res.body)).toEqual(['error']);

    const basic = await callAuth({ method: 'GET', authorization: 'Basic abc' });
    expect(basic.res.statusCode).toBe(401);
    expect(basic.res.body).toEqual({ error: '未提供认证令牌' });

    const invalid = await callAuth({ method: 'GET', authorization: 'Bearer bad-token' });
    expect(invalid.res.statusCode).toBe(401);
    expect(invalid.res.body).toEqual({ error: '无效的认证令牌' });
    expect(Object.keys(invalid.res.body)).toEqual(['error']);

    const wrongUser = await callAuth({
      method: 'GET',
      authorization: `Bearer ${signJwt({ id: USER.id, username: 'wrong-name' })}`
    });
    expect(wrongUser.res.statusCode).toBe(401);
    expect(wrongUser.res.body).toEqual({ error: '用户不存在或已禁用' });

    db.users[0].is_active = false;
    const disabled = await callAuth({
      method: 'GET',
      authorization: `Bearer ${signJwt({ id: USER.id, username: USER.username })}`
    });
    expect(disabled.res.statusCode).toBe(401);
    expect(disabled.res.body).toEqual({ error: '用户不存在或已禁用' });
    expect(Object.keys(disabled.res.body)).toEqual(['error']);
  });
});
