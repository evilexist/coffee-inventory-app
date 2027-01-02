# 让 AI Agent（workbuddy）能对话式录入咖啡数据 —— 规划

> **已废弃（2026-12-26）**：本 MCP 方案已由《[Coffee Box 只读访问令牌开发计划 v1.0.55 最终版](Coffee%20Box%20%E5%8F%AA%E8%AF%BB%E8%AE%BF%E9%97%AE%E4%BB%A4%E7%89%8C%E5%BC%80%E5%8F%91%E8%AE%A1%E5%88%92-v1.0.55-%E6%9C%80%E7%BB%88%E7%89%88.md)》取代，不再按本计划实施；本计划占用的 `008` 迁移号已废弃并保持空缺，`agent_tokens` / `agt_` 方案作废；只读访问能力统一使用 `api_tokens` 表（迁移 `010_create_api_tokens.sql`）与 `cb_ro_` 只读令牌。

## 1. 结论：需要 MCP，Skill 只是补充

两者职责不同，缺一不可：

| 层次 | 形态 | 解决什么 |
| --- | --- | --- |
| 能力层 | **MCP Server**（本方案核心） | 让任意 Agent 按标准协议拿到"查豆 / 写品饮 / 出入库 / 统计"的工具，并带上身份鉴权、参数校验、写入后的库存联动 |
| 行为层 | **Skill / 系统提示词**（附件形式） | 定义"记录一次冲煮"时的逐字段追问顺序、默认值、确认后写入的对话流程 |

为什么不能只用 Skill：Skill 只是给某个 Agent 平台的一份说明书，它自身无法携带鉴权、也无法跨平台复用；一旦换 Agent 就要重写。而 MCP 是跨平台标准，且能承载 token 与错误语义。

为什么不能只用 MCP：MCP 只暴露工具，不规定"先问什么再问什么"。逐字段询问是提示词/Skill 的职责。

**采用 MCP + Skill 组合，MCP 为唯一必需项。**

## 2. 现状分析

- 前端：uni-app（Vue3）H5，`src/utils/api.ts` 统一走 `fetch('/api/...')`，鉴权用 `Authorization: Bearer <JWT>`。
- 后端：Vercel Serverless，`api/*.ts` 每个文件一个端点，`vercel.json` 里 `/api/(.*)` → `/api/$1.ts`。
- 鉴权：[middleware.ts](file:///Users/liuzhao/Downloads/coffee-inventory-app/api/auth/middleware.ts) 的 `authenticate()` 只接受 30 天 JWT（`api/auth/login.ts` 签发），校验后返回 `userId`；**所有业务端点都调用它**。
- 业务端点：
  - `GET|POST|PUT|DELETE /api/beans`（另有 `PATCH` 原子改库存）
  - `GET|POST|DELETE /api/inventory`
  - `GET|POST|PUT|DELETE /api/tasting`（POST 时若带 `dose`，会在一条 SQL 内完成扣库存 + 写出库日志 + 写品饮记录）
  - `GET /api/stats?type=all|monthly|countries|depleted`
- 数据表：`users` / `coffee_beans` / `inventory_logs` / `tasting_records`（见 [schema.sql](file:///Users/liuzhao/Downloads/coffee-inventory-app/db/schema.sql)）。schema 自检在 [init.ts](file:///Users/liuzhao/Downloads/coffee-inventory-app/api/db/init.ts) 里维护 `AUTH_SCHEMA` / `BUSINESS_SCHEMA` 列清单。
- 品饮记录字段（来自 [record.vue](file:///Users/liuzhao/Downloads/coffee-inventory-app/src/pages/tasting/record.vue#L200-L215) 与 [types/index.ts](file:///Users/liuzhao/Downloads/coffee-inventory-app/src/types/index.ts#L43-L59)）：`beanId`、`date`、`dose`、`brewMethod`、`dripper`、`filterPaper`、`grinder`、`grindSize`、`waterTemp`、`waterQuality`、`ratio`、`rating`、`notes`、`improvement`。
  可选值：`brewMethod` ∈ 手冲/杯测/聪明杯/爱乐压/法压壶/冷萃/冰滴/其他；`grinder` ∈ MAVO幻刺Pro/司令官C40/1ZPresso/迈赫迪EK43/Ditting807/Baratza Encore/Fellow Ode/其他。

**两个必须处理的关键差异点：**

1. 现有 JWT 只适合浏览器，不适合长期运行的 Agent；需要独立的 Agent Token。
2. `GET /api/beans` **没有按名称搜索**，只有分页。Agent 需要"这包豆是哪一支"的定位能力，不能靠前端式全量本地过滤（项目历史教训）。
3. `PUT /api/beans` 和 `PUT /api/tasting` 是**全字段覆盖**（`stock` 等未传字段会被写成 `undefined`）。MCP 侧必须实现"读取 → 合并 → 整体提交"，否则会清空数据。

## 3. 总体架构

```
workbuddy (任意 Agent)
   │  MCP 协议
   ├─ 本地形态： node mcp/stdio.js    ← 复用同一份工具定义
   └─ 云端形态： https://<vercel-domain>/api/mcp  (Streamable HTTP, 无状态)
                     │  统一出口 mcp/client.ts：Bearer <Agent Token>
                     ▼
             现有 Vercel API（/api/beans、/api/tasting、/api/inventory、/api/stats）
                     │  authenticate() 兼容 Agent Token
                     ▼
                  Neon PostgreSQL
```

关键设计：**MCP 层不直连数据库**，只调用现有 HTTP API。好处是三处复用（H5 / 小程序 / Agent）同一套业务校验与事务逻辑（库存不足、豆已删除、原子扣减），零业务重复实现。

## 4. 具体改动

### A. 后端：Agent Token 鉴权（核心）

**A1. 新增迁移** `db/migrations/008_create_agent_tokens.sql`

```sql
CREATE TABLE IF NOT EXISTS agent_tokens (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  name VARCHAR(100),
  token_hash VARCHAR(64) NOT NULL UNIQUE,   -- sha256(token) 的 hex
  token_prefix VARCHAR(16) NOT NULL,        -- 便于识别/吊销，如 agt_3f9a2c
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_used_at TIMESTAMP,
  revoked_at TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_agent_tokens_user_id ON agent_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_agent_tokens_hash ON agent_tokens(token_hash);
```

仅存哈希，明文只在生成时打印一次。

**A2. 扩展 schema 自检** [init.ts](file:///Users/liuzhao/Downloads/coffee-inventory-app/api/db/init.ts#L3-L5)
`AUTH_SCHEMA` 增加 `agent_tokens: ['id','user_id','name','token_hash','token_prefix','created_at','last_used_at','revoked_at']`，让缺表时给出与现有风格一致的报错。

**A3. 改造** [middleware.ts](file:///Users/liuzhao/Downloads/coffee-inventory-app/api/auth/middleware.ts)
保持函数签名与返回不变（`Promise<string | null>`），内部拆分：

```ts
// 仅新增分派逻辑；两个子函数各自负责 res.status(401) 与返回 userId
const token = authHeader.substring(7);
return token.startsWith('agt_')
  ? authenticateAgentToken(token, res)
  : authenticateJwt(token, res);
```

`authenticateAgentToken`：
- `sha256(token)` → 查 `agent_tokens`，条件 `token_hash = ? AND revoked_at IS NULL`，join `users` 校验 `is_active`；
- 未命中 → `401 { error: '无效的 Agent Token' }`（与现有 401 文案风格一致，前端全局 401 拦截逻辑不受影响）；
- 命中 → `UPDATE agent_tokens SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?`，返回 `user_id`。

**收益**：`api/beans.ts`、`api/tasting.ts`、`api/inventory.ts`、`api/stats.ts` **一行都不用改**，Agent 天然获得全部能力。

**A4. 令牌管理脚本** `scripts/create-agent-token.js`（风格对齐 [seed-users.js](file:///Users/liuzhao/Downloads/coffee-inventory-app/scripts/seed-users.js)，`dotenv` 读 `.env.local`，按 `NODE_ENV/VERCEL_ENV` 选 `DATABASE_URL_DEV/PROD`）：

```
node scripts/create-agent-token.js create <username> [令牌名]   # 生成并打印 agt_xxx（仅此一次）
node scripts/create-agent-token.js list <username>             # 列出 prefix / name / last_used_at / 是否吊销
node scripts/create-agent-token.js revoke <token_prefix>       # 置 revoked_at
```

`package.json` 增加 `"agent-token": "node scripts/create-agent-token.js"`。

### B. 后端：咖啡豆按名称搜索

`api/beans.ts` 的 `getBeans()` 增加可选 `search` 参数，用 `AND name ILIKE ${'%' + search + '%'}`（与 `brand_roaster` 一起 OR 匹配），同步用于 count 与 list 两条 SQL。不改默认行为（不传 `search` 时与现状完全一致）。

理由：Agent 说"华中科技大学那个豆"时必须能服务端检索，不能拉全量再本地过滤。

### C. MCP 工具层（新增 `mcp/` 目录）

新增依赖：`@modelcontextprotocol/sdk`、`zod`。

| 文件 | 职责 |
| --- | --- |
| `mcp/client.ts` | 唯一出口。读取 `COFFEE_API_BASE_URL`（默认 `http://localhost:3000`）与 token（stdio 用 `COFFEE_AGENT_TOKEN`；HTTP 形态用请求头透传），封装 `request(method, path, body)`，把后端 `{error, error_code, details}` 转成结构化 MCP 错误文本（含 `error_code` 与建议动作） |
| `mcp/tools.ts` | 平台无关的工具定义：`{ name, title, description, inputSchema(zod), handler }`。**`description` 要写清字段语义、单位、必填性、默认值**（这是 Agent 逐字段追问的依据） |
| `mcp/server.ts` | `createServer(transportCtx)`：把 `tools.ts` 注册到 `McpServer`，另外注册一个 MCP **prompt** `record_brewing`（返回"逐字段追问脚本"）与一个 **tool** `get_tasting_field_schema` |
| `mcp/stdio.ts` | 本地入口：`StdioServerTransport` |
| `api/mcp.ts` | 云端入口：`StreamableHTTPServerTransport`（无状态：`sessionIdGenerator: undefined`, `enableJsonResponse: true`），从 `Authorization: Bearer agt_...` 取 token 透传给 `mcp/client.ts` |

**工具清单（13 个）**

咖啡豆：
1. `list_beans({ search?, limit=50 })`
2. `get_bean({ beanId })`
3. `create_bean({ name, originCountry?, originRegion?, brandRoaster?, roastLevel?, process?, roastDate?, variety?, flavorNotes?, agtron?, referencePrice?, stock?, description?, ... })` — `stock > 0` 时后端会自动补一条"系统初始化入库"
4. `update_bean({ beanId, patch })` — **内部 GET → 合并 → PUT**（因 PUT 是全量覆盖）
5. `delete_bean({ beanId })` — 软删除

品饮：
6. `create_tasting_record({ beanId, date?, dose, brewMethod?, dripper?, filterPaper?, grinder?, grindSize?, waterTemp?, waterQuality?, ratio?, rating?, notes?, improvement? })`
   - `date` 缺省 = 当前时间 ISO；`dose` 必填（决定扣库存）；`ratio` 缺省 `1:15`；`rating` 缺省 5；`brewMethod` 缺省 `手冲`
   - 明确在 description 里写：**会自动扣减库存并生成一条 OUT 出入库日志**
7. `list_tasting_records({ beanId?, page?, limit? })`
8. `update_tasting_record({ recordId, patch })` — 同样 GET 合并；description 注明"改 dose 不会同步调整库存"
9. `delete_tasting_record({ recordId })`
10. `get_tasting_field_schema()` — 返回字段有序清单：`{ field, label, required, type, unit, default, options?, askPrompt }`，Agent 据此逐条追问（比让模型自己读一堆 description 更稳）

出入库与统计：
11. `create_inventory_log({ beanId, type: 'IN'|'OUT', amount, date?, roastDate?, note? })`
12. `list_inventory_logs({ beanId?, page?, limit? })`
13. `get_stats({ type: 'all'|'monthly'|'countries'|'depleted' })`

（编号到 13，实现时按此清单落地；不新增后端端点。）

### D. 行为层：Skill / 系统提示词

新增 `skills/coffee-assistant/SKILL.md`，内容即 workbuddy 可直接粘贴的系统提示词 + Trae 可识别的 Skill 描述，覆盖：

- **触发**：用户说"记一次冲煮 / 我刚喝了 XX / 记一下品饮"。
- **逐字段追问顺序**（先定位豆，再问必要数值，最后问体感）：
  1. 哪支豆 → 调 `list_beans(search)`；多结果时列候选让用户选，**不猜 beanId**
  2. 粉量 dose（g，必填，并提示"将从库存扣减"）
  3. 冲煮方式 brewMethod（给选项，默认 手冲）
  4. 比例 ratio（默认 1:15）、水温 waterTemp、水质 waterQuality
  5. 器具 dripper / filterPaper / grinder / grindSize（可跳过）
  6. 评分 rating（1-5，默认 5）、notes、improvement
- **规则**：
  - 一次只问 1-2 个字段，允许用户一次给多个值（给全了就跳过对应追问）
  - 用户说"不知道/跳过"即走默认值或留空，不反复追问
  - 写库前必须先复述一份摘要并等确认
  - 错误码处理：`INSUFFICIENT_STOCK` → 报当前库存并建议先入库；`BEAN_NOT_FOUND` / `BEAN_DELETED` → 回到选豆步骤
  - 日期用用户本地时区（Asia/Shanghai）
- **示例对话**：一段完整的两轮"记录一次冲煮"演示。

### E. 工程配置

- `package.json`：新增依赖与 `"agent-token"` 脚本
- [tsconfig.json](file:///Users/liuzhao/Downloads/coffee-inventory-app/tsconfig.json)：`include` 增加 `"mcp/**/*.ts"`（当前只含 `api/**/*.ts`）
- `.env.example`：新增
  ```
  # MCP 本地形态（stdio）
  COFFEE_API_BASE_URL=http://localhost:3000
  COFFEE_AGENT_TOKEN=agt_xxxxxxxx
  ```
- `vercel.json`：无需改动（`/api/(.*)` 重写已覆盖 `api/mcp.ts`，`api/**/*.ts` 构建规则也已覆盖）。

## 5. 假设与决策

| 决策 | 选择 | 理由 |
| --- | --- | --- |
| 鉴权 | 独立 Agent Token（哈希存库，可吊销、可多枚） | 你已确认；与登录 JWT 解耦，避免 30 天过期与改密码才能吊销 |
| Token 传递 | 云端形态从请求头透传；stdio 形态用环境变量 | 单用户部署下环境变量足够；透传方案不阻碍未来多用户 |
| 传输 | Streamable HTTP（无状态，不引 Redis）+ stdio | 免第三方依赖、免会话存储成本；两种 Agent 形态都要 |
| 业务实现位置 | MCP 只做 HTTP 薄封装，不直连 DB | 复用已有原子事务与校验，零逻辑重复 |
| 能力范围 | 品饮 + 咖啡豆 + 出入库 + 统计全覆盖（13 个工具） | 你已确认 |
| 是否改前端 | 不改 | 本次只新增 Agent 侧能力 |
| 迁移执行 | 008 需手动在 dev 与 prod 库各跑一次 | 与现有 001–007 的运维方式一致 |

**待实现时验证的技术点**：Vercel Serverless 下 `StreamableHTTPServerTransport` 无状态模式的 req/res 适配（`VercelRequest/VercelResponse` 继承 Node 的 `IncomingMessage/ServerResponse`，预期可直接传入；若 SDK 版本不兼容，退化为在 `api/mcp.ts` 内用 `@modelcontextprotocol/sdk` 的 `handleRequest` + 手动 JSON 响应）。

## 6. 验证步骤

1. **迁移**：对 dev 库执行 `db/migrations/008_create_agent_tokens.sql`。
2. **造令牌**：`npm run agent-token -- create admin workbuddy`，得到 `agt_...`。
3. **鉴权回归**（关键，改的是公共中间件）：
   - Agent Token 调 `GET /api/stats?type=all` → 200；
   - `revoke` 后用同一 token → 401；
   - 网页登录拿到的 JWT 调同一接口 → 仍 200（JWT 路径未被破坏）；
   - 前端跑 `npm run test:web`（现有 Jest 用例）不回归。
4. **搜索**：`GET /api/beans?search=<关键字>` 只返回匹配项；不传 `search` 时结果与改动前一致。
5. **MCP 本地形态**：`npx @modelcontextprotocol/inspector node mcp/stdio.js`，依次执行 `list_beans` → `create_tasting_record`（dose=15）→ 确认①品饮记录已创建 ②该豆 `stock` 减少 15 ③`list_inventory_logs` 多出一条 OUT。
6. **MCP 云端形态**：部署后在 MCP Inspector 或 workbuddy 中连 `https://<domain>/api/mcp`，重复步骤 5；并验证错误路径（库存不足、不存在的 beanId）返回可读错误。
7. **端到端**：在 workbuddy 里说"帮我记录一次冲煮"，观察是否按 `skills/coffee-assistant/SKILL.md` 的顺序逐字段追问，并在确认后成功落库。

## 7. 本次不做

- 不改 H5 页面与前端 `api.ts`（前端体验无变化）
- 不做 OAuth / 多用户授权页面（Token 用脚本签发）
- 不做 Agent 的编辑/撤销审计日志、限流
- 不引入 Redis 或任何会话存储
