import { writeAiRecognitionLog } from '../../shared/ai-log';

describe('writeAiRecognitionLog', () => {
  it('writes only normalized metadata and result JSON without raw image or secret fields', async () => {
    const calls: Array<{ text: string; values: any[] }> = [];
    const sql = jest.fn(async (strings: TemplateStringsArray, ...values: any[]) => {
      calls.push({ text: strings.join('?'), values });
      return [];
    });

    const result = {
      name: '耶加雪菲',
      brandRoaster: 'NAIZUI',
      originCountry: '埃塞俄比亚',
      originRegion: null,
      producer: null,
      altitude: null,
      variety: null,
      process: '水洗',
      processCustom: null,
      roastLevel: null,
      agtron: 95,
      roastDate: null,
      flavorNotes: [],
      bagWeightGrams: null,
      notes: null,
      confidence: {},
      rawText: '',
      warnings: []
    };

    await writeAiRecognitionLog(sql as any, {
      userId: 'user-1',
      kind: 'recognize',
      model: 'gemini-3.5-flash-lite',
      fallbackUsed: false,
      success: true,
      errorCode: null,
      latencyMs: 123.4,
      imageSizeBytes: 10.6,
      imageUrl: null,
      result
    });

    expect(calls).toHaveLength(1);
    const values = calls[0].values;
    expect(values[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(values.slice(1)).toEqual([
      'user-1',
      'recognize',
      'gemini-3.5-flash-lite',
      false,
      true,
      null,
      123,
      11,
      null,
      JSON.stringify(result)
    ]);
  });

  it('keeps image_url only on image success and nulls result_json otherwise', async () => {
    const calls: any[] = [];
    const sql = jest.fn(async (_strings: TemplateStringsArray, ...values: any[]) => {
      calls.push(values);
      return [];
    });

    await writeAiRecognitionLog(sql as any, {
      userId: 'user-1',
      kind: 'image',
      success: true,
      latencyMs: 5,
      imageSizeBytes: 42,
      imageUrl: '   ',
      result: { name: 'ignored' } as any
    });
    expect(calls[0][2]).toBe('image');
    expect(calls[0][9]).toBeNull();
    expect(calls[0][10]).toBeNull();
  });

  it('logs only a safe error code when the insert throws', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const sql = jest.fn(async () => {
        const error: any = new Error('secret base64 data and api key');
        error.code = '23505';
        throw error;
      });
      await expect(
        writeAiRecognitionLog(sql as any, {
          userId: 'user-1',
          kind: 'recognize',
          success: false,
          errorCode: 'MODEL_TIMEOUT',
          latencyMs: 10,
          imageSizeBytes: 100,
          result: { name: 'secret result' } as any
        })
      ).resolves.toBeUndefined();
      expect(errorSpy).toHaveBeenCalledWith('AI 调用日志写入失败:', '23505');
      const logged = errorSpy.mock.calls.flat().map(String).join(' ');
      expect(logged).not.toContain('secret');
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('clamps negative numeric fields to zero', async () => {
    const calls: any[] = [];
    const sql = jest.fn(async (_strings: TemplateStringsArray, ...values: any[]) => {
      calls.push(values);
      return [];
    });
    await writeAiRecognitionLog(sql as any, {
      userId: 'user-1',
      kind: 'recognize',
      success: false,
      errorCode: 'E'.repeat(100),
      latencyMs: -5,
      imageSizeBytes: Number.NaN
    });
    expect(calls[0][6]).toBe('E'.repeat(64));
    expect(calls[0][7]).toBe(0);
    expect(calls[0][8]).toBe(0);
  });
});
