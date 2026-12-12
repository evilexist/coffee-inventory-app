<template>
  <view class="page">
    <view class="page-inner">
      <view class="header">
        <view class="header-left">
          <text class="h1">统计</text>
          <text class="caption header-caption">按库存、月度与产地看这批豆子</text>
        </view>
      </view>

      <view v-if="loading" class="state-card card">
        <text class="caption">加载中…</text>
      </view>

      <view v-else-if="error" class="state-card card">
        <text class="body">统计加载失败</text>
        <text class="caption state-detail">{{ error }}</text>
        <button class="btn btn-primary state-btn" @click="loadStats" aria-label="重试加载统计">重试</button>
      </view>

      <template v-else>
        <view class="overview">
          <view class="overview-card card" aria-label="豆子总数">
            <text class="caption">🫘 豆子数量</text>
            <view class="overview-value">
              <text class="h2" style="color: var(--primary)">{{ beanTotal }}</text>
            </view>
          </view>
          <view class="overview-card card" aria-label="当前总库存">
            <text class="caption">📦 当前总库存</text>
            <view class="overview-value">
              <text class="h2" style="color: var(--primary)">{{ stockTotal }}</text>
              <text class="caption" style="margin-left: 6px">g</text>
            </view>
          </view>
        </view>

        <view v-if="!hasAnyData" class="state-card card">
          <text class="body">暂无统计数据</text>
          <text class="caption state-detail">先去库存页添加咖啡豆并记录出入库</text>
        </view>

        <template v-else>
          <view class="section card">
            <view class="section-head">
              <text class="h3">每月出入库</text>
              <text class="caption">最近 12 个自然月</text>
            </view>

            <view v-if="monthly.length === 0" class="section-empty">
              <text class="caption">暂无出入库记录</text>
            </view>

            <template v-else>
              <view class="chart" aria-label="每月出入库条形图">
                <view v-for="m in monthly" :key="m.ym" class="chart-group">
                  <view class="chart-column">
                    <view
                      class="bar bar-in"
                      :style="{ height: barPercent(m.inGrams, chartMax) + '%' }"
                    ></view>
                    <view
                      class="bar bar-out"
                      :style="{ height: barPercent(m.outGrams, chartMax) + '%' }"
                    ></view>
                  </view>
                  <text class="chart-label">{{ monthLabel(m.ym) }}</text>
                </view>
              </view>

              <view class="legend">
                <view class="legend-item"><view class="legend-dot dot-in"></view><text class="caption">入库</text></view>
                <view class="legend-item"><view class="legend-dot dot-out"></view><text class="caption">出库</text></view>
              </view>

              <view class="month-list">
                <view v-for="m in monthlyDesc" :key="m.ym" class="month-row">
                  <text class="month-ym">{{ m.ym }}</text>
                  <text class="month-detail"><text class="delta-in">+{{ m.inBeans }} 种 {{ round(m.inGrams) }}g</text><text class="delta-sep"> · </text><text class="delta-out">-{{ m.outBeans }} 种 {{ round(m.outGrams) }}g</text></text>
                </view>
              </view>
            </template>
          </view>

          <view class="section card">
            <view class="section-head">
              <text class="h3">各国产地</text>
              <text class="caption">颜色越深，累计喝过越多</text>
            </view>

            <view v-if="!mapFailed" id="stats-map-wrap" class="map-wrap">
              <canvas
                id="stats-world-map"
                canvas-id="stats-world-map"
                class="map-canvas"
                :style="{ height: canvasHeight + 'px' }"
                aria-label="世界产地饮用地图"
              ></canvas>
              <view class="map-legend">
                <view class="legend-item"><view class="legend-dot dot-stock"></view><text class="caption">喝过</text></view>
                <view class="legend-item"><view class="legend-dot dot-empty"></view><text class="caption">有豆但还没喝过</text></view>
              </view>
            </view>

            <view v-if="countriesSorted.length === 0" class="section-empty">
              <text class="caption">暂无产地数据</text>
            </view>

            <view v-else class="country-list">
              <view v-for="c in countriesSorted" :key="c.country" class="country-row">
                <view class="country-dot" :style="{ backgroundColor: colorFor(c) }"></view>
                <text class="country-name">{{ c.country }}</text>
                <text class="country-meta">{{ c.beans }} 种 · 喝过 {{ round(c.outGrams) }}g</text>
              </view>
            </view>
          </view>

          <view class="section card">
            <view class="section-head">
              <text class="h3">已喝完的豆子</text>
              <text class="caption">按最后一杯时间倒序</text>
            </view>

            <view v-if="depleted.length === 0" class="section-empty">
              <text class="caption">还没有喝完的豆子</text>
            </view>

            <view v-else class="depleted-list">
              <view v-for="b in depleted" :key="b.id" class="depleted-row">
                <view class="depleted-head">
                  <text class="depleted-name">{{ b.name }}</text>
                  <text class="depleted-country">{{ b.country || '—' }}</text>
                </view>
                <text class="depleted-meta">
                  周期 {{ formatSpanDays(b.spanDays) }} · 累计出库 {{ round(b.outGrams) }}g · 最后一杯 {{ formatDateOnly(b.lastOut) }}
                </text>
              </view>
            </view>
          </view>
        </template>
      </template>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { api } from '../../utils/api';
import { checkAuth } from '../../utils/auth';
import type { StatsCountry, StatsDepleted, StatsMonthly } from '../../types';
import worldTopo from '../../static/map/world-countries-110m.json';
import {
  PALETTE,
  decodeCountryFeatures,
  drawWorldMap,
  featureBox,
  pickNonOverlappingLabels,
  resolveCountryId
} from '../../utils/topo.js';
import {
  barPercent,
  countryColor,
  filterRecentMonths,
  formatDateOnly,
  formatSpanDays,
  maxConsumedOf,
  monthLabel,
  sortCountriesByConsumed,
  sortDepletedByLastOut,
  sumCountryBeans,
  sumCountryStock
} from '../../utils/stats.js';

const loading = ref(true);
const error = ref('');
const monthly = ref<StatsMonthly[]>([]);
const countries = ref<StatsCountry[]>([]);
const depleted = ref<StatsDepleted[]>([]);
const mapFailed = ref(false);
const canvasHeight = ref(170);

const beanTotal = computed(() => sumCountryBeans(countries.value));
const stockTotal = computed(() => Math.round(sumCountryStock(countries.value)));
const hasAnyData = computed(
  () => monthly.value.length > 0 || countries.value.length > 0 || depleted.value.length > 0
);

const monthlyDesc = computed(() => monthly.value.slice().reverse());
const countriesSorted = computed(() => sortCountriesByConsumed(countries.value));
const chartMax = computed(() => {
  let max = 0;
  for (const m of monthly.value) {
    max = Math.max(max, Number(m.inGrams) || 0, Number(m.outGrams) || 0);
  }
  return max;
});
const maxConsumed = computed(() => maxConsumedOf(countries.value));

const colorFor = (row: StatsCountry) => countryColor(row, maxConsumed.value);
const round = (value: number) => Math.round(Number(value) || 0);

// 国家名中文写法 -> iso id，只用一次
const countryIdCache = new Map<string, string | null>();
const countryIdOf = (name: string) => {
  if (!countryIdCache.has(name)) countryIdCache.set(name, resolveCountryId(name));
  return countryIdCache.get(name) || null;
};

// TopoJSON 解码只做一次
let featuresCache: ReturnType<typeof decodeCountryFeatures> | null = null;
const getFeatures = () => {
  if (featuresCache === null) {
    try {
      featuresCache = decodeCountryFeatures(worldTopo as any);
    } catch (e) {
      console.warn('世界地图数据解码失败，隐藏地图', e);
      featuresCache = [];
      mapFailed.value = true;
    }
  }
  return featuresCache;
};

const queryRect = (selector: string): Promise<{ width: number; height: number } | null> =>
  new Promise((resolve) => {
    const query = uni.createSelectorQuery();
    query.select(selector).boundingClientRect();
    query.exec((res: any[]) => {
      const rect = res && res[0];
      if (!rect || !rect.width || !rect.height) resolve(null);
      else resolve({ width: rect.width, height: rect.height });
    });
  });

// 产地标签偏移（画布坐标，单位 px），按 iso id 写死，避免重叠
const LABEL_OFFSETS: Record<string, [number, number]> = {
  '591': [4, -10],
  '188': [10, 4],
  '222': [-10, -4],
  '388': [8, -2],
  '214': [10, 2],
  '646': [8, -6],
  '108': [-8, 4],
  '800': [6, -6],
  '834': [8, 4],
  '887': [-8, 0],
  '598': [10, 0],
  '764': [8, 0],
  '418': [-6, 0],
  '104': [-8, 0],
  '608': [8, 4],
  '120': [-8, 0],
  '454': [-8, 0],
  '156': [10, 0],
  '356': [0, -8],
  '360': [10, 6],
  '704': [0, -8],
  '231': [0, -10],
  '404': [0, -8],
  '170': [-6, -8],
  '604': [-10, 2],
  '076': [0, -8],
  '320': [-10, 0],
  '340': [6, -8],
  '558': [-10, 0],
  '484': [-10, 0],
  '218': [-10, 0],
  '068': [-10, 4]
};

const drawMap = async () => {
  const features = getFeatures();
  if (!features || features.length === 0) {
    mapFailed.value = true;
    return;
  }

  // 先按容器宽度算画布高度，保持接近真实经纬比例（经度 360° / 纬度 143°）
  const wrap = await queryRect('#stats-map-wrap');
  if (wrap && wrap.width > 0) {
    const nextHeight = Math.round(Math.min(300, Math.max(150, wrap.width / 2.45)));
    if (Math.abs(nextHeight - canvasHeight.value) > 1) {
      canvasHeight.value = nextHeight;
      await nextTick();
    }
  }

  const rect = await queryRect('#stats-world-map');
  if (!rect) {
    // 画布还没渲染出来，下一帧再试一次
    await nextTick();
    const retry = await queryRect('#stats-world-map');
    if (!retry) {
      mapFailed.value = true;
      return;
    }
    return drawOnCanvas(features, retry.width, retry.height);
  }
  return drawOnCanvas(features, rect.width, rect.height);
};

const drawOnCanvas = (features: any[], width: number, height: number) => {
  try {
    const byId = new Map<string, any>();
    for (const feature of features) byId.set(feature.id, feature);

    const rowById = new Map<string, { row: StatsCountry; id: string }>();
    for (const row of countries.value) {
      const id = countryIdOf(row.country);
      if (!id) continue;
      rowById.set(String(id), { row, id: String(id) });
    }

    const consumedMax = maxConsumed.value;
    const colorForId = (id: string) => {
      const hit = rowById.get(id);
      if (hit) return countryColor(hit.row, consumedMax);
      return PALETTE.borderLight;
    };

    const ctx = uni.createCanvasContext('stats-world-map');
    drawWorldMap(ctx, features, {
      width,
      height,
      colorOf: (feature: any) => colorForId(feature.id)
    });

    // 小国家圆点；标签先收集，最后统一做防重叠筛选
    const labelCandidates: Array<{
      key: string;
      x: number;
      y: number;
      text: string;
      priority: number;
    }> = [];

    for (const [, hit] of rowById) {
      const feature = byId.get(hit.id);
      if (!feature) continue;
      const box = featureBox(feature, width, height);
      if (!box) continue;

      const tiny = box.width < 10 || box.height < 10;
      const color = countryColor(hit.row, consumedMax);

      if (tiny) {
        ctx.beginPath();
        ctx.arc(box.centerX, box.centerY, 2.5, 0, Math.PI * 2);
        ctx.setFillStyle(color);
        ctx.fill();
      }

      if ((Number(hit.row.outGrams) || 0) > 0) {
        const offset = LABEL_OFFSETS[hit.id] || [0, -8];
        const label = String(hit.row.country || '');
        if (label) {
          labelCandidates.push({
            key: hit.id,
            x: box.centerX + offset[0],
            y: box.centerY + offset[1],
            text: label,
            priority: Number(hit.row.outGrams) || 0
          });
        }
      }
    }

    const visibleLabelKeys = new Set(
      pickNonOverlappingLabels(labelCandidates, { fontSize: 10, labelHeight: 12, padding: 2 })
    );
    for (const candidate of labelCandidates) {
      if (!visibleLabelKeys.has(candidate.key)) continue;
      ctx.setFontSize(10);
      ctx.setTextAlign('center');
      ctx.setTextBaseline('middle');
      ctx.setFillStyle(PALETTE.text);
      ctx.fillText(candidate.text, candidate.x, candidate.y);
    }

    ctx.draw();
  } catch (e) {
    console.warn('世界地图绘制失败，隐藏地图', e);
    mapFailed.value = true;
  }
};

const loadStats = async () => {
  loading.value = true;
  error.value = '';
  try {
    const data = await api.getStats();
    monthly.value = filterRecentMonths(data.monthly, 12);
    countries.value = Array.isArray(data.countries) ? data.countries : [];
    depleted.value = sortDepletedByLastOut(data.depleted);
    loading.value = false;
    if (hasAnyData.value) {
      await nextTick();
      await drawMap();
    }
  } catch (e: any) {
    console.error('统计加载失败:', e);
    error.value = e && e.message ? String(e.message) : '网络异常，请稍后重试';
  } finally {
    loading.value = false;
  }
};

onShow(() => {
  if (!checkAuth()) return;
  loadStats();
});
</script>

<style scoped>
.page {
  padding-bottom: calc(var(--space-3xl) + env(safe-area-inset-bottom) + 56px);
}

.header {
  margin-bottom: var(--space-xl);
  padding-bottom: var(--space-lg);
  border-bottom: 1px solid var(--border-light);
}

.header-caption {
  display: block;
  margin-top: 4px;
}

.state-card {
  padding: var(--space-2xl) var(--space-lg);
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-sm);
}

.state-detail {
  word-break: break-all;
}

.state-btn {
  margin-top: var(--space-sm);
}

.overview {
  display: flex;
  gap: var(--space-md);
  margin-bottom: var(--space-xl);
}

.overview-card {
  flex: 1;
  padding: var(--space-lg);
  min-width: 0;
}

.overview-value {
  display: flex;
  align-items: baseline;
  margin-top: var(--space-sm);
}

.section {
  padding: var(--space-lg);
  margin-bottom: var(--space-xl);
}

.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-sm);
  margin-bottom: var(--space-lg);
}

.section-empty {
  padding: var(--space-lg) 0;
  text-align: center;
}

.chart {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  height: 150px;
  padding: 0 2px;
  border-bottom: 1px solid var(--border-light);
}

.chart-group {
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
}

.chart-column {
  flex: 1;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 2px;
  min-height: 0;
}

.bar {
  width: 6px;
  border-radius: 3px 3px 0 0;
  min-height: 0;
  transition: height 0.3s ease;
}

.bar-in {
  background: var(--accent);
}

.bar-out {
  background: var(--primary);
}

.chart-label {
  display: block;
  text-align: center;
  font-size: 9px;
  color: var(--text-subtle);
  margin-top: 4px;
  white-space: nowrap;
}

.legend {
  display: flex;
  gap: var(--space-lg);
  margin-top: var(--space-md);
}

.legend-item {
  display: flex;
  align-items: center;
  gap: 6px;
}

.legend-dot {
  width: 10px;
  height: 10px;
  border-radius: var(--radius-full);
  display: inline-block;
}

.dot-in {
  background: var(--accent);
}

.dot-out {
  background: var(--primary);
}

.dot-stock {
  background: var(--primary);
}

.dot-empty {
  background: var(--text-subtle);
}

.month-list {
  margin-top: var(--space-md);
  border-top: 1px solid var(--border-light);
}

.month-row {
  display: flex;
  align-items: baseline;
  gap: var(--space-md);
  padding: var(--space-sm) 0;
  border-bottom: 1px solid var(--border-light);
}

.month-row:last-child {
  border-bottom: none;
}

.month-ym {
  font-size: var(--font-size-sm);
  color: var(--text-muted);
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.month-detail {
  font-size: var(--font-size-sm);
  color: var(--text);
}

.delta-in {
  color: var(--success);
  font-variant-numeric: tabular-nums;
}

.delta-out {
  color: var(--danger);
  font-variant-numeric: tabular-nums;
}

.delta-sep {
  color: var(--text-subtle);
}

.map-wrap {
  width: 100%;
  max-width: 640px;
  margin: 0 auto var(--space-md);
}

.map-canvas {
  width: 100%;
  height: 170px;
  display: block;
  background: var(--bg-warm);
  border-radius: var(--radius-md);
}

.map-legend {
  display: flex;
  gap: var(--space-lg);
  margin-top: var(--space-sm);
}

.country-list {
  margin-top: var(--space-sm);
  border-top: 1px solid var(--border-light);
}

.country-row {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-sm) 0;
  border-bottom: 1px solid var(--border-light);
}

.country-row:last-child {
  border-bottom: none;
}

.country-dot {
  width: 10px;
  height: 10px;
  border-radius: var(--radius-full);
  flex-shrink: 0;
}

.country-name {
  flex: 1;
  min-width: 0;
  font-size: var(--font-size-md);
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.country-meta {
  font-size: var(--font-size-sm);
  color: var(--text-subtle);
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.depleted-list {
  border-top: 1px solid var(--border-light);
}

.depleted-row {
  padding: var(--space-md) 0;
  border-bottom: 1px solid var(--border-light);
}

.depleted-row:last-child {
  border-bottom: none;
}

.depleted-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-sm);
  margin-bottom: 4px;
}

.depleted-name {
  font-size: var(--font-size-md);
  font-weight: 600;
  color: var(--text);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.depleted-country {
  font-size: var(--font-size-sm);
  color: var(--text-subtle);
  flex-shrink: 0;
}

.depleted-meta {
  font-size: var(--font-size-sm);
  color: var(--text-muted);
  line-height: 1.5;
}
</style>
