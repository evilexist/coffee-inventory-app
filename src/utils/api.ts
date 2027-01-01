import { CoffeeBean, InventoryLog, TastingRecord, StatsAll, StatsCountry, StatsDaily, StatsDepleted, StatsMonthly, StatsType, ApiToken, CreatedApiToken, BeanImagePayload, BeanRecognizeResponse, BeanImageUploadResponse, BeanQuotaResponse } from '../types';
import { handleApiResponse, ApiError } from './error';

const API_BASE = '/api';
const RECOGNITION_TIMEOUT_MS = 35000;
const IMAGE_UPLOAD_TIMEOUT_MS = 35000;
const QUOTA_TIMEOUT_MS = 10000;

/**
 * 带超时与外部取消信号的 fetch 封装。
 * - 超时抛 408 REQUEST_TIMEOUT
 * - 调用方主动取消抛 0 REQUEST_CANCELLED
 * - 网络失败抛 0 NETWORK_ERROR
 */
async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  options: { timeoutMs: number; timeoutMessage: string; signal?: AbortSignal }
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs);

  const externalSignal = options.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error: any) {
    if (externalSignal?.aborted) {
      throw new ApiError(0, 'REQUEST_CANCELLED', '已取消');
    }
    if (timedOut) {
      throw new ApiError(408, 'REQUEST_TIMEOUT', options.timeoutMessage);
    }
    throw new ApiError(0, 'NETWORK_ERROR', '网络错误，请检查连接后重试');
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

function getAuthHeaders(): HeadersInit {
  const token = uni.getStorageSync('auth_token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
  };
}

export const api = {
  // 用户认证相关 - 使用JWT
  async login(username: string, password: string, rememberMe = true): Promise<any> {
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, rememberMe }),
      });
      
      if (!res.ok) {
        const error = await res.json().catch(() => ({ error: '登录失败' }));
        return { success: false, error: error.error || '登录失败' };
      }
      
      const data = await res.json();
      return { success: true, token: data.token, user: data.user, expiresIn: data.expiresIn };
    } catch (error) {
      console.error('登录请求失败:', error);
      return { success: false, error: '网络错误，请检查连接' };
    }
  },

  async verifyToken(): Promise<any> {
    const token = uni.getStorageSync('auth_token');
    if (!token) {
      return { success: false };
    }
    
    try {
      const res = await fetch(`${API_BASE}/auth/verify-token`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      
      if (!res.ok) {
        return { success: false };
      }
      
      const data = await res.json();
      return { success: true, user: data.user };
    } catch (error) {
      console.error('Token验证失败:', error);
      return { success: false };
    }
  },

  // 只读访问令牌（Auth Token）管理 - 仅登录 JWT 可调用
  async getApiTokens(): Promise<ApiToken[]> {
    const res = await fetch(`${API_BASE}/auth/tokens`, {
      headers: getAuthHeaders(),
    });
    const data = await handleApiResponse<{ success?: boolean; data?: ApiToken[] }>(res);
    return Array.isArray(data.data) ? data.data : [];
  },

  async createApiToken(name: string): Promise<CreatedApiToken> {
    const res = await fetch(`${API_BASE}/auth/tokens`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ name }),
    });
    const data = await handleApiResponse<{ success?: boolean; data?: CreatedApiToken }>(res);
    if (!data.data || typeof data.data.token !== 'string') {
      throw new ApiError(500, 'INVALID_RESPONSE', '创建令牌响应异常');
    }
    return data.data;
  },

  async revokeApiToken(id: string): Promise<ApiToken | null> {
    const res = await fetch(`${API_BASE}/auth/tokens?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    const data = await handleApiResponse<{ success?: boolean; data?: ApiToken }>(res);
    return data.data || null;
  },

  // 咖啡豆相关
  async getBeans(page = 1, limit = 20): Promise<{ data: CoffeeBean[]; pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean } }> {
    const res = await fetch(`${API_BASE}/beans?page=${page}&limit=${limit}`, {
      headers: getAuthHeaders(),
    });
    return handleApiResponse(res);
  },

  async getBeanById(id: string, includeDeleted = false): Promise<CoffeeBean> {
    const res = await fetch(`${API_BASE}/beans?id=${id}&includeDeleted=${includeDeleted ? 'true' : 'false'}`, {
      headers: getAuthHeaders(),
    });
    return handleApiResponse<CoffeeBean>(res);
  },

  async createBean(bean: CoffeeBean): Promise<CoffeeBean> {
    const res = await fetch(`${API_BASE}/beans`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(bean),
    });
    return handleApiResponse<CoffeeBean>(res);
  },

  async updateBean(bean: CoffeeBean): Promise<CoffeeBean> {
    const res = await fetch(`${API_BASE}/beans?id=${bean.id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(bean),
    });
    return handleApiResponse<CoffeeBean>(res);
  },

  // AI 识图额度：查询今日剩余识图与图片上传共享次数（JWT-only）
  async getRecognitionQuota(
    options: { timeoutMs?: number; signal?: AbortSignal } = {}
  ): Promise<BeanQuotaResponse> {
    const res = await fetchWithTimeout(
      `${API_BASE}/beans/recognize`,
      {
        method: 'GET',
        headers: getAuthHeaders(),
      },
      {
        timeoutMs: options.timeoutMs ?? QUOTA_TIMEOUT_MS,
        timeoutMessage: '获取识图额度超时',
        signal: options.signal,
      }
    );
    return handleApiResponse<BeanQuotaResponse>(res);
  },

  // AI 识图：识别豆袋（JWT-only，前端 35s 超时，可外部取消）
  async recognizeBean(
    payload: BeanImagePayload,
    options: { signal?: AbortSignal; timeoutMs?: number } = {}
  ): Promise<BeanRecognizeResponse> {
    const res = await fetchWithTimeout(
      `${API_BASE}/beans/recognize`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      {
        timeoutMs: options.timeoutMs ?? RECOGNITION_TIMEOUT_MS,
        timeoutMessage: '识别超时，请重试或手动填写',
        signal: options.signal,
      }
    );
    return handleApiResponse<BeanRecognizeResponse>(res);
  },

  // 保存豆袋图片到 Blob（JWT-only，与识图共用每日限额）
  async uploadBeanImage(
    payload: BeanImagePayload,
    options: { timeoutMs?: number } = {}
  ): Promise<BeanImageUploadResponse> {
    const res = await fetchWithTimeout(
      `${API_BASE}/beans/image`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      {
        timeoutMs: options.timeoutMs ?? IMAGE_UPLOAD_TIMEOUT_MS,
        timeoutMessage: '图片上传超时，请重试保存',
      }
    );
    return handleApiResponse<BeanImageUploadResponse>(res);
  },

  async deleteBean(id: string): Promise<void> {
    const res = await fetch(`${API_BASE}/beans?id=${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (!res.ok) throw new ApiError(res.status, 'DELETE_FAILED', 'Failed to delete bean');
  },

  // 原子更新库存
  async updateBeanStock(beanId: string, amount: number): Promise<{ success: boolean; stock?: number; error?: string }> {
    const res = await fetch(`${API_BASE}/beans?id=${beanId}`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ amount }),
    });
    
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return { success: false, error: data.error || '更新库存失败', stock: data.stock };
    }
    
    const data = await res.json();
    return { success: true, stock: data.stock };
  },

  // 出入库记录相关
  async getLogs(beanId?: string, page = 1, limit = 20): Promise<{ data: InventoryLog[]; pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean } }> {
    const url = beanId
      ? `${API_BASE}/inventory?beanId=${beanId}&page=${page}&limit=${limit}`
      : `${API_BASE}/inventory?page=${page}&limit=${limit}`;
    const res = await fetch(url, {
      headers: getAuthHeaders(),
    });
    return handleApiResponse(res);
  },

  async createLog(log: InventoryLog): Promise<InventoryLog> {
    const res = await fetch(`${API_BASE}/inventory`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(log),
    });
    return handleApiResponse<InventoryLog>(res);
  },

  async deleteLog(id: string): Promise<void> {
    const res = await fetch(`${API_BASE}/inventory?id=${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (!res.ok) throw new ApiError(res.status, 'DELETE_LOG_FAILED', 'Failed to delete log');
  },

  // 品饮记录相关
  async getTastingRecords(beanId?: string, page = 1, limit = 20): Promise<{ data: TastingRecord[]; pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean } }> {
    const url = beanId
      ? `${API_BASE}/tasting?beanId=${beanId}&page=${page}&limit=${limit}`
      : `${API_BASE}/tasting?page=${page}&limit=${limit}`;
    const res = await fetch(url, {
      headers: getAuthHeaders(),
    });
    return handleApiResponse(res);
  },

  async createTastingRecord(record: TastingRecord): Promise<{ success: boolean; record?: TastingRecord; error?: string; stock?: number }> {
    const res = await fetch(`${API_BASE}/tasting`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(record),
    });
    
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return { success: false, error: data.error || 'Failed to create tasting record', stock: data.stock };
    }
    
    const data = await res.json();
    return { success: true, record: data.record || data };
  },

  async updateTastingRecord(record: TastingRecord): Promise<TastingRecord> {
    const res = await fetch(`${API_BASE}/tasting?id=${record.id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(record),
    });
    return handleApiResponse<TastingRecord>(res);
  },

  async deleteTastingRecord(id: string): Promise<void> {
    const res = await fetch(`${API_BASE}/tasting?id=${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (!res.ok) throw new ApiError(res.status, 'DELETE_TASTING_FAILED', 'Failed to delete tasting record');
  },

  // 统计：type=all 返回顶层三数组，其它类型返回 { success, data }
  async getStats<T extends StatsType = 'all'>(
    type: T = 'all' as T
  ): Promise<
    T extends 'all' ? StatsAll : T extends 'monthly' ? StatsMonthly[] : T extends 'countries' ? StatsCountry[] : StatsDepleted[]
  > {
    const res = await fetch(`${API_BASE}/stats?type=${type}`, {
      headers: getAuthHeaders(),
    });
    const data = await handleApiResponse<any>(res);
    if (type === 'all') {
      return {
        success: data.success !== false,
        monthly: data.monthly || [],
        countries: data.countries || [],
        depleted: data.depleted || [],
      } as any;
    }
    return (data.data || []) as any;
  },

  // 冲煮日历：按自然月返回每天有品饮记录的杯数
  async getStatsDaily(month: string): Promise<StatsDaily[]> {
    const res = await fetch(`${API_BASE}/stats?type=daily&month=${encodeURIComponent(month)}`, {
      headers: getAuthHeaders(),
    });
    const data = await handleApiResponse<{ success?: boolean; data?: StatsDaily[] }>(res);
    return Array.isArray(data.data) ? data.data : [];
  },
};
