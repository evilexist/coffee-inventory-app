<template>
  <view class="page">
    <view class="page-inner">
      <view class="header">
        <view class="header-left">
          <text class="h1"><image class="logo" src="/static/logo_coffee_box.png" mode="aspectFit" style="display: inline-block; width:36px; height:36px; vertical-align: middle;"></image> 咖啡盒</text>
        </view>
        <view class="header-actions">
          <button class="btn btn-primary" @click="goToAdd" aria-label="新增咖啡豆">新增豆子</button>
        </view>
      </view>

      <view class="overview-bar card" role="group" :aria-label="overviewAriaLabel">
        <text class="overview-icon" aria-hidden="true">🫘</text>
        <text class="overview-text">
          <text class="overview-label">在喝 </text><text class="overview-num">{{ activeDisplay }}</text><text class="overview-label"> 支，总库存 </text><text class="overview-num">{{ stockDisplay }}</text><text class="overview-label">g，约 </text><text class="overview-num">{{ cupsDisplay }}</text><text class="overview-label"> 杯</text><text class="overview-sep"> / </text><text class="overview-total-label">总计 </text><text class="overview-total-num">{{ beanDisplay }}</text><text class="overview-total-label"> 支</text>
        </text>
      </view>

      <scroll-view 
        scroll-y 
        class="bean-list" 
        aria-label="咖啡豆列表"
        @scrolltolower="loadMoreBeans"
        :lower-threshold="100"
      >
        <view v-if="beans.length === 0 && !loading" class="empty-state">
          <text class="body">暂无咖啡豆</text>
          <view style="margin-top: 16px">
            <button class="btn btn-primary" @click="goToAdd" aria-label="去添加咖啡豆">去添加</button>
          </view>
        </view>
        <view
          v-for="bean in beans"
          :key="bean.id"
          class="bean-card card"
          :class="{ 'bean-card--empty': (bean.stock ?? 0) === 0 }"
          role="button"
          :aria-label="`打开 ${bean.name} 的快捷操作`"
          @click="openActions(bean)"
        >
          <view class="bean-info">
            <text class="title">{{ bean.name }}</text>
            <text class="bean-meta text-muted">{{ getBeanMeta(bean) }}</text>
            <text v-if="getBeanBatchMeta(bean)" class="bean-submeta caption">{{ getBeanBatchMeta(bean) }}</text>
            <view v-if="getFlavorTags(bean).length" class="flavor-tags" aria-label="风味标签">
              <text v-for="tag in getFlavorTags(bean)" :key="tag" class="flavor-tag">{{ tag }}</text>
            </view>
          </view>
          <view class="bean-stock" aria-label="库存克重">
            <text class="stock-num">{{ bean.stock }}</text>
            <text class="unit">g</text>
          </view>
        </view>
        
        <view v-if="loading" class="loading-indicator">
          <text class="caption">加载中...</text>
        </view>
        
        <view v-if="!hasMore && beans.length > 0" class="no-more-indicator">
          <text class="caption">已加载全部</text>
        </view>
      </scroll-view>
    </view>

    <view v-if="showActions" class="sheet-overlay" @click="closeActions" aria-label="快捷操作面板遮罩">
      <view class="sheet" @click.stop aria-label="快捷操作面板">
        <view class="sheet-header">
          <!-- #ifdef H5 -->
          <span class="sheet-span-block">
            <span class="sheet-span-title">{{ activeBean?.name }}</span>
            <span class="sheet-span-meta">{{ activeBean ? getSheetSummarySpan(activeBean) : '' }}</span>
            <view v-if="activeBean && getFlavorTags(activeBean).length" class="sheet-flavor-tags" aria-label="风味标签">
              <text v-for="tag in getFlavorTags(activeBean!)" :key="tag" class="flavor-tag">{{ tag }}</text>
            </view>
            <span v-if="activeBean?.description?.trim()" class="sheet-span-meta">备注： {{ activeBean.description.trim() }}</span>
            <span v-if="activeBean && getBeanPriceDetail(activeBean)" class="sheet-span-meta">
              {{ activeBean ? getBeanPriceDetail(activeBean) : '' }}
            </span>
          </span>
          <span class="sheet-span-actions">
            <span class="sheet-span-action" role="button" tabindex="0" @click="closeActions">关闭</span>
          </span>
          <!-- #endif -->

          <!-- #ifndef H5 -->
          <view>
            <text class="title">{{ activeBean?.name }}</text>
            <text v-if="activeBean ? getSheetSummarySpan(activeBean) : ''" class="caption" style="margin-top: 4px; display: block">
              {{ activeBean ? getSheetSummarySpan(activeBean) : '' }}
            </text>
            <view v-if="activeBean && getFlavorTags(activeBean).length" class="sheet-flavor-tags" style="margin-top: 4px" aria-label="风味标签">
              <text v-for="tag in getFlavorTags(activeBean!)" :key="tag" class="flavor-tag">{{ tag }}</text>
            </view>
            <text v-if="activeBean?.description?.trim()" class="caption" style="margin-top: 4px; display: block">
              备注： {{ activeBean.description.trim() }}
            </text>
            <text v-if="activeBean && getBeanPriceDetail(activeBean)" class="caption" style="margin-top: 4px; display: block">
              {{ activeBean ? getBeanPriceDetail(activeBean) : '' }}
            </text>
          </view>
          <view class="sheet-header-actions">
            <button class="btn btn-ghost" @click="closeActions" aria-label="关闭快捷操作">关闭</button>
          </view>
          <!-- #endif -->
        </view>

        <view class="sheet-grid">
          <button class="btn btn-primary" @click="handleStock(activeBean!, 'IN')" aria-label="入库">入库</button>
          <button
            class="btn btn-ghost"
            :disabled="(activeBean?.stock ?? 0) <= 0"
            @click="handleStock(activeBean!, 'OUT')"
            aria-label="出库"
          >
            出库
          </button>
          <button class="btn btn-ghost" @click="goToTasting(activeBean!)" aria-label="查看品饮记录">品饮记录</button>
          <button class="btn btn-ghost" @click="goToLogs(activeBean!)" aria-label="查看出入库记录">出入库记录</button>
        </view>

        <view class="sheet-footer">
          <text class="caption">删除后豆子将从库存移除，相关记录将保留。</text>
          <button class="btn btn-danger-ghost" @click="deleteBean(activeBean!.id)" aria-label="删除咖啡豆">
            删除豆子
          </button>
        </view>
      </view>
    </view>

    <view v-if="showInModal" class="modal-overlay" @click="closeInModal" aria-label="入库弹窗遮罩">
      <view class="modal-content" @click.stop aria-label="入库弹窗">
        <text class="modal-title">入库</text>
        <text class="caption" style="margin-top: 6px; display: block">{{ inBean ? inBean.name : '' }}</text>

        <view class="modal-form">
          <view class="form-group">
            <text class="label">烘焙日期</text>
            <view class="picker-container" aria-label="烘焙日期选择">
              <picker mode="date" :value="inRoastDate" @change="onInRoastDateChange">
                <view class="picker">
                  {{ inRoastDate || '请选择烘焙日期' }}
                </view>
              </picker>
            </view>
          </view>

          <view class="form-group">
            <text class="label">入库重量</text>
            <view class="input-with-suffix">
              <input class="input" type="number" v-model="inAmount" placeholder="例如：250" aria-label="入库重量（克）" />
              <text class="suffix">g</text>
            </view>
          </view>
        </view>

        <view class="modal-actions">
          <button class="btn btn-ghost" @click="closeInModal" aria-label="取消入库">取消</button>
          <button class="btn btn-primary" @click="confirmIn" aria-label="确认入库">确认入库</button>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { CoffeeBean, InventoryLog } from '../../types';
import { storage, localCache } from '../../utils/storage';
import { api } from '../../utils/api';
import { onShow } from '@dcloudio/uni-app';
import { checkAuth } from '../../utils/auth';
import { generateId } from '../../utils/common';
import {
  cupsFromStock,
  resolveActiveBeans,
  resolveStockGrams,
  sumCountryBeans
} from '../../utils/stats.js';

const beans = ref<CoffeeBean[]>([]);
const showActions = ref(false);
const activeBean = ref<CoffeeBean | null>(null);
const showInModal = ref(false);
const inBean = ref<CoffeeBean | null>(null);
const inRoastDate = ref('');
const inAmount = ref('');

// 分页相关状态
const loading = ref(false);
const hasMore = ref(true);
const currentPage = ref(1);
const PAGE_LIMIT = 20;

// 概览口径与统计页对齐：豆子数用接口 total，总库存/在喝支数用 /api/stats 的 countries 汇总；
// 无法确定时显示「—」，仅在确认已加载全部豆子（!hasMore）时才回退列表计数，避免把部分列表或缺失字段显示为 0。
const beanTotal = ref<number | null>(null);
const stockTotal = ref<number | null>(null);
const activeTotal = ref<number | null>(null);

const activeDisplay = computed(() =>
  activeTotal.value === null ? '—' : String(Math.max(0, Math.round(activeTotal.value)))
);
const stockDisplay = computed(() => {
  if (stockTotal.value === null) return '—';
  const n = Number(stockTotal.value);
  return Number.isFinite(n) ? String(Math.max(0, Math.round(n))) : '—';
});
const cupsDisplay = computed(() =>
  stockTotal.value === null ? '—' : String(cupsFromStock(stockTotal.value))
);
const beanDisplay = computed(() =>
  beanTotal.value === null ? '—' : String(Math.max(0, Math.round(beanTotal.value)))
);
const overviewAriaLabel = computed(() => {
  const active = activeTotal.value === null ? '未知' : activeDisplay.value;
  const stock = stockTotal.value === null ? '未知' : stockDisplay.value;
  const cups = stockTotal.value === null ? '未知' : cupsDisplay.value;
  const total = beanTotal.value === null ? '未知' : beanDisplay.value;
  return `在喝 ${active} 支，总库存 ${stock} 克，约 ${cups} 杯，总计 ${total} 支`;
});

const applyListOverviewFallback = () => {
  if (hasMore.value) return;
  stockTotal.value = resolveStockGrams(null, beans.value, true);
  activeTotal.value = resolveActiveBeans(null, beans.value, true);
};

const refreshTotals = async () => {
  try {
    const countries = await api.getStats('countries');
    if (!Array.isArray(countries)) throw new Error('统计接口返回格式异常');
    beanTotal.value = sumCountryBeans(countries);
    stockTotal.value = resolveStockGrams(countries, beans.value, !hasMore.value);
    activeTotal.value = resolveActiveBeans(countries, beans.value, !hasMore.value);
  } catch (error) {
    console.warn('统计汇总失败，概览使用已加载列表回退:', error);
    stockTotal.value = resolveStockGrams(null, beans.value, !hasMore.value);
    activeTotal.value = resolveActiveBeans(null, beans.value, !hasMore.value);
  }
};

const loadData = async () => {
  loading.value = true;
  try {
    currentPage.value = 1;
    const result = await storage.getBeans(1, PAGE_LIMIT);
    beans.value = result.data;
    beanTotal.value = result.pagination.total;
    hasMore.value = result.pagination.hasMore;
  } catch (error) {
    console.error('Failed to load beans:', error);
    const cached = localCache.getBeans();
    beans.value = cached.slice(0, PAGE_LIMIT);
    beanTotal.value = cached.length;
    hasMore.value = cached.length > PAGE_LIMIT;
  } finally {
    loading.value = false;
  }
  applyListOverviewFallback();
  await refreshTotals();
};

const loadMoreBeans = async () => {
  if (loading.value || !hasMore.value) return;
  
  loading.value = true;
  try {
    const nextPage = currentPage.value + 1;
    const result = await storage.getBeans(nextPage, PAGE_LIMIT);
    
    if (result.data.length > 0) {
      beans.value = [...beans.value, ...result.data];
      currentPage.value = nextPage;
      hasMore.value = result.pagination.hasMore;
    } else {
      hasMore.value = false;
    }
    if (!hasMore.value && (stockTotal.value === null || activeTotal.value === null)) {
      applyListOverviewFallback();
    }
  } catch (error) {
    console.error('Failed to load more beans:', error);
    hasMore.value = false;
  } finally {
    loading.value = false;
  }
};

onMounted(() => {
  // 检查认证状态
  if (!checkAuth()) {
    return;
  }
  loadData();
});

// Refresh data when coming back to this page
onShow(() => {
  // 检查认证状态
  if (!checkAuth()) {
    return;
  }
  loadData();
});

const goToAdd = () => {
  uni.navigateTo({
    url: '/pages/beans/add'
  });
};

const openActions = (bean: CoffeeBean) => {
  activeBean.value = bean;
  showActions.value = true;
};

const closeActions = () => {
  showActions.value = false;
  activeBean.value = null;
};

const getSheetSummarySpan = (bean: CoffeeBean) => {
  const parts: string[] = [];
  const brandRoaster = (bean.brandRoaster || '').trim();
  const originCountry = (bean.originCountry || '').trim();
  const originRegion = (bean.originRegion || '').trim();
  const producer = (bean.producer || '').trim();
  const process = (bean.process || '').trim();
  const variety = (bean.variety || '').trim();
  const altitude = (bean.altitude || '').trim();

  if (brandRoaster) parts.push(brandRoaster);
  if (originCountry) parts.push(originCountry);
  if (originRegion) parts.push(originRegion);
  if (producer) parts.push(producer);
  if (process) parts.push(process);
  if (variety) parts.push(variety);
  if (altitude) parts.push(`种植海拔 ${altitude}`);
  return parts.join(' · ');
};

const getBeanMeta = (bean: CoffeeBean) => {
  const parts: string[] = [];
  const brandRoaster = (bean.brandRoaster || '').trim();
  const originCountry = (bean.originCountry || '').trim();
  const originRegion = (bean.originRegion || '').trim();
  const process = (bean.process || '').trim();
  const variety = (bean.variety || '').trim();

  if (brandRoaster) parts.push(brandRoaster);
  if (originCountry) parts.push(originCountry);
  if (originRegion) parts.push(originRegion);
  if (process) parts.push(process);
  if (variety) parts.push(variety);
  return parts.length ? parts.join(' · ') : '未填写基础信息';
};


const getRoastingDays = (roastDate: string): number | null => {
  if (!roastDate) return null;
  const roast = new Date(roastDate);
  const today = new Date();
  roast.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);
  const diff = Math.floor((today.getTime() - roast.getTime()) / (1000 * 60 * 60 * 24));
  return diff >= 0 ? diff : null;
};

const getRoastingStageIcon = (roastDate: string): string => {
  const days = getRoastingDays(roastDate);
  if (days === null) return '';
  if (days < 7) return '🟡';
  if (days <= 30) return '🟢';
  if (days <= 60) return '🟠';
  return '🔴';
};

// 每克价格只依赖建豆时存下的 initialWeight，不再回推出入库记录
const getBeanPrice = (bean: CoffeeBean) => {
  const price = typeof bean.referencePrice === 'number' ? bean.referencePrice : undefined;
  const weight =
    typeof bean.initialWeight === 'number' && bean.initialWeight > 0 ? bean.initialWeight : undefined;
  return { price, weight };
};

const getBeanPriceMeta = (bean: CoffeeBean) => {
  const { price, weight } = getBeanPrice(bean);
  if (price === undefined) return '';
  if (weight === undefined) return `参考价 ${price} 元`;
  return `每克价格 ${(price / weight).toFixed(2)}元/g`;
};

const getBeanPriceDetail = (bean: CoffeeBean) => {
  const { price, weight } = getBeanPrice(bean);
  if (price === undefined) return '';
  if (weight === undefined) return `参考价 ${price} 元`;
  return `参考价 ${price} 元 / ${weight} 克 · 每克 ${(price / weight).toFixed(2)} 元/g`;
};

const getBeanBatchMeta = (bean: CoffeeBean) => {
  const parts: string[] = [];
  const roastLevel = (bean.roastLevel || '').trim();
  const roastDate = (bean.roastDate || '').trim();

  if (roastDate) {
    const stageIcon = (bean.stock ?? 0) > 0 ? getRoastingStageIcon(roastDate) : '';
    const roastDateText = stageIcon ? `${stageIcon} ${roastDate}烘焙` : `${roastDate}烘焙`;
    parts.push(roastDateText);
  }
  if (roastLevel) {
    const agtronDisplay = bean.agtron !== undefined && bean.agtron !== null ? `#${bean.agtron}` : '';
    parts.push(agtronDisplay ? `${roastLevel}${agtronDisplay}` : roastLevel);
  }
  const priceMeta = getBeanPriceMeta(bean);
  if (priceMeta) parts.push(priceMeta);
  return parts.join(' · ');
};

// 将风味描述字符串按常见标点拆分为 tag 列表
const FLAVOR_SPLIT_RE = /[、,，;；/|·\s]+/;
const getFlavorTags = (bean: CoffeeBean): string[] => {
  const raw = (bean.flavorNotes || '').trim();
  if (!raw) return [];
  return raw
    .split(FLAVOR_SPLIT_RE)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
};

const goToLogs = (bean: CoffeeBean) => {
  closeActions();
  uni.setStorageSync('TARGET_BEAN_ID', bean.id);
  uni.navigateTo({
    url: '/pages/inventory/log'
  });
};

const goToTasting = (bean: CoffeeBean) => {
  closeActions();
  uni.setStorageSync('TARGET_BEAN_ID', bean.id);
  uni.switchTab({
    url: '/pages/tasting/record'
  });
};

const handleStock = (bean: CoffeeBean, type: 'IN' | 'OUT') => {
  closeActions();
  if (type === 'IN') {
    openInModal(bean);
    return;
  }
  if (type === 'OUT' && (bean.stock ?? 0) <= 0) {
    uni.showToast({ title: '库存为0，无法出库', icon: 'none' });
    return;
  }
  (uni as any).showModal({
    title: '出库',
    content: '',
    editable: true,
    placeholderText: '请输入重量(g)',
    success: async (res: any) => {
      if (res.confirm && res.content) {
        const amount = parseFloat(res.content);
        if (!Number.isFinite(amount) || amount <= 0) {
          uni.showToast({ title: '请输入大于0的数字', icon: 'none' });
          return;
        }

        try {
          // 由后端在单个事务中同时完成扣库存和写出库记录，避免双扣减
          await api.createLog({
            id: generateId('log'),
            beanId: bean.id,
            type: 'OUT',
            amount,
            date: new Date().toISOString()
          } as InventoryLog);

          uni.showToast({ title: '出库成功', icon: 'success' });
          loadData();
        } catch (error: any) {
          console.error('出库失败:', error);
          if (error?.code === 'INSUFFICIENT_STOCK') {
            const currentStock = error?.details?.stock;
            uni.showToast({
              title: `库存不足，当前库存：${currentStock ?? 0}`,
              icon: 'none'
            });
            return;
          }
          uni.showToast({ title: error?.message || '出库失败', icon: 'none' });
        }
      }
    }
  });
};

const openInModal = (bean: CoffeeBean) => {
  inBean.value = bean;
  inRoastDate.value = '';
  inAmount.value = '';
  showInModal.value = true;
};

const closeInModal = () => {
  showInModal.value = false;
  inBean.value = null;
  inRoastDate.value = '';
  inAmount.value = '';
};

const onInRoastDateChange = (e: any) => {
  inRoastDate.value = e.detail.value;
};

const confirmIn = async () => {
  if (!inBean.value) return;
  const roastDate = inRoastDate.value.trim();
  const amountRaw = String(inAmount.value ?? '').trim();
  const amount = Number(amountRaw);

  if (!roastDate) {
    uni.showToast({ title: '请填写烘焙日期', icon: 'none' });
    return;
  }

  if (!amountRaw || !Number.isFinite(amount) || amount <= 0) {
    uni.showToast({ title: '请输入大于0的重量', icon: 'none' });
    return;
  }

  try {
    const logResult = await storage.createLog({
      id: generateId('log'),
      beanId: inBean.value.id,
      type: 'IN',
      amount,
      date: new Date().toISOString(),
      roastDate
    });

    if (!logResult.success) {
      uni.showToast({ title: logResult.error || '入库失败', icon: 'none' });
      return;
    }

    uni.showToast({ title: '入库成功' });
    closeInModal();
    loadData();
  } catch (error) {
    console.error('入库失败:', error);
    uni.showToast({ title: '入库失败', icon: 'none' });
  }
};

const deleteBean = (id: string) => {
  closeActions();
  uni.showModal({
    title: '确认删除',
    content: '确定要删除这款咖啡豆吗？相关记录将保留。',
    success: async (res) => {
      if (res.confirm) {
        const result = await storage.deleteBean(id);
        if (result.success) {
          uni.showToast({ title: '删除成功', icon: 'success' });
          loadData();
        } else {
          uni.showToast({ title: result.error || '删除失败', icon: 'none' });
        }
      }
    }
  });
};
</script>

<style scoped>
.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: var(--space-xl);
  gap: var(--space-md);
  padding-bottom: var(--space-lg);
  border-bottom: 1px solid var(--border-light);
}

.header-left {
  min-width: 0;
}

.header-actions {
  display: flex;
  gap: var(--space-sm);
  align-items: center;
  flex-shrink: 0;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.overview-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 9px 12px;
  margin-bottom: var(--space-lg);
  min-width: 0;
  background: linear-gradient(135deg, var(--card) 0%, var(--bg-warm) 100%);
  border: 1px solid var(--border-light);
}

.overview-icon {
  flex-shrink: 0;
  font-size: 16px;
  line-height: 1;
}

.overview-text {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  font-size: clamp(8px, calc((100vw - 92px) / 27), 14px);
  line-height: 1.5;
  color: var(--text-muted);
}

.overview-label,
.overview-total-label {
  font-size: 1em;
  color: var(--text-muted);
}

.overview-num {
  font-size: 1.35em;
  font-weight: 700;
  line-height: 1.1;
  color: var(--primary);
  font-variant-numeric: tabular-nums;
}

.overview-sep {
  color: var(--text-subtle);
}

.overview-total-label,
.overview-total-num {
  color: var(--text-subtle);
}

.overview-total-num {
  font-size: 1.2em;
  font-weight: 600;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}

@media (max-width: 340px) {
  .overview-bar {
    gap: 4px;
    padding: 8px 10px;
  }

  .overview-icon {
    font-size: 14px;
  }

  .overview-text {
    letter-spacing: -0.1px;
  }
}

.bean-list {
  height: calc(100vh - 174px);
}

.loading-indicator,
.no-more-indicator {
  padding: var(--space-lg);
  text-align: center;
  color: var(--text-subtle);
}

.loading-indicator {
  animation: pulse 1.5s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}

.bean-card {
  padding: var(--space-lg);
  margin-bottom: var(--space-md);
  display: flex;
  justify-content: space-between;
  align-items: center;
  cursor: pointer;
  transition: all var(--transition-normal);
}

.bean-card--empty {
  opacity: 0.8;
  border-left: 3px solid #d9d9d9;
}

.bean-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-md);
}

.bean-card:active {
  transform: translateY(0);
}

.bean-info {
  min-width: 0;
  flex: 1;
}

.bean-meta {
  font-size: var(--font-size-md);
  margin-top: var(--space-xs);
  display: block;
  color: var(--text-muted);
}

.bean-submeta {
  display: block;
  margin-top: var(--space-xs);
  color: var(--text-subtle);
}

.flavor-tags {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
  margin-top: var(--space-sm);
}

.sheet-flavor-tags {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
  margin-top: var(--space-xs);
}

.flavor-tag {
  display: inline-flex;
  align-items: center;
  padding: 2px var(--space-sm);
  font-size: var(--font-size-xs);
  line-height: 1.6;
  color: var(--primary);
  background: var(--bg-warm);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-full);
  white-space: nowrap;
}

.bean-stock {
  text-align: right;
  margin-left: var(--space-md);
  padding-left: var(--space-md);
  border-left: 1px solid var(--border-light);
}

.stock-num {
  font-size: var(--font-size-2xl);
  font-weight: 700;
  color: var(--primary);
  letter-spacing: -0.5px;
}

.unit {
  font-size: var(--font-size-xs);
  color: var(--text-subtle);
  margin-left: 2px;
  font-weight: 500;
}

/* 底部弹出面板 */
.sheet-overlay {
  position: fixed;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  background: rgba(61, 50, 41, 0.4);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding: var(--space-md);
  padding-bottom: calc(var(--space-md) + env(safe-area-inset-bottom) + 56px);
  z-index: 200;
}

.sheet {
  width: 100%;
  max-width: 960px;
  background: var(--card);
  border-radius: var(--radius-xl) var(--radius-xl) 0 0;
  padding: var(--space-xl);
  box-shadow: var(--shadow-lg);
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 24px - env(safe-area-inset-bottom) - 56px);
  animation: slideUp 0.3s ease;
}

@keyframes slideUp {
  from {
    transform: translateY(100%);
    opacity: 0;
  }
  to {
    transform: translateY(0);
    opacity: 1;
  }
}

.sheet-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-md);
  margin-bottom: var(--space-lg);
  padding-bottom: var(--space-md);
  border-bottom: 1px solid var(--border-light);
}

.sheet-header-actions {
  display: flex;
  gap: var(--space-sm);
  align-items: center;
}

.sheet-span-block {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.sheet-span-title {
  font-size: var(--font-size-xl);
  font-weight: 600;
  color: var(--text);
}

.sheet-span-meta {
  display: block;
  margin-top: var(--space-xs);
  font-size: var(--font-size-sm);
  color: var(--text-subtle);
  line-height: 1.5;
  word-break: break-word;
}

.sheet-span-actions {
  display: inline-flex;
  align-items: center;
}

.sheet-span-action {
  font-size: var(--font-size-sm);
  color: var(--text-muted);
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-full);
  border: 1px solid var(--border);
  background: var(--card);
  transition: all var(--transition-fast);
}

.sheet-span-action:hover {
  background: var(--bg-warm);
  border-color: var(--primary-light);
}

.sheet-body {
  flex: 1;
  margin-top: var(--space-md);
  margin-bottom: var(--space-md);
}

.text-block {
  background: var(--bg);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-md);
  padding: var(--space-md);
}

.sheet-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-md);
}

@media (max-width: 380px) {
  .sheet-grid {
    grid-template-columns: 1fr;
  }
}

.sheet-grid .btn[disabled] {
  opacity: 0.5;
  cursor: not-allowed;
}

.sheet-footer {
  margin-top: var(--space-lg);
  border-top: 1px solid var(--border-light);
  padding-top: var(--space-lg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-md);
}

.sheet-footer .caption {
  flex: 1;
  line-height: 1.5;
}

/* 弹窗 */
.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(61, 50, 41, 0.5);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 220;
  padding: var(--space-md);
}

.modal-content {
  width: 100%;
  max-width: 560px;
  background: var(--card);
  border-radius: var(--radius-xl);
  padding: var(--space-xl);
  box-shadow: var(--shadow-lg);
  animation: fadeIn 0.25s ease;
}

@keyframes fadeIn {
  from {
    opacity: 0;
    transform: scale(0.95);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

.modal-title {
  display: block;
  font-size: var(--font-size-xl);
  font-weight: 700;
  color: var(--text);
}

.modal-form {
  margin-top: var(--space-lg);
}

.modal-actions {
  display: flex;
  gap: var(--space-md);
  justify-content: flex-end;
  margin-top: var(--space-xl);
}

.form-group {
  margin-bottom: var(--space-lg);
}

.label {
  display: block;
  margin-bottom: var(--space-sm);
  font-size: var(--font-size-md);
  color: var(--text);
  font-weight: 600;
}

.input {
  background: var(--bg);
  padding: var(--space-md);
  border-radius: var(--radius-md);
  width: 100%;
  box-sizing: border-box;
  font-size: var(--font-size-md);
  display: block;
  border: 1.5px solid var(--border);
  height: 48px;
  transition: all var(--transition-fast);
}

.input:focus {
  border-color: var(--primary-light);
  background: var(--card);
  box-shadow: 0 0 0 3px rgba(139, 90, 43, 0.1);
}

.picker-container {
  background: var(--bg);
  border-radius: var(--radius-md);
  border: 1.5px solid var(--border);
  transition: all var(--transition-fast);
}

.picker-container:focus-within {
  border-color: var(--primary-light);
  background: var(--card);
  box-shadow: 0 0 0 3px rgba(139, 90, 43, 0.1);
}

.picker {
  min-height: 48px;
  display: flex;
  align-items: center;
  padding: 0 var(--space-md);
  font-size: var(--font-size-md);
}

.input-with-suffix {
  position: relative;
}

.suffix {
  position: absolute;
  right: var(--space-md);
  top: 50%;
  transform: translateY(-50%);
  font-size: var(--font-size-sm);
  color: var(--text-subtle);
  font-weight: 500;
}
</style>
