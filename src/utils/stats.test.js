const {
  PALETTE,
  barPercent,
  countryColor,
  filterRecentMonths,
  formatDateOnly,
  formatSpanDays,
  maxConsumedOf,
  monthLabel,
  recentCalendarMonths,
  sortCountriesByConsumed,
  sortDepletedByLastOut,
  sumCountryBeans,
  sumCountryStock,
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
