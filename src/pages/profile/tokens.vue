<template>
  <view class="page tokens-page">
    <view class="page-inner tokens-inner">
      <view class="notice-card">
        <view class="notice-head">
          <view class="notice-icon">
            <text class="notice-icon-text">i</text>
          </view>
          <text class="notice-title">令牌用于给 AI Agents 连接并查看你的数据</text>
        </view>
        <text class="notice-body">创建令牌后，你可以将它配置给 AI Agent，让 Agent 直接读取你的咖啡豆、库存、品饮记录和统计数据，不需要打开网页，也不需要提供账号密码。</text>
        <view class="notice-list">
          <view class="notice-item">
            <view class="notice-bullet"></view>
            <text class="notice-item-text">只能查看，不能修改数据</text>
          </view>
          <view class="notice-item">
            <view class="notice-bullet"></view>
            <text class="notice-item-text">明文只显示一次，请妥善保管，不要转发给他人或写入日志</text>
          </view>
          <view class="notice-item">
            <view class="notice-bullet"></view>
            <text class="notice-item-text">怀疑泄露，请立即吊销</text>
          </view>
          <view class="notice-item">
            <view class="notice-bullet"></view>
            <text class="notice-item-text">默认永不过期，除非主动吊销</text>
          </view>
        </view>
      </view>

      <view class="card create-card">
        <view class="create-head">
          <text class="create-title">创建令牌</text>
          <text class="caption">最多 20 个有效令牌</text>
        </view>
        <text class="field-label">令牌名称</text>
        <input
          class="text-input"
          v-model="nameInput"
          :disabled="creating"
          maxlength="50"
          placeholder="输入令牌名称"
          aria-label="令牌名称"
          @confirm="onCreateToken"
        />
        <view class="input-hint">
          <text>用于区分不同令牌</text>
          <text>{{ nameLength }} / 50</text>
        </view>
        <button
          class="btn btn-primary create-btn"
          :disabled="!canCreate"
          aria-label="创建令牌"
          @click="onCreateToken"
        >{{ creating ? '创建中…' : '创建令牌' }}</button>
      </view>

      <view class="section-head">
        <text class="section-title">我的令牌</text>
        <text class="caption">按创建时间倒序</text>
      </view>

      <view v-if="loading" class="state-card card">
        <text class="caption">加载中…</text>
      </view>
      <view v-else-if="loadError" class="state-card card">
        <text class="body">令牌列表加载失败</text>
        <text class="caption state-detail">{{ loadError }}</text>
        <button class="btn btn-primary state-btn" aria-label="重试加载令牌列表" @click="loadTokens">重试</button>
      </view>
      <view v-else-if="tokens.length === 0" class="state-card card">
        <text class="body">还没有令牌</text>
        <text class="caption state-detail">在上方输入名称，创建一个只读访问令牌</text>
      </view>
      <view v-else class="token-list">
        <view
          v-for="token in tokens"
          :key="token.id"
          class="token-card"
          :class="tokenCardClass(token)"
        >
          <view class="token-head">
            <text class="token-name">{{ token.name }}</text>
            <text class="badge" :class="badgeClass(token)">{{ statusLabel(token) }}</text>
          </view>
          <text class="token-prefix">{{ token.token_prefix }}…</text>
          <view class="meta-list">
            <view class="meta-row">
              <text class="meta-label">创建时间</text>
              <text class="meta-value">{{ formatDateTime(token.created_at) }}</text>
            </view>
            <view class="meta-row">
              <text class="meta-label">最近使用</text>
              <text class="meta-value">{{ formatLastUsed(token.last_used_at) }}</text>
            </view>
            <view class="meta-row">
              <text class="meta-label">有效期</text>
              <text class="meta-value">{{ formatExpiresAt(token.expires_at) }}</text>
            </view>
            <view v-if="token.revoked_at" class="meta-row">
              <text class="meta-label">吊销时间</text>
              <text class="meta-value">{{ formatDateTime(token.revoked_at) }}</text>
            </view>
          </view>
          <view class="token-footer">
            <text class="token-note">{{ footerNote(token) }}</text>
            <button
              v-if="statusOf(token) === 'active'"
              class="btn-revoke"
              :disabled="revokingId === token.id"
              :aria-label="`吊销令牌 ${token.name}`"
              @click="onRevokeToken(token)"
            >{{ revokingId === token.id ? '吊销中…' : '吊销' }}</button>
          </view>
        </view>
      </view>
    </view>

    <view v-if="showCreatedModal && createdToken" class="modal-overlay" @touchmove.stop.prevent>
      <view class="modal-card" @click.stop>
        <view class="success-icon">
          <text class="success-icon-text">✓</text>
        </view>
        <text class="modal-title">令牌已创建</text>
        <text class="modal-subtitle">请立即保存，关闭后将无法再次查看完整令牌。</text>

        <view class="token-secret">
          <view class="secret-head">
            <text class="secret-label">完整令牌</text>
            <text class="secret-once">仅显示一次</text>
          </view>
          <text class="secret-value" selectable>{{ createdToken.token }}</text>
        </view>

        <view class="modal-actions">
          <button class="btn btn-ghost modal-btn" aria-label="复制令牌" @click="onCopyToken">复制令牌</button>
          <button class="btn btn-primary modal-btn" aria-label="复制给 Agent 的连接指令" @click="onCopyAgentPrompt">复制给 Agent 的连接指令</button>
          <text class="prompt-warning">提示词包含明文令牌，只发给可信 Agent，不要转发或写入日志。</text>
        </view>

        <button class="saved-link" aria-label="我已保存" @click="closeCreatedModal">我已保存</button>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onBackPress, onHide, onShow, onUnload } from '@dcloudio/uni-app';
import { api } from '../../utils/api';
import { checkAuth } from '../../utils/auth';
import type { ApiToken, ApiTokenStatus, CreatedApiToken } from '../../types';
import { buildAgentConnectionPrompt, resolveCurrentApiBaseUrl } from '../../utils/agentPrompt';
import {
  API_TOKEN_STATUS_LABELS,
  formatShanghaiDateTime,
  formatTokenExpiresAt,
  formatTokenLastUsed,
  getApiTokenStatus
} from '../../utils/tokenDisplay';

const tokens = ref<ApiToken[]>([]);
const loading = ref(true);
const loadError = ref('');
const nameInput = ref('');
const creating = ref(false);
const createdToken = ref<CreatedApiToken | null>(null);
const showCreatedModal = ref(false);
const revokingId = ref('');

const trimmedName = computed(() => nameInput.value.trim());
const nameLength = computed(() => nameInput.value.length);
const canCreate = computed(() => trimmedName.value.length > 0 && !creating.value);

const clearPlaintext = () => {
  createdToken.value = null;
  showCreatedModal.value = false;
};

const loadTokens = async () => {
  loading.value = true;
  loadError.value = '';
  try {
    tokens.value = await api.getApiTokens();
  } catch (error: any) {
    loadError.value = error?.message || '请检查网络后重试';
  } finally {
    loading.value = false;
  }
};

onShow(() => {
  if (!checkAuth()) return;
  loadTokens();
});

onHide(() => {
  clearPlaintext();
});

onUnload(() => {
  clearPlaintext();
});

onBackPress(() => {
  // 创建成功弹层禁止返回键关闭（必须点「我已保存」或页面离开时统一清除明文）
  if (showCreatedModal.value) return true;
  return false;
});

const statusOf = (token: ApiToken): ApiTokenStatus => getApiTokenStatus(token);

const statusLabel = (token: ApiToken): string => API_TOKEN_STATUS_LABELS[statusOf(token)];

const badgeClass = (token: ApiToken): string => `badge--${statusOf(token)}`;

const tokenCardClass = (token: ApiToken): string => {
  const status = statusOf(token);
  if (status === 'revoked') return 'token-card--revoked';
  if (status === 'expired') return 'token-card--expired';
  return '';
};

const formatDateTime = (value: string | null): string => formatShanghaiDateTime(value) || '—';

const formatLastUsed = (value: string | null): string => formatTokenLastUsed(value);

const formatExpiresAt = (value: string | null): string => formatTokenExpiresAt(value);

const footerNote = (token: ApiToken): string => {
  const status = statusOf(token);
  if (status === 'revoked') return '已吊销，记录保留在列表中';
  if (status === 'expired') return '已过期，不能继续访问数据';
  return '只读令牌，不能修改数据';
};

const showToast = (title: string, icon: 'success' | 'none' = 'none') => {
  uni.showToast({ title, icon });
};

const onCreateToken = async () => {
  if (!canCreate.value) return;
  creating.value = true;
  try {
    const created = await api.createApiToken(trimmedName.value);
    nameInput.value = '';
    createdToken.value = created;
    showCreatedModal.value = true;
    await loadTokens();
  } catch (error: any) {
    const message = error?.code === 'TOKEN_LIMIT_REACHED'
      ? '有效令牌已达 20 个上限，请先吊销不再使用的令牌'
      : (error?.message || '创建失败，请稍后重试');
    showToast(message);
  } finally {
    creating.value = false;
  }
};

const onCopyToken = () => {
  const current = createdToken.value;
  if (!current?.token) {
    showToast('令牌已清除，请重新创建');
    return;
  }
  uni.setClipboardData({
    data: current.token,
    success: () => showToast('令牌已复制', 'success'),
    fail: () => showToast('复制失败，请重试')
  });
};

const onCopyAgentPrompt = () => {
  const current = createdToken.value;
  if (!current?.token) {
    showToast('令牌已清除，请重新创建');
    return;
  }
  const prompt = buildAgentConnectionPrompt(resolveCurrentApiBaseUrl(), current.token);
  uni.setClipboardData({
    data: prompt,
    success: () => showToast('连接指令已复制', 'success'),
    fail: () => showToast('复制失败，请重试')
  });
};

const closeCreatedModal = () => {
  clearPlaintext();
};

const performRevoke = async (token: ApiToken) => {
  revokingId.value = token.id;
  try {
    await api.revokeApiToken(token.id);
    showToast('令牌已吊销', 'success');
    await loadTokens();
  } catch (error: any) {
    showToast(error?.message || '吊销失败，请重试');
    if (error?.status === 404) {
      await loadTokens();
    }
  } finally {
    revokingId.value = '';
  }
};

const onRevokeToken = (token: ApiToken) => {
  if (revokingId.value) return;
  (uni as any).showModal({
    title: '吊销令牌',
    content: `确认吊销「${token.name}」吗？吊销后令牌将立即失效且无法恢复，已配置该令牌的 Agent 将无法继续读取数据。`,
    confirmText: '吊销',
    confirmColor: '#C17B6E',
    success: (res: any) => {
      if (res.confirm) performRevoke(token);
    }
  });
};
</script>

<style scoped>
.tokens-page {
  padding-bottom: calc(var(--space-3xl) + env(safe-area-inset-bottom));
}

.tokens-inner {
  max-width: 720px;
}

.notice-card {
  padding: 16px;
  margin-bottom: 16px;
  border-radius: var(--radius-lg);
  background: linear-gradient(145deg, #FFFDF9 0%, #F8F1E8 100%);
  border: 1px solid #EFE4D6;
  box-shadow: 0 2px 8px rgba(139, 90, 43, 0.05);
}

.notice-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.notice-icon {
  width: 26px;
  height: 26px;
  border-radius: 999px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(139, 90, 43, 0.1);
  color: var(--primary);
  flex-shrink: 0;
  margin-top: 1px;
}

.notice-icon-text {
  font-size: 14px;
  font-weight: 700;
  line-height: 1;
  font-family: Georgia, 'Times New Roman', serif;
}

.notice-title {
  flex: 1;
  font-size: 14.5px;
  font-weight: 700;
  line-height: 1.5;
  color: var(--text);
}

.notice-body {
  display: block;
  margin-top: 10px;
  font-size: 12.5px;
  line-height: 1.75;
  color: var(--text-muted);
}

.notice-list {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.notice-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.notice-bullet {
  width: 4px;
  height: 4px;
  margin-top: 8px;
  border-radius: 999px;
  background: var(--primary-light);
  flex-shrink: 0;
}

.notice-item-text {
  flex: 1;
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-muted);
}

.create-card {
  padding: 16px;
  margin-bottom: 22px;
}

.create-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.create-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--text);
}

.field-label {
  display: block;
  margin-bottom: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-muted);
}

.text-input {
  width: 100%;
  height: 46px;
  padding: 0 14px;
  border-radius: var(--radius-md);
  border: 1.5px solid var(--primary-light);
  background: #FFFCF8;
  color: var(--text);
  font-size: 14px;
  outline: none;
  box-shadow: 0 0 0 3px rgba(166, 124, 82, 0.1);
  box-sizing: border-box;
}

.input-hint {
  display: flex;
  justify-content: space-between;
  margin-top: 6px;
  font-size: 11px;
  color: var(--text-subtle);
}

.create-btn {
  width: 100%;
  height: 46px;
  line-height: 46px;
  margin: 14px 0 0;
  font-size: 14px;
}

.create-btn[disabled] {
  opacity: 0.5;
}

.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin: 0 4px 10px;
}

.section-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--text);
}

.state-card {
  padding: 28px 20px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.state-detail {
  display: block;
  line-height: 1.6;
}

.state-btn {
  margin-top: 8px;
  height: 40px;
  line-height: 40px;
  font-size: 13px;
}

.token-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.token-card {
  padding: 16px;
  border-radius: var(--radius-lg);
  background: var(--card);
  border: 1px solid var(--border-light);
  box-shadow: var(--shadow-sm);
}

.token-card--revoked,
.token-card--expired {
  background: #FCFBF9;
}

.token-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.token-name {
  font-size: 16px;
  font-weight: 700;
  color: var(--text);
  word-break: break-all;
}

.token-card--revoked .token-name,
.token-card--expired .token-name {
  color: var(--text-muted);
}

.badge {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  flex-shrink: 0;
}

.badge--active {
  background: #EEF4EC;
  color: #5E8057;
}

.badge--revoked {
  background: #F1ECE6;
  color: #95877C;
}

.badge--expired {
  background: #F7ECE5;
  color: #B07A5F;
}

.token-prefix {
  display: inline-block;
  margin-bottom: 12px;
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--bg-warm);
  color: var(--text-muted);
  font-family: var(--mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);
  font-size: 12px;
  letter-spacing: 0.1px;
}

.token-card--revoked .token-prefix,
.token-card--expired .token-prefix {
  color: var(--text-subtle);
}

.meta-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.meta-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  font-size: 12px;
  line-height: 1.65;
}

.meta-label {
  color: var(--text-subtle);
  flex-shrink: 0;
}

.meta-value {
  color: var(--text-muted);
  text-align: right;
}

.token-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--border-light);
}

.token-note {
  flex: 1;
  font-size: 11px;
  color: var(--text-subtle);
  line-height: 1.5;
}

.btn-revoke {
  height: 44px;
  line-height: 1;
  padding: 0 17px;
  margin: 0;
  border-radius: var(--radius-full);
  border: 1.5px solid var(--danger-light);
  background: var(--card);
  color: var(--danger);
  font-size: 13px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.btn-revoke::after,
.create-btn::after,
.modal-btn::after,
.saved-link::after {
  border: none;
}

.btn-revoke[disabled] {
  opacity: 0.6;
}

.modal-overlay {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  background: rgba(61, 50, 41, 0.52);
  z-index: 999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  box-sizing: border-box;
}

.modal-card {
  width: 100%;
  max-width: 380px;
  background: var(--card);
  border-radius: var(--radius-xl);
  padding: 22px 20px 20px;
  box-shadow: 0 14px 40px rgba(61, 50, 41, 0.24);
  box-sizing: border-box;
}

.success-icon {
  width: 46px;
  height: 46px;
  margin: 0 auto 10px;
  border-radius: 999px;
  background: #EEF4EC;
  color: #6D9165;
  display: flex;
  align-items: center;
  justify-content: center;
}

.success-icon-text {
  font-size: 24px;
  font-weight: 700;
  line-height: 1;
}

.modal-title {
  display: block;
  text-align: center;
  font-size: 18px;
  font-weight: 700;
  color: var(--text);
}

.modal-subtitle {
  display: block;
  margin-top: 6px;
  text-align: center;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-muted);
}

.token-secret {
  margin-top: 16px;
  padding: 13px 14px 14px;
  border-radius: 12px;
  background: linear-gradient(145deg, #3D3229 0%, #4B3A2C 100%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
}

.secret-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 7px;
}

.secret-label {
  font-size: 10.5px;
  color: #D4A574;
  letter-spacing: 0.4px;
}

.secret-once {
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(212, 165, 116, 0.16);
  color: #F0D6B8;
  font-size: 10px;
  line-height: 1.5;
}

.secret-value {
  display: block;
  color: #FFF8EF;
  font-family: var(--mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);
  font-size: 12.5px;
  line-height: 1.75;
  word-break: break-all;
}

.modal-actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 16px;
}

.modal-btn {
  width: 100%;
  height: 48px;
  line-height: 48px;
  margin: 0;
  font-size: 14px;
}

.prompt-warning {
  display: block;
  margin: 0 2px;
  font-size: 11.5px;
  line-height: 1.6;
  color: #A07A5C;
  text-align: center;
}

.saved-link {
  width: 100%;
  height: 44px;
  line-height: 44px;
  margin: 10px 0 0;
  padding: 0;
  border: 0;
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--primary);
  font-size: 13.5px;
  font-weight: 600;
}
</style>
