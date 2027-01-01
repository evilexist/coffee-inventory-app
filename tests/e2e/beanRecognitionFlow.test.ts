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
import { api } from '../../src/utils/api';
import { storage } from '../../src/utils/storage';
import { normalizeCoffeeBean } from '../../src/utils/storage';
import { addBeanReducer, createInitialAddBeanState, type AddBeanState } from '../../src/utils/addBeanMachine';
import type { BeanFormValues } from '../../src/utils/recognitionForm';
import type { CoffeeBean, PreparedBeanImage } from '../../src/types';

const sqlMock = sql as unknown as jest.Mock;
const putMock = put as unknown as jest.Mock;

const USER = { id: 'user-e2e', username: 'alice', display_name: 'Alice', is_active: true };
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const JPEG_BASE64 = JPEG.toString('base64');
const PREPARED: PreparedBeanImage = {
  base64: JPEG_BASE64,
  mimeType: 'image/jpeg',
  sizeBytes: JPEG.length,
  width: 1600,
  height: 1200,
  previewUrl: `data:image/jpeg;base64,${JPEG_BASE64}`
};

const MODEL_DATA = {
  name: '26产季 埃塞 Hurre 74158',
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
  flavorNotes: ['茉莉', '柑橘'],
  bagWeightGrams: 100,
  notes: '生豆商：裂豆师',
  confidence: {
    name: 0.95,
    brandRoaster: 0.95,
    originCountry: 0.95,
    originRegion: 0.95,
    producer: 0.1,
    altitude: 0.1,
    variety: 0.95,
    process: 0.95,
    processCustom: 0.95,
    roastLevel: 0.95,
    agtron: 0.95,
    roastDate: 0.95,
    flavorNotes: 0.9,
    bagWeightGrams: 0.95,
    notes: 0.9
  },
  rawText: 'NAIZUI 74158 100g 2026-12-29',
  warnings: []
};

let db: FakeDb;
let jwt: string;
let geminiOk = true;
let originalFetch: typeof fetch;
const storageMap = new Map<string, any>();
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
  const originalUni = (global as any).uni;
  if (originalUni === undefined) delete (global as any).uni;
  else (global as any).uni = originalUni;
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

beforeEach(() => {
  db = createFakeDb();
  db.addUser(USER);
  jwt = signJwt({ id: USER.id, username: USER.username });
  sqlMock.mockReset();
  sqlMock.mockImplementation(db.sql);
  putMock.mockReset();
  putMock.mockImplementation(async (pathname: string) => ({
    url: `https://store123.public.blob.vercel-storage.com/${pathname}`
  }));
  geminiOk = true;
  storageMap.clear();
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  process.env.GEMINI_API_KEY = 'gemini-e2e-key';
  process.env.BLOB_STORE_ID = 'store123';
  process.env.BLOB_STORE_HOST = 'store123.public.blob.vercel-storage.com';
  process.env.VERCEL_OIDC_TOKEN = 'oidc-e2e';

  (global as any).uni = {
    getStorageSync: jest.fn((key: string) => {
      if (key === 'auth_token') return jwt;
      return storageMap.get(key);
    }),
    setStorageSync: jest.fn((key: string, value: any) => {
      storageMap.set(key, value);
    }),
    removeStorageSync: jest.fn((key: string) => {
      storageMap.delete(key);
    }),
    reLaunch: jest.fn(),
    showToast: jest.fn()
  };

  global.fetch = jest.fn(async (input: any, init: any = {}) => {
    const url = String(input);
    if (url.startsWith('/api/')) {
      return handleLocalApi(url, init);
    }
    if (url.includes('generativelanguage.googleapis.com')) {
      expect(init.headers['x-goog-api-key']).toBe('gemini-e2e-key');
      expect(url).not.toContain('key=');
      if (!geminiOk) {
        return mockWebResponse(500, {});
      }
      return mockWebResponse(200, {
        candidates: [{ content: { parts: [{ text: JSON.stringify(MODEL_DATA) }] } }]
      });
    }
    throw new Error(`Unexpected fetch url in e2e test: ${url}`);
  }) as any;
});

function mockWebResponse(status: number, body: any) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'retry-after' ? null : 'application/json'
    },
    json: async () => body
  };
}

async function handleLocalApi(url: string, init: any) {
  const [path, queryString = ''] = url.split('?');
  const method = String(init.method || 'GET').toUpperCase();
  const headers = init.headers || {};
  const authorization = headers.Authorization || headers.authorization;
  const query = Object.fromEntries(new URLSearchParams(queryString).entries());
  const body = init.body ? JSON.parse(String(init.body)) : undefined;

  let handler: any;
  if (path === '/api/beans/recognize') handler = recognizeHandler;
  else if (path === '/api/beans/image') handler = imageHandler;
  else if (path === '/api/beans') handler = beansHandler;
  else throw new Error(`Unhandled local api path: ${path}`);

  const req = createRequest({ method, authorization, body, query });
  const res = createResponse();
  await handler(req, res);
  return mockWebResponse(res.statusCode, res.body);
}

function buildBeanFromForm(form: BeanFormValues, id = 'e2e-bean-1'): CoffeeBean {
  const finalProcess =
    form.process === '其他' ? form.processCustom.trim() : form.process.trim();
  return {
    id,
    name: form.name.trim(),
    originCountry: form.originCountry.trim(),
    originRegion: form.originRegion.trim(),
    origin: [form.originCountry.trim(), form.originRegion.trim()].filter(Boolean).join('·'),
    brandRoaster: form.brandRoaster.trim(),
    producer: form.producer.trim(),
    altitude: form.altitude.trim(),
    variety: form.variety.trim(),
    flavorNotes: form.flavorNotes.trim(),
    roastLevel: form.roastLevel,
    agtron: form.agtron ? Number(form.agtron) : undefined,
    process: finalProcess,
    roastDate: form.roastDate.trim(),
    referencePrice: form.referencePrice ? Number(form.referencePrice) : undefined,
    stock: form.stock ? Math.round(Number(form.stock)) : 0,
    description: form.description.trim()
  };
}

describe('E2E journey: 拍豆袋 -> 识别填表 -> 上传 -> 创建 -> 列表读取', () => {
  it('runs recognition, fills form, uploads image, creates bean and returns normalized imageUrl', async () => {
    const quotaBefore = await api.getRecognitionQuota();
    expect(quotaBefore.quota).toMatchObject({ userUsed: 0, remaining: 20 });

    let state: AddBeanState = createInitialAddBeanState();
    state = addBeanReducer(state, { type: 'SELECT_IMAGE' });
    state = addBeanReducer(state, {
      type: 'IMAGE_READY',
      requestId: state.requestId,
      image: PREPARED
    });
    expect(state.status).toBe('recognizing');

    const recognition = await api.recognizeBean({
      imageBase64: PREPARED.base64,
      imageMimeType: PREPARED.mimeType
    });
    expect(recognition.model).toBe('gemini-3.5-flash-lite');
    expect(recognition.fallbackUsed).toBe(false);

    state = addBeanReducer(state, {
      type: 'RECOGNITION_SUCCESS',
      requestId: state.requestId,
      data: recognition.data
    });
    expect(state.status).toBe('recognized');
    expect(state.form.name).toBe('26产季 埃塞 Hurre 74158');
    expect(state.form.process).toBe('其他');
    expect(state.form.processCustom).toBe('双重发酵水洗');
    expect(state.form.agtron).toBe('95');
    expect(state.form.stock).toBe('100');
    expect(state.form.roastDate).toBe('2026-12-29');
    expect(state.pendingFields).toEqual([]);

    const quotaAfterRecognize = await api.getRecognitionQuota();
    expect(quotaAfterRecognize.quota).toMatchObject({ userUsed: 1, remaining: 19 });

    // 用户手动确认/修改字段
    state = addBeanReducer(state, {
      type: 'FIELD_CHANGE',
      field: 'flavorNotes',
      value: '茉莉、柑橘、白桃'
    });

    state = addBeanReducer(state, { type: 'SAVE_START' });
    expect(state.status).toBe('uploading');
    const upload = await api.uploadBeanImage({
      imageBase64: PREPARED.base64,
      imageMimeType: PREPARED.mimeType
    });
    expect(upload.imageUrl).toMatch(
      /^https:\/\/store123\.public\.blob\.vercel-storage\.com\/beans\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.jpg$/
    );
    state = addBeanReducer(state, { type: 'UPLOAD_SUCCESS', imageUrl: upload.imageUrl });
    expect(state.status).toBe('creating');
    expect(state.uploadedImageUrl).toBe(upload.imageUrl);

    const beanInput = buildBeanFromForm(state.form);
    const created = await api.createBean({ ...beanInput, imageUrl: upload.imageUrl });
    state = addBeanReducer(state, { type: 'CREATE_SUCCESS' });
    expect(state.status).toBe('saved');
    expect(created.image_url).toBe(upload.imageUrl);

    // 列表接口返回 image_url，前端 normalize 带回 imageUrl（图片只存不显）
    const fetched = await storage.getBeans(1, 20);
    expect(fetched.data).toHaveLength(1);
    expect(fetched.data[0].imageUrl).toBe(upload.imageUrl);
    expect(normalizeCoffeeBean(created).imageUrl).toBe(upload.imageUrl);

    // 共享限额：识别 + 上传各计 1 次，额度查询可见剩余 18 次
    expect(db.aiUsage).toHaveLength(1);
    expect(db.aiUsage[0].count).toBe(2);
    expect(putMock).toHaveBeenCalledTimes(1);
    const quotaAfterUpload = await api.getRecognitionQuota();
    expect(quotaAfterUpload.quota).toMatchObject({
      dailyLimit: 20,
      globalLimit: 100,
      userUsed: 2,
      globalUsed: 2,
      remaining: 18
    });
  });

  it('does not block manual entry when recognition fails; removing image saves without uploading', async () => {
    geminiOk = false;

    let state: AddBeanState = createInitialAddBeanState();
    state = addBeanReducer(state, { type: 'SELECT_IMAGE' });
    state = addBeanReducer(state, {
      type: 'IMAGE_READY',
      requestId: state.requestId,
      image: PREPARED
    });

    await expect(
      api.recognizeBean({
        imageBase64: PREPARED.base64,
        imageMimeType: PREPARED.mimeType
      })
    ).rejects.toMatchObject({
      status: 502,
      code: 'ALL_MODELS_FAILED'
    });

    // 识别失败也占用额度
    expect(db.aiUsage[0].count).toBe(1);

    state = addBeanReducer(state, {
      type: 'RECOGNITION_FAILED',
      requestId: state.requestId,
      error: { code: 'ALL_MODELS_FAILED', message: '识图模型调用失败' }
    });
    expect(state.status).toBe('recognitionFailed');
    // 失败不清空已填表单
    state = addBeanReducer(state, { type: 'FIELD_CHANGE', field: 'name', value: '手动录入豆' });
    expect(state.form.name).toBe('手动录入豆');

    // 若不保留图片，可移除后走旧手动流程保存，不触发上传
    state = addBeanReducer(state, { type: 'REMOVE_IMAGE' });
    expect(state.status).toBe('idle');
    expect(state.preparedImage).toBeNull();

    state = addBeanReducer(state, { type: 'SAVE_START' });
    expect(state.status).toBe('creating');
    const created = await storage.createBean(buildBeanFromForm(state.form, 'manual-bean-1'));
    state = addBeanReducer(state, { type: 'CREATE_SUCCESS' });
    expect(state.status).toBe('saved');
    expect(created.imageUrl).toBeUndefined();
    expect(putMock).not.toHaveBeenCalled();
    expect(db.beans).toHaveLength(1);
    expect(db.beans[0].image_url ?? null).toBeNull();
  });
});
