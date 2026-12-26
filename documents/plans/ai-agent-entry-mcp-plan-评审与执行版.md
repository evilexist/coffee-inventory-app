# 让 AI Agent（workbuddy）能对话式录入咖啡数据 · 评审意见与执行计划

> **已废弃（2026-12-26）**：本 MCP 评审与执行计划及其评审对象 `ai-agent-entry-mcp-plan.md` 均已由《[Coffee Box 只读访问令牌开发计划 v1.0.55 最终版](Coffee%20Box%20%E5%8F%AA%E8%AF%BB%E8%AE%BF%E9%97%AE%E4%BB%A4%E7%89%8C%E5%BC%80%E5%8F%91%E8%AE%A1%E5%88%92-v1.0.55-%E6%9C%80%E7%BB%88%E7%89%88.md)》取代，不再执行；本计划使用的 `008` 迁移号已废弃并保持空缺，不再补 `008` 迁移文件。

- 评审对象：`documents/plans/ai-agent-entry-mcp-plan.md`
- 评审基线：`main`，`0a7fcab`（v1.0.54），2026-12-20
- 评审方式：只读核对 `api/`、`server.js`、`db/migrations/`、`db/schema.sql`、`src/pages/tasting/record.vue`、`src/pages/beans/add.vue`、`src/utils/storage.ts`、`vercel.json`、`tsconfig.json`、`package.json` 与现有测试配置；未修改业务代码
- 评审结论：**方向正确，但不能按原文直接开工，建议“修改后通过”**。存在 6 个会直接卡住上线或造成数据损坏的 P0 项，以及 10 个需要先定死的 P1 设计缺口
- 文档状态：评审意见与修订后执行计划（待用户确认第 10 节问题后开工）

---

## 1. 总体评价

这份计划最值得保留的部分：

1. **分层判断正确**：MCP 负责能力层（工具、鉴权、参数校验、库存联动），Skill / 提示词负责行为层（追问顺序、默认值、确认后写入）。两者职责边界清楚。
2. **业务实现位置正确**：MCP 只做 HTTP 薄封装，不直连数据库，复用 `POST /api/tasting` 等已有的单条 SQL 原子事务（扣库存 + OUT 日志 + 写品饮记录）。
3. **鉴权方案合理**：独立 Agent Token，只存 SHA-256 哈希，支持多枚与吊销，与 30 天 JWT 解耦；用 `agt_` 前缀在 `authenticate()` 内部分流，避免改业务端点签名。
4. **服务端搜索必要**：`GET /api/beans` 目前只有分页，Agent 定位豆子必须依赖服务端检索。
5. **范围克制**：不改前端 H5、不引入 Redis / 会话存储、不新增业务端点（原文如此，实际需补 1 个查询接口，见 P0-4）。
6. **验证意识较好**：有鉴权回归、搜索回归、本地/云端 Inspector 验证和端到端对话验证步骤。

问题主要不在方向，而在**可执行性**：原文有几处对当前代码、Vercel 部署约束和 MCP SDK 运行环境的判断不准确；如果照着做，最可能在 **Vercel Function 数量、迁移顺序、PUT 合并字段映射、updating tasting 缺少单条查询、MCP SDK ESM/构建** 五个环节直接失败，其中 PUT 合并会实际清空用户数据。

---

## 2. 我对原计划的理解

在 Coffee Box 现有 H5 + Vercel Serverless 架构上增加两样东西：

1. **MCP Server**：同时支持本地 stdio（`node mcp/stdio.js`）和云端 Streamable HTTP（`/api/mcp`），提供 13 个工具，覆盖咖啡豆、品饮、出入库、统计；云端从请求头透传 `Authorization: Bearer agt_...`，stdio 用环境变量 `COFFEE_AGENT_TOKEN`。
2. **行为层 Skill**：`skills/coffee-assistant/SKILL.md` 定义“记录一次冲煮”的追问顺序、默认值、确认规则和错误码处理。

配套改动：

- 新增 `agent_tokens` 表与令牌管理脚本 `scripts/create-agent-token.js`
- `api/auth/middleware.ts` 兼容 Agent Token
- `api/beans.ts` 的 `GET /api/beans` 增加 `search` 参数
- 新增 `api/mcp.ts` 与 `mcp/` 目录

明确不做：不改 H5 页面与 `api.ts`；不做 OAuth / 多用户授权页面；不做审计日志、限流；不引入 Redis。

这个理解与原文一致。下面评的是“怎么做才能落地”。

---

## 3. 代码核对：哪些说法成立，哪些需要修正

| 原计划说法 | 当前代码 / 外部事实 | 结论 |
|---|---|---|
| 所有业务端点都调用 `authenticate()` | `api/beans.ts:324`、`api/tasting.ts:45`、`api/inventory.ts:37`、`api/stats.ts:141` 均调用；`api/auth/login.ts` 不走中间件 | 成立 |
| `GET /api/beans` 没有按名称搜索，只有分页 | `api/beans.ts:121-152` 的 `getBeans()` 只读 `page`/`limit` | 成立 |
| `GET /api/tasting` 可按记录 GET | **不成立**：`api/tasting.ts:53-61` 的 `GET` 走 `getRecords()`（83-147），忽略 `req.query.id`；不支持按 `id` 查单条 | 需补接口（P0-4） |
| `PUT /api/beans`、`PUT /api/tasting` 是全字段覆盖，未传字段会写成 `undefined` | 成立：`mapBeanFields`（`api/beans.ts:8-29`）与 `mapTastingFields`（`api/tasting.ts:8-27`）对未传字段得到 `undefined`，node-postgres 会写成 NULL。但 `PUT /api/beans` **不更新 `stock`**，且若 body 带 `stock` 且与当前不一致会抛 `STOCK_UPDATE_NOT_ALLOWED`（`api/beans.ts:234-252`） | 成立，但需修正“stock 会被覆盖”的说法 |
| “MCP 侧读取 → 合并 → 整体提交”即可 | **不成立**：GET 返回数据库原始行（snake_case：`origin_country`、`brand_roaster`、`roast_date`、`flavor_notes`、`brew_method`、`water_temp`、`water_quality` 等），PUT 读 camelCase。前端是在 `src/utils/storage.ts:367-442` 的 `normalizeCoffeeBean` / `normalizeTastingRecord` 做的转换 | **严重缺口（P0-3）**，直接合并会清空字段 |
| `api/beans.ts`、`api/tasting.ts`、`api/inventory.ts`、`api/stats.ts` 一行都不用改 | 第 B 节自己就要改 `api/beans.ts`；另外 `api/tasting.ts` 需补按 id 查询 | 描述矛盾 |
| `stats` 支持 `type=all\|monthly\|countries\|depleted` | `api/stats.ts:148-172` 还支持 `daily&month=YYYY-MM`（冲煮日历） | 工具枚举漏了 `daily` |
| 扩展 `api/db/init.ts` 的 `AUTH_SCHEMA` 即可 | 还有两处同步副本：`server.js:33-44` 的 `AUTH_SCHEMA` 与 `server.js:115` 的 `authenticate()`（本地 `npm run dev` 经 Vite 代理到 3000 端口的 Express）；`db/schema.sql` 是结构快照 | 漏改（P0-2） |
| 本地 `node mcp/stdio.js`，`tsconfig.json` include `mcp/**/*.ts` 即可 | **不成立**：项目没有编译 `mcp/` 的脚本或产物；`package.json` 无 `"type": "module"`；`tsconfig.json:4` 是 `commonjs` + `moduleResolution: node`；`@modelcontextprotocol/sdk` 是 ESM-only 且使用子路径 exports | **阻断（P0-5）** |
| `vercel.json` 无需改动 | 路由重写 `/api/(.*)` → `/api/$1.ts` 确实覆盖 `api/mcp.ts`；但 `"builds": api/**/*.ts` 每个 `.ts` 就是一个 Function，当前正好 12 个，Hobby 上限 12 个 | **阻断（P0-1）** |
| 云端形态默认 `COFFEE_API_BASE_URL=http://localhost:3000` | Vercel 生产环境没有该变量的默认值，不配置会请求 `localhost:3000` 失败 | 需补 Vercel 环境变量（P0-6） |
| 前端品饮默认值：`ratio=1:15`、`rating=5`、`brewMethod=手冲` | `src/pages/tasting/record.vue:205-226` 还默认 `dripperChoice='V60'`、`grinderChoice='MAVO幻刺Pro'`、`ratioWater=15`、`rating=5` | 部分成立，默认口径需统一（P1-5） |
| 品饮字段可选值：brewMethod、grinder 列表 | `record.vue:223-225` 还有 `dripperOptions=['V60','Origami','金龙滤杯B75','其他']`；计划未列 dripper 选项 | 需补全 |
| `npm run test:web` 能防回归 | `jest.config.js` 只匹配 `**/*.test.js`，现有 10 个测试文件全在前端 `src/`；不覆盖 `api/` 中间件与搜索 | 测试门禁不足（P1-8） |
| 迁移用 `008_create_agent_tokens.sql` | `db/migrations` 有 001–007、009，没有 008；上一份 AI 识图评审约定“008 空着，留给 MCP”。但 `documents/plans/用户装备自定义配置方案.md:144` 也写了 `008_create_user_equipment.sql` | 编号冲突需协调（R9） |
| `api/auth/login.ts` 签发 30 天 JWT | 成立：`api/auth/login.ts:14-16` 勾选记住我 30d，未勾选 1d | 成立 |

---

## 4. 必须先解决的阻断项（P0）

### P0-1 Vercel Hobby 的 12 个 Function 已经顶格

当前 `api/**/*.ts` 共 12 个文件（与 `vercel.json:34-38` 的 `builds` 配置结合，每个 `.ts` 都是一个 Function）：

```text
api/auth/login.ts
api/auth/middleware.ts
api/auth/verify-token.ts
api/beans.ts
api/db.ts
api/db/init.ts
api/inventory.ts
api/ping.ts
api/simple-test.ts
api/stats.ts
api/tasting.ts
api/test.ts
```

新增 `api/mcp.ts` 会变成 13 个，Hobby 计划部署失败。
`mcp/` 目录放在仓库根目录（`api/` 外）不会增加 Function，但 `api/mcp.ts` 本身会占一个名额。

**建议做法：**

1. 删除未鉴权调试端点 `api/test.ts`、`api/simple-test.ts` 及对应 `.js.map`，同时删除 `server.js` 里 `/api/test`、`/api/simple-test` 两条镜像路由（`server.js:872-910`）。
2. 保留 `api/ping.ts` 做健康检查。
3. 新增 `api/mcp.ts` 后，部署前确认 Functions 列表数量 ≤ 12。

### P0-2 迁移顺序：代码先上线会让全站接口 500

原计划 A2 把 `agent_tokens` 加进 `api/db/init.ts` 的 `AUTH_SCHEMA`。但 `api/auth/middleware.ts:16` 的 `authenticate()` 第一行就是 `await ensureAuthSchemaReady()`，而 `ensureAuthSchemaReady()` 会校验整个 `AUTH_SCHEMA`；`api/auth/login.ts:34` 也调用它。**只要代码先上线而数据库没建 `agent_tokens` 表，登录与所有业务接口都会返回 500。**

**必须明确并写进发布流程：**

1. 先对 **dev** 库执行 `008_create_agent_tokens.sql`；
2. 再对 **prod** 库执行；
3. 最后合并 / 部署代码。

**同时需要补：**

- `api/db/init.ts:56` 的报错文案写死“请先执行 `db/migrations/007_reconcile_current_schema.sql`”，应更新为当前迁移说明（例如指出缺失表和对应迁移文件名）。
- 同步 `server.js:33-90` 的 `AUTH_SCHEMA`、`ensureSchemaReady()` 报错文案、`authenticate()`；否则本地 `npm run dev`（Vite 代理到 3000 端口的 Express）无法使用 Agent Token，本地搜索也不存在。
- 同步 `db/schema.sql` 快照，增加 `agent_tokens` 表定义。
- 迁移编号：建议沿用 008（上一份评审已预留），并确认《用户装备自定义配置方案》实现时后移编号；若两件事会同期做，则本方案改用 `012`。

### P0-3 GET → 合并 → PUT 会真实清空字段

原因见第 3 节核对表：

- `GET /api/beans?id=` 返回 `bean[0]`（`api/beans.ts:118`）即数据库原始行；`GET /api/beans` 列表也是原始行（134-151）。
- `GET /api/tasting` 返回 `tr.*`（`api/tasting.ts:98-131`）也是原始行。
- `PUT /api/beans` 读取 `body.originCountry`、`body.brandRoaster`、`body.roastDate`、`body.flavorNotes` 等（`api/beans.ts:8-29`）。
- `PUT /api/tasting` 读取 `body.beanId`、`body.brewMethod`、`body.grindSize`、`body.waterTemp` 等（`api/tasting.ts:8-27`）。

**必须实现：**

1. MCP 层建立显式、白名单式的 DB row → 工具 DTO（camelCase）映射，字段转换规则对齐 `src/utils/storage.ts:367-442`（`normalizeCoffeeBean` / `normalizeTastingRecord`）。
2. `update_bean` 合并后 **删除 `stock` 键** 再提交 PUT：`PUT /api/beans` 本来就不更新库存，携带 `stock` 在并发场景下会触发 `STOCK_UPDATE_NOT_ALLOWED`（`api/beans.ts:234-252`）；也不要携带 `initial_weight` 等 PUT 不接受的字段。
3. 工具入参使用 Zod `strict()` 拒绝未知字段，防止 Agent 写错字段名被静默丢弃或写 null。

### P0-4 `update_tasting_record` 的“GET 合并”没有单条查询接口

`GET /api/tasting` 只支持 `beanId? / page? / limit?` 的列表分页，`getRecords()` 忽略 `req.query.id`（`api/tasting.ts:83-147`），因此 MCP 无法按 `recordId` 读单条记录。

**建议做法：**

- 在 `api/tasting.ts` 的 `getRecords()` 增加：`if (req.query.id)` 时按 `id + user_id` 查询单条（返回 `{ data: [record] }` 或 `{ record }`，与现有列表格式保持一致即可），找不到返回 404 `RECORD_NOT_FOUND`。
- MCP 的 `update_tasting_record` 改为：`GET /api/tasting?id=<recordId>` → camelCase 映射 → 合并 patch → `PUT /api/tasting?id=<recordId>`。
- `api/inventory.ts` 暂无按 id 查单条的需求（没有 update inventory log 工具），不需要动。

### P0-5 MCP 运行形态与 ESM / 构建缺失

原计划要求：

- 本地 `node mcp/stdio.js`、`npx @modelcontextprotocol/inspector node mcp/stdio.js`
- `api/mcp.ts` 静态导入 `@modelcontextprotocol/sdk`
- `tsconfig.json` include `mcp/**/*.ts`（当前 `module: commonjs`、`moduleResolution: node`）

存在四个问题：

1. 没有把 `mcp/*.ts` 编译成 `mcp/*.js` 的脚本，`node mcp/stdio.js` 文件不存在；
2. `@modelcontextprotocol/sdk` 是 ESM-only，且使用 `exports` 子路径（如 `@modelcontextprotocol/sdk/server/mcp.js`），在 `moduleResolution: node` 下类型解析失败；
3. 项目 `package.json` 无 `"type": "module"`，`api/mcp.ts` 编译为 CJS 后静态 `require()` ESM 包存在 `ERR_REQUIRE_ESM` 风险（取决于 Vercel Node 版本与打包方式）；
4. `package.json` 没有 `engines.node` 约束。

**建议二选一，并在计划里写死：**

- **方案 A（推荐，改动最小）**：`mcp/` 运行时文件使用 ESM：`.mjs`（或 `.ts` + `tsx` 启动），例如 `npx tsx mcp/stdio.ts`；`api/mcp.ts` 使用动态 `await import('@modelcontextprotocol/sdk/...')`，`package.json` 增加 `"engines": { "node": ">=22" }`；类型检查单独用 `tsconfig.mcp.json`（`module: NodeNext`、`moduleResolution: NodeNext`），不要和现有 api 的 commonjs 配置混用。
- **方案 B**：新增 `tsconfig.mcp.json` 输出 `mcp/*.js` 并配 `mcp/package.json` `{"type":"module"}`，`npm run mcp:build` 生成后再 `node mcp/stdio.js`。

**同时把“Vercel 上 `StreamableHTTPServerTransport` 适配验证”升级为开工第一步的 spike，而不是实现后验证：**

- 验证 `StreamableHTTPServerTransport`（`sessionIdGenerator: undefined`、`enableJsonResponse: true`）能否使用 `handleRequest(req, res, req.body)` 的第三参 `parsedBody` 接收 Vercel 已解析的 body（`@vercel/node` 可能已消费流）；
- 验证 VercelResponse 作为 `ServerResponse` 能否正常结束响应；
- 若不兼容，再写一个最小 mock `IncomingMessage / ServerResponse` 适配器，直接返回 JSON。

### P0-6 云端 `COFFEE_API_BASE_URL` 未配置会自调用 localhost

`mcp/client.ts` 默认 `http://localhost:3000`。原计划只在 `.env.example` 写了本地 stdio 变量，没有说明云端形态所需配置。

**建议：**

- Vercel 生产环境显式配置 `COFFEE_API_BASE_URL=https://<生产域名>`（或优先读取 `VERCEL_PROJECT_PRODUCTION_URL` 派生 `https://...`，本地再回退 `http://localhost:3000`）；
- 不要从请求 Host 头直接拼 URL（有 Host 注入/SSRF 风险），只使用受信任的环境变量；
- 在文档 / `.env.example` 中区分：stdio 用 `COFFEE_API_BASE_URL` + `COFFEE_AGENT_TOKEN`；云端只需 `COFFEE_API_BASE_URL`（token 从请求头透传）。

---

## 5. 需要补齐的设计（P1）

### P1-1 搜索 SQL 必须转义 LIKE 通配符

原文：`AND name ILIKE ${'%' + search + '%'}`（与 `brand_roaster` 一起 OR 匹配）。

问题：

- 未转义 `%`、`_`、`\`，用户搜索 `100%` 或 `_` 会匹配错误；
- 空字符串 / 纯空格应视为不筛选；
- `OR` 必须加括号，否则会与 `user_id` / `deleted_at IS NULL` 运算符优先级混在一起；
- count 与 list 两条 SQL 必须共用同一 WHERE 条件；
- 应限制搜索字符串最大长度。

**建议写法：**

```ts
function escapeLike(input: string) {
  return input.replace(/[\\%_]/g, '\\$&');
}
const rawSearch = typeof req.query.search === 'string' ? req.query.search.trim() : '';
const search = rawSearch.slice(0, 100);
const pattern = `%${escapeLike(search)}%`;
// SQL: AND (name ILIKE ${pattern} ESCAPE '\' OR brand_roaster ILIKE ${pattern} ESCAPE '\')
```

搜索字段范围待确认（见第 10 节问题 2）：至少 `name + brand_roaster`，可考虑加 `producer / origin_region / flavor_notes`。

### P1-2 `list_beans` 缺分页与 limit 上限

原文 `list_beans({ search?, limit=50 })` 没有 `page`/offset，豆子超过 50 支后 Agent 拿不到剩余数据。建议：

- 入参加 `page`（默认 1），返回 `data + pagination(total, hasMore)`；
- 后端 `getBeans()` 对 `limit` 做上限（如 1–100）与最小值校验（当前 `parseInt(...) || 20` 对 `limit=-1` 等异常值未防护）；
- 工具返回值做 camelCase 映射，去掉 `user_id` 等内部字段。

### P1-3 参数校验必须镜像前端与数据库约束

后端大量约束来自数据库 CHECK 约束，违反时会返回 500 `INTERNAL_ERROR`（例如 `tasting.ts` 的 catch 将非 `ApiError` 统一转成 `CREATE_TASTING_FAILED` / `INTERNAL_ERROR`），Agent 无法据此修正。Zod schema 至少覆盖：

| 字段 | 约束 | 依据 |
|---|---|---|
| `rating` | 1–5 的整数 | `db/schema.sql:72` |
| `agtron` | 0–100 整数 | `db/schema.sql:28` |
| `waterTemp` | 0–110 数字 | `src/pages/tasting/record.vue:393` |
| `referencePrice` | ≥ 0 数字 | `add.vue:331-338` |
| `stock` | ≥ 0 数字（建议整数，与前端 `Math.round` 一致） | `api/beans.ts:31-36`、`add.vue:324` |
| `dose` | > 0 数字 | `api/tasting.ts:29-34` |
| `amount` | > 0 数字 | `api/inventory.ts:21-26` |
| `ratio` | 字符串，建议匹配 `^1:\d+(\.\d+)?$` | `record.vue:450` |
| `date` | 合法 ISO 或 `YYYY-MM-DD`，统一归一化 | `api/tasting.ts:154`、`api/stats.ts:118` |
| `name` | 非空字符串 | `api/beans.ts:159` |
| `brewMethod` / `grinder` / `dripper` | 建议选项枚举 + 允许“其他”自定义值 | `record.vue:223-225` |

### P1-4 错误与响应结构需要归一化

- `INSUFFICIENT_STOCK` 的 `details` 字段不一致：`api/tasting.ts:248`、`api/inventory.ts:218` 是 `{ stock: current_stock }`；`api/beans.ts:96` 是 `{ currentStock: ... }`（且是在 `amount < 0` 的 PATCH 路径）。`mcp/client.ts` 应统一提取为 `{ currentStock }`。
- `GET /api/stats`：`type=all` 返回顶层 `{ success, monthly, countries, depleted }`；其他类型返回 `{ success, data: [...] }`（`api/stats.ts:148-169`）。MCP 工具需统一输出结构；工具枚举应补 `daily`（需要 `month` 参数）。
- 401 响应只有 `{ error }` 没有 `error_code`，MCP 应对 401 做专门提示（Token 无效/已吊销/已过期，重新签发）。
- `create_tasting_record` 的后端响应（`api/tasting.ts:251-272`）不包含扣减后的剩余库存；若 Skill 需要告知“剩余 XXg”，MCP handler 在成功后额外调 `get_bean` 取 `stock` 一并返回，或再调一次 `/api/stats`。同理 `create_inventory_log` 的 OUT 响应也不带剩余库存。

### P1-5 品饮记录的删除 / 修改语义不安全

现状核对：

- `delete_tasting_record` → `api/tasting.ts:352-362` 只 `DELETE FROM tasting_records`，**不恢复库存、不删除 OUT 日志**；并且不检查影响行数，删除不存在的 id 也返回 `{ success: true }`。
- `update_tasting_record` → `api/tasting.ts:315-350` 允许改 `bean_id`、`date`、`dose`，**不校验目标 bean 归属 / 是否已删除**（改到不存在的 bean 会触发外键错误 → 500）；改 `dose` 不会调整库存或日志。
- `delete_bean` 是软删除（`api/beans.ts:289-320`），历史品饮/库存记录仍可读，可接受。

**建议：**

1. `update_tasting_record` 工具入参 **禁止 `beanId`、`dose`**（只允许体感/参数类字段：`date`、`brewMethod`、`dripper`、`filterPaper`、`grinder`、`grindSize`、`waterTemp`、`waterQuality`、`ratio`、`rating`、`notes`、`improvement`），避免账实不一致；
2. `delete_tasting_record` 的工具 description 明确写“删除记录不会恢复库存，也不会删除对应的出库日志”；Skill 要求删除前单独二次确认；
3. 为写/删工具设置 MCP `annotations`（`destructiveHint: true` / `readOnlyHint: true`），便于客户端展示风险提示；
4. 可选：后端 `deleteRecord` 增加影响行数判断，查无此记录返回 404 `RECORD_NOT_FOUND`，避免 Agent 误报成功。

### P1-6 令牌管理脚本的脚枪与吊销键

- **环境误选风险**：`scripts/seed-users.js:9-21` 用 `NODE_ENV==='production'` 或 `VERCEL_ENV==='production'` 选 `DATABASE_URL_PROD`，而 `.env.example:5` 顶部就是 `NODE_ENV=production`。本地复制 `.env.local` 后直接运行脚本可能写生产库。建议参考 `scripts/backfill-initial-weight.js`：显式 `--db=dev|prod`，生产写操作必须再加 `--yes`。
- `create` 需校验用户名存在且 `is_active = true`，不存在/禁用直接报错。
- `revoke <token_prefix>`：`token_prefix` 仅 16 位、非唯一约束，极小概率冲突或用户传了短前缀匹配多行。建议支持按 `token_prefix` 精确匹配且多行时报错，同时支持 `revoke-id <id>` 或 `revoke <完整 token>`；至少对 `token_prefix` 建索引。
- 令牌生成：建议 `crypto.randomBytes(32).toString('hex')` 加 `agt_` 前缀，库中存 `sha256(token)` 的 hex；明文只打印一次；`list` 输出 `id / prefix / name / created_at / last_used_at / revoked`。
- `last_used_at` 每次请求同步 `UPDATE` 会多一次写库往返，可先直接 await（简单正确），或按“距上次更新超过 60 秒才写”节流。
- `token_hash` 已有 `UNIQUE` 约束（自带唯一索引），额外 `idx_agent_tokens_hash` 冗余，可删；建议加 `idx_agent_tokens_prefix`。

### P1-7 字段定义与默认值多处重复

原文中同一套字段/默认值/选项会出现在四处：

1. `mcp/tools.ts` 的工具 description
2. `get_tasting_field_schema` 工具返回
3. `mcp/server.ts` 注册的 `record_brewing` prompt
4. `skills/coffee-assistant/SKILL.md`

必然漂移。**建议抽一份共享字段 schema**（例如 `mcp/field-schema.ts`：`{ field, label, required, type, unit, default, options?, askPrompt }`），由它生成：

- `get_tasting_field_schema` 的返回值；
- `create_tasting_record` / `update_tasting_record` 的 description 摘要；
- `record_brewing` prompt 的逐字段追问脚本；
- `SKILL.md` 只写流程规则并引用 `get_tasting_field_schema`，不重复抄字段清单。

补充：

- `dripper` 选项（`V60 / Origami / 金龙滤杯B75 / 其他`）原文漏列，且未来《用户装备自定义配置方案》会让器具选项按用户动态化，字段 schema 应标注“选项来源”并预留从用户装备读取的扩展点；
- 默认值口径与前端统一（见第 10 节问题 4）：前端默认 `dripper=V60`、`grinder=MAVO幻刺Pro`、`ratio=1:15`、`rating=5`、`brewMethod=手冲`；
- 日期规则写死：工具缺省用 `new Date().toISOString()`；用户只给 `YYYY-MM-DD` 时按 Asia/Shanghai 补全为带 `+08:00` 的 ISO 字符串，保证 `api/stats.ts:118` 的 `date::timestamptz AT TIME ZONE 'Asia/Shanghai'` 归属正确；
- `create_bean` 字段清单原文用了 `...`，需在实现时补全并与 `CoffeeBean` 类型、`add.vue` 对齐：`name, originCountry, originRegion, brandRoaster, producer, altitude, variety, flavorNotes, roastLevel, agtron, process, roastDate, referencePrice, stock, description`；注意后端 `POST /api/beans` 不接受 `initialWeight`（`initial_weight` 只在 `stock > 0` 时自动写成 `stock`），不要暴露该入参；`roastLevel`、`process` 的选项来自 `add.vue:223-228`（七档烘焙度、日晒/水洗/蜜处理/湿刨法/其他）；`origin` 若需要可由 `originCountry`/`originRegion` 派生（前端 `add.vue:357` 用 `·` 连接）。

### P1-8 测试门禁不足

`jest.config.js` 只跑 `**/*.test.js`（`testEnvironment: 'node'`、`moduleFileExtensions: ['js','json']`），现有测试都是 `src/` 下的前端页面测试，不覆盖 `api/` 和 `mcp/`。`npm run test:web` 不能证明中间件和搜索没回归。

**建议至少补纯函数单测（Node 内置 test runner 或 Jest 跑 `.test.js` 均可）：**

- Agent Token 前缀识别、`sha256` 哈希计算；
- LIKE 通配符转义函数；
- DB row ↔ camelCase 映射（bean、tasting、inventory log）；
- 错误归一化（`{stock}` / `{currentStock}`、`stats` 两种响应结构）；
- Zod 校验边界（rating 6、agtron 101、waterTemp 111、dose 0、空 name 等）。

**集成验证**继续用 Inspector / dev 库按第 8 节矩阵执行。

### P1-9 缺少 MCP 客户端配置示例

交付物应包含：

- stdio 配置示例（command / args / env），例如 `COFFEE_API_BASE_URL`、`COFFEE_AGENT_TOKEN` 由 MCP 客户端 `env` 字段传入，或 stdio 入口用 `dotenv` 读 `.env.local`；
- 远程配置示例：URL `https://<domain>/api/mcp` + 自定义请求头 `Authorization: Bearer agt_...`；
- MCP Inspector 验证命令（本地与远程各一条）；
- `api/mcp.ts` 是否需要 CORS 说明（服务端 Agent 互调不需要；浏览器型 MCP 客户端才需要，本期可不做）。

### P1-10 幂等与重复写入风险

Agent 在工具超时/网络错误后重试 `create_tasting_record`，会造成重复品饮记录并重复扣库存。现状 `api/tasting.ts:10` 的 `mapTastingFields` 支持 `body.id` 由客户端传入。

**建议**：`create_tasting_record` 增加可选 `idempotencyKey`（或直接允许 `recordId`）透传为 `id`，由下游生成稳定 id；或至少在 Skill 中要求“写入超时/失败时先 `list_tasting_records` 查询确认，再决定是否重试”。

### P1-11 Skill / Prompt 与写操作护栏

- `record_brewing` prompt 与 `SKILL.md` 内容不要各自维护一份完整脚本，前者返回简版或引用 `get_tasting_field_schema`；
- Skill 需补非品饮写入的护栏：`create_inventory_log`（OUT 会扣库存）、`update_bean`、`delete_*` 的调用条件与二次确认要求；
- `BEAN_NOT_FOUND` / `BEAN_DELETED` / `RECORD_NOT_FOUND` / `INSUFFICIENT_STOCK` / `STOCK_UPDATE_NOT_ALLOWED` / `VALIDATION_ERROR` / `INTERNAL_ERROR` 的建议动作表；
- “不知道/跳过”走默认值或留空；一次只问 1-2 个字段；用户一次给多个值则跳过对应追问；写库前复述摘要并等确认（这些原文已有，保留）。

---

## 6. 建议的最终技术方案

### 6.1 鉴权（A）

- 迁移 `db/migrations/008_create_agent_tokens.sql`（与装备方案编号协调）：
  - `agent_tokens(id VARCHAR(36) PK, user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE, name VARCHAR(100), token_hash VARCHAR(64) NOT NULL UNIQUE, token_prefix VARCHAR(16) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, last_used_at TIMESTAMP, revoked_at TIMESTAMP)`
  - 索引：`idx_agent_tokens_user_id(user_id)`、`idx_agent_tokens_prefix(token_prefix)`；`token_hash` 不再单独建索引。
- `api/auth/middleware.ts`：
  - 保留 `authenticate(req, res): Promise<string | null>`；
  - `Bearer ` 前缀检查与 401 文案不变；
  - `token.startsWith('agt_')` 分流到 `authenticateAgentToken`：计算 `sha256` → `SELECT ... FROM agent_tokens JOIN users ... WHERE token_hash = ? AND revoked_at IS NULL` 并校验 `is_active` → 更新 `last_used_at` → 返回 `user_id`；
  - 未命中返回 `401 { error: '无效的 Agent Token' }`（可加 `error_code: 'INVALID_AGENT_TOKEN'`，前端只按状态码拦截，不受影响）；
  - JWT 路径保持原逻辑与错误文案不变。
- `api/db/init.ts`、`server.js`、`db/schema.sql` 同步 `agent_tokens`；报错文案更新。
- `scripts/create-agent-token.js`：
  - `create <username> [name]`、`list <username>`、`revoke <token_prefix>`（多行匹配报错）、支持 `--db=dev|prod`（参考 `backfill-initial-weight.js`），生产写需 `--yes`；
  - `package.json` 加 `"agent-token": "node scripts/create-agent-token.js"`。

### 6.2 搜索（B）

- `api/beans.ts` 的 `getBeans()`：
  - 读取 `search`，`trim()`、长度上限（100）、转义 `% _ \`；
  - count 与 list 共用 `AND (name ILIKE ${pattern} ESCAPE '\' OR brand_roaster ILIKE ${pattern} ESCAPE '\')`；
  - 不传 `search` 时 SQL 与现状一致；
  - 顺手对 `limit` 做 1–100 的钳制（不影响前端传 20/1000 的旧调用？注意 `record.vue:239` 传了 `storage.getBeans(1, 1000)`，钳制上限需 ≥1000 或与前端对齐，例如上限 1000，避免破坏现有页面）。

### 6.3 MCP 层（C）

新增依赖：`@modelcontextprotocol/sdk`、`zod`（版本按 SDK 官方兼容矩阵锁定，安装后提交 lock 变更）。

| 文件 | 职责 |
|---|---|
| `mcp/client.ts` | 唯一出口：`COFFEE_API_BASE_URL`（云端读 env / `VERCEL_PROJECT_PRODUCTION_URL`，本地默认 `http://localhost:3000`）+ token（stdio 读 `COFFEE_AGENT_TOKEN`，HTTP 形态由请求头透传）；封装 `request(method, path, body)`；2xx 返回 JSON，非 2xx 归一化为结构化错误文本（`error_code`、`message`、`details`、`suggestedAction`）；请求带超时（`AbortSignal.timeout`） |
| `mcp/mapping.ts` | DB row → DTO（snake_case → camelCase，白名单字段）；`update_bean` 剔除 `stock`；错误 details 归一化（`stock` / `currentStock` → `currentStock`） |
| `mcp/field-schema.ts` | 单一字段 schema 源：品饮字段 + 豆子字段（`{ field, label, required, type, unit, default, options?, askPrompt }`） |
| `mcp/tools.ts` | 平台无关工具定义 `{ name, title, description, inputSchema(zod), annotations?, handler }`；13 个工具按原文清单，修正点：`list_beans` 加 `page`、`get_stats` 加 `daily` + `month`、`update_tasting_record` 禁止 `beanId`/`dose`、`create_tasting_record` 成功后附剩余库存、`get_bean` 说明仅返回未删除豆 |
| `mcp/server.ts` | `createServer(ctx)`：注册工具 + prompt `record_brewing`；prompt 内容从 `field-schema.ts` 生成或保持精简，避免与 SKILL.md 重复 |
| `mcp/stdio.ts` | 本地入口（`StdioServerTransport`）；按 P0-5 选定的 ESM/运行方式实现；加载 env（dotenv 可选） |
| `api/mcp.ts` | 云端入口：动态加载 SDK，`StreamableHTTPServerTransport`（无状态：`sessionIdGenerator: undefined`、`enableJsonResponse: true`）；从 `Authorization: Bearer agt_...` 取 token 透传；仅接受 POST（或按 SDK 要求处理 GET/DELETE）；可由 `api/mcp.ts` 先校验 `agt_` 前缀缺失直接 401 |

### 6.4 行为层（D）

- `skills/coffee-assistant/SKILL.md`：
  - 触发条件、追问顺序（定位豆 → 粉量 → 冲煮方式 → 比例/水温/水质 → 器具 → 评分/感受/改进）；
  - 规则：一次问 1–2 个字段；批量输入跳过；不知道/跳过走默认或留空；写前复述摘要并确认；时区 Asia/Shanghai；
  - 错误码处理表；
  - 写操作护栏（删除/修改/出入库的调用条件、二次确认、库存不回补提示）；
  - 示例对话（完整两轮）；
  - 注明 workbuddy / Trae 的引用方式与 MCP 客户端配置示例。

### 6.5 工程配置（E）

- `package.json`：新增依赖与 `"agent-token"` 脚本；可选 `mcp:build` / `mcp:inspect` 脚本；`"engines": { "node": ">=22" }`；
- `tsconfig.json`：按 P0-5 方案处理（若用独立 `tsconfig.mcp.json` 则不改主 tsconfig 的 module 配置，或只 include 用于类型检查）；
- `.env.example`：新增 `COFFEE_API_BASE_URL`、`COFFEE_AGENT_TOKEN`（说明云端只需 base url）；
- Vercel 环境变量：`COFFEE_API_BASE_URL`（生产域名）；
- `vercel.json`：无需改动路由，但先删除调试端点释放 Function 名额；
- `db/schema.sql`、`server.js`、`README.md` 同步；
- `.vercelignore` 无需改动（`mcp/` 不进 Function，仅被 `api/mcp.ts` 打包）。

---

## 7. 可执行开发计划

### M0 开工前预检（0.5 天，门禁）

- [ ] 确认 workbuddy 是否支持远程 Streamable HTTP MCP + 自定义 `Authorization` 请求头 + Skill 导入格式（问题 1）
- [ ] 确认用户拍板第 10 节问题 2–6
- [ ] 删除 `api/test.ts`、`api/simple-test.ts` 及 `server.js` 对应路由，确认 `api/**/*.ts` 数量 = 11，可加 `api/mcp.ts`
- [ ] 最小 spike：新增一个临时 `api/mcp.ts` 或分支，在 Vercel 预览部署验证 MCP SDK 加载、`initialize`、`tools/list`、`StreamableHTTPServerTransport` + `handleRequest(req, res, parsedBody)` 兼容性
- [ ] 确定本地 stdio 运行方式（tsx / .mjs）与 Node 版本约束

### M1 数据库与鉴权（1 天）

- [ ] `db/migrations/008_create_agent_tokens.sql`（编号与装备方案协调）
- [ ] `db/schema.sql` 同步表定义
- [ ] `api/db/init.ts` 增加 `agent_tokens` 列清单并更新报错文案
- [ ] `api/auth/middleware.ts` 增加 `agt_` 分支与 `authenticateAgentToken`
- [ ] `server.js` 同步 `AUTH_SCHEMA` 与 `authenticate()`
- [ ] `scripts/create-agent-token.js`（`create / list / revoke`、`--db`、`--yes`）
- [ ] `package.json` 加 `"agent-token"` 脚本
- [ ] dev 库执行迁移并通过第 8.2 节鉴权回归

### M2 后端查询能力（0.5 天）

- [ ] `api/beans.ts` 增加安全 `search`（转义、括号、count/list 一致、limit 处理）
- [ ] `api/tasting.ts` 增加按 `id` 单条查询（供 MCP update 合并使用）
- [ ] `server.js` 同步 search 与单条查询（保证本地链路可用）
- [ ] 后端纯函数/接口验证（第 8.1、8.2 节）

### M3 MCP 层（2 天）

- [ ] `mcp/mapping.ts`、`mcp/field-schema.ts`、`mcp/client.ts`
- [ ] `mcp/tools.ts` 13 个工具 + Zod 严格校验 + annotations
- [ ] `mcp/server.ts` 工具注册 + `record_brewing` prompt
- [ ] `mcp/stdio.ts` 与运行脚本
- [ ] `api/mcp.ts` 无状态 Streamable HTTP + Header 透传
- [ ] `.env.example`、Vercel 环境变量说明、MCP 客户端配置示例

### M4 行为层（0.5 天）

- [ ] `skills/coffee-assistant/SKILL.md`（从 `field-schema.ts` 对齐字段与默认值）
- [ ] 错误码处理表、写操作护栏、示例对话

### M5 测试与发布（0.5 天）

- [ ] 补纯函数单测（映射、转义、校验、错误归一化、token 解析）
- [ ] 按第 8 节完成本地/云端 Inspector 与 workbuddy 端到端验证
- [ ] 发布顺序：dev 迁移 → prod 迁移 → 部署代码（删除调试端点 + 新增 `api/mcp.ts`）
- [ ] 上线后验证 `agent_tokens` 表、`/api/mcp` 可用、网页登录 JWT 路径不回归

---

## 8. 测试与验收矩阵

### 8.1 纯函数单测（Node/Jest，不依赖数据库）

- [ ] `sha256` 哈希与 `agt_` 前缀识别
- [ ] `escapeLike`：`%`、`_`、`\`、空串、超长截断
- [ ] bean/tasting/inventory row → camelCase DTO 映射（含 `null` 字段）
- [ ] `update_bean` 合并后不含 `stock`
- [ ] 错误归一化：`{stock}` / `{currentStock}`、401 无 `error_code`、stats `all` 与 `data` 两种结构
- [ ] Zod 校验边界：rating=0/6、agtron=-1/101、waterTemp=111、dose=0、amount=0、空 name、非法 date、非法 ratio

### 8.2 鉴权与搜索回归（dev 库 + 本地/预览 API）

- [ ] Agent Token 调 `GET /api/stats?type=all` → 200
- [ ] `revoke` 后同一 Token → 401
- [ ] 不存在 / 已吊销 / 禁用用户的 Token → 401
- [ ] 网页登录 JWT 调同一接口 → 仍 200（JWT 路径未破坏）
- [ ] 未传 Authorization → 401（原逻辑）
- [ ] 未执行 008 迁移时：鉴权接口返回带迁移提示的 500（仅在 dev 验证后立即迁移）
- [ ] `GET /api/beans?search=<关键字>` 只返回匹配项（name 或 brand_roaster）
- [ ] `GET /api/beans?search=%`、`search=_` 不会变成全表通配
- [ ] 不传 `search` 时结果与改动前一致
- [ ] `GET /api/tasting?id=<recordId>` 返回单条，不存在返回 404

### 8.3 MCP 本地形态

- [ ] `npx @modelcontextprotocol/inspector <stdio 启动命令>` 能列出 13 个工具与 `record_brewing` prompt
- [ ] `list_beans(search)` 能定位中文名称/品牌
- [ ] `update_bean` 只改 `name` 后，其余字段（产地、品牌、烘焙日期、风味、存量）保持不变
- [ ] `create_tasting_record`（dose=15）：
  - [ ] 品饮记录已创建（字段 camelCase 输出、默认值生效）
  - [ ] 该豆 `stock` 减少 15
  - [ ] `list_inventory_logs` 多出一条 OUT（note=品饮消耗）
  - [ ] 返回结果包含扣减后剩余库存
- [ ] `update_tasting_record` 只改 `notes`/`rating` 后，`dose`、`brew_method`、`water_temp` 等未改字段保持不变
- [ ] 错误路径：
  - [ ] 库存不足 → 可读错误含 `INSUFFICIENT_STOCK` 与当前库存
  - [ ] 不存在的 `beanId` → `BEAN_NOT_FOUND`
  - [ ] 已删除豆 → `BEAN_DELETED`
  - [ ] 非法参数（rating=6、waterTemp=111）→ 在 MCP 校验层被拒绝，不出现 500
  - [ ] `delete_tasting_record` 提示库存不回补；删除不存在记录明确报错或提示

### 8.4 MCP 云端形态

- [ ] 部署后 MCP Inspector 或 workbuddy 连 `https://<domain>/api/mcp`，重复 8.3 核心用例
- [ ] 不带 Token / 错误 Token → 401
- [ ] Vercel 环境变量 `COFFEE_API_BASE_URL` 指向生产域名，不出现 localhost 自调用
- [ ] 无状态模式下连续多次工具调用均成功（无需 session）
- [ ] Vercel Function 数量 ≤ 12，部署日志无 ESM/require 错误

### 8.5 端到端

- [ ] 在 workbuddy 里说“帮我记录一次冲煮”，观察：
  - [ ] 按 SKILL.md 顺序逐字段追问（先定位豆，多候选时列候选不猜 beanId）
  - [ ] “不知道/跳过”走默认或留空
  - [ ] 写库前复述摘要并等待确认
  - [ ] 确认后落库成功，库存与出库日志联动正确
  - [ ] 尝试让 Agent 直接删除记录时触发二次确认与库存不回补提示

---

## 9. 发布与回滚

### 发布顺序（必须遵守）

1. **确认 Function 名额**：`api/**/*.ts` 数量 ≤ 12（先删除 `api/test.ts`、`api/simple-test.ts`）。
2. **dev 库**执行 `008_create_agent_tokens.sql`。
3. **prod 库**执行 `008_create_agent_tokens.sql`（先备份/确认 Neon 可回滚点）。
4. 配置 Vercel 环境变量 `COFFEE_API_BASE_URL`。
5. 部署代码（含 `api/mcp.ts`、更新后的 `api/beans.ts`、`api/tasting.ts`、`middleware.ts`）。
6. `npm run agent-token -- --db=prod create admin workbuddy` 生成令牌，仅保存一次。
7. 按第 8.4 节验证云端 MCP 与网页 JWT 路径。

### 回滚

- 代码回滚不会破坏 `agent_tokens` 表（旧代码不引用它）。
- 不要先删 `agent_tokens` 表再回滚代码：若新代码仍在运行会触发 `AUTH_SCHEMA` 校验 500。
- 如果鉴权中间件出问题：优先回滚代码，表可保留。

---

## 10. 待确认问题（用户拍板）

| # | 问题 | 建议默认 |
|---|---|---|
| 1 | **workbuddy 接入形态**：只支持本地 stdio，还是支持远程 `Streamable HTTP` + 自定义 `Authorization` 请求头？Skill 的导入格式是 YAML frontmatter 还是纯文本提示词？ | 先做 M0 最小连通性验证；若不支持远程 Header，云端形态降级为可选项 |
| 2 | **搜索字段范围**：只搜 `name + brand_roaster`，还是加上 `producer / origin_region / flavor_notes`？ | `name + brand_roaster` 起步，字段可在共享查询条件里扩展 |
| 3 | **品饮记录修改/删除权限**：Agent 是否允许改 `dose`/`beanId`、是否允许直接删除？ | `update` 禁止改 `beanId`/`dose`；`delete` 需二次确认并提示库存不回补 |
| 4 | **默认值口径**：是否与前端表单完全一致（`dripper=V60`、`grinder=MAVO幻刺Pro`），还是仅保留 `手冲 / 1:15 / 5`？ | 与前端一致，减少网页/Agent 录入口径差异 |
| 5 | **迁移编号**：MCP 占用 008，装备方案后移（010/011 已被 AI 识图计划占用，装备方案可用 012）？ | MCP 用 008 |
| 6 | **Token 脚本安全**：是否改为显式 `--db=dev\|prod`，生产写操作加 `--yes`？ | 是（对齐 `backfill-initial-weight.js`） |

---

## 11. 附录

### 11.1 当前代码依据

- `api/auth/middleware.ts:14-56`：`authenticate()` 首先调用 `ensureAuthSchemaReady()`；JWT 校验与用户检查。
- `api/auth/login.ts:14-16`：记住我 30d / 未勾选 1d。
- `api/db/init.ts:3-19`：`AUTH_SCHEMA` / `BUSINESS_SCHEMA`；`:56` 报错文案写死 007。
- `api/beans.ts:8-29`：`mapBeanFields`（camelCase 入参）；`:31-36` `parseNonNegativeStock`；`:96` `{ currentStock }`；`:121-152` `getBeans()` 仅分页；`:234-252` PUT 禁止直接改库存；`:289-320` 软删除。
- `api/tasting.ts:8-27`：`mapTastingFields`；`:83-147` `getRecords()` 忽略 `id`；`:149-313` 原子创建（扣库存 + OUT 日志 + 品饮记录），`:248` `{ stock }`；`:315-350` `updateRecord()` 无字段/归属校验；`:352-362` `deleteRecord()` 无库存回补、无 404。
- `api/inventory.ts:139-310`：IN/OUT 原子库存联动，`:218` `{ stock }`；`:312-316` delete 无 404。
- `api/stats.ts:10-131`：monthly / countries / depleted / daily；`:148-169` 返回结构差异。
- `src/utils/storage.ts:367-442`：`normalizeCoffeeBean`、`normalizeInventoryLog`、`normalizeTastingRecord` 的 snake_case → camelCase 规则。
- `src/pages/tasting/record.vue:205-226` 默认值；`:223-225` 选项；`:371-476` 创建品饮记录流程与校验；`:393` 水温 0–110。
- `src/pages/beans/add.vue:223-228` 烘焙度/处理方式选项；`:307-330` 重量 ↔ 烘焙日期成对校验；`:352-370` 建豆 payload。
- `src/utils/error.ts:32-45`：401 自动清登录态（所以 Agent Token 的 401 文案需避免误伤网页逻辑，但状态码一致即可）。
- `vercel.json:34-38`：`api/**/*.ts` 每个 `.ts` 一个 Function；`:53-55` `/api/(.*)` 重写。
- `tsconfig.json:4,11,16`：`module: commonjs`、`moduleResolution: node`、`include: api/**/*.ts, types/**/*.d.ts, src/**/*.vue`。
- `package.json`：无 `engines`、无 `"type": "module"`、无 MCP/zod 依赖；`test:web` 对应 `jest`。
- `jest.config.js:3`：`testMatch: ['**/*.test.js']`；现有测试文件均在 `src/`。
- `server.js:33-90`：本地 Express 的 `AUTH_SCHEMA` / `ensureSchemaReady` 副本；`:115` 独立 `authenticate()`；`:301` 起 beans 路由；`:872-910` 调试端点路由。
- `db/migrations/`：001–007、009，无 008；`db/schema.sql` 为结构快照。
- `scripts/backfill-initial-weight.js`：显式 `--db=dev|prod` + `--write` + `--yes` 的安全脚本范式。
- `documents/plans/用户装备自定义配置方案.md:144`：也声明 `008_create_user_equipment.sql`，编号需协调。

### 11.2 建议的 `agent_tokens` 迁移（008）

```sql
CREATE TABLE IF NOT EXISTS agent_tokens (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  name VARCHAR(100),
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  token_prefix VARCHAR(16) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_used_at TIMESTAMP,
  revoked_at TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_agent_tokens_user_id ON agent_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_agent_tokens_prefix ON agent_tokens(token_prefix);
```

### 11.3 错误码与建议动作（MCP 归一化后）

| error_code | 场景 | 建议动作 |
|---|---|---|
| `INVALID_AGENT_TOKEN`（建议新增） | Token 不存在/已吊销/用户禁用 | 告知用户重新执行 `npm run agent-token -- create <username>` |
| `BEAN_NOT_FOUND` | beanId 不存在或非当前用户 | 回到 `list_beans(search)` 让用户重选 |
| `BEAN_DELETED` | 豆已软删除 | 回到选豆步骤或先恢复/更换豆 |
| `RECORD_NOT_FOUND` | 品饮记录不存在 | 提示无法修改/删除 |
| `INSUFFICIENT_STOCK` | 库存不足（details 归一化为 `currentStock`） | 报当前库存，建议先用 `create_inventory_log` 入库 |
| `STOCK_UPDATE_NOT_ALLOWED` | 通过 PUT 改了 stock | MCP 层不应触发（合并时剔除 stock） |
| `VALIDATION_ERROR` | 字段校验失败（含 month 格式等） | 按错误信息补正参数 |
| `INTERNAL_ERROR` | 后端未预期错误 | 提示稍后重试，不要重复盲目写入 |

### 11.4 本次不做（维持原计划，补充说明）

- 不改 H5 页面与前端 `api.ts`（但需改 `server.js` 本地镜像，属于开发服务端代码）
- 不做 OAuth / 多用户授权页面（Token 用脚本签发）
- 不做 Agent 的编辑/撤销审计日志、限流（**风险已显式接受**；建议预留 `agent_tokens.scope` 或至少保留 `token_prefix/name` 便于人工追溯）
- 不引入 Redis 或任何会话存储

---

> 本文件只做评审与执行计划，未修改任何业务代码；原计划文件 `documents/plans/ai-agent-entry-mcp-plan.md` 保留原样。待第 10 节问题确认后，可从 M0 开始执行；M0 的 Vercel MCP SDK spike 与 workbuddy 连通性确认完成前，不建议进入 M1 之后的实现。
