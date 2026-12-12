# 咖啡豆库存管理应用 · 全量代码审查报告

> 审查方式：只读通读，未修改任何文件
> 审查范围：`api/`、`src/`、`db/`、`server.js`、配置文件、测试、`documents/`、`prototype.html` 等全部文件
> 结论基于当前工作区代码（HEAD `0b426a2`）

---

## 一、总体结论

项目功能闭环完整，近期对**库存扣减原子化**（CTE 单语句）、**软删除**、**多用户隔离**、**schema 校验**的治理方向是正确的，品饮/出入库的核心写入链路已经没有早期“伪事务”问题。

但仍有几类**会直接造成数据错误或备份失效**的问题，集中在：

1. **导出备份只导出前 20 条**（最严重的数据安全问题）；
2. **`PUT /api/beans` 可直接改写库存且不校验非负**，与 `PATCH` 的原子扣减形成两条互相矛盾的写入路径；
3. **删除/编辑品饮记录、删除出入库流水时不同步回滚库存**；
4. **本地 `server.js` 与生产 `api/*` 行为严重不一致**，本地开发环境不可信；
5. **迁移脚本 001/002 使用了 PostgreSQL 不支持的语法**，新环境无法按文档顺序初始化。

综合评级：**B-**（可用，但数据安全与一致性仍需收口）。

---

## 二、亮点

- `api/inventory.ts:157-206`、`api/tasting.ts:166-236`：用单条带数据修改 CTE 的 SQL 完成“扣库存 + 写流水 + 写记录”，且插入都 `FROM updated`，库存不足时不会产生半条数据。这是正确的原子写法。
- `api/beans.ts:268-299`：软删除语义清晰，列表默认过滤 `deleted_at IS NULL`，删除后历史记录仍可追溯。
- `api/db/init.ts`：运行时 schema 校验替代运行时建表，避免“偷偷建表”导致的漂移。
- `src/utils/storage.ts:101-103`：`saveBeans` 被显式禁用，强制写操作以后端结果为准，方向正确。
- `src/utils/error.ts`：统一 `ApiError` + 401 自动清理登录态。
- 多用户隔离：业务查询均带 `user_id = ${userId}`，整体到位。

---

## 三、问题清单

### 🔴 P0 — 建议优先修复

#### P0-1 导出备份只包含前 20 条数据

- 位置：`src/utils/export.ts:145-147`
- 代码：
  ```ts
  const beans = await storage.getBeans();
  const logs = await storage.getLogs();
  const records = await storage.getTastingRecords();
  ```
- 而 `storage.getBeans/getLogs/getTastingRecords` 的默认分页是 `limit = 20`（`src/utils/storage.ts:46、188、255`）。
- 后果：**导出的 JSON/Markdown 是“最近 20 条”而非全量**。用户以为做了备份，恢复时大量历史丢失。Markdown 里“最近 50 条”的截断（`export.ts:54、65`）是显式的，但 20 条的上限是隐式的，更危险。
- 建议：导出前显式分页拉全量，或后端提供导出专用接口。

#### P0-2 `PUT /api/beans` 可写入负数/任意库存，绕过所有校验

- 位置：`api/beans.ts:221-249`
- `createBean` 在 `api/beans.ts:163` 调用了 `parseNonNegativeStock`，但 `updateBean` **没有**调用；第 249 行直接 `stock = ${fields.stock}`。
- 同时 `mapBeanFields` 用 `stock: body.stock || 0`（`api/beans.ts:26`），`null/undefined/''` 都会变成 `0`，一次编辑就可能把库存清零。
- 后果：任何持有 token 的客户端可把库存改成负数或任意值；也不会写流水，账实直接不一致。这是与“原子扣减”并存的第二条后门写入路径。
- 建议：`updateBean` 拒绝修改 `stock`（库存只允许通过 `PATCH`/出入库/品饮变更），或至少复用 `parseNonNegativeStock` 并生成对应流水。

---

### 🟠 P1 — 高优先级

#### P1-1 删除/编辑品饮与流水不回滚库存

- `api/inventory.ts:312-315` `deleteLog`：直接 `DELETE FROM inventory_logs`，**不恢复库存**。删除一条 OUT 流水后，库存仍是被扣过的状态。
- `api/tasting.ts:352-362` `deleteRecord`：直接 `DELETE FROM tasting_records`，**不恢复扣减的 dose**，也不删除对应的 OUT 流水（该流水是创建时自动生成的）。
- `api/tasting.ts:315-350` `updateRecord`：允许改 `dose`、`bean_id`，但不做任何库存差额调整。
- 另外 `updateRecord` 的 `bean_id = ${fields.bean_id}`（`tasting.ts:322`）只校验记录归属，不校验**新 bean 是否属于当前用户**，存在跨租户引用/外键 500 的风险。
- 现状：前端页面暂未暴露这些删除/编辑入口（`deleteLog`、`deleteTastingRecord`、`updateTastingRecord` 仅存在于 `storage` 层，无页面调用），但接口是可被直接调用的，且 `documents/plans/功能建议清单.md` 已计划补上编辑/删除 UI，属于“埋雷”。
- 建议：删除品饮时用一条 CTE 同时恢复库存 + 删除自动 OUT 流水 + 删除记录；编辑时按 `dose`/`bean_id` 差额原子调整；`DELETE` 前先查记录归属与新 bean 归属。

#### P1-2 本地 `server.js` 与生产 `api/*` 严重不一致

本地 `vite.config.ts:11-15` 把 `/api` 代理到 `server.js`，但两者契约不同：

| 能力 | 生产 `api/*` | 本地 `server.js` |
|---|---|---|
| `GET /api/beans` | `{data, pagination}` | 裸数组（`server.js:301-315`） |
| `GET /api/inventory` | `{data, pagination}` + `bean_name` | 裸数组，无分页（`server.js:439-467`） |
| `GET /api/tasting` | `{data, pagination}` + `bean_name` | 裸数组，无分页（`server.js:541-572`） |
| 删除咖啡豆 | 软删除 | 硬 `DELETE`，级联清空流水/品饮（`server.js:405-417`） |
| 新建咖啡豆 | 原子写初始 IN 流水、`agtron` | 无 `agtron`、无初始流水（`server.js:318-352`） |
| 品饮扣库存 | 原子扣减 + OUT 流水 | 只写记录，**不扣库存**（`server.js:574-605`） |
| `PATCH /api/beans` | 有 | **无** |
| `/api/stats` | 有 | **无** |

- 后果：本地跑起来前端 `handleApiResponse` 拿到数组，`result.data` 为 `undefined`，`storage.getBeans` 抛错后静默回退本地缓存（`storage.ts:59-74`），表现为“本地数据总是旧的/空的”。本地测不出生产真实行为。
- 建议：本地直接跑 `vercel dev` 复用 `api/*`，或让 `server.js` 与 `api/*` 共享同一套 handler。

#### P1-3 迁移 001/002 使用了 PostgreSQL 不支持的语法

- `db/migrations/001_add_user_id_to_tasting_records.sql:21`
- `db/migrations/002_add_user_id_to_all_tables.sql:19、24、29、34、39`
- 均使用 `ALTER TABLE ... ADD CONSTRAINT IF NOT EXISTS`，**PostgreSQL 不支持该写法**（只支持 `ADD COLUMN IF NOT EXISTS`），执行会直接报语法错误。
- 002 里 `UPDATE ... SET user_id = 'user-default-001'`（`002:50-52`）若该用户不存在，会触发外键失败；且 002 末尾的 `COMMIT;` 没有对应 `BEGIN`。
- 后果：按 `DB_SCHEMA_GOVERNANCE_20260503.md` 声称的“migrations 是唯一真相源、按序执行”会在第 1、2 个文件就失败。实际生效的是 `007`，顺序执行链路是断的。
- 建议：001/002 改为 `DO $$ ... IF NOT EXISTS(pg_constraint) ... $$` 形式（参照 007 的写法），或标记为历史归档、明确只执行 003/007。

#### P1-4 `db/schema.sql` 与迁移仍漂移

- `db/schema.sql:57-76` 的 `tasting_records` **只有 `bean_id` 外键，缺少 `user_id → users` 外键**；而 001/002/007 都添加了该外键。
- 治理文档声称 schema.sql 是“最新完整快照”，但并非如此。
- 建议：用真实库 `pg_dump --schema-only` 重新生成快照，或删除 schema.sql 只保留 migrations，避免第二真相源。

#### P1-5 首页“豆子数量”显示的是已加载数量，不是总数

- 位置：`src/pages/index/index.vue:18` `{{ beans.length }}`
- `beans` 是分页累加结果（`PAGE_LIMIT = 20`，`index.vue:193`），豆子超过 20 款时数字会停在 20/40……，与真实总数不符。
- 建议：使用 `result.pagination.total` 单独存 `totalBeans`，概览卡片绑定它。

#### P1-6 登录接口无速率限制，调试端点裸露

- `api/auth/login.ts` 无任何失败计数/限流，可被暴力破解（密码为弱口令时尤其危险）。
- `api/ping.ts`、`api/test.ts`、`api/simple-test.ts` 无鉴权；CORS 为 `*`，且 `simple-test.ts:20-22` 暴露 `hasDatabase/hasUsersConfig/hasJwtSecret` 等配置存在性。
- 建议：登录加简单 IP+账号失败限流；删除或鉴权保护测试端点；生产环境移除 `simple-test`。

---

### 🟡 P2 — 中低优先级 / 代码质量

#### 后端

- `api/beans.ts:89-96`：`result.length === 0 && amount < 0` 时查询反查 bean，若 bean 在 `ensureActiveBeanExists` 与更新之间被并发软删，`bean[0]` 为 `undefined`，访问 `.stock` 会 `TypeError`（500 而非 409）。加 `bean.length` 判空。
- `api/db.ts:5`：`dotenv.config({ path: '.env.local' })` 依赖进程 CWD，非项目根目录启动时读不到；Vercel 上无用但会多一次无效 IO。建议用 `path.resolve(process.cwd(), '.env.local')` 或仅在非生产加载。
- `api/*` 分页参数无上下界：`page`/`limit` 可传负数或超大值，`offset` 为负会让 PostgreSQL 报错成 500；`limit` 无上限可被用来拖库。建议 `Math.min(Math.max(...), 100)`。
- `api/stats.ts:4` 从 `../src/utils/error` 引入 `ApiError`，后端依赖前端目录；虽然当前模块顶层没有 `uni` 调用，不会崩，但属于层次倒置，建议后端自带错误类。
- CORS 不一致：`inventory.ts:29`、`tasting.ts:37`、`ping/test/simple-test` 设了 `Access-Control-Allow-Origin: *`，而 `beans.ts`、`stats.ts`、`auth/*` 没设。浏览器跨域调用会时通时不通。建议统一封装。
- `api/stats.ts:13` 用 `LEFT(il.date, 7)` 依赖 `date` 为 ISO 字符串；`db/schema.sql:48` 确实是 `VARCHAR`，可行，但若历史数据混入 `+08:00` 时区格式，字典序排序会与时间序不一致。
- `api/tasting.ts` 无 `dose` 的 `updateRecord` 校验；`api/tasting.ts:274-300` 的非 dose 分支未创建 OUT 流水（符合“无粉量不扣库存”的设计），但文档需说明。

#### 前端

- `src/pages/index/index.vue:285-300`：`onMounted` 和 `onShow` 都调用 `loadData()`，首屏会重复请求；`loadInitialWeights`（`index.vue:219-260`）每次进入首页都分页拉**全部**出入库流水（100/页），数据量增长后是明显性能负担。建议只在需要时拉取，或后端在 bean 上返回初始重量。
- `src/pages/index/index.vue:315-327`：导出菜单里的“清空本地数据”文案称“将删除本设备上的咖啡豆…”，但数据在云端，`storage.clearAll()` 只清本地缓存，下次 `loadData` 又会拉回来。用户会误以为删除了数据。文案应改为“清除本机缓存”。
- `src/pages/login/index.vue:80-95、119`：未勾选“记住我”时仍会 `saveAuth` 持久化 token（只是 `tryAutoLogin` 因 `isRemembered()===false` 不自动跳转），语义上仍是“本设备保留登录态”。若要严格，应在未记住时改用会话级存储或不落盘。
- `src/pages/beans/add.vue`：`stock` 用 `Math.round`（`add.vue:323`），`normalizeCoffeeBean` 也用 `Math.round`（`storage.ts:392`），DECIMAL 的小数克重会被抹平；显式填 `0g` 时后端不创建初始 IN 流水（`api/beans.ts:166`），导致“每克价格”永远不显示。
- `src/utils/export.ts:18-20`：`escapeMd` 只转义 `|` 和换行，未转义反斜杠，Markdown 表格中 `\|` 前若有 `\` 仍可能破坏表格；`export.ts:59、76` 用 `beanId` 而非豆名展示，可读性差。
- `src/utils/storage.ts:59-98`：API 失败时静默回退本地缓存，401/500 都会走到“用旧数据”分支，可能掩盖鉴权失效或服务异常。建议区分网络错误与业务错误。
- `src/pages/tasting/record.vue:239` 用 `limit: 1000` 一次拉豆子，且无分页；豆子多时偏重，但对个人应用可接受。

#### 测试与工具链

- `jest.setup.js:5-43`：所有元素 `text()` 返回固定 `'mock text'`，`$$()` 固定返回 2 个元素。测试实际上是在测 mock，不是在测页面。`tasting/record.test.js:24-29` 断言包含 `条记录` 失败，正是因为 mock 文本不含该内容。整个套件给的是“假绿”。
- `tsconfig.json:16` `include` 了 `src/**/*.vue`，但 `tsc` **不解析 .vue 文件**，而项目未安装 `vue-tsc`。因此 `npx tsc --noEmit` 通过并不代表 `.vue` 模板/脚本类型正确。
- `jest.config.js:3` `testMatch: **/*.test.js` 同时被 `test:web` 和 `test:mp-weixin` 使用，两个脚本命令完全相同，平台区分名存实亡。

#### 文档

- `documents/咖啡豆库存管理_技术架构文档.md` 仍写“Backend: None（纯前端本地存储）”，与当前 JWT + Neon + Vercel 架构完全不符；PRD 也写“无账号体系”。建议更新或标注为历史文档，避免误导后续开发/AI。
- `documents/DB_SCHEMA_GOVERNANCE_20260503.md` 声称“migrations 唯一真相源、按序执行”，与 001/002 语法错误、schema.sql 缺外键的事实冲突，需修正。

---

## 四、建议修复顺序

1. **P0-1 导出全量**（影响用户备份安全，改动小）
2. **P0-2 收紧 `PUT /api/beans`**（库存只能走受控写入）
3. **P1-1 删除/编辑回滚库存**（趁前端还没接 UI 先修接口）
4. **P1-2 统一本地/生产 API**（否则后续所有本地验证都不可信）
5. **P1-3/1-4 修迁移与快照**（保证新环境可部署）
6. **P1-5/P1-6 展示与安全收口**
7. P2 按模块清理

---

## 五、已确认“不是问题”的点

- `api/inventory.ts` / `api/tasting.ts` 中“CTE 执行后再 `throw ApiError`”**不会**留下半条数据：插入均以 `FROM updated` 为条件，库存不足时 `updated` 为空，插入 0 行，抛错只是返回错误响应。此前审查文档里的“伪事务 P0”已被这次重构修掉。
- `api/beans.ts` 软删除后，历史 `inventory_logs` / `tasting_records` 通过 `ON DELETE CASCADE` 不会被删（只有硬删除才级联），历史保留符合预期。
- `.env.local` 已被 `.gitignore:17` 忽略，未提交到仓库。

---

> 本次审查**未对任何代码进行修改**。如需，我可以按上面的优先级逐项给出具体补丁（仍会先征得你同意再改）。
