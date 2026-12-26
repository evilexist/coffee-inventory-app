// Jest setup for uni-app testing
// The program object is injected by uni-automator during test execution
// This setup file ensures tests can run even without the injected object

// 接口层单元测试不读取真实凭据，统一使用固定测试密钥；模块加载时会读取该环境变量
process.env.JWT_SECRET = 'jest-test-jwt-secret';

const createMockElement = (selector) => ({
  selector,
  text: async () => 'mock text',
  attribute: async (name) => 'mock placeholder',
  tap: async () => {},
  input: async (value) => {},
  $: async (sel) => createMockElement(sel),
  $$: async (sel) => [createMockElement(sel)]
});

const createMockPage = (path) => ({
  path,
  query: {},
  waitFor: async (ms) => {
    await new Promise(resolve => setTimeout(resolve, Math.min(ms, 100)));
  },
  $: async (selector) => createMockElement(selector),
  $$: async (selector) => [createMockElement(selector), createMockElement(selector)]
});

if (typeof program === 'undefined') {
  // 标记当前运行在 mock 兜底环境：页面并未真正渲染，
  // 元素的 text()/attribute() 只能返回占位值，断言不应依赖它们。
  global.__UNI_MOCK__ = true;

  global.program = {
    reLaunch: async (url) => {
      return createMockPage(url);
    },
    navigateTo: async (url) => {
      return createMockPage(url);
    },
    switchTab: async (url) => {
      return createMockPage(url);
    },
    currentPage: async () => {
      return { path: '/pages/index/index', query: {} };
    },
    pageStack: async () => {
      return [];
    }
  };
}
