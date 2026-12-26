// 给 AI Agent 的只读连接指令（纯函数生成，不落存储、不输出日志）

export function normalizeApiBaseUrl(baseUrl: string): string {
  return String(baseUrl || '').trim().replace(/\/+$/, '');
}

/** 当前页面所在的 API 基础地址：H5 取同源 origin，小程序等无 origin 环境返回空串（使用相对路径） */
export function resolveCurrentApiBaseUrl(): string {
  try {
    if (typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin !== 'null') {
      return normalizeApiBaseUrl(window.location.origin);
    }
  } catch {
    // ignore
  }
  return '';
}

/**
 * 基于当前 API 基础地址与本次创建响应的明文令牌生成连接指令。
 * 不含具体 Agent 产品名称；只列 4 个只读 GET 接口并明确禁止访问令牌管理/校验接口。
 */
export function buildAgentConnectionPrompt(baseUrl: string, token: string): string {
  const base = normalizeApiBaseUrl(baseUrl);
  const endpoint = (path: string) => `${base}${path}`;

  return [
    '你是一名连接 Coffee Box 的只读数据助手。请严格按照以下说明访问 API：',
    '',
    `API 基础地址：${base}`,
    `认证方式：所有请求都携带请求头 Authorization: Bearer ${token}`,
    '',
    '可用接口（仅允许 GET 请求，常用查询参数如下）：',
    `1. GET ${endpoint('/api/beans')}?page=1&limit=50`,
    '   - 可选参数：id=<豆子 id>、includeDeleted=true、page、limit',
    `2. GET ${endpoint('/api/inventory')}?page=1&limit=50`,
    '   - 可选参数：beanId=<豆子 id>、page、limit',
    `3. GET ${endpoint('/api/tasting')}?page=1&limit=50`,
    '   - 可选参数：beanId=<豆子 id>、page、limit',
    `4. GET ${endpoint('/api/stats')}?type=all`,
    '   - type 可选：all、monthly、countries、depleted、daily；type=daily 时需附加 month=YYYY-MM',
    '',
    '使用步骤：',
    `1. 先调用 GET ${endpoint('/api/beans')}?page=1&limit=5 验证连接是否成功。`,
    '2. 验证成功后，再按用户需要读取上述接口的数据并总结。',
    '',
    '限制与安全要求：',
    '- 只允许 GET 请求；禁止任何写入、修改或删除数据的操作。',
    '- 禁止访问 /api/auth/tokens 与 /api/auth/verify-token。',
    '- 不得在回复、日志或代码中输出完整令牌，也不要复述 Authorization 请求头。',
    '- 如果返回 401 或 403，立即停止后续请求并告知用户令牌无效、已失效或权限不足，请用户检查或重新创建令牌。'
  ].join('\n');
}
