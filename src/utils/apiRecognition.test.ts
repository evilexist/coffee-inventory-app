import { api } from './api';

const PAYLOAD = { imageBase64: 'AAAA', imageMimeType: 'image/jpeg' as const };

function mockResponse(body: any, status = 200, headers: Record<string, string> = {}) {
  const normalized: Record<string, string> = {};
  Object.keys(headers).forEach(key => {
    normalized[key.toLowerCase()] = headers[key];
  });
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    headers: {
      get: (name: string) => normalized[String(name).toLowerCase()] ?? null
    },
    json: async () => body
  } as unknown as Response;
}

const JSON_HEADER = { 'Content-Type': 'application/json' };

beforeAll(() => {
  (global as any).uni = {
    getStorageSync: jest.fn(() => 'jwt-token'),
    removeStorageSync: jest.fn(),
    reLaunch: jest.fn()
  };
});

beforeEach(() => {
  (global.fetch as any) = jest.fn();
  jest.clearAllMocks();
});

describe('api.recognizeBean / api.uploadBeanImage', () => {
  it('gets today quota from GET /api/beans/recognize with auth header', async () => {
    const quota = {
      dailyLimit: 20,
      globalLimit: 100,
      userUsed: 3,
      globalUsed: 7,
      userRemaining: 17,
      globalRemaining: 93,
      remaining: 17
    };
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse({ success: true, quota }, 200, JSON_HEADER)
    );
    const result = await api.getRecognitionQuota();
    expect(result.quota).toEqual(quota);
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('/api/beans/recognize');
    expect(init.method).toBe('GET');
    expect(init.headers.Authorization).toBe('Bearer jwt-token');
  });

  it('posts recognition payload to /api/beans/recognize with auth header', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse(
        {
          success: true,
          model: 'gemini-3.5-flash-lite',
          fallbackUsed: false,
          latencyMs: 1200,
          data: { name: '豆' }
        },
        200,
        JSON_HEADER
      )
    );
    const result = await api.recognizeBean(PAYLOAD);
    expect(result.data.name).toBe('豆');
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('/api/beans/recognize');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer jwt-token');
    expect(JSON.parse(init.body)).toEqual(PAYLOAD);
  });

  it('uploads image to /api/beans/image and returns imageUrl', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse(
        {
          success: true,
          imageUrl: 'https://store.public.blob.vercel-storage.com/beans/x.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 3
        },
        200,
        JSON_HEADER
      )
    );
    const result = await api.uploadBeanImage(PAYLOAD);
    expect(result.imageUrl).toContain('/beans/x.jpg');
    const [url] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('/api/beans/image');
  });

  it('passes through backend error_code and message (429 limit)', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse(
        {
          error: '今日识图与图片上传次数已达上限（20 次）',
          error_code: 'DAILY_LIMIT_EXCEEDED'
        },
        429,
        JSON_HEADER
      )
    );
    await expect(api.recognizeBean(PAYLOAD)).rejects.toMatchObject({
      status: 429,
      code: 'DAILY_LIMIT_EXCEEDED',
      message: '今日识图与图片上传次数已达上限（20 次）'
    });
  });

  it('passes through model rate limit error with Retry-After details', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse(
        {
          error: '模型服务繁忙，请稍后再试',
          error_code: 'MODEL_RATE_LIMITED',
          details: { retryAfterSeconds: 17 }
        },
        429,
        JSON_HEADER
      )
    );
    await expect(api.recognizeBean(PAYLOAD)).rejects.toMatchObject({
      status: 429,
      code: 'MODEL_RATE_LIMITED',
      details: { details: { retryAfterSeconds: 17 } }
    });
  });

  it('maps timeout to 408 REQUEST_TIMEOUT', async () => {
    (global.fetch as jest.Mock).mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            const error: any = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
        })
    );
    await expect(api.recognizeBean(PAYLOAD, { timeoutMs: 20 })).rejects.toMatchObject({
      status: 408,
      code: 'REQUEST_TIMEOUT',
      message: '识别超时，请重试或手动填写'
    });
  });

  it('maps external abort to REQUEST_CANCELLED', async () => {
    (global.fetch as jest.Mock).mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            const error: any = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
        })
    );
    const controller = new AbortController();
    const promise = api.recognizeBean(PAYLOAD, { signal: controller.signal });
    controller.abort();
    await expect(promise).rejects.toMatchObject({
      status: 0,
      code: 'REQUEST_CANCELLED'
    });
  });

  it('maps network failures to NETWORK_ERROR', async () => {
    (global.fetch as jest.Mock).mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(api.uploadBeanImage(PAYLOAD)).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR'
    });
  });
});
