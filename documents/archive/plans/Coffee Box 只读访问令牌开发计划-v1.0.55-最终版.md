# Coffee Box 只读访问令牌开发计划

> 来源：Notion 计划页（https://app.notion.com/p/Coffee-Box-441b43da51458170861ed256f49fbbae）
> 页面标题：Coffee Box 只读访问令牌开发计划
> 最后编辑：2026-12-26T09:43:00.000Z
> 导出时间：2026-12-26T09:18:01.445Z（2026-12-26 17:55 手动同步 17:43 的两处变更）
> 说明：本文件为 Notion 当前最终版本快照（目标版本 v1.0.55）。

状态：OpenCode 技术评审已完成，评审意见与修订要求已并入本页；2026-12-26 主人改拍板令牌永久有效（取消 90 天过期，除非用户主动吊销/停用）；2026-12-26 追加令牌管理说明（入口 icon-info + 页内说明）及创建成功后的「复制给 Agent 的连接指令」；2026-12-26 再调整：保留可空 expires_at 字段与后端过期判断逻辑，前端默认写入 NULL 并按「永不过期」运行/显示。本页已同步修订，待 OpenCode 按本版执行。

执行人：OpenCode。先完成「评审修订要求」中的部署前清理（删除调试端点、确认 Function 数 ≤12）与测试工具链接入，再按正文实现 v1.0.55；部署顺序严格按正文：先在生产库和开发库执行 010 迁移，再合并或推送触发 Vercel 自动部署，最后线上验收。执行进展和结果回留言板通知，并写在本页末尾的「执行回报」一节。遇到正文没覆盖、需要主人拍板的问题，先停下来在留言板提问，不要自行扩大范围。

---

目标版本：v1.0.55。package.json、package-lock.json、src/manifest.json 的 versionName 同步为 1.0.55，manifest 的 versionCode 为字符串 "155"。版本号与代码同批提交、构建前落定，不在部署后补升。

修订依据：2026-12-25 Mingle 独立评审（有条件通过，4 项阻断）与主人同日拍板的 4 点；2026-12-26 OpenCode 技术评审（修订后通过：2 项阻断、5 项高优先级及若干文档项）；2026-12-26 主人改拍板：令牌改为永久有效，取消 90 天过期，仅在用户主动吊销（停用）后失效；2026-12-26 追加：令牌管理说明文案与「复制给 Agent 的连接指令」功能，界面统一称令牌（Auth Token）；2026-12-26 再调整：保留 expires_at 可空字段及后端过期判断/状态/配额逻辑，前端默认永不过期。以上均已并入正文与「评审修订要求（2026-12-26 OpenCode 技术评审）」一节，执行者照此实现即可。OpenCode 评审意见见页面末尾对应一节。

## 背景与目标

现状：Coffee Box 的数据接口已经齐全，GET /api/beans、GET /api/inventory、GET /api/tasting、GET /api/stats 都能返回当前用户的数据，但鉴权只有一种方式，即账号密码登录后拿到的 JWT。JWT 绑定主账号、全权限、有效期最长 30 天，不适合交给 AI agent 长期使用。

本计划新增只读访问令牌（Auth Token，下称令牌）。用户在「我的 → 令牌管理」创建令牌，可复制一段给 Agent 的连接指令（含明文令牌），或自行配置到 Agent 的安全凭据中。agent 不打开网页、不需要账号密码，直接带令牌调用接口读取品饮、库存和统计数据。令牌只能读，不能写；创建后默认永不过期（expires_at 为 NULL），除非用户主动吊销（停用）。

## 已确认的设计决定

- 令牌默认永不过期：数据库保留 expires_at TIMESTAMPTZ 可空字段和后端过期判断逻辑，NULL 表示永不过期；前端本期不提供有效期设置，创建令牌时一律写入 NULL，按「永不过期」运行/显示（主人 2026-12-26 决定，取代此前固定 90 天及取消过期字段的方案）。后端仍保留过期判断、已过期状态和有效名额计算逻辑，供未来启用或已有非空数据使用。不做「吊销全部令牌」，改密码不自动吊销令牌；吊销采用软删除（revoked_at），记录保留在列表中，不提供物理删除。

- 只读范围是四个数据接口的全部 GET：/api/beans、/api/inventory、/api/tasting、/api/stats，包括 /api/beans 的 includeDeleted=true 读取已删除豆和分页拉取全量（主人拍板可以）。用令牌发起 POST、PUT、PATCH、DELETE 一律返回 403，错误码 READ_ONLY_TOKEN，四个接口一致，包括 POST /api/stats。

- 令牌不能管理令牌。创建、查看、吊销令牌的接口和 verify-token 只接受正常登录的 JWT，用令牌调用返回 403，错误码 TOKEN_NOT_ALLOWED，防止令牌泄露后被用来增发新令牌。

- 令牌明文只在创建成功时显示一次，之后任何接口都不再返回。数据库只存令牌的 SHA-256 哈希，不存明文。创建成功弹层可基于本次接口响应生成并复制给 Agent 的连接提示词（含明文令牌）；弹层关闭后不再生成含明文的提示词，也不落本地存储。

- 每个令牌有用户填写的名称（例如 Vers），列表里显示名称、令牌前缀、创建时间、最近使用时间、有效期（expires_at 为空时显示「永不过期」）和状态（有效 / 已吊销 / 已过期）。

- 现有 JWT 登录流程、记住我、导出、四个 Tab 的行为全部不变。

- 本地 server.js 不做路由对齐修复（主人拍板不修），它不是验收依据；本地只同步鉴权逻辑做 smoke，数据接口验收以线上为准。

- 旧计划 documents/plans/ai-agent-entry-mcp-plan.md 与 documents/plans/ai-agent-entry-mcp-plan-评审与执行版.md（008 迁移、agent_tokens、agt_ 前缀）一并标注为已被本计划取代/废弃，避免后续照旧计划补 008；008 迁移号空缺不再补文件。documents/plans/用户装备自定义配置方案.md 中引用 008 的地方补一句说明 008 已废弃/空缺。本计划迁移号用 010，表名 api_tokens，前缀 cb_ro_。注意迁移号冲突：AI 豆袋识别计划也预留了 010（coffee_beans.image_url），本计划先占用 010，识别计划日后执行时迁移号须改为 011（或当时下一个可用号），执行本计划时在识别计划文档中补一句标注此事，避免以后撞号。

## 现有代码事实（评审已对照仓库 0a7fcab 核对）

- 鉴权中间件在 api/auth/middleware.ts，authenticate(req, res) 解析 Authorization: Bearer 头，校验 JWT 后查 users 表确认用户存在且 is_active，返回 userId。四个数据接口都调用它：api/beans.ts:324、api/inventory.ts:37、api/tasting.ts:45、api/stats.ts:141；四个 GET 查询都按 userId 过滤。

- api/stats.ts:136-138 先判断 req.method !== 'GET' 返回 405，再调 authenticate。带有效令牌 POST /api/stats 现在会得到 405，不是本计划承诺的 403；执行时按「后端改动」调整顺序，并保留无 Authorization/无效 JWT 的非 GET 为 405（见后端改动）。

- api/auth/verify-token.ts:14-56 自己做 jwt.verify，不经过 middleware；server.js 的 /api/verify 同样如此，且本地没有前端 src/utils/api.ts:44 调用的 /api/auth/verify-token。只改 middleware 覆盖不到 verify-token，必须单独处理。

- server.js 的 authenticate 与 middleware.ts 基本等价，但四个路由的数据契约和业务逻辑与线上多处不同（本地返回裸数组、不分页、DELETE 物理删除、POST /api/tasting 不扣库存等）。因此本地结果不能当线上结论。

- 数据库迁移在 db/migrations/，现有 001 到 007 和 009（008 空缺，旧 MCP 计划已废弃），下一号用 010。db/schema.sql 是当前结构快照，新增表后同步更新。

- api/db/init.ts 与 server.js 的 AUTH_SCHEMA / BUSINESS_SCHEMA 列清单一致，两处缺表报错都硬编码 007 迁移文件名。新增表后报错要按缺失表映射到对应迁移文件（api_tokens 指向 010）。

- api/db.ts 在 NODE_ENV=production 或 VERCEL_ENV=production 时取 DATABASE_URL_PROD，预览环境若 NODE_ENV=production 会连生产库。验收时不要在连生产库的预览上直接改 api_tokens 数据；涉及吊销等写操作先确认目标库。

- 本地 server.js 只用 DATABASE_URL_DEV，010 也须在开发库执行。

- 「我的」页面在 src/pages/profile/index.vue，底部版本号读自 package.json。页面路由注册在 src/pages.json，前端请求封装在 src/utils/api.ts，类型定义在 src/types/index.ts。

- 现有 Jest（npm run test:web）覆盖 uni mock 页面和少量纯函数（src/utils/stats.test.js、topo.test.js），但不覆盖 API；jest.config.js 只匹配 **/*.test.js 且没有 TS 转换，证明不了鉴权没回归。本计划要求先补测试工具链，再补接口层测试（见「测试」与「评审修订要求」）。

## 数据库

新增迁移 db/migrations/010_create_api_tokens.sql，建表 api_tokens，迁移在事务内幂等执行：

- id：主键，VARCHAR(36)，用 crypto.randomUUID() 生成。

- user_id：所属用户，VARCHAR(36) 外键指向 users(id)，删除用户时级联删除。给 user_id 建索引。

- name：令牌名称，VARCHAR(50) NOT NULL，CHECK 长度 1 到 50，与接口 trim 后校验一致。

- token_hash：令牌明文的 SHA-256 哈希（十六进制 64 字符），文本非空，唯一索引。鉴权时按哈希查行。

- token_prefix：令牌前缀，明文前 12 个字符（含固定 cb_ro_ 前缀，即 6 个随机字符），仅用于列表辨认，不能用于鉴权。

- created_at、last_used_at、expires_at、revoked_at：全部用 TIMESTAMPTZ，写入用数据库时钟。created_at 默认 NOW()；expires_at 可空，NULL 表示永不过期，POST 创建时默认写入 NULL（前端不设置有效期）；revoked_at 可空，非空即已吊销（停用），吊销是软删除。

- 过期判断保留并统一用数据库时钟：expires_at 非空且 expires_at <= NOW() 视为已过期；expires_at 为 NULL 不过期。鉴权同时校验 revoked_at IS NULL、未过期且用户仍存在并启用。节流等时间判断用数据库 NOW()，不用应用或前端时间。接口返回统一 ISO 8601 UTC，前端按 Asia/Shanghai 展示。

同步更新 db/schema.sql 快照、README 中迁移说明（改为按顺序执行 001–007、009、010，并注明 008 空缺/旧计划废弃，不再写「至少执行到 007」）和 API 文档（补令牌接口与错误码）、本地开发说明（写明开发库也必须先跑 010，本地 server.js 不实现令牌管理接口）。

## 令牌格式与生成

- 明文格式：前缀 cb_ro_ 加 32 字节密码学安全随机数（Node crypto.randomBytes）的 base64url 编码，总长 49 个字符（cb_ro_ 6 字符 + base64url 43 字符）。

- 生成后立即计算 SHA-256 哈希入库，明文只出现在创建接口的响应里，不写日志、不进任何持久化存储；令牌管理接口的所有响应（含列表、吊销和错误响应）统一设置 Cache-Control: no-store。任何日志和错误响应不得打印明文或完整 Authorization 头。前端只能从本次创建响应组装并复制连接提示词，不写入 uni storage 或日志（用户主动复制到剪贴板/发送给 Agent 的明文由用户自行保管）。

- 哈希用普通 SHA-256 即可：令牌本身是 256 位随机数，不存在弱口令字典攻击问题。

## 后端改动

### 鉴权中间件（api/auth/middleware.ts；server.js 只同步鉴权逻辑）

默认拒绝、显式白名单，这是本计划的安全底线：

- authenticate 默认不接受只读令牌。四个数据接口显式 opt-in（例如 authenticate(req, res, { allowReadOnlyToken: true })，或拆出 authenticateReadOnly），其余所有现有和未来调用方默认 JWT-only。未来新增接口只要不显式 opt-in，令牌就读不到。

- 四个数据接口的全部方法都走同一条鉴权路径：带有效 cb_ro_ 令牌时先校验令牌，再按方法放行 GET、拒绝非 GET（含 HEAD，有效令牌）并返回 403 READ_ONLY_TOKEN；非 GET 的 403 拦截统一在 authenticate() 内完成，不散落到各接口（inventory 不支持 PUT/PATCH 也要覆盖）。不能出现非 GET 落到 JWT 分支返回 401 的情况。无效/已吊销/已过期/禁用用户的 cb_ro_ 令牌统一先返回 401。

- cb_ro_ 分支校验失败（不存在、已吊销、已过期、用户被禁用）统一返回 401，错误信息与现有无效令牌一致，不区分原因，且禁止回落到 jwt.verify。

- 不是 cb_ro_ 开头则走现有 JWT 校验，行为完全不变。

- 令牌管理三接口（GET/POST/DELETE）和 verify-token 固定 JWT-only：带 cb_ro_ 令牌直接返回 403 TOKEN_NOT_ALLOWED。verify-token 不经过 middleware，在 api/auth/verify-token.ts 内单独加 cb_ro_ 前缀判断；server.js 的 /api/verify 同步该判断。

- api/stats.ts 调整方法判断与鉴权的顺序，契约如下：带有效 cb_ro_ 令牌的非 GET 请求返回 403 READ_ONLY_TOKEN；带无效/已吊销/已过期 cb_ro_ 令牌（或用户已禁用）的非 GET 返回 401；带有效 JWT 的非 GET 保持 405；不带 Authorization 或 JWT 无效的非 GET 也保持原有 405（实现上只有 Bearer token 以 cb_ro_ 开头时才在方法判断前先鉴权，其余情况保留先判方法返回 405）。验收与测试覆盖这四种情况。

- 鉴权成功后更新 last_used_at，用原子条件更新节流：UPDATE ... WHERE id = ? AND (last_used_at IS NULL OR last_used_at < NOW() - INTERVAL '1 hour')。必须 await 该更新并用 catch 捕获失败（只记录错误日志，不影响主响应），不要 fire-and-forget——Vercel Serverless 响应返回后实例可能被冻结，未 await 的写入会丢失。

### 令牌管理接口（新增 api/auth/tokens.ts）

三个操作，全部只接受 JWT：

- GET /api/auth/tokens：返回当前用户的令牌列表，每项含 id、name、token_prefix、created_at、last_used_at、expires_at、revoked_at。绝不返回 token_hash 和明文。按创建时间倒序。

- POST /api/auth/tokens：请求体 { name }（本期不接收/不暴露有效期设置），name 必须是字符串，去首尾空格后长度 1 到 50，否则 400 VALIDATION_ERROR。每个用户最多 20 个有效令牌（未吊销且未过期），达到上限返回 409 TOKEN_LIMIT_REACHED。生成令牌、入库时 expires_at 写 NULL（永不过期），返回 201 和元数据加明文字段 token，明文只在这一次响应中出现。

- DELETE /api/auth/tokens?id=xxx：id 必须为字符串；用 UPDATE ... WHERE id = ? AND user_id = ? AND revoked_at IS NULL 吊销（停用，立即失效，软删除保留记录）。影响 0 行时再判断：本人已吊销的返回 200 且不改原吊销时间；不存在或他人的 id 返回 404。

- tokens.ts 正确处理 OPTIONS、405、JSON 解析错误和参数类型校验；未鉴权的 OPTIONS 不能被 401 挡住；所有响应统一设置 Cache-Control: no-store。

- 错误响应统一为 { error, error_code }，新增错误码：READ_ONLY_TOKEN、TOKEN_NOT_ALLOWED、TOKEN_LIMIT_REACHED、VALIDATION_ERROR。现有 middleware 的 401 响应（未提供认证令牌/无效的认证令牌/用户不存在或已禁用）保持原样只含 { error }，不加 error_code，避免改变现有前端行为。

### 结构校验

api/db/init.ts 和 server.js 的校验清单加入 api_tokens 表及其列（含可空 expires_at），且 api_tokens 必须加入 AUTH_SCHEMA（鉴权中间件只跑 AUTH_SCHEMA 校验，令牌查询发生在业务校验之前；若只加 BUSINESS_SCHEMA，迁移未跑时令牌请求会直接数据库报错而非给出明确提示）。缺失表报错按表映射迁移文件（api_tokens → 010，coffee_beans.initial_weight → 009，其余 users/业务表 → 007），不再硬编码单一文件名误导执行者。

## 前端改动

### 「我的」页面入口

「我的」页面在数据分组下方新增「访问」分组，一行「令牌管理」，点击跳转令牌管理页。入口行右侧加 icon-info：点击/轻触显示 tooltip，@click.stop 不能触发页面跳转；移动端不能只依赖 hover，点空白或离开页面时关闭 tooltip，图标可点击区域建议 ≥44×44px。样式复用现有 menu-row。入口 icon-info tooltip 文案：令牌用于让 AI Agents 连接 Coffee Box，只读查看你的咖啡豆、库存、品饮记录和统计数据，无需打开网页或提供账号密码。令牌不能修改数据，请妥善保管。

### 令牌管理页（新增 src/pages/profile/tokens.vue，注册到 src/pages.json）

移动端单列布局，沿用现有卡片和配色变量：

- 页面标题：令牌管理。进入时先 checkAuth。页面顶部说明（强调令牌用于给 AI Agents 连接/查看用户数据，文案不出现具体 Agent 名称）：标题「令牌用于给 AI Agents 连接并查看你的数据」；正文「创建令牌后，你可以将它配置给 AI Agent，让 Agent 直接读取你的咖啡豆、库存、品饮记录和统计数据，不需要打开网页，也不需要提供账号密码。」要点：只能查看不能修改；明文只显示一次，请妥善保管，不要转发给他人或写入日志；怀疑泄露立即吊销；默认永不过期，除非主动吊销。当前前端不提供有效期设置入口。

- 创建区：名称输入框（maxlength=50）加「创建令牌」按钮，名称为空时按钮禁用；提交前 trim，创建请求进行中禁用按钮，防止重复提交。

- 创建成功后弹出层或醒目卡片显示明文令牌（实现时固定选一种），提供「复制令牌」和「复制给 Agent 的连接指令」按钮（uni.setClipboardData，成功给成功提示，失败也要提示），明确提示关闭后无法再次查看。连接提示词由本次响应的明文令牌和当前 API 基础地址自动生成：包含认证方式 Authorization: Bearer <token>、四个只读 GET 接口（/api/beans、/api/inventory、/api/tasting、/api/stats，含常用查询参数）、先 GET 验证连接再读取数据概况、只允许 GET 且禁止访问 /api/auth/tokens 与 /api/auth/verify-token、不得在回复/日志/代码中输出完整令牌、401/403 时停止并告知用户。按钮旁提示提示词含明文令牌，只发给可信 Agent，不要转发。弹层禁止点遮罩/返回键关闭（若允许关闭则所有关闭路径都清空明文）；用户点「我已保存」后关闭并清除页面状态中的明文；页面 onHide 和 onUnload 都要清除。明文不写入 uni storage，不 console 输出；关闭弹层后不能再用旧令牌生成含明文提示词，只能重建令牌。

- 令牌列表：每项显示名称、前缀（形如 cb_ro_abcd…）、创建时间、最近使用、有效期（expires_at 为空显示「永不过期」；非空按 Asia/Shanghai 显示到期时间）和状态（有效 / 已吊销 / 已过期，优先级：已吊销 > 已过期 > 有效），时间按 Asia/Shanghai 展示。当前前端创建的令牌 expires_at 均为 NULL，因此默认显示「永不过期」和「有效」；保留非空 expires_at 及已过期展示逻辑。有效令牌带「吊销」按钮，点击先弹确认框，确认后调 DELETE 并刷新列表；吊销即停用且立即失效，记录仍保留在列表中。

- 加载中、加载失败可重试、空列表三种状态都要有。

- 请求封装加到 src/utils/api.ts，新增 getApiTokens、createApiToken、revokeApiToken；src/types/index.ts 补 ApiToken 和创建返回类型。

## 测试

- 令牌工具函数（生成、哈希、前缀截取、过期判断、吊销状态判断）抽成纯函数，放到 api/ 之外（如 shared/token.ts），加 Jest 用例覆盖生成格式（cb_ro_ + 43 字符 base64url，总长 49）、两次生成不相同、哈希稳定、前缀为明文前 12 个字符、过期边界（expires_at 为 NULL 不过期，未来时间未过期，过去/等于当前时间已过期）、吊销状态判断边界和状态优先级（已吊销 > 已过期 > 有效）。另把 Agent 连接提示词生成函数（如 src/utils/agentPrompt.ts 纯函数）拆出，输入 baseUrl 与明文令牌，输出固定模板；Jest 覆盖自动填入、包含 4 个只读 GET 接口、不包含写方法和 verify-token、提示不回显令牌，且不落存储/日志。

- 补可重复的接口层测试（mock api/db 的 sql 与 api/db/init，不连生产库/不依赖手工测试库），至少覆盖：JWT 读写正常；四接口 GET 各 200（含 includeDeleted）；四接口非 GET 带有效令牌 403 READ_ONLY_TOKEN（含 PATCH /api/beans、POST /api/stats）；有效令牌非 GET 403，无效 cb_ro_ 令牌非 GET 401；POST /api/stats 带有效 JWT、无 Authorization、JWT 无效均保持 405；tokens 三接口（GET/POST/DELETE）与 verify-token 带令牌 403 TOKEN_NOT_ALLOWED；伪造、已吊销、已过期、禁用用户的令牌 401；expires_at 为 NULL 的令牌不过期（即使创建时间早），expires_at 为未来仍有效，expires_at 已过去或等于当前返回 401；列表返回 expires_at；20 个有效名额按未吊销且未过期计算（已过期不占名额）；默认拒绝（未 opt-in 的调用带令牌被拒）；第 21 个有效（未吊销且未过期）令牌创建 409 TOKEN_LIMIT_REACHED、吊销/过期后可再创建；令牌明文不出现在日志中。

- 现有测试套件 npm run test:web 全部通过（含新增用例，可离线重复运行），build:h5 和微信小程序构建通过。

- 本地 server.js 只做鉴权逻辑 smoke，不实现令牌管理接口，令牌管理页无法本地联调；数据接口与令牌创建验收以线上为准。

## 部署顺序（主人已确认线上验收）

1. 先在生产库和开发库执行 010 迁移，确认 api_tokens 表和索引存在。上线前先在 Neon 分支或备份上演练迁移。

2. 版本号 1.0.55 与代码同批提交；合并或推送前确认 api/**/*.ts 的 Function 数 ≤12（已删除调试端点，含 tokens.ts 为 12），再触发 Vercel Git 自动部署。顺序不能反：新代码的结构校验要求 api_tokens 表存在，表没建好时所有接口都会报错。

3. 部署后按验收清单在线上验证。过期逻辑由单测/接口层测试覆盖；如要在非生产环境人工改 expires_at 验证，先确认目标库且不要直接改生产库 api_tokens；若 Preview 使用独立 DATABASE_URL，Preview 库也须先执行 010。

4. 线上验收通过后补 README 部署记录。

5. 回滚预案：代码回滚到 1.0.54 时保留 api_tokens 表（旧代码不校验该表，保留无害），已发令牌随旧代码全部失效；不删表。

## 验收清单（线上）

- 登录后在「我的」能进入令牌管理页：入口「令牌管理」旁 icon-info 点击/轻触显示说明且不跳转，页面顶部说明强调令牌用于给 AI Agents 连接/查看用户数据；创建名为 Vers 的令牌，明文只显示一次，复制令牌可用；「复制给 Agent 的连接指令」剪贴板内容包含 API 地址、完整 cb_ro_ 令牌、四个只读 GET 接口及禁止写操作/不回显令牌说明；关闭弹层及切换/返回页面后不再显示明文、不再生成含明文提示词，列表里只剩前缀、有效期「永不过期」和状态（有效）；页面不提供有效期设置入口，默认创建的令牌 expires_at 为空、持续有效。

- 带令牌请求 GET /api/tasting?page=1&limit=5 返回 200 和品饮数据；GET /api/beans（含 includeDeleted=true）、GET /api/inventory、GET /api/stats 同样 200。

- 带有效令牌请求 POST /api/tasting、POST /api/stats、PATCH /api/beans、PUT、DELETE 均返回 403 READ_ONLY_TOKEN，数据无变化；无效/已吊销/已过期的 cb_ro_ 令牌非 GET 返回 401。

- 带令牌请求 GET /api/auth/tokens、POST /api/auth/tokens、DELETE /api/auth/tokens、verify-token 均返回 403 TOKEN_NOT_ALLOWED。

- 吊销令牌后再带它请求 GET /api/tasting 返回 401；重复吊销返回 200 且吊销时间不变；吊销他人的令牌 id 返回 404。

- 确认默认永不过期：新建令牌 expires_at 为 NULL，列表有效期显示「永不过期」、状态有效且持续可用；列表/接口仍保留 expires_at 字段，页面不提供有效期设置。过期判断逻辑由测试覆盖；只在非生产环境且确认目标库后，可把 expires_at 改到过去验证返回 401（不在生产库做）。

- 乱造的 cb_ro_ 字符串请求返回 401；不带 Authorization 头仍返回 401 未提供认证令牌。

- 正常账号密码登录、记住我、导出、统计页日历等原有功能不受影响；JWT 带写请求仍可正常写入；带有效 JWT 的 POST /api/stats 保持 405，不带 Authorization 或 JWT 无效的 POST /api/stats 也保持 405。

- 数据库里查 api_tokens，只有哈希和前缀，没有明文。

- 使用令牌后列表里最近使用时间有更新（更新已 await，响应返回后写入不丢）；一小时内连续请求不产生频繁写库。

- 版本号四处同步为 1.0.55（package.json、package-lock.json、manifest versionName、versionCode "155"），「我的」底部显示 Coffee Box v1.0.55。

- 旧计划 documents/plans/ai-agent-entry-mcp-plan.md 与 documents/plans/ai-agent-entry-mcp-plan-评审与执行版.md 均已标注被本计划取代/废弃；README 迁移顺序已更新为 001–007、009、010 并注明 008 空缺。

## 交付后由用户完成的一步

令牌创建后，用户可选择：(1) 在创建成功弹层直接复制「给 Agent 的连接指令」并发送给可信的 Agent（提示词含明文令牌，会进入 Agent 对话记录，只发给可信 Agent、不要转发；泄露立即吊销）；或 (2) 把明文写入 Agent 平台的安全凭据入口，不通过聊天传递。此后 Agent 直接带令牌调接口读数据，不再需要打开网页。令牌默认永不过期，无需定期重建；如不再使用或怀疑泄露，在令牌管理页吊销后立即失效。

## 评审修订要求（2026-12-26 OpenCode 技术评审）

以下为 2026-12-26 OpenCode 技术评审后新增/明确的执行要求，与正文同等有效；2026-12-26 主人改拍板令牌永久有效（取消 90 天过期，除非用户主动吊销/停用）；2026-12-26 追加令牌管理说明（入口 icon-info + 页内说明）与「复制给 Agent 的连接指令」功能，界面统一称令牌（Auth Token）；2026-12-26 再调整：保留 expires_at 可空字段与后端过期判断逻辑，前端默认永不过期。正文与本节已同步修订。

### P0-1 Vercel Function 名额与文件布局

- 现状：vercel.json 的 builds 把 api/**/*.ts 每个 .ts 文件构建成一个 Function；当前正好 12 个：api/auth/login.ts、api/auth/middleware.ts、api/auth/verify-token.ts、api/beans.ts、api/db.ts、api/db/init.ts、api/inventory.ts、api/ping.ts、api/simple-test.ts、api/stats.ts、api/tasting.ts、api/test.ts。新增 api/auth/tokens.ts 后变成 13 个；若为 Vercel Hobby（12 个 Function 上限）会部署失败。

- 执行前删除未鉴权调试端点 api/test.ts、api/simple-test.ts，同步删除本地 server.js 的 /api/test、/api/simple-test 镜像路由，保留 api/ping.ts；删除后含 api/auth/tokens.ts 正好 12 个。

- 令牌工具函数（生成、哈希、前缀截取、过期判断、吊销状态判断）不得新增在 api/ 下的 .ts 文件（会继续占用 Function 名额），放到 api/ 之外（例如 shared/token.ts），并把对应路径加入 tsconfig.json 的 include。

- 合并/推送前确认 vercel build 或部署日志中的 Function 数 ≤12；即使实际为 Vercel Pro 也执行上述清理。

### P0-2 测试工具链与接口测试隔离

- 现状：jest.config.js 仅 testMatch: [**/*.test.js]、moduleFileExtensions: [js, json]；babel.config.js 只有 @babel/preset-env，无 TS 转换；现有 npm run test:web 覆盖 uni mock 页面和 src/utils/stats.test.js、topo.test.js 两个纯函数测试，不覆盖 API。

- 本次必须选定并落定一种 TypeScript 测试方案：推荐给 Jest 增加 TS 转换（ts-jest 或 @babel/preset-typescript），扩展 testMatch 到 .test.ts、moduleFileExtensions 加 ts；如新增 devDependency，需一并提交 package.json 与 package-lock.json 变更。令牌纯函数放 api/ 外（见 P0-1）。

- 接口层测试必须 mock 隔离：mock api/db 的 sql 等导出与 api/db/init 的 ensure* 函数，自建 req/res 桩（status/json/setHeader/end 等），不连生产库、不依赖手工测试库；“令牌明文不出现在日志中”用 spy 监听 console.log/error 断言；npm run test:web 必须能离线重复通过。

### 令牌管理补充约束

- 每个用户最多同时保留 20 个有效令牌（未吊销且未过期）；创建时已有 ≥20 个有效令牌返回 409 错误码 TOKEN_LIMIT_REACHED。已吊销/已过期令牌不占名额，仍保留在列表中。

- 所有令牌接口（GET/POST/DELETE 和错误响应）统一设置 Cache-Control: no-store；name 必须是字符串且 trim 后 1–50 字符；DELETE 的 id 必须为字符串。

- 已知限制：api/beans.ts、api/stats.ts 当前没有 OPTIONS 预检/CORS 处理（inventory/tasting 有）；本计划面向服务端 Agent 调用，不要求本次补，若未来要浏览器端直连令牌再补。

### 前端明文与状态补充

- 弹层禁止点遮罩/返回键关闭；若允许关闭，所有关闭路径都必须清空明文。用户点「我已保存」关闭后清除页面状态中的明文；页面 onHide 和 onUnload 都要清除。说明文案明确“关闭后无法再次查看”，并提示连接提示词含明文令牌、只发给可信 Agent。入口 icon-info 点击/轻触 toggle 不触发跳转，移动端不依赖 hover。

- 创建请求进行中禁用「创建令牌」按钮；名称输入框 maxlength=50，提交前 trim；复制令牌/复制提示词失败都要提示；状态优先级固定为「已吊销 > 已过期 > 有效」。

### 文档与旧计划处理

- 旧计划 documents/plans/ai-agent-entry-mcp-plan.md 与 documents/plans/ai-agent-entry-mcp-plan-评审与执行版.md 一并标注为已废弃/被本计划取代；008 迁移号空缺，不再补文件。documents/plans/用户装备自定义配置方案.md 引用 008 的地方补一句说明 008 已废弃/空缺。README 迁移顺序写清 001–007、009、010，注明 008 空缺，不再写“至少执行到 007”。

- 本地 server.js 不实现令牌管理接口（本地令牌管理页会 404，无法联调），仅同步鉴权逻辑做 smoke；本地开发说明写明开发库也须先跑 010。令牌创建/列表以线上验收为准。

- 验收清单补充：第 21 个有效（未吊销且未过期）令牌创建返回 409 TOKEN_LIMIT_REACHED，吊销/过期一个后可再创建；创建后切换到其他页面/返回再进入，明文不再显示、不再生成含明文提示词；前端默认创建的 expires_at 为 NULL、列表显示「永不过期」；保留 expires_at 字段与过期判断逻辑（已过期令牌返回 401、不占 20 个有效名额，由测试/非生产验证）；入口「令牌管理」icon-info 点击/轻触显示说明且不跳转，页面顶部说明出现且无具体 Agent 名称；复制给 Agent 的连接指令包含 4 个只读 GET 接口、API 地址、完整令牌和禁止回显要求；DELETE /api/auth/tokens 带令牌返回 403 TOKEN_NOT_ALLOWED；无 Authorization 或 JWT 无效的 POST /api/stats 仍返回 405。

### 部署前检查

- Preview 若使用独立数据库（有自己的 DATABASE_URL），也须先执行 010，否则 Preview 会因结构校验失败返回 500；执行迁移前记录目标库并确认，演练在 Neon 分支/备份上进行。

- Function 数确认（见 P0-1）与版本号四处同步（1.0.55 / "155"）一并完成后再合并/推送。

## OpenCode 评审意见（2026-12-26）

- 评审结论：修订后通过。评审基线 0a7fcab；只读核对仓库代码与计划正文，未修改业务代码。原计划的安全模型（只存哈希、默认拒绝 + 显式 opt-in、JWT-only 管理、部署顺序与回滚预案）成立。

- 阻断项（已并入正文）：P0-1 新增 api/auth/tokens.ts 使 Vercel Function 由 12 变 13，需删除 api/test.ts 与 api/simple-test.ts，且令牌工具函数放 api/ 之外；P0-2 Jest 只匹配 .test.js 且无 TS 转换，需补 TypeScript 测试转换并用 mock 隔离接口测试。

- 高优先级（已并入正文）：last_used_at 更新改为 await + catch；api/stats.ts 对无 Authorization/无效 JWT 的非 GET 保持 405；明确 401/403 错误体与新增错误码；新增令牌数量上限、字段类型（VARCHAR(36)）、数据库时钟与全局 Cache-Control: no-store；前端明文增加 onHide/所有关闭路径清除与防重复提交。

- 文档与事实修正（已并入正文）：两份旧 MCP 计划一并废弃、008 迁移空缺说明、README 迁移顺序 001–007、009、010、本地 server.js 不实现令牌管理接口；更正 Jest 现状（另有 stats/topo 纯函数测试）与令牌长度（49 字符）。

- 本次评审与修订由 OpenCode 于 2026-12-26 完成。

---

## 执行回报

执行人：OpenCode。完成日期：2026-12-26。代码提交 `8b0b7b3`（`feat: add read-only access tokens (v1.0.55)`，69 files changed），README 与本文档执行回报随记录提交；均已推送 `origin/main`。

### 迁移执行情况

- 迁移文件 `db/migrations/010_create_api_tokens.sql`（事务内幂等 `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`），严格按部署顺序先在生产库与开发库执行，再推送触发 Vercel 自动部署。
- 开发库：Neon `ep-purple-cell-anfddnl8.c-6.us-east-1.aws.neon.tech`（`.env.local` 的 `DATABASE_URL_UNPOOLED_DEV`）；生产库：Neon `ep-late-base-angvr6gg.c-6.us-east-1.aws.neon.tech`（`DATABASE_URL_UNPOOLED_PROD`）。通过项目已安装的 `pg` 执行（本机无 `psql`/`neonctl`）。
- 两库均连续执行两次验证幂等；确认 `api_tokens` 表存在、共 9 列（`expires_at` 可空）、3 个索引（主键、`token_hash` 唯一、`user_id` 索引）与 4 个约束（主键、`token_hash` 唯一、`user_id` 外键 `ON DELETE CASCADE`、`name` trim 后 1–50 CHECK）。执行迁移时两库表内均为 0 行。
- 限制说明：本机无 `neonctl`/Neon API Key，未做独立 Neon 分支或备份演练；以先开发库执行、再两库重复执行验证幂等替代。

### 测试与构建

- 选定 `@babel/preset-typescript` 做 Jest TypeScript 转换；`jest.config.js` 匹配 `.test.js` / `.test.ts`。接口测试位于 `tests/api/`（mock `api/db` 与 `api/db/init`，不连库），纯函数测试位于 `tests/shared/token.test.ts`、`src/utils/agentPrompt.test.ts`、`src/utils/tokenDisplay.test.ts`。
- `npm run test:web`：17 suites / 157 tests 全部通过，可离线重复运行。
- `npm run build:h5`、`npm run build:mp-weixin` 均构建成功。
- 版本四处同步：`package.json` 1.0.55、`package-lock.json` 1.0.55、`src/manifest.json` `versionName` 1.0.55 / `versionCode` `"155"`；线上「我的」页底部显示 `Coffee Box v1.0.55`。
- `api/**/*.ts` 共 11 个文件（≤12）：已删除 `api/test.ts`、`api/simple-test.ts` 及 `server.js` 的 `/api/test`、`/api/simple-test` 路由（线上均 404）；令牌纯函数位于 `shared/token.ts` 并已加入 `tsconfig.json` include；本地 `server.js` 不实现令牌管理接口。

### 部署结果

- `8b0b7b3` 合并/推送 `origin/main` 后由 Vercel Git 自动部署生效；线上 `/api/ping` 200，`/api/auth/tokens` 带无效 Bearer 返回 401 + `Cache-Control: no-store` + `{"error":"无效的认证令牌"}`。
- 生产库 `api_tokens` 已在部署前就绪，部署后结构校验通过、接口正常。

### 线上验收（API + 浏览器）

- 线上 API 验收脚本共 119 项断言，全部 PASS、0 FAIL：
  - 未鉴权/OPTIONS/405：`OPTIONS /api/auth/tokens` 200 且允许 GET/POST/DELETE、`no-store`；未登录与无效 JWT 调用令牌接口与 verify-token 返回 401 且保持原 `{ error }` 体；不支持方法与 verify-token 非 POST 返回 405；所有令牌接口响应（含错误）均 `Cache-Control: no-store`。
  - JWT：`riku`（记住我 30 天）与 `guest`（未记住我 1 天）登录成功；有效 JWT 调 `verify-token` 200；带有效 JWT `POST /api/tasting` 空体返回 400 `VALIDATION_ERROR`（到达校验层，未被只读逻辑误拦）。
  - 创建：返回 201、明文 49 字符（`cb_ro_` + 43 位 base64url）、`expires_at: null`、`token_prefix` 为明文前 12 字符；列表不返回明文或哈希；空名/超长名/非字符串名/缺 id 均 400 `VALIDATION_ERROR`；不存在或他人 id 404 `TOKEN_NOT_FOUND`。
  - 只读读取：令牌 GET `/api/beans`（含 `includeDeleted=true`）、`/api/inventory`、`/api/tasting`、`/api/stats`（含 `type=daily&month=2026-12`）均 200。
  - 只读边界：有效令牌对四接口发起 POST/PUT/PATCH/DELETE/HEAD 均返回 403 `READ_ONLY_TOKEN`，验收前后统计 beans/inventory/tasting 数据量无变化；无效或已吊销 `cb_ro_` 令牌 GET 与非 GET 均返回 401 原 `{ error }` 体。
  - 令牌管理隔离：带令牌访问 `GET/POST/DELETE /api/auth/tokens` 与 `/api/auth/verify-token` 均 403 `TOKEN_NOT_ALLOWED`（伪造 `cb_ro_` 令牌同样 403）；`/api/stats` 契约矩阵全部符合：有效 JWT 非 GET 405、无 Authorization 405、无效 JWT 405、有效令牌非 GET 403 `READ_ONLY_TOKEN`、无效令牌非 GET 401。
  - 最近使用：使用后 `last_used_at` 已更新（await 生效，与数据库一致）；一小时内再次使用保持不变（数据库 `NOW()` 节流）；更新失败不影响鉴权由接口测试覆盖。
  - 上限与吊销：`guest` 连续创建 20 个有效令牌成功，第 21 个返回 409 `TOKEN_LIMIT_REACHED`；吊销 1 个后可再创建补位；`riku` 删除 `guest` 令牌返回 404 且 `guest` 令牌仍可用；吊销返回 200，重复吊销返回 200 且 `revoked_at` 不变；已吊销令牌 GET 与非 GET 均 401；已吊销记录保留在列表且 `expires_at: null`、`last_used_at` 保留。
  - 清理：验收产生的测试令牌全部吊销（`riku` 共 4 条 / 有效 0，`guest` 共 21 条 / 有效 0，`testtest` 0 条；验收时点生产库无有效令牌残留）。后续处理（2026-12-26 主人拍板）：`riku` 的 4 条已吊销 `Vers` 验收记录已从生产库物理删除（事务内按「已吊销 + 前缀与验收记录一致」核对后删除）；`guest` 的 21 条已吊销记录按设计保留；验收后主人创建、发给 Agent 在用的令牌（前缀 `cb_ro_3fyhdg`）不受影响。清理后生产库 `api_tokens` 为 `riku` 1 条有效、`guest` 21 条已吊销。
  - 数据库核对：生产库 `api_tokens` 为 9 列、`expires_at` 可空；仅存 64 位 SHA-256 十六进制哈希与前 12 字符前缀，所有行均不含已知明文令牌；`Vers`（前缀 `cb_ro_KrDtT9`）的 `token_hash` 与明文一致；未修改生产库 `expires_at` 做人工过期验证，过期判断由单测/接口测试覆盖（`NULL` 永不过期、未来时间有效、过去或等于当前时间返回 401）。
- 线上浏览器（Chrome，登录 `riku`）验收：
  - 「我的」页显示「访问 → 令牌管理」；icon-info 可点区域 44×44，点击显示说明 tooltip 且不跳转，点空白关闭；点击进入令牌管理页；页面底部显示 `Coffee Box v1.0.55`。
  - 令牌管理页顶部说明强调令牌用于给 AI Agents 连接并查看数据、不出现具体 Agent 名称，且无有效期设置入口；名称输入框 `maxlength=50` 且有字数计数，空名时创建按钮禁用。
  - 创建 ` Vers `（提交前 trim 为 `Vers`）后弹层显示完整明文（格式与长度校验通过）及「复制令牌」「复制给 Agent 的连接指令」「我已保存」；复制令牌剪贴板与明文一致；复制连接指令剪贴板经脱敏核对包含 API 基础地址 `https://coffeeinventory-riku.vercel.app`、完整 `cb_ro_` 令牌、`Authorization: Bearer <token>`、4 个只读 GET 接口及参数、仅允许 GET/禁止写操作、禁止访问 `/api/auth/tokens` 与 `/api/auth/verify-token`、不得输出完整令牌、401/403 时停止并告知用户。
  - 点遮罩不关闭弹层；点「我已保存」后弹层关闭，DOM 与 localStorage/sessionStorage 均无明文；返回「我的」再进入令牌管理页不再出现旧弹层/旧明文（`onHide`/`onUnload` 清空生效）；列表显示名称、前缀（`cb_ro_…`）、创建时间、最近使用、有效期「永不过期」、状态「有效」。
  - 点击「吊销」弹出确认框（含令牌名称与不可恢复提示），确认后提示「令牌已吊销」，卡片变为「已吊销」并显示吊销时间、不再有吊销按钮；验收测试令牌已全部吊销。
  - 复制失败提示、创建中禁用防重复提交、`onBackPress` 拦截弹层关闭等交互分支已在 `src/pages/profile/tokens.vue` 实现核对；状态优先级「已吊销 > 已过期 > 有效」、时间/有效期展示、连接提示词模板以及过期/禁用用户 401 等由 Jest 用例覆盖（`src/utils/tokenDisplay.test.ts`、`src/utils/agentPrompt.test.ts`、`tests/api/*.test.ts`、`tests/shared/token.test.ts`）。
  - 原有功能回归：登录、记住我、统计页日历、豆子/品饮/库存读取正常（`GET /api/stats?type=daily&month=2026-12` 返回 200）；JWT 写路径未被只读逻辑阻断；`/api/test`、`/api/simple-test` 线上均 404。
  - 文档处理：两份旧 MCP 计划已标注废弃/被本计划取代；`用户装备自定义配置方案` 已注明 008 废弃空缺；README 迁移顺序已写明 `001`–`007`、`009`、`010` 并注明 008 空缺。
