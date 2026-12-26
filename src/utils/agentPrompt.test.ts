import { buildAgentConnectionPrompt, normalizeApiBaseUrl } from './agentPrompt';

const TOKEN = 'cb_ro_4Kp9aB2cD3eF4gH5iJ6kL7mN8oP9qR0sT1uV2wX3yZ4';

describe('utils/agentPrompt', () => {
  it('normalizes trailing slashes on base url', () => {
    expect(normalizeApiBaseUrl(' https://coffee.example.com/// ')).toBe('https://coffee.example.com');
    expect(normalizeApiBaseUrl('')).toBe('');
  });

  it('builds prompt with api base, bearer token and 4 read-only GET endpoints', () => {
    const prompt = buildAgentConnectionPrompt('https://coffee.example.com/', TOKEN);

    expect(prompt).toContain('API 基础地址：https://coffee.example.com');
    expect(prompt).toContain(`Authorization: Bearer ${TOKEN}`);
    expect(prompt).toContain('GET https://coffee.example.com/api/beans?page=1&limit=50');
    expect(prompt).toContain('GET https://coffee.example.com/api/inventory?page=1&limit=50');
    expect(prompt).toContain('GET https://coffee.example.com/api/tasting?page=1&limit=50');
    expect(prompt).toContain('GET https://coffee.example.com/api/stats?type=all');
    expect(prompt).toContain('includeDeleted=true');
    expect(prompt).toContain('type=daily');
    expect(prompt).toContain('month=YYYY-MM');
    expect(prompt).toContain('先调用 GET https://coffee.example.com/api/beans?page=1&limit=5 验证连接');
    expect(prompt).not.toContain('https://coffee.example.com//api');
    expect(prompt).not.toContain('cb_ro_4Kp9aB2cD3eF4gH5iJ6kL7mN8oP9qR0sT1uV2wX3yZ4//');
  });

  it('does not list any write HTTP methods or token management/verify endpoints as callable', () => {
    const prompt = buildAgentConnectionPrompt('https://coffee.example.com', TOKEN);

    expect(prompt).not.toMatch(/\b(POST|PUT|PATCH|DELETE)\b/);
    const callableLines = prompt
      .split('\n')
      .filter(line => line.includes('GET '));
    expect(callableLines.length).toBeGreaterThanOrEqual(5);
    for (const line of callableLines) {
      expect(line).toContain('GET ');
      expect(line).not.toContain('/api/auth/tokens');
      expect(line).not.toContain('/api/auth/verify-token');
    }
  });

  it('forbids token management/verify endpoints, echoing token, and requires stop on 401/403', () => {
    const prompt = buildAgentConnectionPrompt('https://coffee.example.com', TOKEN);

    expect(prompt).toContain('只允许 GET 请求');
    expect(prompt).toContain('禁止访问 /api/auth/tokens 与 /api/auth/verify-token');
    expect(prompt).toContain('不得在回复、日志或代码中输出完整令牌');
    expect(prompt).toContain('如果返回 401 或 403');
    expect(prompt).toContain('立即停止');
    expect(prompt).toContain('告知用户');
  });

  it('has no side effects on storage or logs when generating', () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      buildAgentConnectionPrompt('https://coffee.example.com', TOKEN);
      expect(logSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});
