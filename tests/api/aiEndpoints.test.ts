jest.mock('../../api/db', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../api/db/init', () => ({
  ensureAuthSchemaReady: jest.fn().mockResolvedValue(undefined),
  ensureBusinessSchemaReady: jest.fn().mockResolvedValue(undefined),
  ensureApplicationSchemaReady: jest.fn().mockResolvedValue(undefined),
  ensureAiSchemaReady: jest.fn().mockResolvedValue(undefined)
}));
jest.mock('@vercel/blob', () => ({ put: jest.fn() }));

import { put } from '@vercel/blob';
import sql from '../../api/db';
import recognizeHandler from '../../api/beans/recognize';
import imageHandler from '../../api/beans/image';
import beansHandler from '../../api/beans';
import { createFakeDb, FakeDb } from '../helpers/fakeDb';
import { createRequest, createResponse, signJwt } from '../helpers/http';

const sqlMock = sql as unknown as jest.Mock;
const putMock = put as unknown as jest.Mock;

const USER = { id: 'user-1', username: 'alice', display_name: 'Alice', is_active: true };
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const JPEG_BASE64 = JPEG.toString('base64');
const VALID_IMAGE_URL =
  'https://store123.public.blob.vercel-storage.com/beans/2027-01-01/123e4567-e89b-12d3-a456-426614174000.jpg';

const MODEL_DATA = {
  name: '26产季 埃塞 Hurre',
  brandRoaster: 'NAIZUI',
  originCountry: '埃塞俄比亚',
  originRegion: 'Hurre',
  producer: null,
  altitude: null,
  variety: '74158',
  process: '其他',
  processCustom: '双重发酵水洗',
  roastLevel: '浅度烘焙',
  agtron: '#95 Light',
  roastDate: '2026-12-29',
  flavorNotes: ['茉莉'],
  bagWeightGrams: 100,
  notes: null,
  confidence: { name: 0.9 },
  rawText: 'NAIZUI',
  warnings: []
};

let db: FakeDb;
let originalFetch: typeof fetch;
const savedEnv: Record<string, string | undefined> = {};
const ENV_KEYS = [
  'GEMINI_API_KEY',
  'OPENROUTER_API_KEY',
  'BLOB_STORE_ID',
  'BLOB_STORE_HOST',
  'BLOB_READ_WRITE_TOKEN',
  'VERCEL_OIDC_TOKEN'
];

beforeAll(() => {
  originalFetch = global.fetch;
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
});

afterAll(() => {
  global.fetch = originalFetch;
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

beforeEach(() => {
  db = createFakeDb();
  db.addUser(USER);
  sqlMock.mockReset();
  sqlMock.mockImplementation(db.sql);
  putMock.mockReset();
  global.fetch = jest.fn() as any;
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  process.env.GEMINI_API_KEY = 'gemini-test-key';
  process.env.BLOB_STORE_ID = 'store123';
  process.env.BLOB_STORE_HOST = 'store123.public.blob.vercel-storage.com';
  process.env.VERCEL_OIDC_TOKEN = 'oidc';
});

function jwtAuth() {
  return `Bearer ${signJwt({ id: USER.id, username: USER.username })}`;
}

async function invoke(handler: any, options: {
  method?: string;
  authorization?: string | null;
  body?: any;
  query?: any;
} = {}) {
  const req = createRequest({
    method: options.method ?? 'POST',
    authorization: options.authorization === undefined ? jwtAuth() : options.authorization,
    body: options.body,
    query: options.query
  });
  const res = createResponse();
  await handler(req, res);
  return res;
}

function mockHeaders(values: Record<string, string> = {}) {
  const lower = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key.toLowerCase(), value])
  );
  return { get: (name: string) => lower[String(name).toLowerCase()] ?? null };
}

function mockGeminiOk() {
  (global.fetch as jest.Mock).mockResolvedValue({
    ok: true,
    status: 200,
    headers: mockHeaders(),
    json: async () => ({
      candidates: [{ content: { parts: [{ text: JSON.stringify(MODEL_DATA) }] } }]
    })
  });
}

describe('GET /api/beans/recognize quota', () => {
  it('requires JWT and returns today quota without consuming it', async () => {
    const noAuth = await invoke(recognizeHandler, { method: 'GET', authorization: null });
    expect(noAuth.statusCode).toBe(401);

    db.aiUsage.push(
      { user_id: USER.id, usage_date: '2026-12-26', count: 3, updated_at: new Date(db.now) },
      { user_id: 'other-user', usage_date: '2026-12-26', count: 4, updated_at: new Date(db.now) },
      { user_id: USER.id, usage_date: '2026-12-25', count: 99, updated_at: new Date(db.now) }
    );
    const res = await invoke(recognizeHandler, { method: 'GET' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      success: true,
      quota: {
        dailyLimit: 20,
        globalLimit: 100,
        userUsed: 3,
        globalUsed: 7,
        userRemaining: 17,
        globalRemaining: 93,
        remaining: 17
      }
    });
    expect(db.aiUsage[0].count).toBe(3);
    expect((global.fetch as jest.Mock)).not.toHaveBeenCalled();
    expect(db.aiLogs).toHaveLength(0);
  });

  it('reports global remaining when it is lower than user remaining', async () => {
    db.aiUsage.push(
      { user_id: USER.id, usage_date: '2026-12-26', count: 2, updated_at: new Date(db.now) },
      { user_id: 'other-user', usage_date: '2026-12-26', count: 98, updated_at: new Date(db.now) }
    );
    const res = await invoke(recognizeHandler, { method: 'GET' });
    expect(res.statusCode).toBe(200);
    expect(res.body.quota).toMatchObject({
      userUsed: 2,
      globalUsed: 100,
      userRemaining: 18,
      globalRemaining: 0,
      remaining: 0
    });
    expect(db.aiLogs).toHaveLength(0);
  });
});

describe('POST /api/beans/recognize', () => {
  it('requires JWT and rejects unsupported methods', async () => {
    const noAuth = await invoke(recognizeHandler, {
      authorization: null,
      body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/jpeg' }
    });
    expect(noAuth.statusCode).toBe(401);

    const readOnly = await invoke(recognizeHandler, {
      authorization: `Bearer cb_ro_${'a'.repeat(43)}`,
      body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/jpeg' }
    });
    // 识图接口固定 JWT-only：只读令牌（即使有效）直接 403 TOKEN_NOT_ALLOWED
    expect(readOnly.statusCode).toBe(403);
    expect(readOnly.body.error_code).toBe('TOKEN_NOT_ALLOWED');
    db.addToken({ user_id: USER.id, name: 'Agent', token: `cb_ro_${'a'.repeat(43)}` });
    const readOnlyValid = await invoke(recognizeHandler, {
      authorization: `Bearer cb_ro_${'a'.repeat(43)}`,
      body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/jpeg' }
    });
    expect(readOnlyValid.statusCode).toBe(403);
    expect(readOnlyValid.body.error_code).toBe('TOKEN_NOT_ALLOWED');

    const putReq = await invoke(recognizeHandler, { method: 'PUT' });
    expect(putReq.statusCode).toBe(405);
    expect(putReq.body.error_code).toBe('METHOD_NOT_ALLOWED');
    expect(db.aiLogs).toHaveLength(0);
  });

  it('rejects invalid payload before consuming quota', async () => {
    const res = await invoke(recognizeHandler, {
      body: { imageBase64: 'bad***', imageMimeType: 'image/jpeg' }
    });
    expect(res.statusCode).toBe(400);
    expect(res.body.error_code).toBe('INVALID_IMAGE_PAYLOAD');
    expect(db.aiUsage).toHaveLength(0);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(db.aiLogs).toHaveLength(0);
  });

  it('returns AI_NOT_CONFIGURED before quota when no model key is set', async () => {
    delete process.env.GEMINI_API_KEY;
    const res = await invoke(recognizeHandler, {
      body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/jpeg' }
    });
    expect(res.statusCode).toBe(500);
    expect(res.body.error_code).toBe('AI_NOT_CONFIGURED');
    expect(db.aiUsage).toHaveLength(0);
    expect(db.aiLogs).toHaveLength(1);
    expect(db.aiLogs[0]).toMatchObject({
      user_id: USER.id,
      kind: 'recognize',
      model: null,
      fallback_used: false,
      success: false,
      error_code: 'AI_NOT_CONFIGURED',
      image_size_bytes: JPEG.length,
      image_url: null,
      result_json: null
    });
    expect(db.aiLogs[0].latency_ms).toBeGreaterThanOrEqual(0);
  });

  it('recognizes successfully, consumes one quota and returns contract fields', async () => {
    mockGeminiOk();
    const res = await invoke(recognizeHandler, {
      body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/jpeg' }
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.model).toBe('gemini-3.5-flash-lite');
    expect(res.body.fallbackUsed).toBe(false);
    expect(typeof res.body.latencyMs).toBe('number');
    expect(res.body.data.name).toBe(MODEL_DATA.name);
    expect(res.body.data.process).toBe('其他');
    expect(res.body.data.processCustom).toBe('双重发酵水洗');
    expect(res.body.data.agtron).toBe(95);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(db.aiUsage).toHaveLength(1);
    expect(db.aiUsage[0].count).toBe(1);
    expect(db.aiLogs).toHaveLength(1);
    expect(db.aiLogs[0]).toMatchObject({
      user_id: USER.id,
      kind: 'recognize',
      model: 'gemini-3.5-flash-lite',
      fallback_used: false,
      success: true,
      error_code: null,
      image_size_bytes: JPEG.length,
      image_url: null,
      result_json: res.body.data
    });
    expect(db.aiLogs[0].latency_ms).toBeGreaterThanOrEqual(0);
    expect(db.aiLogs[0].result_json.process).toBe('其他');
    expect(db.aiLogs[0].result_json.processCustom).toBe('双重发酵水洗');
    expect(JSON.stringify(db.aiLogs[0])).not.toContain(JPEG_BASE64);
    expect(JSON.stringify(db.aiLogs[0])).not.toContain('gemini-test-key');
  });

  it('returns 429 DAILY_LIMIT_EXCEEDED without calling model when quota exhausted', async () => {
    db.aiUsage.push({
      user_id: USER.id,
      usage_date: '2026-12-26',
      count: 20,
      updated_at: new Date(db.now)
    });
    const res = await invoke(recognizeHandler, {
      body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/jpeg' }
    });
    expect(res.statusCode).toBe(429);
    expect(res.body.error_code).toBe('DAILY_LIMIT_EXCEEDED');
    expect(global.fetch).not.toHaveBeenCalled();
    expect(db.aiLogs).toHaveLength(1);
    expect(db.aiLogs[0]).toMatchObject({
      user_id: USER.id,
      kind: 'recognize',
      model: null,
      fallback_used: false,
      success: false,
      error_code: 'DAILY_LIMIT_EXCEEDED',
      image_size_bytes: JPEG.length,
      image_url: null,
      result_json: null
    });
  });

  it('returns 429 MODEL_RATE_LIMITED with Retry-After when providers rate limit', async () => {
    process.env.OPENROUTER_API_KEY = 'or-key';
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 429,
      headers: mockHeaders({ 'retry-after': '17' }),
      json: async () => ({})
    });
    const res = await invoke(recognizeHandler, {
      body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/jpeg' }
    });
    expect(res.statusCode).toBe(429);
    expect(res.body.error_code).toBe('MODEL_RATE_LIMITED');
    expect(res.headers['retry-after']).toBe('17');
    expect((global.fetch as jest.Mock).mock.calls).toHaveLength(2);
    expect(db.aiLogs).toHaveLength(1);
    expect(db.aiLogs[0]).toMatchObject({
      kind: 'recognize',
      model: 'google/gemma-4-31b-it:free',
      fallback_used: true,
      success: false,
      error_code: 'MODEL_RATE_LIMITED',
      image_size_bytes: JPEG.length,
      image_url: null,
      result_json: null
    });
  });

  it('logs successful fallback with OpenRouter model and fallback_used true', async () => {
    process.env.OPENROUTER_API_KEY = 'or-key';
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        headers: mockHeaders(),
        json: async () => ({})
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: mockHeaders(),
        json: async () => ({
          choices: [{ message: { content: JSON.stringify(MODEL_DATA) } }]
        })
      });
    const res = await invoke(recognizeHandler, {
      body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/jpeg' }
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.model).toBe('google/gemma-4-31b-it:free');
    expect(res.body.fallbackUsed).toBe(true);
    expect(db.aiLogs).toHaveLength(1);
    expect(db.aiLogs[0]).toMatchObject({
      kind: 'recognize',
      model: 'google/gemma-4-31b-it:free',
      fallback_used: true,
      success: true,
      error_code: null,
      image_url: null
    });
  });

  it('still returns success when the log insert throws and does not leak sensitive values', async () => {
    db.failNextAiLogInsert = true;
    mockGeminiOk();
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await invoke(recognizeHandler, {
        body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/jpeg' }
      });
      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(db.aiLogs).toHaveLength(0);
      const logged = errorSpy.mock.calls.flat().map(String).join(' ');
      expect(logged).not.toContain(JPEG_BASE64);
      expect(logged).not.toContain('gemini-test-key');
      expect(logged).not.toContain(MODEL_DATA.name);
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe('POST /api/beans/image', () => {
  it('uploads to Blob and shares the same daily quota counter', async () => {
    putMock.mockResolvedValue({ url: VALID_IMAGE_URL });
    const res = await invoke(imageHandler, {
      body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/jpeg' }
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      success: true,
      imageUrl: VALID_IMAGE_URL,
      mimeType: 'image/jpeg',
      sizeBytes: JPEG.length
    });
    expect(putMock).toHaveBeenCalledTimes(1);
    expect(db.aiUsage).toHaveLength(1);
    expect(db.aiUsage[0].count).toBe(1);
    expect(db.aiLogs).toHaveLength(1);
    expect(db.aiLogs[0]).toMatchObject({
      user_id: USER.id,
      kind: 'image',
      model: null,
      fallback_used: false,
      success: true,
      error_code: null,
      image_size_bytes: JPEG.length,
      image_url: VALID_IMAGE_URL,
      result_json: null
    });
    expect(db.aiLogs[0].latency_ms).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(db.aiLogs[0])).not.toContain(JPEG_BASE64);

    // 同一用户同一天再次上传，计数累加到 2
    putMock.mockResolvedValue({ url: VALID_IMAGE_URL });
    const second = await invoke(imageHandler, {
      body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/jpeg' }
    });
    expect(second.statusCode).toBe(200);
    expect(db.aiUsage[0].count).toBe(2);
    expect(db.aiLogs).toHaveLength(2);
  });

  it('returns 429 when shared quota exhausted', async () => {
    db.aiUsage.push({
      user_id: USER.id,
      usage_date: '2026-12-26',
      count: 20,
      updated_at: new Date(db.now)
    });
    const res = await invoke(imageHandler, {
      body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/jpeg' }
    });
    expect(res.statusCode).toBe(429);
    expect(res.body.error_code).toBe('DAILY_LIMIT_EXCEEDED');
    expect(putMock).not.toHaveBeenCalled();
    expect(db.aiLogs).toHaveLength(1);
    expect(db.aiLogs[0]).toMatchObject({
      kind: 'image',
      model: null,
      fallback_used: false,
      success: false,
      error_code: 'DAILY_LIMIT_EXCEEDED',
      image_size_bytes: JPEG.length,
      image_url: null,
      result_json: null
    });
  });

  it('returns BLOB_NOT_CONFIGURED without consuming quota', async () => {
    delete process.env.BLOB_STORE_ID;
    delete process.env.BLOB_STORE_HOST;
    delete process.env.VERCEL_OIDC_TOKEN;
    const res = await invoke(imageHandler, {
      body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/jpeg' }
    });
    expect(res.statusCode).toBe(500);
    expect(res.body.error_code).toBe('BLOB_NOT_CONFIGURED');
    expect(db.aiUsage).toHaveLength(0);
    expect(putMock).not.toHaveBeenCalled();
    expect(db.aiLogs).toHaveLength(1);
    expect(db.aiLogs[0]).toMatchObject({
      kind: 'image',
      success: false,
      error_code: 'BLOB_NOT_CONFIGURED',
      image_url: null,
      result_json: null
    });
  });

  it('logs INTERNAL_ERROR when Blob upload fails and still returns 500', async () => {
    putMock.mockRejectedValue(new Error('blob upload failed'));
    const res = await invoke(imageHandler, {
      body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/jpeg' }
    });
    expect(res.statusCode).toBe(500);
    expect(res.body.error_code).toBe('INTERNAL_ERROR');
    expect(db.aiLogs).toHaveLength(1);
    expect(db.aiLogs[0]).toMatchObject({
      kind: 'image',
      success: false,
      error_code: 'INTERNAL_ERROR',
      image_size_bytes: JPEG.length,
      image_url: null,
      result_json: null
    });
  });

  it('still returns success when image log insert throws', async () => {
    db.failNextAiLogInsert = true;
    putMock.mockResolvedValue({ url: VALID_IMAGE_URL });
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await invoke(imageHandler, {
        body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/jpeg' }
      });
      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(db.aiLogs).toHaveLength(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('requires JWT and rejects unsupported mime', async () => {
    const noAuth = await invoke(imageHandler, {
      authorization: null,
      body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/jpeg' }
    });
    expect(noAuth.statusCode).toBe(401);

    const badMime = await invoke(imageHandler, {
      body: { imageBase64: JPEG_BASE64, imageMimeType: 'image/webp' }
    });
    expect(badMime.statusCode).toBe(400);
    expect(badMime.body.error_code).toBe('UNSUPPORTED_IMAGE_TYPE');
    expect(db.aiLogs).toHaveLength(0);
  });
});

describe('/api/beans imageUrl read/write contract', () => {
  it('creates beans with valid imageUrl for both stock=0 and stock>0 branches', async () => {
    const zero = await invoke(beansHandler, {
      method: 'POST',
      body: { name: '零库存豆', stock: 0, imageUrl: VALID_IMAGE_URL }
    });
    expect(zero.statusCode).toBe(201);
    expect(zero.body.image_url).toBe(VALID_IMAGE_URL);

    const positive = await invoke(beansHandler, {
      method: 'POST',
      body: { name: '有库存豆', stock: 100, imageUrl: VALID_IMAGE_URL }
    });
    expect(positive.statusCode).toBe(201);
    expect(positive.body.image_url).toBe(VALID_IMAGE_URL);
    expect(db.beans).toHaveLength(2);
    expect(db.beans[1].image_url).toBe(VALID_IMAGE_URL);
  });

  it('rejects invalid imageUrl on create and update with 400 INVALID_IMAGE_URL', async () => {
    const badCreate = await invoke(beansHandler, {
      method: 'POST',
      body: { name: '坏图豆', stock: 0, imageUrl: 'https://evil.example.com/beans/2027-01-01/123e4567-e89b-12d3-a456-426614174000.jpg' }
    });
    expect(badCreate.statusCode).toBe(400);
    expect(badCreate.body.error_code).toBe('INVALID_IMAGE_URL');
    expect(db.beans).toHaveLength(0);

    db.beans.push({
      id: 'bean-1',
      user_id: USER.id,
      name: '旧名',
      stock: 0,
      image_url: VALID_IMAGE_URL,
      deleted_at: null,
      created_at: new Date(db.now)
    });
    const badUpdate = await invoke(beansHandler, {
      method: 'PUT',
      query: { id: 'bean-1' },
      body: { name: '新名', imageUrl: 'http://store123.public.blob.vercel-storage.com/beans/2027-01-01/123e4567-e89b-12d3-a456-426614174000.jpg' }
    });
    expect(badUpdate.statusCode).toBe(400);
    expect(badUpdate.body.error_code).toBe('INVALID_IMAGE_URL');
    expect(db.beans[0].image_url).toBe(VALID_IMAGE_URL);
  });

  it('PUT keeps existing image when imageUrl absent, updates when provided and clears on null', async () => {
    db.beans.push({
      id: 'bean-1',
      user_id: USER.id,
      name: '旧名',
      stock: 0,
      image_url: VALID_IMAGE_URL,
      deleted_at: null,
      created_at: new Date(db.now)
    });

    const absent = await invoke(beansHandler, {
      method: 'PUT',
      query: { id: 'bean-1' },
      body: { name: '只改名字' }
    });
    expect(absent.statusCode).toBe(200);
    expect(absent.body.image_url).toBe(VALID_IMAGE_URL);

    const updatedUrl =
      'https://store123.public.blob.vercel-storage.com/beans/2027-01-02/123e4567-e89b-12d3-a456-426614174001.jpg';
    const changed = await invoke(beansHandler, {
      method: 'PUT',
      query: { id: 'bean-1' },
      body: { name: '换图', imageUrl: updatedUrl }
    });
    expect(changed.statusCode).toBe(200);
    expect(changed.body.image_url).toBe(updatedUrl);

    const cleared = await invoke(beansHandler, {
      method: 'PUT',
      query: { id: 'bean-1' },
      body: { name: '清空图', imageUrl: null }
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.body.image_url).toBeNull();

    const got = await invoke(beansHandler, {
      method: 'GET',
      query: { id: 'bean-1' }
    });
    expect(got.statusCode).toBe(200);
    expect(got.body).toHaveProperty('image_url');
  });
});
