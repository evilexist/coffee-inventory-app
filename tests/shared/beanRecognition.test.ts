import {
  decodeImagePayload,
  extractFirstJsonObject,
  getRecognitionErrorMeta,
  normalizeRecognitionOutput,
  recognizeBeanImage,
  RECOGNITION_FIELDS,
  RECOGNITION_PROMPT,
  type DecodedImagePayload
} from '../../shared/bean-recognition';
import { ApiError } from '../../src/utils/error';

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

function imagePayload(bytes = JPEG_BYTES, mimeType = 'image/jpeg'): DecodedImagePayload {
  return {
    buffer: bytes,
    base64: bytes.toString('base64'),
    mimeType: mimeType as any,
    sizeBytes: bytes.length
  };
}

const MODEL_JSON = {
  name: '26产季 埃塞 Hurre 74158',
  brandRoaster: 'NAIZUI',
  originCountry: '埃塞俄比亚',
  originRegion: 'Hurre',
  producer: 'Hurre 水洗站',
  altitude: '2000-2200m',
  variety: '74158',
  process: '其他',
  processCustom: '双重发酵水洗',
  roastLevel: '浅度烘焙',
  agtron: 95,
  roastDate: '2026-12-29',
  flavorNotes: ['茉莉', '柑橘'],
  bagWeightGrams: 100,
  notes: '生豆商：裂豆师',
  confidence: Object.fromEntries(RECOGNITION_FIELDS.map(field => [field, 0.9])),
  rawText: 'NAIZUI ...',
  warnings: []
};

function mockHeaders(values: Record<string, string> = {}) {
  const lower = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key.toLowerCase(), value])
  );
  return { get: (name: string) => lower[String(name).toLowerCase()] ?? null };
}

function okGeminiResponse(payload: any = MODEL_JSON) {
  return {
    ok: true,
    status: 200,
    headers: mockHeaders(),
    json: async () => ({
      candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }]
    })
  } as any;
}

function okOpenRouterResponse(payload: any = MODEL_JSON) {
  return {
    ok: true,
    status: 200,
    headers: mockHeaders(),
    json: async () => ({
      choices: [{ message: { content: JSON.stringify(payload) } }]
    })
  } as any;
}

function errorResponse(status: number, retryAfter?: string) {
  return {
    ok: false,
    status,
    headers: mockHeaders(retryAfter ? { 'retry-after': retryAfter } : {}),
    json: async () => ({})
  } as any;
}

function hangingFetch(): typeof fetch {
  return ((_url: any, init: any) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const err: any = new Error('aborted');
        err.name = 'AbortError';
        reject(err);
      });
    })) as any;
}

describe('decodeImagePayload', () => {
  it('accepts raw base64 and data URL with matching mime type', () => {
    const raw = decodeImagePayload({
      imageBase64: JPEG_BYTES.toString('base64'),
      imageMimeType: 'image/jpeg'
    });
    expect(raw.mimeType).toBe('image/jpeg');
    expect(raw.sizeBytes).toBe(JPEG_BYTES.length);

    const dataUrl = decodeImagePayload({
      imageBase64: `data:image/png;base64,${PNG_BYTES.toString('base64')}`,
      imageMimeType: 'image/png'
    });
    expect(dataUrl.mimeType).toBe('image/png');
  });

  it('rejects mime mismatch in data URL and unsupported type', () => {
    expect.assertions(4);
    try {
      decodeImagePayload({
        imageBase64: `data:image/png;base64,${PNG_BYTES.toString('base64')}`,
        imageMimeType: 'image/jpeg'
      });
    } catch (error: any) {
      expect(error).toBeInstanceOf(ApiError);
      expect(error.code).toBe('INVALID_IMAGE_PAYLOAD');
    }
    try {
      decodeImagePayload({ imageBase64: 'AAAA', imageMimeType: 'image/webp' });
    } catch (error: any) {
      expect(error.code).toBe('UNSUPPORTED_IMAGE_TYPE');
      expect(error.status).toBe(400);
    }
  });

  it('validates magic bytes and base64 format', () => {
    try {
      decodeImagePayload({ imageBase64: PNG_BYTES.toString('base64'), imageMimeType: 'image/jpeg' });
      throw new Error('should fail');
    } catch (error: any) {
      expect(error.code).toBe('INVALID_IMAGE_PAYLOAD');
    }
    try {
      decodeImagePayload({ imageBase64: 'not***base64', imageMimeType: 'image/jpeg' });
      throw new Error('should fail');
    } catch (error: any) {
      expect(error.code).toBe('INVALID_IMAGE_PAYLOAD');
    }
  });

  it('rejects images larger than 2MB', () => {
    const big = Buffer.alloc(2 * 1024 * 1024 + 1, 0xff);
    try {
      decodeImagePayload({ imageBase64: big.toString('base64'), imageMimeType: 'image/jpeg' });
      throw new Error('should fail');
    } catch (error: any) {
      expect(error.code).toBe('IMAGE_TOO_LARGE');
      expect(error.status).toBe(400);
    }
  });
});

describe('extractFirstJsonObject', () => {
  it('extracts first object from array wrapped or surrounded by text / fences', () => {
    expect(extractFirstJsonObject('[{"name":"A"},{"name":"B"}]')).toEqual({ name: 'A' });
    expect(extractFirstJsonObject('说明文字 {"name":"A"} 结尾')).toEqual({ name: 'A' });
    expect(extractFirstJsonObject('```json\n{"name":"A","rawText":"含 } 字符串"}\n```')).toEqual({
      name: 'A',
      rawText: '含 } 字符串'
    });
  });

  it('throws when no JSON object exists', () => {
    expect(() => extractFirstJsonObject('no json here')).toThrow();
    expect(() => extractFirstJsonObject('')).toThrow();
  });
});

describe('normalizeRecognitionOutput', () => {
  const now = new Date('2027-01-01T08:00:00.000Z');

  it('keeps valid fields and drops unknown fields', () => {
    const data = normalizeRecognitionOutput({ ...MODEL_JSON, extra: 'x' }, { now });
    expect((data as any).extra).toBeUndefined();
    expect(data.name).toBe('26产季 埃塞 Hurre 74158');
    expect(data.process).toBe('其他');
    expect(data.processCustom).toBe('双重发酵水洗');
    expect(data.agtron).toBe(95);
    expect(data.roastDate).toBe('2026-12-29');
    expect(data.bagWeightGrams).toBe(100);
    expect(data.flavorNotes).toEqual(['茉莉', '柑橘']);
  });

  it('applies process rules: modifiers go to processCustom, non-other clears custom', () => {
    const modified = normalizeRecognitionOutput(
      { ...MODEL_JSON, process: '厌氧水洗', processCustom: null },
      { now }
    );
    expect(modified.process).toBe('其他');
    expect(modified.processCustom).toBe('厌氧水洗');
    expect(modified.warnings.join('|')).toContain('process');

    const washed = normalizeRecognitionOutput(
      { ...MODEL_JSON, process: '水洗', processCustom: '多余的自定义' },
      { now }
    );
    expect(washed.process).toBe('水洗');
    expect(washed.processCustom).toBeNull();
  });

  it('maps classic English process names exactly and keeps modifiers in other', () => {
    const cases: Array<[string, string]> = [
      ['Classic Washed', '水洗'],
      ['  classic   washed  ', '水洗'],
      ['WASHED', '水洗'],
      ['Natural', '日晒'],
      [' natural ', '日晒'],
      ['Honey', '蜜处理'],
      ['Wet Hulled', '湿刨法'],
      ['wet-hulled', '湿刨法'],
      ['Wet—Hulled', '湿刨法']
    ];
    for (const [input, expected] of cases) {
      const data = normalizeRecognitionOutput(
        { ...MODEL_JSON, process: input, processCustom: '应清空' },
        { now }
      );
      expect(data.process).toBe(expected);
      expect(data.processCustom).toBeNull();
      expect(data.warnings.join('|')).not.toContain('process');
    }

    for (const input of ['Anaerobic Natural', 'Washed Double Fermentation', 'Honey Process']) {
      const data = normalizeRecognitionOutput(
        { ...MODEL_JSON, process: input, processCustom: null },
        { now }
      );
      expect(data.process).toBe('其他');
      expect(data.processCustom).toBe(input);
      expect(data.warnings.join('|')).toContain('process');
    }
  });

  it('drops model warnings and keeps backend normalization warnings', () => {
    const data = normalizeRecognitionOutput(
      {
        ...MODEL_JSON,
        warnings: ['模型编造的警告', '仅识别到最醒目的一支'],
        roastDate: 'bad-date'
      },
      { now }
    );
    expect(data.warnings).not.toContain('模型编造的警告');
    expect(data.warnings).not.toContain('仅识别到最醒目的一支');
    expect(data.warnings).toContain('roastDate 格式不完整，已置空');
  });

  it('parses agtron label text like "#95 Light" or "Agtron: 95" into number', () => {
    const cases: Array<[unknown, number | null]> = [
      ['#95 Light', 95],
      ['Agtron: 95', 95],
      [' 92 ', 92],
      ['95.5', 95.5],
      [90, 90],
      ['', null],
      ['   ', null],
      ['unknown', null]
    ];
    for (const [input, expected] of cases) {
      const data = normalizeRecognitionOutput(
        { ...MODEL_JSON, agtron: input },
        { now }
      );
      expect(data.agtron).toBe(expected);
    }
    const parsed = normalizeRecognitionOutput(
      { ...MODEL_JSON, agtron: '#95 Light' },
      { now }
    );
    expect(parsed.warnings).not.toContain('agtron 无法解析，已置空');
    const unparsed = normalizeRecognitionOutput(
      { ...MODEL_JSON, agtron: 'unknown' },
      { now }
    );
    expect(unparsed.warnings).toContain('agtron 无法解析，已置空');
  });

  it('prompt requires Chinese name when both languages exist and numeric-only agtron', () => {
    expect(RECOGNITION_PROMPT).toContain('name 必须填完整中文主标题');
    expect(RECOGNITION_PROMPT).toContain('agtron 只填 0-100 的数字');
    expect(RECOGNITION_PROMPT).toContain('Classic Washed');
    expect(RECOGNITION_PROMPT).not.toContain('warnings');
  });

  it('validates roast level, agtron, date and weight', () => {
    const invalid = normalizeRecognitionOutput(
      {
        ...MODEL_JSON,
        roastLevel: '中浅烘焙',
        agtron: 150,
        roastDate: '2027-01-02',
        bagWeightGrams: 5,
        flavorNotes: '茉莉'
      },
      { now }
    );
    expect(invalid.roastLevel).toBeNull();
    expect(invalid.agtron).toBeNull();
    expect(invalid.roastDate).toBeNull();
    expect(invalid.bagWeightGrams).toBeNull();
    expect(invalid.flavorNotes).toEqual([]);
    expect(invalid.warnings.length).toBeGreaterThanOrEqual(5);

    const old = normalizeRecognitionOutput(
      { ...MODEL_JSON, roastDate: '2025-12-31' },
      { now }
    );
    expect(old.roastDate).toBeNull();

    const weight = normalizeRecognitionOutput(
      { ...MODEL_JSON, bagWeightGrams: '1kg' },
      { now }
    );
    expect(weight.bagWeightGrams).toBe(1000);

    const weightText = normalizeRecognitionOutput(
      { ...MODEL_JSON, bagWeightGrams: '250 克' },
      { now }
    );
    expect(weightText.bagWeightGrams).toBe(250);
  });

  it('clamps confidence values to 0..1 and provides all fields', () => {
    const data = normalizeRecognitionOutput(
      { ...MODEL_JSON, confidence: { name: 2, brandRoaster: -1, roastLevel: 'bad' } },
      { now }
    );
    expect(data.confidence.name).toBe(1);
    expect(data.confidence.brandRoaster).toBe(0);
    expect(data.confidence.roastLevel).toBe(0);
    for (const field of RECOGNITION_FIELDS) {
      expect(typeof data.confidence[field]).toBe('number');
    }
  });
});

describe('recognizeBeanImage model orchestration', () => {
  const image = imagePayload();

  it('uses Gemini primary and returns normalized data', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: any) => {
      calls.push(String(url));
      return okGeminiResponse();
    }) as any;
    const result = await recognizeBeanImage(image, {
      env: { GEMINI_API_KEY: 'key', OPENROUTER_API_KEY: 'or' } as any,
      fetchImpl,
      now: () => new Date('2027-01-01T08:00:00.000Z')
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('generativelanguage.googleapis.com');
    expect(result.model).toBe('gemini-3.5-flash-lite');
    expect(result.fallbackUsed).toBe(false);
    expect(result.data.name).toBe(MODEL_JSON.name);
  });

  it('falls back to OpenRouter on primary timeout', async () => {
    let call = 0;
    const fetchImpl = ((url: any, init: any) => {
      call += 1;
      if (call === 1) return hangingFetch()(url, init);
      return Promise.resolve(okOpenRouterResponse());
    }) as any;
    const result = await recognizeBeanImage(image, {
      env: { GEMINI_API_KEY: 'key', OPENROUTER_API_KEY: 'or' } as any,
      fetchImpl,
      primaryTimeoutMs: 30,
      totalTimeoutMs: 500,
      now: () => new Date('2027-01-01T08:00:00.000Z')
    });
    expect(call).toBe(2);
    expect(result.model).toBe('google/gemma-4-31b-it:free');
    expect(result.fallbackUsed).toBe(true);
  });

  it('falls back when primary returns invalid JSON / non-object output', async () => {
    let call = 0;
    const fetchImpl = (async () => {
      call += 1;
      if (call === 1) {
        return {
          ok: true,
          status: 200,
          headers: mockHeaders(),
          json: async () => ({
            candidates: [{ content: { parts: [{ text: 'not json' }] } }]
          })
        } as any;
      }
      return okOpenRouterResponse();
    }) as any;
    const result = await recognizeBeanImage(image, {
      env: { GEMINI_API_KEY: 'key', OPENROUTER_API_KEY: 'or' } as any,
      fetchImpl,
      now: () => new Date('2027-01-01T08:00:00.000Z')
    });
    expect(call).toBe(2);
    expect(result.fallbackUsed).toBe(true);
  });

  it('maps provider 429 to MODEL_RATE_LIMITED with Retry-After details', async () => {
    const fetchImpl = (async () => errorResponse(429, '17')) as any;
    let caught: any;
    try {
      await recognizeBeanImage(image, {
        env: { GEMINI_API_KEY: 'key', OPENROUTER_API_KEY: 'or' } as any,
        fetchImpl
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({
      status: 429,
      code: 'MODEL_RATE_LIMITED',
      details: { retryAfterSeconds: 17 }
    });
    const meta = getRecognitionErrorMeta(caught);
    expect(meta.model).toBe('google/gemma-4-31b-it:free');
    expect(meta.fallbackUsed).toBe(true);
    expect(meta.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('attaches model meta to failures without a configured provider', async () => {
    let caught: any;
    try {
      await recognizeBeanImage(image, { env: {} as any, fetchImpl: (async () => ({})) as any });
    } catch (error) {
      caught = error;
    }
    expect(getRecognitionErrorMeta(caught)).toMatchObject({
      model: null,
      fallbackUsed: false
    });
  });

  it('maps all timeouts to 504 MODEL_TIMEOUT', async () => {
    await expect(
      recognizeBeanImage(image, {
        env: { GEMINI_API_KEY: 'key', OPENROUTER_API_KEY: 'or' } as any,
        fetchImpl: hangingFetch(),
        primaryTimeoutMs: 20,
        totalTimeoutMs: 50
      })
    ).rejects.toMatchObject({ status: 504, code: 'MODEL_TIMEOUT' });
  });

  it('maps invalid fallback response to 502 INVALID_MODEL_RESPONSE', async () => {
    const fetchImpl = (async () =>
      ({
        ok: true,
        status: 200,
        headers: mockHeaders(),
        json: async () => ({
          choices: [{ message: { content: 'garbage' } }]
        })
      }) as any) as any;
    await expect(
      recognizeBeanImage(image, {
        env: { OPENROUTER_API_KEY: 'or' } as any,
        fetchImpl
      })
    ).rejects.toMatchObject({ status: 502, code: 'INVALID_MODEL_RESPONSE' });
  });

  it('returns AI_NOT_CONFIGURED when no provider key exists', async () => {
    await expect(
      recognizeBeanImage(image, { env: {} as any, fetchImpl: (async () => ({})) as any })
    ).rejects.toMatchObject({ status: 500, code: 'AI_NOT_CONFIGURED' });
  });
});
