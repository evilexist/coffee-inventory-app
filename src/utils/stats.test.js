const {
  PALETTE,
  barPercent,
  buildCalendarMonth,
  countryColor,
  filterRecentMonths,
  formatDateOnly,
  formatSpanDays,
  levelForCount,
  maxConsumedOf,
  monthLabel,
  recentCalendarMonths,
  shanghaiMonth,
  shanghaiToday,
  shiftMonth,
  sortCountriesByConsumed,
  sortDepletedByLastOut,
  sumCountryActiveBeans,
  sumCountryBeans,
  sumCountryStock,
  countActiveBeans,
  resolveActiveBeans,
  resolveStockGrams,
  cupsFromStock,
  toYearMonth
} = require('./stats.js');

describe('stats: 自然月窗口', () => {
  it('当月收尾，往前 12 个自然月', () => {
    const months = recentCalendarMonths(12, new Date(2026, 11, 12));
    expect(months).toHaveLength(12);
    expect(months[0]).toBe('2026-01');
    expect(months[11]).toBe('2026-12');
  });

  it('跨年时正确回退', () => {
    const months = recentCalendarMonths(12, new Date(2026, 1, 5));
    expect(months[0]).toBe('2025-03');
    expect(months[11]).toBe('2026-02');
  });

  it('toYearMonth 补零', () => {
    expect(toYearMonth(new Date(2026, 0, 1))).toBe('2026-01');
    expect(toYearMonth(new Date(2026, 11, 31))).toBe('2026-12');
  });
});

describe('stats: 月份过滤', () => {
  const now = new Date(2026, 11, 12);
  const rows = [
    { ym: '2025-11', inGrams: 1 },
    { ym: '2026-12', inGrams: 12 },
    { ym: '2026-06', inGrams: 6 },
    { ym: '2027-01', inGrams: 99 },
    { ym: '2026-01', inGrams: 1 }
  ];

  it('只保留窗口内月份，升序，不补零', () => {
    const result = filterRecentMonths(rows, 12, now);
    expect(result.map((r) => r.ym)).toEqual(['2026-01', '2026-06', '2026-12']);
  });

  it('空数据返回空数组', () => {
    expect(filterRecentMonths(null, 12, now)).toEqual([]);
    expect(filterRecentMonths([], 12, now)).toEqual([]);
  });

  it('不修改原数组', () => {
    const input = rows.slice();
    filterRecentMonths(input, 12, now);
    expect(input).toEqual(rows);
  });
});

describe('stats: 月份标签', () => {
  it('把 ym 转成「N月」', () => {
    expect(monthLabel('2026-01')).toBe('1月');
    expect(monthLabel('2026-12')).toBe('12月');
    expect(monthLabel('bad')).toBe('');
  });
});

describe('stats: 汇总', () => {
  const countries = [
    { country: '埃塞俄比亚', beans: 2, stockGrams: 120, outGrams: 300 },
    { country: '巴西', beans: 3, stockGrams: 80.5, outGrams: 50 },
    { country: '未知', beans: 1, stockGrams: 0, outGrams: 0 }
  ];

  it('豆子数求和', () => {
    expect(sumCountryBeans(countries)).toBe(6);
    expect(sumCountryBeans(null)).toBe(0);
  });

  it('当前库存求和（含未知产地）', () => {
    expect(sumCountryStock(countries)).toBe(200.5);
    expect(sumCountryStock(null)).toBe(0);
  });

  it('最大累计喝过克数', () => {
    expect(maxConsumedOf(countries)).toBe(300);
    expect(maxConsumedOf([])).toBe(0);
  });

  it('在喝支数求和：任一国家行缺少 activeBeans 时返回 null', () => {
    const active = [
      { country: '埃塞俄比亚', beans: 2, activeBeans: 1, stockGrams: 120, outGrams: 300 },
      { country: '巴西', beans: 3, activeBeans: 0, stockGrams: 0, outGrams: 50 }
    ];
    expect(sumCountryActiveBeans(active)).toBe(1);
    expect(sumCountryActiveBeans([])).toBe(0);
    expect(sumCountryActiveBeans(null)).toBe(0);
    expect(sumCountryActiveBeans([{ country: 'A', beans: 1, activeBeans: 2 }, { country: 'B', beans: 1 }])).toBeNull();
    expect(sumCountryActiveBeans([{ country: 'A', beans: 1, activeBeans: null }])).toBeNull();
  });

  it('在喝支数回退：仅已加载全部豆子时回退列表计数', () => {
    const list = [{ stock: 100 }, { stock: 0 }, { stock: 12.5 }, { stock: null }];
    expect(countActiveBeans(list)).toBe(2);
    expect(resolveActiveBeans([{ activeBeans: 3 }], list, false)).toBe(3);
    expect(resolveActiveBeans([{ beans: 1 }], list, false)).toBeNull();
    expect(resolveActiveBeans([{ beans: 1 }], list, true)).toBe(2);
    expect(resolveActiveBeans(null, list, false)).toBeNull();
    expect(resolveActiveBeans(null, list, true)).toBe(2);
  });

  it('总库存回退：统计接口不可用时仅已加载全部豆子才回退列表求和', () => {
    const list = [{ stock: 100 }, { stock: 0 }, { stock: 12.5 }];
    expect(resolveStockGrams([{ stockGrams: 140.2 }], list, false)).toBe(140.2);
    expect(resolveStockGrams([], list, false)).toBe(0);
    expect(resolveStockGrams(null, list, false)).toBeNull();
    expect(resolveStockGrams(null, list, true)).toBe(112.5);
  });

  it('约几杯按显示的四舍五入整数克数计算并向下取整', () => {
    expect(cupsFromStock(0)).toBe(0);
    expect(cupsFromStock(14.4)).toBe(0);
    expect(cupsFromStock(14.6)).toBe(1);
    expect(cupsFromStock(140)).toBe(9);
    expect(cupsFromStock(29.5)).toBe(2);
    expect(cupsFromStock(null)).toBe(0);
  });
});

describe('stats: 已喝完排序', () => {
  it('按最后一杯倒序，空日期排最后', () => {
    const list = [
      { id: 'a', lastOut: '2026-01-10' },
      { id: 'b', lastOut: null },
      { id: 'c', lastOut: '2026-03-02' }
    ];
    expect(sortDepletedByLastOut(list).map((r) => r.id)).toEqual(['c', 'a', 'b']);
  });

  it('不修改原数组', () => {
    const list = [{ id: 'a', lastOut: '2026-01-10' }, { id: 'c', lastOut: '2026-03-02' }];
    const copy = list.slice();
    sortDepletedByLastOut(list);
    expect(list).toEqual(copy);
  });
});

describe('stats: 展示格式', () => {
  it('只出库一次或没有记录显示破折号', () => {
    expect(formatSpanDays(null)).toBe('—');
    expect(formatSpanDays(0)).toBe('—');
    expect(formatSpanDays(undefined)).toBe('—');
    expect(formatSpanDays(7)).toBe('7 天');
    expect(formatSpanDays('7')).toBe('7 天');
  });

  it('日期只取 YYYY-MM-DD，空值破折号', () => {
    expect(formatDateOnly('2026-03-02T10:00:00Z')).toBe('2026-03-02');
    expect(formatDateOnly('2026-03-02')).toBe('2026-03-02');
    expect(formatDateOnly(null)).toBe('—');
  });
});

describe('stats: 条形高度', () => {
  it('0 和负数高度为 0', () => {
    expect(barPercent(0, 100)).toBe(0);
    expect(barPercent(-5, 100)).toBe(0);
    expect(barPercent(10, 0)).toBe(0);
  });

  it('按最大值等比缩放', () => {
    expect(barPercent(50, 100)).toBe(50);
    expect(barPercent(100, 100)).toBe(100);
  });

  it('非零最小值 2%，最大值封顶 100%', () => {
    expect(barPercent(1, 1000)).toBe(2);
    expect(barPercent(200, 100)).toBe(100);
  });
});

describe('stats: 国家着色（按累计喝过）', () => {
  it('没有豆子用最浅的边框色', () => {
    expect(countryColor({ beans: 0, outGrams: 0 }, 100)).toBe(PALETTE.borderLight);
    expect(countryColor({ beans: 0, outGrams: 50 }, 100)).toBe(PALETTE.borderLight);
  });

  it('有豆子但还没喝过用灰色', () => {
    expect(countryColor({ beans: 2, outGrams: 0 }, 100)).toBe(PALETTE.textSubtle);
  });

  it('按占最大累计出库比例分四档', () => {
    expect(countryColor({ beans: 1, outGrams: 10 }, 100)).toBe(PALETTE.accent);
    expect(countryColor({ beans: 1, outGrams: 25 }, 100)).toBe(PALETTE.accent);
    expect(countryColor({ beans: 1, outGrams: 26 }, 100)).toBe(PALETTE.primaryLight);
    expect(countryColor({ beans: 1, outGrams: 50 }, 100)).toBe(PALETTE.primaryLight);
    expect(countryColor({ beans: 1, outGrams: 51 }, 100)).toBe(PALETTE.primary);
    expect(countryColor({ beans: 1, outGrams: 75 }, 100)).toBe(PALETTE.primary);
    expect(countryColor({ beans: 1, outGrams: 76 }, 100)).toBe(PALETTE.primaryDark);
    expect(countryColor({ beans: 1, outGrams: 100 }, 100)).toBe(PALETTE.primaryDark);
  });

  it('最大累计出库缺失时直接给最深色', () => {
    expect(countryColor({ beans: 1, outGrams: 10 }, 0)).toBe(PALETTE.primaryDark);
  });
});

describe('stats: 国家列表排序', () => {
  it('按累计喝过降序 -> 豆种数降序 -> 名称', () => {
    const list = [
      { country: 'B', beans: 1, outGrams: 10 },
      { country: 'A', beans: 3, outGrams: 10 },
      { country: 'C', beans: 5, outGrams: 20 },
      { country: 'D', beans: 1, outGrams: 10 }
    ];
    expect(sortCountriesByConsumed(list).map((r) => r.country)).toEqual(['C', 'A', 'B', 'D']);
  });

  it('没有喝过记录时按豆种数排', () => {
    const list = [
      { country: 'B', beans: 1, outGrams: 0 },
      { country: 'A', beans: 3, outGrams: 0 }
    ];
    expect(sortCountriesByConsumed(list).map((r) => r.country)).toEqual(['A', 'B']);
  });
});

describe('stats: 上海时区日期', () => {
  it('跨过北京时间零点后算下一天', () => {
    expect(shanghaiToday(new Date('2026-12-12T16:30:00.000Z'))).toBe('2026-12-13');
    expect(shanghaiMonth(new Date('2026-12-12T16:30:00.000Z'))).toBe('2026-12');
    expect(shanghaiToday(new Date('2026-11-30T16:30:00.000Z'))).toBe('2026-12-01');
    expect(shanghaiMonth(new Date('2026-11-30T16:30:00.000Z'))).toBe('2026-12');
  });

  it('跨年边界', () => {
    expect(shanghaiToday(new Date('2026-12-31T16:30:00.000Z'))).toBe('2027-01-01');
    expect(shanghaiMonth(new Date('2026-12-31T16:30:00.000Z'))).toBe('2027-01');
    expect(shanghaiToday(new Date('2026-12-31T15:59:59.000Z'))).toBe('2026-12-31');
  });
});

describe('stats: 月份加减', () => {
  it('往前跨年', () => {
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
  });

  it('往后跨年', () => {
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
  });

  it('同一年内加减', () => {
    expect(shiftMonth(2026, 12, -1)).toEqual({ year: 2026, month: 11 });
    expect(shiftMonth(2026, 1, 1)).toEqual({ year: 2026, month: 2 });
  });
});

describe('stats: 杯数分档', () => {
  it('0 / 1 / 2 / 3 及以上', () => {
    expect(levelForCount(0)).toBe(0);
    expect(levelForCount(1)).toBe(1);
    expect(levelForCount(2)).toBe(2);
    expect(levelForCount(3)).toBe(3);
    expect(levelForCount(5)).toBe(3);
    expect(levelForCount('3')).toBe(3);
  });

  it('负数、空值按 0 处理', () => {
    expect(levelForCount(-2)).toBe(0);
    expect(levelForCount(null)).toBe(0);
    expect(levelForCount(undefined)).toBe(0);
    expect(levelForCount('bad')).toBe(0);
  });
});

describe('stats: 冲煮日历格子', () => {
  it('2026-12：1 号周二，前面 1 个空位，31 天', () => {
    const cells = buildCalendarMonth(2026, 12, [], '2026-12-13');
    expect(cells).toHaveLength(32);
    expect(cells[0].placeholder).toBe(true);
    expect(cells[1]).toMatchObject({ placeholder: false, date: '2026-12-01', day: 1, count: 0, level: 0 });
    expect(cells[cells.length - 1]).toMatchObject({ date: '2026-12-31', day: 31 });
  });

  it('2026-08：5 个前导空位，6 行', () => {
    const cells = buildCalendarMonth(2026, 8, [], '2026-12-13');
    expect(cells).toHaveLength(36);
    expect(cells.slice(0, 5).every((cell) => cell.placeholder)).toBe(true);
    expect(Math.ceil(cells.length / 7)).toBe(6);
  });

  it('2027-02：平年 28 天', () => {
    const cells = buildCalendarMonth(2027, 2, [], '2027-02-10');
    expect(cells.filter((cell) => !cell.placeholder)).toHaveLength(28);
    expect(cells[cells.length - 1].date).toBe('2027-02-28');
  });

  it('2028-02：闰年 29 天', () => {
    const cells = buildCalendarMonth(2028, 2, [], '2028-02-10');
    expect(cells.filter((cell) => !cell.placeholder)).toHaveLength(29);
    expect(cells[cells.length - 1].date).toBe('2028-02-29');
  });

  it('只给有记录的日期填杯数，并正确分档', () => {
    const cells = buildCalendarMonth(
      2026,
      12,
      [
        { date: '2026-12-03', count: 1 },
        { date: '2026-12-04', count: 2 },
        { date: '2026-12-05', count: 3 },
        { date: '2026-12-06', count: 5 }
      ],
      '2026-12-13'
    );
    const byDate = new Map(cells.filter((cell) => !cell.placeholder).map((cell) => [cell.date, cell]));
    expect(byDate.get('2026-12-03')).toMatchObject({ count: 1, level: 1 });
    expect(byDate.get('2026-12-04')).toMatchObject({ count: 2, level: 2 });
    expect(byDate.get('2026-12-05')).toMatchObject({ count: 3, level: 3 });
    expect(byDate.get('2026-12-06')).toMatchObject({ count: 5, level: 3 });
    expect(byDate.get('2026-12-07')).toMatchObject({ count: 0, level: 0 });
  });

  it('标记今天和未来', () => {
    const cells = buildCalendarMonth(2026, 12, [], '2026-12-13');
    const byDate = new Map(cells.filter((cell) => !cell.placeholder).map((cell) => [cell.date, cell]));
    expect(byDate.get('2026-12-12')).toMatchObject({ isToday: false, isFuture: false });
    expect(byDate.get('2026-12-13')).toMatchObject({ isToday: true, isFuture: false });
    expect(byDate.get('2026-12-14')).toMatchObject({ isToday: false, isFuture: true });
  });

  it('今天不在当前月时，没有格子标记为今天', () => {
    const cells = buildCalendarMonth(2026, 11, [], '2026-12-13');
    expect(cells.some((cell) => cell.isToday)).toBe(false);
    expect(cells.every((cell) => cell.placeholder || !cell.isFuture)).toBe(true);
  });
});
