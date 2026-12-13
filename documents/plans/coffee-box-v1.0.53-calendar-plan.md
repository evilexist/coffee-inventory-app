# Coffee Box v1.0.53 开发计划：统计页冲煮日历

## 1. 目标与已定决策

在统计页新增「冲煮日历」：按自然月展示的日历热力图（calendar heatmap），一格一天，格子颜色深浅表示当天品饮杯数。

已定决策，执行者不要改动：

1. 位置：统计页总览卡片下方、「每月出入库」上方。页面一加载就能看到。
2. 排法：日历排法。一行一周，周一到周日横向排开，日期从左往右、满一周换行。不用 GitHub 的一列一周排法。
3. 翻页：按自然月翻页，默认本月。标题行右侧显示年月与左右箭头；本月时右箭头置灰禁用，不能翻到未来；左箭头可一直往前翻。
4. 颜色四档：0 杯最浅，1 杯浅棕，2 杯中棕，3 杯及以上深棕。用现有棕色系，不用绿色。
5. 无副标题，无图例。
6. 点击格子：格子边框高亮，悬浮提示显示「M月D日 · N杯」。不做图下固定文字区。
7. 版本号 1.0.53（package.json version 与 src/manifest.json versionName 同步，versionCode 153）。

### 1.1 评审补充决议（2026-12-13）

1. **P0-1**：`StatsType` 不加入 `'daily'`；新增独立 `StatsDaily` 与 `getStatsDaily(month)`，不改现有 `getStats` 的泛型签名。
2. **P0-2**：已复核开发库与生产库，`tasting_records.date` / `inventory_logs.date` 存的是 **UTC ISO 字符串（以 `Z` 结尾）**，不是 +08。daily 仍按 `Asia/Shanghai` 分组，详见 §2。
3. **P0-3**：每次进入统计页都重置到上海当前月；日历请求期间左右箭头都禁用；标题与格子作为整体在请求成功后一起更新，加载期间保留上一次成功内容（首次进入显示骨架）；失败在日历 section 内提示并重试。
4. **P1-4**：`server.js` 同步返回 400；daily 的计数必须是 number。
5. **P1-5**：现有数据全部为合法 ISO UTC，保留简单 `to_char` SQL；上线前做一次格式审计，不做额外索引优化。
6. **P1-6**：不采纳配色对比度调整，保持现有四档配色与描边。

## 2. 现状（已核实，基线 v1.0.52）

- 统计页 `src/pages/stats/index.vue`：总览（豆子数量、当前总库存）→ 每月出入库 → 各国产地 → 已喝完的豆子。数据来自 `api.getStats()` 一次请求 `GET /api/stats?type=all`。
- 后端 `api/stats.ts`：支持 `type=all|monthly|countries|depleted`，非法 type 返回 400。本地镜像 `server.js` 有等价 `/api/stats`（约 682 行起）。
- 品饮记录 `tasting_records.date` 是 VARCHAR，存前端 `new Date().toISOString()` 的 UTC 时间戳（如 `2026-12-12T16:30:00.000Z`）。按天分组必须换算到 Asia/Shanghai，否则北京时间凌晨 0–8 点冲的咖啡会被记到前一天。
- 2026-12-13 复核开发库与生产库：两者会话时区均为 GMT；生产库 `tasting_records` 124 条、`inventory_logs` 178 条，`date` 全部以 `Z` 结尾（如 `2026-12-08T04:24:21.360Z`），没有 `+08:00` 或无时区的本地格式；开发库同样全部为 `Z`（121 / 175 条）。现有记录集中在北京时间 08:00–21:00，暂无跨日样本；新记录仍可能落在凌晨，因此 daily 必须换算到 `Asia/Shanghai`。
- 类型定义在 `src/types/index.ts`：`StatsMonthly / StatsCountry / StatsDepleted / StatsType / StatsAll`。
- 纯函数工具在 `src/utils/stats.js`，有 Jest 测试 `src/utils/stats.test.js`；页面测试在 `src/pages/stats/index.test.js`。
- 现有调色板（App.vue CSS 变量 / topo.js PALETTE）：`--border-light #F0EBE3`、`--accent #D4A574`、`--primary-light #A67C52`、`--primary #8B5A2B`、`--primary-dark #6B4423`、`--text #3D3229`、`--text-subtle #9C8B7E`。

## 3. 后端：统计接口新增 daily 类型

`api/stats.ts` 与 `server.js` 同步改动，保持双后端一致。

新增 `type=daily`，带月份参数 `month=YYYY-MM`：

```
GET /api/stats?type=daily&month=2026-12
→ { success: true, data: [ { date: '2026-12-03', count: 3 }, ... ] }
```

- 只返回该月有品饮记录的日期，0 杯的日期不返回，前端补齐。
- `month` 缺失或格式不合法（非 `YYYY-MM`、月份不在 01–12）返回 400，错误码沿用现有 `INVALID_TYPE` 风格（如 `INVALID_MONTH`），不要静默返回全部数据。校验用 `^\d{4}-(0[1-9]|1[0-2])$`；`req.query.month` 可能是数组，先 `String()` 再匹配。
- daily 的 `COUNT(*)` 用 `COUNT(*)::int AS cnt`，或在映射时 `Number()`/`parseInt()`，保证响应里的 `count` 是 number，不是 pg 的 int8 字符串。
- `server.js` 的未知 type 不再落到 all：在路由入口显式判断并返回 400，错误体与 `api/stats.ts` 保持一致（`error` + `error_code`）。若 server.js 无法复用 TS 的 `ApiError`，直接 `res.status(400).json(...)`。
- `type=all` 保持不变，不把 daily 塞进 all，避免翻页时重复拉全量。
- 查询按 Asia/Shanghai 日期分组，参考 SQL（date 是 VARCHAR 的 ISO 时间戳）：

```sql
SELECT to_char((tr.date::timestamptz AT TIME ZONE 'Asia/Shanghai'), 'YYYY-MM-DD') AS d,
       COUNT(*)::int AS cnt
FROM tasting_records tr
WHERE tr.user_id = $userId
  AND to_char((tr.date::timestamptz AT TIME ZONE 'Asia/Shanghai'), 'YYYY-MM') = $month
GROUP BY d
ORDER BY d
```

- 2026-12-13 已复核开发库与生产库：现有 `tasting_records.date` 全部是可被 `::timestamptz` 正确解析的 ISO UTC 字符串，当前数据量下 `to_char` 全扫可接受，不做额外索引/范围优化。上线前执行一次 `SELECT count(*) FROM tasting_records WHERE date !~ '^\d{4}-\d{2}-\d{2}T.*Z$';`，结果必须为 0；若不为 0，先修数据再发布，避免一条脏数据让整月查询 500。2026-12-13 已在开发库与生产库执行该审计，`tasting_records` 和 `inventory_logs` 的不合规行数均为 0；发布前若又有新数据写入，需重跑确认。
- 鉴权与现有 stats 一致（`authenticate` + user_id 隔离）。
- 更新非法 type 的错误文案为 `type 仅支持 all | monthly | countries | depleted | daily`。

## 4. 前端类型与接口

- `src/types/index.ts` 新增 `StatsDaily { date: string; count: number }`；**`StatsType` 保持不变**（`all | monthly | countries | depleted`），不要把 `'daily'` 加进去，否则 `getStats` 的条件类型会把 `getStats('daily')` 推断成 `StatsDepleted[]`，且运行时缺少 `month` 会直接 400。
- `src/utils/api.ts` 新增独立方法 `getStatsDaily(month: string): Promise<StatsDaily[]>`，请求 `GET /api/stats?type=daily&month=${encodeURIComponent(month)}`，走现有 `handleApiResponse` 与鉴权头；不要改动现有 `getStats()` 的签名与返回。

## 5. 日历纯函数（src/utils/stats.js 新增，配测试）

新增纯函数并在 `src/utils/stats.test.js` 补测试：

- `shanghaiToday(now = new Date())`：返回 `Asia/Shanghai` 的 `YYYY-MM-DD`；用固定 +8 偏移实现（`new Date(now.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10)`），不要依赖设备本地时区或 `Intl` 的 `timeZone`。
- `shanghaiMonth(now = new Date())`：返回 `Asia/Shanghai` 的 `YYYY-MM`，用于默认月与「是否本月」判断。
- `buildCalendarMonth(year, month, dailyCounts, todayStr)`：返回格子数组。每月 1 号前按周一开头补空位（空位格子标记为占位，不渲染颜色与数字）；每个日期格子含 `date`（YYYY-MM-DD）、`day`（日号）、`count`、`level`（0/1/2/3，3 表示 3 杯及以上）、`isToday`、`isFuture`。
- `shiftMonth(year, month, delta)`：月份加减，跨年正确（如 2026-01 减 1 → 2025-12）。
- `levelForCount(count)`：0→0，1→1，2→2，≥3→3。

测试至少覆盖：2026-12（1 号周二，前面 1 个空位，31 天）、2027-02（28 天）、2026-08（5 个前导空位、6 行）、2028-02（闰年 29 天）、level 分档边界（0/1/2/3/5）、shiftMonth 跨年、today 与 future 标记；另加上海时区边界：`2026-12-12T16:30:00.000Z` → `2026-12-13`、`2026-12-31T16:30:00.000Z` → `2027-01-01`、`2026-12-31T15:59:59.000Z` → `2026-12-31`。

## 6. 统计页 UI（src/pages/stats/index.vue）

在总览 `.overview` 之后、「每月出入库」section 之前插入冲煮日历 section，样式沿用现有 `.section card` 与 `.section-head`：

- 标题行：左侧「冲煮日历」，右侧翻页区：左箭头、年月文字（如 `2026年12月`）、右箭头。无副标题。
- 星期行：一 二 三 四 五 六 日，七列均分，文字用 `--text-subtle`。
- 格子区：七列网格，格子为圆角方块，日期数字居中。颜色分档：
  - 0 杯：`--border-light` 底，数字 `--text-subtle`；
  - 1 杯：`--accent` 底；
  - 2 杯：`--primary-light` 底，数字白色；
  - 3 杯及以上：`--primary-dark` 底，数字白色。
  - 未来日期：底色比 0 杯更淡（可用 `--bg-warm` 或透明加边框），数字更淡，不可点击。
  - 今天：格子加 `--primary` 描边（与选中高亮区分：今天描边 1px 棕色，选中描边 2px 深色 `--text`）。描边一律用不占布局的方式实现（`box-shadow: inset 0 0 0 Npx 颜色` 或 `outline`），格子本身预留固定边框宽度，所有状态下格子尺寸不变，点击高亮不能导致格子变大变小、不能使日历错位。
  - 月初空位：不渲染格子，只占位。
- 点击交互：点击非未来格子，格子边框高亮（2px `--text` 描边，用 inset box-shadow 实现，不改变格子尺寸与网格布局），悬浮提示浮在格子上方，内容「M月D日 · N杯」，深色底白字，带小箭头指向格子。第一行格子提示改到格子下方；最左、最右两列提示横向收进卡片边缘内，箭头仍指向格子。再次点击同一格子、点击其他区域、或翻页时，提示消失、取消高亮。0 杯的过去日期也可点击，提示显示「M月D日 · 0杯」。
- 翻页与加载：每次进入统计页（`onShow`）都把日历重置到上海当前月。日历请求期间左、右箭头都置灰禁用；**标题与格子作为一个整体，在请求成功后再一起更新**，加载期间保留上一次成功渲染的月份与格子（首次进入显示骨架），不要先改标题；请求失败时保留原内容（或骨架）并在日历 section 内显示失败文案与重试，不要拖垮整个统计页（现有整页 error 状态只用于 type=all 失败）。右箭头在本月时置灰且不可点；左箭头在加载期间同样禁用。
- 竞态：`onShow`、翻页、重试可能重叠，用递增 `requestId` 丢弃过期响应，只有最新一次请求可以更新标题、格子和 loading/error 状态。
- 数据加载：页面 `onShow` 时，`type=all` 与上海当前月 daily 并行请求；daily 使用独立的 loading/error，不阻塞总览，也不因 daily 失败触发整页 error。
- 无障碍：格子带 aria-label，如「12月3日，3杯」；翻页箭头带 aria-label「上个月」「下个月」。

实现提示：悬浮提示用绝对定位，定位基准是格子区容器；格子位置由行列索引计算百分比偏移，避免逐格测量 DOM。uni-app H5 与微信小程序都要能跑，不要用仅 H5 的 API。

## 7. 测试与验收

- `npm run test:web` 全绿，含新增日历纯函数测试（含上海时区 helper 与边界用例）。
- H5 构建通过：`npm run build:h5`；微信小程序构建通过：`npm run build:mp-weixin`。
- 手工验收（手机宽度）：
  - 统计页打开，总览下方立刻看到冲煮日历，本月格子颜色与品饮记录一致；
  - 每次进入统计页都默认上海当前月；之前翻到历史月份后，离开再回来也会重置到当前月；
  - 日历加载期间左右箭头都不可点；标题不会先变；数据返回后标题与格子一起切换；失败时 section 内提示并可重试，页面其他部分不受影响；
  - 快速连续点箭头，或在加载中切走再回来，最终标题、格子数据和高亮状态一致，没有旧响应覆盖；
  - 时区 fixture：`2026-12-12T16:30:00.000Z` 归到 `2026-12-13`，`2026-12-31T16:30:00.000Z` 归到 `2027-01-01`，`2026-11-30T16:30:00.000Z` 归到 `2026-12-01`；
  - 1 杯浅、2 杯中、3 杯及以上最深；
  - 点格子高亮 + 悬浮提示，第一行提示在下方，左右边缘不溢出卡片；高亮前后格子尺寸不变、日历不错位（连续点不同格子时网格无抖动）；
  - 左箭头翻到上个月数据正确，右箭头回到本月后置灰；
  - 今天有描边，未来日期灰色不可点；
  - daily 返回的 `count` 是 number，不是字符串；
  - daily 接口非法 month 返回 400，非法 type 返回 400。
- 版本号三处一致：package.json 1.0.53、manifest versionName 1.0.53、versionCode 153（manifest 里 versionCode 是字符串 `"153"`）。

## 8. 交付说明要求

提交时说明：数据库时区复核结果（`date` 为 UTC ISO `Z`，daily 按 `Asia/Shanghai` 分组）、`server.js` 是否同步（含未知 type/非法 month 的 400 与 count 类型）、测试与构建结果。已知「每月出入库」仍按 UTC 月分组，与 daily 的上海月口径在月初凌晨可能不一致，本次不改，但需在说明中记录。不要改动本计划范围外的功能。
