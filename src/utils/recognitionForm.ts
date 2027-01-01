import type { BeanRecognitionData, RecognitionField } from '../types';

export const ROAST_LEVELS = [
  '极浅烘焙',
  '浅度烘焙',
  '浅中度烘焙',
  '中度烘焙',
  '中深度烘焙',
  '深烘焙',
  '极深烘焙'
] as const;

export const PROCESS_OPTIONS = ['日晒', '水洗', '蜜处理', '湿刨法', '其他'] as const;

/** 置信度低于该阈值时字段标记为「待确认」 */
export const CONFIDENCE_THRESHOLD = 0.7;

export interface BeanFormValues {
  name: string;
  brandRoaster: string;
  originCountry: string;
  originRegion: string;
  producer: string;
  altitude: string;
  variety: string;
  roastLevel: string;
  agtron: string;
  process: string;
  processCustom: string;
  roastDate: string;
  stock: string;
  referencePrice: string;
  flavorNotes: string;
  description: string;
}

export type BeanFormField = keyof BeanFormValues;

export const RECOGNITION_TO_FORM_FIELD: Record<RecognitionField, BeanFormField> = {
  name: 'name',
  brandRoaster: 'brandRoaster',
  originCountry: 'originCountry',
  originRegion: 'originRegion',
  producer: 'producer',
  altitude: 'altitude',
  variety: 'variety',
  process: 'process',
  processCustom: 'processCustom',
  roastLevel: 'roastLevel',
  agtron: 'agtron',
  roastDate: 'roastDate',
  flavorNotes: 'flavorNotes',
  bagWeightGrams: 'stock',
  notes: 'description'
};

export function createInitialBeanForm(): BeanFormValues {
  return {
    name: '',
    brandRoaster: '',
    originCountry: '',
    originRegion: '',
    producer: '',
    altitude: '',
    variety: '',
    roastLevel: '中度烘焙',
    agtron: '',
    process: '日晒',
    processCustom: '',
    roastDate: '',
    stock: '',
    referencePrice: '',
    flavorNotes: '',
    description: ''
  };
}

export interface RecognitionMergeResult {
  form: BeanFormValues;
  pendingFields: BeanFormField[];
  unrecognizedFields: BeanFormField[];
}

/**
 * 将模型识别结果合并进表单（纯函数）。
 * - dirtyFields 为用户已手动修改过的字段，识别结果绝不覆盖；
 * - 置信度 < 0.7 的字段记入 pendingFields（待确认）；
 * - 缺失 / 非法字段记入 unrecognizedFields（未识别），并保留表单现有值；
 * - 处理法为「其他」时 processCustom 填自定义原词，非「其他」时清空；
 * - 重量与烘焙日期只识别到其一时，另一项自然进入未识别列表，由用户补填。
 */
export function mergeRecognitionIntoForm(
  form: BeanFormValues,
  dirtyFields: readonly string[],
  data: BeanRecognitionData
): RecognitionMergeResult {
  const nextForm: BeanFormValues = { ...form };
  const dirty = new Set(dirtyFields);
  const pending = new Set<BeanFormField>();
  const unrecognized = new Set<BeanFormField>();
  const confidence: Partial<Record<RecognitionField, number>> = data?.confidence || {};

  const markConfidence = (formField: BeanFormField, recognitionField: RecognitionField) => {
    if (dirty.has(formField)) return;
    const raw = confidence[recognitionField];
    const value = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
    if (value < CONFIDENCE_THRESHOLD) pending.add(formField);
  };

  const applyText = (
    formField: BeanFormField,
    recognitionField: RecognitionField,
    raw: string | null | undefined
  ) => {
    if (dirty.has(formField)) return;
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value) {
      unrecognized.add(formField);
      return;
    }
    nextForm[formField] = value;
    markConfidence(formField, recognitionField);
  };

  applyText('name', 'name', data?.name);
  applyText('brandRoaster', 'brandRoaster', data?.brandRoaster);
  applyText('originCountry', 'originCountry', data?.originCountry);
  applyText('originRegion', 'originRegion', data?.originRegion);
  applyText('producer', 'producer', data?.producer);
  applyText('altitude', 'altitude', data?.altitude);
  applyText('variety', 'variety', data?.variety);
  applyText('description', 'notes', data?.notes);

  // 处理法（含自定义原词）特殊规则
  const processDirty = dirty.has('process');
  const customDirty = dirty.has('processCustom');
  if (!processDirty) {
    const rawProcess = typeof data?.process === 'string' ? data.process.trim() : '';
    const validProcess = (PROCESS_OPTIONS as readonly string[]).includes(rawProcess)
      ? rawProcess
      : '';
    if (validProcess === '其他') {
      nextForm.process = '其他';
      markConfidence('process', 'process');
      if (!customDirty) {
        const rawCustom =
          typeof data?.processCustom === 'string' ? data.processCustom.trim() : '';
        if (rawCustom) {
          nextForm.processCustom = rawCustom;
          markConfidence('processCustom', 'processCustom');
        } else {
          nextForm.processCustom = '';
          unrecognized.add('processCustom');
        }
      }
    } else if (validProcess) {
      nextForm.process = validProcess;
      markConfidence('process', 'process');
      if (!customDirty) nextForm.processCustom = '';
    } else {
      unrecognized.add('process');
      if (!customDirty) nextForm.processCustom = '';
    }
  }

  // 烘焙度
  if (!dirty.has('roastLevel')) {
    const raw = typeof data?.roastLevel === 'string' ? data.roastLevel.trim() : '';
    if (raw && (ROAST_LEVELS as readonly string[]).includes(raw)) {
      nextForm.roastLevel = raw;
      markConfidence('roastLevel', 'roastLevel');
    } else {
      unrecognized.add('roastLevel');
    }
  }

  // Agtron
  if (!dirty.has('agtron')) {
    const value = data?.agtron;
    if (typeof value === 'number' && Number.isFinite(value)) {
      nextForm.agtron = String(value);
      markConfidence('agtron', 'agtron');
    } else {
      unrecognized.add('agtron');
    }
  }

  // 烘焙日期
  if (!dirty.has('roastDate')) {
    const raw = typeof data?.roastDate === 'string' ? data.roastDate.trim() : '';
    if (raw) {
      nextForm.roastDate = raw;
      markConfidence('roastDate', 'roastDate');
    } else {
      unrecognized.add('roastDate');
    }
  }

  // 风味描述
  if (!dirty.has('flavorNotes')) {
    const list = Array.isArray(data?.flavorNotes)
      ? data.flavorNotes.map(item => (typeof item === 'string' ? item.trim() : '')).filter(Boolean)
      : [];
    if (list.length > 0) {
      nextForm.flavorNotes = list.join('、');
      markConfidence('flavorNotes', 'flavorNotes');
    } else {
      unrecognized.add('flavorNotes');
    }
  }

  // 包装净含量 → 初始重量（表单 stock 字段）
  if (!dirty.has('stock')) {
    const grams = data?.bagWeightGrams;
    if (typeof grams === 'number' && Number.isFinite(grams) && grams > 0) {
      nextForm.stock = String(grams);
      markConfidence('stock', 'bagWeightGrams');
    } else {
      unrecognized.add('stock');
    }
  }

  // 重量与烘焙日期成对校验：只识别到其一时，另一项标「待确认」而不是「未识别」，
  // 提示用户补填，不自动编造。
  const weightRecognized = !dirty.has('stock') && !unrecognized.has('stock');
  const dateRecognized = !dirty.has('roastDate') && !unrecognized.has('roastDate');
  if (weightRecognized !== dateRecognized) {
    const missing: BeanFormField = weightRecognized ? 'roastDate' : 'stock';
    if (!dirty.has(missing) && unrecognized.has(missing)) {
      unrecognized.delete(missing);
      pending.add(missing);
    }
  }

  return {
    form: nextForm,
    pendingFields: Array.from(pending),
    unrecognizedFields: Array.from(unrecognized)
  };
}
