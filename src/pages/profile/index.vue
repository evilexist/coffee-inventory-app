<template>
  <view class="page">
    <view class="page-inner">
      <view class="identity card">
        <image class="avatar" src="/static/default-avatar.png" mode="aspectFit" aria-label="默认头像"></image>
        <view class="identity-text">
          <text class="name">{{ displayName }}</text>
          <text v-if="showUsernameLine" class="username caption">{{ username }}</text>
        </view>
      </view>

      <text class="group-title">数据</text>
      <view class="card menu">
        <view
          class="menu-row"
          role="button"
          aria-label="导出 JSON 备份"
          :class="{ 'menu-row--disabled': exporting }"
          @click="onExport('json')"
        >
          <text class="menu-icon">📄</text>
          <text class="menu-label">导出 JSON（备份）</text>
          <text class="menu-arrow">›</text>
        </view>
        <view class="menu-divider"></view>
        <view
          class="menu-row"
          role="button"
          aria-label="导出 Markdown"
          :class="{ 'menu-row--disabled': exporting }"
          @click="onExport('markdown')"
        >
          <text class="menu-icon">📝</text>
          <text class="menu-label">导出 Markdown（可阅读）</text>
          <text class="menu-arrow">›</text>
        </view>
      </view>

      <button class="btn logout-btn" @click="onLogout" aria-label="退出登录">退出登录</button>

      <text class="version caption">Coffee Box v{{ version }}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { checkAuth, clearAuth, getCurrentUser } from '../../utils/auth';
import { exportDataToFile } from '../../utils/export';
import pkg from '../../../package.json';

type AuthUser = { id: string; username: string; display_name: string };

const version = ref(pkg.version);
const user = ref<AuthUser | null>(null);
const exporting = ref(false);

const displayName = computed(() => {
  const name = (user.value?.display_name || '').trim();
  if (name) return name;
  const account = (user.value?.username || '').trim();
  return account || 'Coffee Box 用户';
});

const username = computed(() => (user.value?.username || '').trim());

const showUsernameLine = computed(() => {
  const account = username.value;
  return Boolean(account) && account !== displayName.value;
});

const refreshUser = () => {
  user.value = getCurrentUser();
};

onShow(() => {
  if (!checkAuth()) return;
  refreshUser();
});

const runExport = async (format: 'json' | 'markdown') => {
  exporting.value = true;
  try {
    await exportDataToFile(format);
    uni.showToast({ title: '已导出', icon: 'none' });
  } catch (error) {
    console.error('导出失败:', error);
    uni.showToast({ title: '导出失败，请重试', icon: 'none' });
  } finally {
    exporting.value = false;
  }
};

const onExport = (format: 'json' | 'markdown') => {
  if (exporting.value) return;
  const isJson = format === 'json';
  (uni as any).showModal({
    title: isJson ? '导出 JSON 备份' : '导出 Markdown',
    content: isJson
      ? '将导出全部咖啡豆、出入库与品饮记录，文件会下载到本机。确认导出？'
      : '将生成可阅读的 Markdown 文件，包含全部记录并下载到本机。确认导出？',
    confirmText: '导出',
    confirmColor: '#8B5A2B',
    success: (res: any) => {
      if (!res.confirm) return;
      runExport(format);
    }
  });
};

const onLogout = () => {
  (uni as any).showModal({
    title: '退出登录',
    content: '确定要退出登录吗？',
    confirmText: '退出',
    confirmColor: '#8B5A2B',
    success: (res: any) => {
      if (!res.confirm) return;
      clearAuth();
      (uni as any).reLaunch({ url: '/pages/login/index' });
    }
  });
};
</script>

<style scoped>
.page {
  padding-bottom: calc(var(--space-3xl) + env(safe-area-inset-bottom) + 56px);
}

.identity {
  display: flex;
  align-items: center;
  gap: var(--space-lg);
  padding: var(--space-lg);
  margin-bottom: var(--space-xl);
}

.avatar {
  width: 64px;
  height: 64px;
  border-radius: var(--radius-full);
  background: var(--bg-warm);
  flex-shrink: 0;
}

.identity-text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.name {
  font-size: 20px;
  font-weight: 700;
  color: var(--text);
  line-height: 1.2;
}

.username {
  color: var(--text-subtle);
  word-break: break-all;
}

.group-title {
  display: block;
  margin: 0 0 var(--space-sm) var(--space-xs);
  font-size: var(--font-size-sm);
  color: var(--text-muted);
  font-weight: 600;
}

.menu {
  padding: 0 var(--space-lg);
  margin-bottom: var(--space-xl);
}

.menu-row {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  height: 56px;
  cursor: pointer;
}

.menu-row--disabled {
  opacity: 0.5;
  pointer-events: none;
}

.menu-icon {
  font-size: var(--font-size-lg);
  width: 22px;
  text-align: center;
}

.menu-label {
  flex: 1;
  font-size: var(--font-size-md);
  color: var(--text);
}

.menu-arrow {
  color: var(--text-subtle);
  font-size: var(--font-size-lg);
}

.menu-divider {
  height: 1px;
  background: var(--border-light);
}

.logout-btn {
  width: 100%;
  height: 52px;
  background: var(--card);
  color: var(--primary);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  font-size: var(--font-size-md);
  font-weight: 600;
}

.logout-btn:active {
  background: var(--card-hover);
}

.version {
  display: block;
  text-align: center;
  margin-top: var(--space-3xl);
  color: var(--text-subtle);
}
</style>
