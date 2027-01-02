export interface SyncResult<T> {
  success: boolean;
  data?: T;
  error?: string;
  synced: boolean;  // 是否成功同步到云端
}

export interface CoffeeBean {
  id: string;
  name: string;
  originCountry: string;
  originRegion: string;
  origin?: string;
  brandRoaster?: string;
  producer?: string;
  altitude?: string;
  variety?: string;
  flavorNotes?: string;
  roastLevel: string;
  agtron?: number; // 烘焙色值 Agtron (0-100)
  process: string;
  roastDate: string;
  referencePrice?: number;
  initialWeight?: number; // 建豆时这一批的初始重量（克），与当前库存 stock 不同
  stock: number; // in grams
  description?: string;
  imageUrl?: string; // 豆袋图片 URL（本期只保存不展示）
  deletedAt?: string;
  // 同步状态字段（仅前端使用，不发送到服务器）
  _synced?: boolean;
  _syncError?: string;
}

// AI 识图相关
export type RecognitionField =
  | 'name'
  | 'brandRoaster'
  | 'originCountry'
  | 'originRegion'
  | 'producer'
  | 'altitude'
  | 'variety'
  | 'process'
  | 'processCustom'
  | 'roastLevel'
  | 'agtron'
  | 'roastDate'
  | 'flavorNotes'
  | 'bagWeightGrams'
  | 'notes';

export interface BeanRecognitionData {
  name: string | null;
  brandRoaster: string | null;
  originCountry: string | null;
  originRegion: string | null;
  producer: string | null;
  altitude: string | null;
  variety: string | null;
  process: string | null;
  processCustom: string | null;
  roastLevel: string | null;
  agtron: number | null;
  roastDate: string | null;
  flavorNotes: string[];
  bagWeightGrams: number | null;
  notes: string | null;
  confidence: Record<RecognitionField, number>;
  rawText: string;
  warnings: string[];
}

export interface BeanRecognizeResponse {
  success: boolean;
  model: string;
  fallbackUsed: boolean;
  latencyMs: number;
  data: BeanRecognitionData;
}

export interface BeanRecognitionQuota {
  dailyLimit: number;
  globalLimit: number;
  userUsed: number;
  globalUsed: number;
  userRemaining: number;
  globalRemaining: number;
  remaining: number;
}

export interface BeanQuotaResponse {
  success: boolean;
  quota: BeanRecognitionQuota;
}

export interface BeanImageUploadResponse {
  success: boolean;
  imageUrl: string;
  mimeType: string;
  sizeBytes: number;
}

export type BeanImageMimeType = 'image/jpeg' | 'image/png';

export interface BeanImagePayload {
  imageBase64: string;
  imageMimeType: BeanImageMimeType;
}

export interface PreparedBeanImage {
  base64: string;
  mimeType: 'image/jpeg';
  sizeBytes: number;
  width: number;
  height: number;
  previewUrl: string;
}

export interface InventoryLog {
  id: string;
  beanId: string;
  beanName?: string;
  type: 'IN' | 'OUT';
  amount: number;
  date: string;
  roastDate?: string;
  note?: string;
}

export interface TastingRecord {
  id: string;
  beanId: string;
  beanName?: string;
  date: string;
  dose?: number;
  brewMethod: string;
  dripper?: string;
  filterPaper?: string;
  grinder?: string;
  grindSize?: string;
  waterTemp?: number;
  waterQuality?: string; // 水质描述，如"农夫山泉70ppm"
  ratio: string; // e.g., "1:15"
  rating: number; // 1-5
  notes?: string;
  improvement?: string;
}

// 统计接口（GET /api/stats）返回结构
export interface StatsMonthly {
  ym: string; // YYYY-MM
  inCnt: number;
  outCnt: number;
  inBeans: number;
  outBeans: number;
  inGrams: number;
  outGrams: number;
}

export interface StatsCountry {
  country: string;
  beans: number;
  activeBeans?: number; // stock > 0 且未软删除；旧后端可能不返回
  stockGrams: number;
  outGrams: number; // 累计出库（喝过）克数
}

export interface StatsDepleted {
  id: string;
  name: string;
  country: string;
  firstOut: string | null;
  lastOut: string | null;
  spanDays: number | null;
  outGrams: number;
  inGrams: number;
}

export interface StatsDaily {
  date: string; // YYYY-MM-DD（Asia/Shanghai）
  count: number;
}

export type StatsType = 'all' | 'monthly' | 'countries' | 'depleted';

// type=all 时三个数组在顶层，不在 data 里
export interface StatsAll {
  success: boolean;
  monthly: StatsMonthly[];
  countries: StatsCountry[];
  depleted: StatsDepleted[];
}

// 只读访问令牌（Auth Token）
export type ApiTokenStatus = 'active' | 'expired' | 'revoked';

export interface ApiToken {
  id: string;
  name: string;
  token_prefix: string;
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
}

export interface CreatedApiToken extends ApiToken {
  /** 明文令牌，仅在创建成功响应中出现一次 */
  token: string;
}
