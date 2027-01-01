import {
  CONFIDENCE_THRESHOLD,
  ROAST_LEVELS,
  PROCESS_OPTIONS,
  createInitialBeanForm,
  mergeRecognitionIntoForm
} from './recognitionForm';
import type { BeanRecognitionData, RecognitionField } from '../types';

function fullConfidence(value = 0.9): Record<RecognitionField, number> {
  return {
    name: value,
    brandRoaster: value,
    originCountry: value,
    originRegion: value,
    producer: value,
    altitude: value,
    variety: value,
    process: value,
    processCustom: value,
    roastLevel: value,
    agtron: value,
    roastDate: value,
    flavorNotes: value,
    bagWeightGrams: value,
    notes: value
  };
}

function makeRecognition(overrides: Partial<BeanRecognitionData> = {}): BeanRecognitionData {
  return {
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
    confidence: fullConfidence(),
    rawText: 'NAIZUI ...',
    warnings: [],
    ...overrides
  };
}

describe('recognitionForm', () => {
  it('exposes the fixed roast levels and process options', () => {
    expect([...ROAST_LEVELS]).toEqual([
      '极浅烘焙',
      '浅度烘焙',
      '浅中度烘焙',
      '中度烘焙',
      '中深度烘焙',
      '深烘焙',
      '极深烘焙'
    ]);
    expect([...PROCESS_OPTIONS]).toEqual(['日晒', '水洗', '蜜处理', '湿刨法', '其他']);
    expect(CONFIDENCE_THRESHOLD).toBe(0.7);
  });

  it('maps recognized fields into form values', () => {
    const result = mergeRecognitionIntoForm(
      createInitialBeanForm(),
      [],
      makeRecognition()
    );
    expect(result.form).toMatchObject({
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
      agtron: '95',
      roastDate: '2026-12-29',
      flavorNotes: '茉莉、柑橘',
      stock: '100',
      description: '生豆商：裂豆师'
    });
    // 模型不返回价格
    expect(result.form.referencePrice).toBe('');
    expect(result.pendingFields).toEqual([]);
    expect(result.unrecognizedFields).toEqual([]);
  });

  it('marks fields below the confidence threshold as pending, but keeps their values', () => {
    const confidence = fullConfidence();
    confidence.name = 0.5;
    confidence.roastDate = 0.69;
    confidence.originRegion = 0.7;
    const result = mergeRecognitionIntoForm(
      createInitialBeanForm(),
      [],
      makeRecognition({ confidence })
    );
    expect(result.form.name).toBe('26产季 埃塞 Hurre 74158');
    expect(result.pendingFields).toEqual(['name', 'roastDate']);
    expect(result.unrecognizedFields).toEqual([]);
  });

  it('keeps manually edited fields and does not mark them', () => {
    const initial = { ...createInitialBeanForm(), name: '手填名称', stock: '250' };
    const confidence = fullConfidence(0.2);
    const result = mergeRecognitionIntoForm(
      initial,
      ['name', 'stock'],
      makeRecognition({ confidence, roastDate: null })
    );
    expect(result.form.name).toBe('手填名称');
    expect(result.form.stock).toBe('250');
    expect(result.pendingFields).not.toContain('name');
    expect(result.pendingFields).not.toContain('stock');
    expect(result.unrecognizedFields).not.toContain('stock');
    // 未手改的烘焙日期缺失仍标未识别
    expect(result.unrecognizedFields).toContain('roastDate');
  });

  it('marks missing fields as unrecognized without overwriting defaults', () => {
    const initial = createInitialBeanForm();
    const data = makeRecognition({
      brandRoaster: null,
      originCountry: null,
      originRegion: null,
      producer: null,
      altitude: null,
      variety: null,
      process: null,
      processCustom: null,
      roastLevel: null,
      agtron: null,
      roastDate: null,
      flavorNotes: [],
      bagWeightGrams: null,
      notes: null,
      confidence: {} as any
    });
    const result = mergeRecognitionIntoForm(initial, [], data);
    expect(result.unrecognizedFields).toEqual(
      expect.arrayContaining([
        'brandRoaster',
        'originCountry',
        'originRegion',
        'producer',
        'altitude',
        'variety',
        'process',
        'roastLevel',
        'agtron',
        'roastDate',
        'flavorNotes',
        'stock',
        'description'
      ])
    );
    expect(result.form.roastLevel).toBe(initial.roastLevel);
    expect(result.form.process).toBe(initial.process);
    expect(result.form.brandRoaster).toBe('');
  });

  it('handles process other + custom and non-other clearing custom', () => {
    const other = mergeRecognitionIntoForm(
      { ...createInitialBeanForm(), processCustom: '旧自定义' },
      [],
      makeRecognition({ process: '其他', processCustom: '厌氧水洗' })
    );
    expect(other.form.process).toBe('其他');
    expect(other.form.processCustom).toBe('厌氧水洗');

    const washed = mergeRecognitionIntoForm(
      { ...createInitialBeanForm(), process: '其他', processCustom: '旧自定义' },
      [],
      makeRecognition({ process: '水洗', processCustom: '不应保留' })
    );
    expect(washed.form.process).toBe('水洗');
    expect(washed.form.processCustom).toBe('');

    const invalid = mergeRecognitionIntoForm(
      createInitialBeanForm(),
      [],
      makeRecognition({ process: '冷萃', processCustom: null })
    );
    expect(invalid.unrecognizedFields).toContain('process');

    const otherMissingCustom = mergeRecognitionIntoForm(
      createInitialBeanForm(),
      [],
      makeRecognition({ process: '其他', processCustom: null })
    );
    expect(otherMissingCustom.unrecognizedFields).toContain('processCustom');
  });

  it('flags the missing half of weight / roastDate pair as pending', () => {
    const onlyWeight = mergeRecognitionIntoForm(
      createInitialBeanForm(),
      [],
      makeRecognition({ roastDate: null })
    );
    expect(onlyWeight.form.stock).toBe('100');
    expect(onlyWeight.form.roastDate).toBe('');
    expect(onlyWeight.pendingFields).toContain('roastDate');
    expect(onlyWeight.unrecognizedFields).not.toContain('roastDate');

    const onlyDate = mergeRecognitionIntoForm(
      createInitialBeanForm(),
      [],
      makeRecognition({ bagWeightGrams: null })
    );
    expect(onlyDate.form.roastDate).toBe('2026-12-29');
    expect(onlyDate.form.stock).toBe('');
    expect(onlyDate.pendingFields).toContain('stock');
    expect(onlyDate.unrecognizedFields).not.toContain('stock');

    // 两项都缺失时仍然是未识别
    const neither = mergeRecognitionIntoForm(
      createInitialBeanForm(),
      [],
      makeRecognition({ roastDate: null, bagWeightGrams: null })
    );
    expect(neither.unrecognizedFields).toEqual(
      expect.arrayContaining(['stock', 'roastDate'])
    );
    expect(neither.pendingFields).not.toContain('stock');
    expect(neither.pendingFields).not.toContain('roastDate');

    // 用户已手动改过日期时，重量缺失不覆盖已填日期，日期也不标待确认
    const dirtyDate = mergeRecognitionIntoForm(
      { ...createInitialBeanForm(), roastDate: '2026-12-30' },
      ['roastDate'],
      makeRecognition({ bagWeightGrams: null })
    );
    expect(dirtyDate.form.roastDate).toBe('2026-12-30');
    expect(dirtyDate.unrecognizedFields).toContain('stock');
    expect(dirtyDate.pendingFields).not.toContain('roastDate');
  });

  it('handles invalid roast level and empty confidence values safely', () => {
    const result = mergeRecognitionIntoForm(
      createInitialBeanForm(),
      [],
      makeRecognition({
        roastLevel: '中浅烘焙',
        confidence: { name: 0.85 } as any
      })
    );
    expect(result.unrecognizedFields).toContain('roastLevel');
    expect(result.form.roastLevel).toBe('中度烘焙');
    expect(result.pendingFields).toContain('brandRoaster');
    expect(result.pendingFields).toContain('process');
    expect(result.pendingFields).not.toContain('name');
  });
});
