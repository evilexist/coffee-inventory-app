// 认证工具

const TOKEN_KEY = 'auth_token';
const USER_KEY = 'user_info';
const REMEMBER_KEY = 'auth_remember';
const EXPIRES_AT_KEY = 'auth_expires_at';

type AuthUser = { id: string; username: string; display_name: string };

// 保存登录态（token、用户信息、是否记住我、过期时间）
export function saveAuth(
  token: string,
  user: AuthUser,
  rememberMe: boolean,
  expiresInSeconds?: number
): void {
  uni.setStorageSync(TOKEN_KEY, token);
  // 统一存 JSON 字符串，避免 H5 / 小程序对对象序列化行为不一致
  uni.setStorageSync(USER_KEY, JSON.stringify(user));
  uni.setStorageSync(REMEMBER_KEY, rememberMe);

  if (typeof expiresInSeconds === 'number' && expiresInSeconds > 0) {
    uni.setStorageSync(EXPIRES_AT_KEY, Date.now() + expiresInSeconds * 1000);
  } else {
    uni.removeStorageSync(EXPIRES_AT_KEY);
  }
}

// 检查是否已登录（存在 token 且未过期）
export function isLoggedIn(): boolean {
  const token = uni.getStorageSync(TOKEN_KEY);
  if (!token) return false;

  const expiresAt = Number(uni.getStorageSync(EXPIRES_AT_KEY) || 0);
  // 兼容旧版本登录态：没有过期时间时仅以 token 是否存在为准（由后端 401 兜底）
  if (expiresAt > 0 && Date.now() >= expiresAt) {
    clearAuth();
    return false;
  }

  return true;
}

// 登录时是否勾选了「记住我」（旧数据缺省视为已勾选，保持原有 30 天免登录体验）
export function isRemembered(): boolean {
  const value = uni.getStorageSync(REMEMBER_KEY);
  if (value === '' || value === undefined || value === null) return true;
  return value === true || value === 'true';
}

// 获取当前用户信息
export function getCurrentUser(): AuthUser | null {
  try {
    const raw = uni.getStorageSync(USER_KEY);
    if (!raw) return null;
    if (typeof raw === 'string') return JSON.parse(raw);
    return raw as AuthUser;
  } catch (error) {
    console.error('获取用户信息失败:', error);
    return null;
  }
}

// 获取认证token
export function getAuthToken(): string | null {
  return uni.getStorageSync(TOKEN_KEY) || null;
}

// 清除认证信息
export function clearAuth(): void {
  uni.removeStorageSync(TOKEN_KEY);
  uni.removeStorageSync(USER_KEY);
  uni.removeStorageSync(REMEMBER_KEY);
  uni.removeStorageSync(EXPIRES_AT_KEY);
}

// 跳转到登录页
export function redirectToLogin(): void {
  const uniApp = uni as any;
  uniApp.redirectTo({
    url: '/pages/login/index'
  });
}

// 检查认证状态，如果未登录则跳转到登录页
export function checkAuth(): boolean {
  if (!isLoggedIn()) {
    redirectToLogin();
    return false;
  }
  return true;
}

// 退出登录
export function logout(): void {
  clearAuth();
  redirectToLogin();
}
