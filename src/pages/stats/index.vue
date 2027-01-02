<template>
  <view class="page" @click="dismissCalendarTooltip">
    <view class="page-inner">
      <view class="header">
        <view class="header-left">
          <text class="h1">统计</text>
          <text class="caption header-caption">看看喝过了哪些咖啡豆</text>
        </view>
      </view>

      <view v-if="loading" class="state-card card">
        <text class="caption">加载中…</text>
      </view>

      <view v-else-if="error" class="state-card card">
        <text class="body">统计加载失败</text>
        <text class="caption state-detail">{{ error }}</text>
        <button class="btn btn-primary state-btn" @click="reloadPage" aria-label="重试加载统计">重试</button>
      </view>

      <template v-else>
        <view class="overview-bar card" role="group" :aria-label="overviewAriaLabel">
          <text class="overview-icon" aria-hidden="true">🫘</text>
          <text class="overview-text">
            <text class="overview-label">在喝 </text><text class="overview-num">{{ activeDisplay }}</text><text class="overview-label"> 支，总库存 </text><text class="overview-num">{{ stockDisplay }}</text><text class="overview-label">g，约 </text><text class="overview-num">{{ cupsDisplay }}</text><text class="overview-label"> 杯</text><text class="overview-sep"> / </text><text class="overview-total-label">总计 </text><text class="overview-total-num">{{ beanDisplay }}</text><text class="overview-total-label"> 支</text>
          </text>
        </view>

        <view class="section card calendar-section">
          <view class="section-head">
            <text class="h3">冲煮日历</text>
            <view class="calendar-nav">
              <view
                v-if="calendarReady && !isCurrentMonth"
                class="calendar-back"
                :class="{ 'is-disabled': calendarLoading }"
                :aria-disabled="calendarLoading"
                aria-label="回到本月"
                @click.stop="goToCurrentMonth"
              >回到本月</view>
              <view
                class="calendar-arrow"
                :class="{ 'is-disabled': !canPrev }"
                :aria-disabled="!canPrev"
                aria-label="上个月"
                @click.stop="changeCalendarMonth(-1)"
              >←</view>
              <text class="calendar-month" :class="{ 'is-loading': calendarLoading }">{{ calendarTitleText }}</text>
              <view
                class="calendar-arrow"
                :class="{ 'is-disabled': !canNext }"
                :aria-disabled="!canNext"
                aria-label="下个月"
                @click.stop="changeCalendarMonth(1)"
              >→</view>
            </view>
          </view>

          <view class="calendar-weekdays" aria-hidden="true">
            <text v-for="w in weekdays" :key="w" class="calendar-weekday">{{ w }}</text>
          </view>

          <view v-if="calendarReady" class="calendar-grid" :class="{ 'is-loading': calendarLoading }">
            <view
              v-for="cell in calendarCells"
              :key="cell.key"
              class="calendar-cell"
              :class="calendarCellClass(cell)"
              :aria-label="calendarCellLabel(cell)"
              @click.stop="selectCalendarCell(cell)"
            >
              <text v-if="!cell.placeholder" class="calendar-day">{{ cell.day }}</text>
            </view>
            <view
              v-if="selectedCell"
              class="calendar-tooltip"
              :class="{
                'is-below': tooltipBelow,
                'is-above': !tooltipBelow,
                'is-left': tooltipCol === 0,
                'is-right': tooltipCol === 6
              }"
              :style="tooltipStyle"
              @click.stop
            >
              <text>{{ tooltipText }}</text>
              <view class="calendar-tooltip-arrow"></view>
            </view>
          </view>
          <view v-else-if="calendarLoading" class="calendar-grid calendar-skeleton-grid" aria-label="冲煮日历加载中">
            <view v-for="n in skeletonCellCount" :key="n" class="calendar-cell calendar-skeleton-cell"></view>
          </view>

          <view v-if="calendarError" class="calendar-error">
            <text class="caption">{{ calendarError }}</text>
            <button class="btn btn-ghost calendar-retry" @click.stop="retryCalendar" aria-label="重试加载冲煮日历">重试</button>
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
import type { StatsCountry, StatsDaily, StatsDepleted, StatsMonthly } from '../../types';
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
  buildCalendarMonth,
  countryColor,
  filterRecentMonths,
  formatDateOnly,
  formatSpanDays,
  maxConsumedOf,
  monthLabel,
  shanghaiMonth,
  shanghaiToday,
  shiftMonth,
  sortCountriesByConsumed,
  sortDepletedByLastOut,
  cupsFromStock,
  sumCountryActiveBeans,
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

const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
const initialYm = shanghaiMonth();
const initialYear = Number(initialYm.slice(0, 4));
const initialMonth = Number(initialYm.slice(5, 7));

const calendarLoading = ref(false);
const calendarReady = ref(false);
const calendarError = ref('');
const dailyCounts = ref<StatsDaily[]>([]);
const viewYear = ref(0);
const viewMonth = ref(0);
const targetYear = ref(initialYear);
const targetMonth = ref(initialMonth);
const todayStr = ref(shanghaiToday());
const currentYm = ref(initialYm);
const selectedDate = ref('');

let calendarReqSeq = 0;

const beanTotal = computed(() => sumCountryBeans(countries.value));
const activeTotal = computed(() => sumCountryActiveBeans(countries.value));
const stockTotal = computed(() => Math.max(0, Math.round(sumCountryStock(countries.value))));
const activeDisplay = computed(() =>
  activeTotal.value === null ? '—' : String(Math.max(0, Math.round(activeTotal.value)))
);
const stockDisplay = computed(() => String(stockTotal.value));
const cupsDisplay = computed(() => String(cupsFromStock(stockTotal.value)));
const beanDisplay = computed(() => String(Math.max(0, Math.round(beanTotal.value))));
const overviewAriaLabel = computed(
  () =>
    `在喝 ${activeTotal.value === null ? '未知' : activeDisplay.value} 支，总库存 ${stockDisplay.value} 克，约 ${cupsDisplay.value} 杯，总计 ${beanDisplay.value} 支`
);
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

const calendarTitle = computed(() =>
  viewYear.value && viewMonth.value ? `${viewYear.value}年${viewMonth.value}月` : ''
);
const calendarTitleText = computed(() => {
  if (calendarReady.value) return calendarTitle.value;
  if (calendarError.value) return '加载失败';
  return '加载中…';
});
const isCurrentMonth = computed(() => {
  if (!viewYear.value || !viewMonth.value) return false;
  return `${viewYear.value}-${String(viewMonth.value).padStart(2, '0')}` === currentYm.value;
});
const canPrev = computed(() => calendarReady.value && !calendarLoading.value && viewYear.value > 0);
const canNext = computed(() => canPrev.value && !isCurrentMonth.value);
const calendarCells = computed<any[]>(() => {
  if (!viewYear.value || !viewMonth.value) return [];
  return buildCalendarMonth(viewYear.value, viewMonth.value, dailyCounts.value, todayStr.value) as any[];
});
const calendarRowCount = computed(() => Math.max(1, Math.ceil(calendarCells.value.length / 7)));
const skeletonCellCount = computed(() => {
  if (!targetYear.value || !targetMonth.value) return 35;
  return buildCalendarMonth(targetYear.value, targetMonth.value, [], todayStr.value).length;
});
const selectedIndex = computed(() =>
  calendarCells.value.findIndex((cell: any) => !cell.placeholder && cell.date === selectedDate.value)
);
const selectedCell = computed(() => (selectedIndex.value >= 0 ? calendarCells.value[selectedIndex.value] : null));
const tooltipCol = computed(() => (selectedIndex.value >= 0 ? selectedIndex.value % 7 : 0));
const tooltipRow = computed(() => (selectedIndex.value >= 0 ? Math.floor(selectedIndex.value / 7) : 0));
const tooltipBelow = computed(() => tooltipRow.value === 0);
const tooltipText = computed(() =>
  selectedCell.value ? `${viewMonth.value}月${selectedCell.value.day}日 · ${selectedCell.value.count}杯` : ''
);
const tooltipStyle = computed<Record<string, string>>(() => {
  if (!selectedCell.value) return {};
  const rows = calendarRowCount.value;
  const top = tooltipBelow.value ? ((tooltipRow.value + 1) / rows) * 100 : (tooltipRow.value / rows) * 100;
  const style: Record<string, string> = { top: `${top}%` };
  const isEdge = tooltipCol.value === 0 || tooltipCol.value === 6;

  if (tooltipCol.value === 0) style.left = '0';
  else if (tooltipCol.value === 6) style.right = '0';
  else style.left = `${((tooltipCol.value + 0.5) / 7) * 100}%`;

  if (tooltipBelow.value) {
    style.transform = isEdge ? 'translateY(8px)' : 'translate(-50%, 8px)';
  } else {
    style.transform = isEdge ? 'translateY(calc(-100% - 8px))' : 'translate(-50%, calc(-100% - 8px))';
  }
  return style;
});

const calendarCellClass = (cell: any) => {
  if (cell.placeholder) return ['is-placeholder'];
  return [
    `level-${cell.level}`,
    {
      'is-today': cell.isToday,
      'is-future': cell.isFuture,
      'is-selected': cell.date === selectedDate.value
    }
  ];
};
const calendarCellLabel = (cell: any) => {
  if (cell.placeholder) return '';
  const suffix = cell.isFuture ? '，未来' : cell.isToday ? '，今天' : '';
  return `${viewMonth.value}月${cell.day}日，${cell.count}杯${suffix}`;
};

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

const dismissCalendarTooltip = () => {
  selectedDate.value = '';
};

const selectCalendarCell = (cell: any) => {
  if (!cell || cell.placeholder || cell.isFuture || calendarLoading.value) {
    dismissCalendarTooltip();
    return;
  }
  selectedDate.value = selectedDate.value === cell.date ? '' : cell.date;
};

const loadCalendar = async (year: number, month: number) => {
  const reqId = ++calendarReqSeq;
  calendarLoading.value = true;
  calendarError.value = '';
  selectedDate.value = '';
  targetYear.value = year;
  targetMonth.value = month;

  try {
    const ym = `${year}-${String(month).padStart(2, '0')}`;
    const rows = await api.getStatsDaily(ym);
    if (reqId !== calendarReqSeq) return;

    dailyCounts.value = Array.isArray(rows) ? rows : [];
    todayStr.value = shanghaiToday();
    currentYm.value = shanghaiMonth();
    viewYear.value = year;
    viewMonth.value = month;
    calendarReady.value = true;
  } catch (e: any) {
    if (reqId !== calendarReqSeq) return;
    console.error('冲煮日历加载失败:', e);
    calendarError.value = '日历加载失败，请重试';
  } finally {
    if (reqId === calendarReqSeq) calendarLoading.value = false;
  }
};

const retryCalendar = () => {
  const [fallbackYear, fallbackMonth] = currentYm.value.split('-').map(Number);
  loadCalendar(targetYear.value || fallbackYear, targetMonth.value || fallbackMonth);
};

const resetCalendarToCurrentMonth = () => {
  const ym = shanghaiMonth();
  currentYm.value = ym;
  todayStr.value = shanghaiToday();
  const year = Number(ym.slice(0, 4));
  const month = Number(ym.slice(5, 7));
  loadCalendar(year, month);
};

const changeCalendarMonth = (delta: number) => {
  if (calendarLoading.value || !calendarReady.value) return;
  if (delta > 0 && isCurrentMonth.value) return;
  const next = shiftMonth(viewYear.value, viewMonth.value, delta);
  loadCalendar(next.year, next.month);
};

const goToCurrentMonth = () => {
  if (calendarLoading.value || !calendarReady.value || isCurrentMonth.value) return;
  resetCalendarToCurrentMonth();
};

const reloadPage = () => {
  loadStats();
  resetCalendarToCurrentMonth();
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
  resetCalendarToCurrentMonth();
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

.calendar-section {
  position: relative;
  z-index: 1;
}

.calendar-section .section-head {
  flex-wrap: wrap;
  row-gap: var(--space-sm);
}

.calendar-nav {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  flex-shrink: 0;
}

.calendar-back {
  padding: 4px 8px;
  border-radius: var(--radius-full);
  background: var(--bg-warm);
  color: var(--primary);
  font-size: var(--font-size-xs);
  line-height: 1.2;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
}

.calendar-back.is-disabled {
  color: var(--text-subtle);
  opacity: 0.45;
  cursor: default;
}

.calendar-month {
  min-width: 78px;
  text-align: center;
  font-size: var(--font-size-sm);
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.calendar-month.is-loading {
  color: var(--text-subtle);
}

.calendar-arrow {
  width: 28px;
  height: 28px;
  border-radius: var(--radius-full);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--primary);
  background: var(--bg-warm);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  user-select: none;
}

.calendar-arrow.is-disabled {
  color: var(--text-subtle);
  opacity: 0.45;
  cursor: default;
}

.calendar-weekdays {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 6px;
}

.calendar-weekday {
  flex: 0 0 calc((100% - 24px) / 7);
  text-align: center;
  font-size: var(--font-size-xs);
  color: var(--text-subtle);
}

.calendar-grid {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.calendar-grid.is-loading {
  opacity: 0.55;
  pointer-events: none;
}

.calendar-cell {
  flex: 0 0 calc((100% - 24px) / 7);
  height: 36px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  font-size: var(--font-size-sm);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: opacity 0.15s ease;
}

.calendar-cell.is-placeholder {
  background: transparent;
  cursor: default;
}

.calendar-cell.level-0 {
  background: var(--border-light);
  color: var(--text-subtle);
}

.calendar-cell.level-1 {
  background: var(--accent);
  color: var(--text);
}

.calendar-cell.level-2 {
  background: var(--primary-light);
  color: #fff;
}

.calendar-cell.level-3 {
  background: var(--primary-dark);
  color: #fff;
}

.calendar-cell.is-future {
  background: var(--bg-warm);
  color: var(--text-subtle);
  opacity: 0.55;
  cursor: default;
}

.calendar-cell.is-today {
  box-shadow: inset 0 0 0 1px var(--primary);
}

.calendar-cell.is-selected {
  box-shadow: inset 0 0 0 2px var(--text);
}

.calendar-skeleton-cell {
  background: var(--border-light);
  opacity: 0.65;
  cursor: default;
}

.calendar-tooltip {
  position: absolute;
  z-index: 20;
  width: 140px;
  box-sizing: border-box;
  padding: 6px 8px;
  border-radius: 8px;
  background: var(--text);
  color: #fff;
  font-size: var(--font-size-xs);
  line-height: 1.4;
  text-align: center;
  white-space: nowrap;
  box-shadow: var(--shadow-md);
}

.calendar-tooltip-arrow {
  position: absolute;
  width: 0;
  height: 0;
}

.calendar-tooltip.is-below .calendar-tooltip-arrow {
  top: -5px;
  border-left: 5px solid transparent;
  border-right: 5px solid transparent;
  border-bottom: 5px solid var(--text);
}

.calendar-tooltip:not(.is-below) .calendar-tooltip-arrow {
  bottom: -5px;
  border-left: 5px solid transparent;
  border-right: 5px solid transparent;
  border-top: 5px solid var(--text);
}

.calendar-tooltip .calendar-tooltip-arrow {
  left: 50%;
  transform: translateX(-50%);
}

.calendar-tooltip.is-left .calendar-tooltip-arrow {
  left: 20px;
  transform: none;
}

.calendar-tooltip.is-right .calendar-tooltip-arrow {
  left: auto;
  right: 20px;
  transform: none;
}

.calendar-error {
  margin-top: var(--space-md);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
}

.calendar-retry {
  width: auto;
  flex-shrink: 0;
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
