/**
 * 统计页的纯数据逻辑：月份窗口、汇总、排序、着色、条形高度。
 * 不碰 uni / 网络 / DOM，便于 Jest 直接断言。
 */

import { PALETTE } from './topo.js';

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

/** Date -> 'YYYY-MM'（本地时区，跟用户看到的日历一致） */
export function toYearMonth(date) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * 上海时区的今天，'YYYY-MM-DD'。
 * 用固定 +8 偏移，不依赖设备本地时区，也不依赖小程序对 Intl timeZone 的支持。
 */
export function shanghaiToday(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  return new Date(d.getTime() + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
}

/** 上海时区的当前月，'YYYY-MM'。 */
export function shanghaiMonth(now = new Date()) {
  return shanghaiToday(now).slice(0, 7);
}

/** 月份加减，返回 { year, month }，month 为 1–12。 */
export function shiftMonth(year, month, delta) {
  const d = new Date(year, month - 1 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

/** 杯数分档：0 / 1 / 2 / 3（3 表示 3 杯及以上）。 */
export function levelForCount(count) {
  const n = Number(count);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n === 1) return 1;
  if (n === 2) return 2;
  return 3;
}

/**
 * 生成一个自然月的日历格子（周一开头）。
 * dailyCounts: [{ date: 'YYYY-MM-DD', count: number }]，只包含有记录的日期。
 * todayStr: 上海时区的今天，'YYYY-MM-DD'；用于 isToday / isFuture。
 */
export function buildCalendarMonth(year, month, dailyCounts, todayStr) {
  const counts = new Map();
  for (const row of dailyCounts || []) {
    if (!row || !row.date) continue;
    const count = Number(row.count) || 0;
    if (count > 0) counts.set(String(row.date), count);
  }

  const firstDay = new Date(year, month - 1, 1);
  const leadingBlanks = (firstDay.getDay() + 6) % 7; // 周一 = 0
  const daysInMonth = new Date(year, month, 0).getDate();
  const today = todayStr || shanghaiToday();
  const cells = [];

  for (let i = 0; i < leadingBlanks; i += 1) {
    cells.push({ placeholder: true, key: `blank-${i}` });
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const count = counts.get(date) || 0;
    cells.push({
      placeholder: false,
      key: date,
      date,
      day,
      count,
      level: levelForCount(count),
      isToday: date === today,
      isFuture: date > today
    });
  }

  return cells;
}

/** 最近 months 个自然月，升序，包含当月 */
export function recentCalendarMonths(months = 12, now = new Date()) {
  const list = [];
  const year = now.getFullYear();
  const month = now.getMonth();
  for (let i = months - 1; i >= 0; i -= 1) {
    const d = new Date(year, month - i, 1);
    list.push(toYearMonth(d));
  }
  return list;
}

/**
 * 只保留最近 N 个自然月的数据；缺失月份不补零、不造数据。
 * 返回按 ym 升序（画图用）。
 */
export function filterRecentMonths(monthly, months = 12, now = new Date()) {
  const allowed = new Set(recentCalendarMonths(months, now));
  return (monthly || [])
    .filter((row) => row && allowed.has(row.ym))
    .slice()
    .sort((a, b) => String(a.ym).localeCompare(String(b.ym)));
}

/** '2026-12' -> '12月' */
export function monthLabel(ym) {
  const month = String(ym || '').slice(5, 7);
  const parsed = parseInt(month, 10);
  return Number.isFinite(parsed) ? `${parsed}月` : '';
}

export function sumCountryBeans(countries) {
  return (countries || []).reduce((sum, row) => sum + (Number(row && row.beans) || 0), 0);
}

export function sumCountryStock(countries) {
  return (countries || []).reduce((sum, row) => sum + (Number(row && row.stockGrams) || 0), 0);
}

/** 出库记录按最后一杯倒序，没有日期的排最后 */
export function sortDepletedByLastOut(depleted) {
  return (depleted || []).slice().sort((a, b) => {
    if (!a.lastOut && !b.lastOut) return 0;
    if (!a.lastOut) return 1;
    if (!b.lastOut) return -1;
    return String(b.lastOut).localeCompare(String(a.lastOut));
  });
}

/** 只出库一次（spanDays=0）或没有记录（null）显示破折号，不显示「0 天」 */
export function formatSpanDays(spanDays) {
  if (spanDays == null) return '—';
  const n = Number(spanDays);
  if (!Number.isFinite(n) || n <= 0) return '—';
  return `${n} 天`;
}

export function formatDateOnly(value) {
  if (!value) return '—';
  const text = String(value);
  const match = text.match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : text;
}

/** 每根条相对最大值的百分比；有数据时至少 2%，保证可见 */
export function barPercent(value, max) {
  const n = Number(value) || 0;
  const m = Number(max) || 0;
  if (m <= 0 || n <= 0) return 0;
  const percent = (n / m) * 100;
  return Math.max(2, Math.min(100, percent));
}

/**
 * 国家着色（按累计喝过克数）：
 * - 没有豆子：--border-light
 * - 有豆子但还没喝过：--text-subtle
 * - 有喝过：按占最大累计出库比例分四档（accent / primary-light / primary / primary-dark）
 */
export function countryColor(row, maxConsumed) {
  const beans = Number(row && row.beans) || 0;
  const consumed = Number(row && row.outGrams) || 0;

  if (beans <= 0) return PALETTE.borderLight;
  if (consumed <= 0) return PALETTE.textSubtle;

  const max = Number(maxConsumed) || 0;
  const ratio = max > 0 ? consumed / max : 1;
  if (ratio <= 0.25) return PALETTE.accent;
  if (ratio <= 0.5) return PALETTE.primaryLight;
  if (ratio <= 0.75) return PALETTE.primary;
  return PALETTE.primaryDark;
}

/** 国家列表按累计喝过降序，豆种数降序，再按名称 */
export function sortCountriesByConsumed(countries) {
  return (countries || []).slice().sort((a, b) => {
    const consumedDiff = (Number(b.outGrams) || 0) - (Number(a.outGrams) || 0);
    if (consumedDiff !== 0) return consumedDiff;
    const beanDiff = (Number(b.beans) || 0) - (Number(a.beans) || 0);
    if (beanDiff !== 0) return beanDiff;
    return String(a.country || '').localeCompare(String(b.country || ''));
  });
}

export function maxConsumedOf(countries) {
  return (countries || []).reduce(
    (max, row) => Math.max(max, Number(row && row.outGrams) || 0),
    0
  );
}

export { PALETTE };
