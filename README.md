# 咖啡豆库存管理应用

一个基于 Uni-app 开发的咖啡豆库存管理应用，支持 H5 和小程序平台。

> Riku:
> 项目中的文档、代码全部由AI Model生成，仅有少量手动修改。
> 目前仅对PC端、手机端H5进行过功能测试，未涉及小程序。
> Special thanks for Google Gemini解决了vercel.json配置问题。

## Vercel部署记录 by Riku
- 3月16日 部署2次
> TRAE Pro 14天体验开始，Auto Mode，Doller Usage达到$9/10
- 3月18日 部署11次
> 开始使用openrouter/hunter-alpha, healer-alpha
- 3月19日
> Xiaomi正式发布Mimo-V2, 转而使用openrouter/stepfun/step-3.5-flash:free
- 3月21日 部署14次
- 3月23日 部署4次
- 3月24日 部署1次
- 3月25日 部署1次
- 3月26日 部署2次
> v1.0.35达到Release级别，功能测试通过
- 3月28日 部署3次
> v1.0.36:由Prompt“CTO”对项目进行代码审查，并修复了P0级别缺陷
> v1.0.37:修复了添加品饮记录时前后端同时修改库存导致出库记录2次、库存扣减3次的错误
> v1.0.38:增加了咖啡豆的Agtron字段和品饮记录的水质字段，开始推送至github仓库
- 3月29日 部署1次
> TRAE Pro模式到期
> v1.0.39:进行前端UI样式的少许优化，并为tabBar增加了icons
- 4月3日 部署1次
> v1.0.40:为养豆期做了更直观的图标，为HTML增加了favicon；优化了后端代码[依据CodeReview by qwen3.6-plus:free on Mar.31]
- 4月5日 部署1次
> v1.0.41:增加基于测试框架（Jest + uni-automator）的自动化测试内容
- 5月3日 部署3次
> 使用TRAE SOLO:GPT5.4模型
> fix: 修复库存更新条件逻辑避免SQL语法错误; 将出库操作改为后端原子事务以避免竞态条件.
> v1.0.42:库存为0的咖啡豆会有额外的样式用于区分.
- 5月9日 部署2次
> v1.0.43:提交了5月4日由TRAESOLO的修复CodeReview中认定的缺陷。
> v1.0.44:优化了品饮记录页面的核心交互逻辑，引入了咖啡豆库存限制，并改善了页面头部的文案与统计展示。[by Xiaomi MIMO TokenPlan / mimo-v2.5-pro]
- 5月10日 部署1次
> v1.0.45:重构了“磨豆机”输入交互，从纯文本输入升级为“快捷单选 + 自定义输入”模式。在 UI 层面为所有非必填项明确添加了“（选填）”视觉提示。
> v1.0.46:修复了老旧的咖啡豆无法查看品饮记录的bug；增加了登录状态的保存，减少重复登录。
> v1.0.47:将参考价的展示替换为了每克价格；风味描述现在以标签展示；库存为0的咖啡豆不再显示养豆期图标。
> v1.0.48:调整了品饮记录中滤杯输入的交互方式，从纯文本输入升级为“快捷单选 + 自定义输入”模式。
> v1.0.49:修复了30天免登录未能生效的问题[by OpenCode DSv4.1-flash-free]。
- 12月8日 部署1次
> v1.0.50:每克价格改为读取建豆时保存的初始重量（`initial_weight`），首页不再扫描全部出入库记录反推；老数据已按初始化流水回填，无法确认的保持 NULL 并回退显示参考价。
> v1.0.50 同时修复：导出改为分页拉取全量数据；`PUT /api/beans` 不再允许直接改写库存。
- 12月12日 部署2次
> v1.0.51:底部 tabBar 扩展为「库存 / 品饮 / 统计 / 我的」四个入口；新增统计页（月度出入库、各国产地地图、已喝完的豆子）与「我的」页（身份区、导出 JSON/Markdown、退出登录）；导出入口从库存页迁移到「我的」页；库存页概览改为与统计页同源（豆子数用分页 total，总库存取 `/api/stats` 当前库存求和）。
> v1.0.52:统计页「各国产地」改为按累计喝过克数统计、排序与着色（不再按剩余库存）；月度明细用「+绿 / -红」替代重复的入库/出库文字；世界地图按容器宽度自适应长宽比并限制最大宽度；「我的」页两个导出增加二次确认。
- 12月13日 部署2次
> v1.0.53:统计页新增「冲煮日历」，按自然月展示每日品饮杯数热力图，日期按 Asia/Shanghai 归属；支持翻月、加载态、失败重试和请求竞态保护；新增 `type=daily` 统计接口并同步本地 Express 服务。
> v1.0.54:冲煮日历在查看历史月份时，于上月箭头左侧增加「回到本月」按钮，加载期间禁用；窄屏下日历标题行自适应换行。
- 12月13日 启用 Vercel Git 自动部署
- 12月26日 部署1次
> v1.0.55:新增只读访问令牌（Auth Token）。数据库迁移 `010_create_api_tokens.sql` 新建 `api_tokens` 表（仅存 SHA-256 哈希与前 12 字符前缀，`expires_at` 为空表示永不过期）；「我的 → 访问 → 令牌管理」可创建（明文仅显示一次，可复制令牌与「复制给 Agent 的连接指令」）、查看与吊销令牌；四个数据接口允许只读令牌 GET、非 GET 返回 403 `READ_ONLY_TOKEN`，令牌管理接口与 verify-token 拒绝只读令牌并返回 403 `TOKEN_NOT_ALLOWED`；删除调试端点 `api/test.ts`、`api/simple-test.ts` 及本地对应路由，`api/` Function 数降至 11。
- 2027年1月1日 部署1次
> v1.0.56:清理历史遗留：删除本地 Express 后端 `server.js`（移除 `express`、`cors` 依赖与 `vite.config.ts` 的 `/api` 本地代理，本地仅用于前端页面调试，验收统一以线上为准）、未使用的 `vue-i18n`、`api/ping.ts`（`api/` Function 数降至 10）、假脚本 `test:mp-weixin`、根目录 `prototype.html`、`documents/prototypes/readonly-token/` 与已确认无可回填数据的一次性回填脚本；统一移除 API 的 CORS 响应头与 OPTIONS 分支（同源 H5 不需要跨域）；删除 `.vercel/project.json` 并将 `.vercel/` 加入 `.gitignore`；`package.json` 声明 `engines.node` 为 `24.x`。`documents/Local_Setup_Guide_20260329.md` 与功能地图按拍板暂不处理。
- 2027年1月1日 部署1次
> v1.0.56 新增功能:上线 H5 豆袋识图录入与豆袋图片保存。新增 `POST /api/beans/recognize`（Gemini 主路 + OpenRouter 备路、12 秒切换、总超时 25 秒）与 `POST /api/beans/image`（Vercel Blob Public + OIDC 上传，不显示图片只保存 URL），新增 `GET /api/beans/recognize` 查询额度；两个 Function 共用 `ai_recognition_usage` 每日限额（默认每用户 20 次、全局 100 次，Asia/Shanghai 自然日）；生产库与开发库已执行幂等迁移 `011_add_image_url_to_coffee_beans.sql`、`012_create_ai_recognition_usage.sql`；`api/` Function 数 12/12。
- 2027年1月1日 部署1次
> v1.0.57:修复线上反馈：识图 `agtron` 兼容 `#95 Light` / `Agtron: 95` 等标签文本并规范化为 0–100 数字；包装中英文主标题并存时提示词要求 `name` 优先完整中文主标题；拍豆袋识别区块显示今日剩余识图与图片上传共享额度，识别/上传结束后自动刷新（失败可重试，不新增 Function）。
- 2027年1月2日 部署1次
> v1.0.58:库存页与统计页顶部双卡改为统一概览横条「🫘 在喝 N 支，总库存 Ng，约 M 杯 / 总计 T 支」，文案、口径、样式一致；`/api/stats` 的 `countries` 新增 `activeBeans`（`stock > 0` 且未软删除）；约几杯按显示的四舍五入整数克数 ÷ 15 向下取整，缺失字段兜底显示「—」（库存页仅在已加载全部豆子时回退列表计数）；AI 识图补齐英文经典处理法精确映射（`Washed` / `Classic Washed`→水洗、`Natural`→日晒、`Honey`→蜜处理、`Wet Hulled` / `Wet-Hulled`→湿刨法）并只保留后端归一化 warnings；新增 `ai_recognition_logs` 调用日志表，覆盖成功、失败、限额拒绝路径且写日志失败不影响接口响应；生产库与开发库已执行幂等迁移 `013_create_ai_recognition_logs.sql`；`api/` Function 数 12/12。



## 功能特性

- ☕ **咖啡豆库存管理**：添加、查看咖啡豆信息，入库/出库流水追踪（豆子信息编辑界面尚未提供）
- 💰 **每克价格**：建豆时记录初始重量，按「参考价 ÷ 初始重量」直接计算；缺失时回退显示参考价
- 📊 **出入库记录**：完整的库存流水追踪
- 👅 **品饮记录**：记录品尝体验和评分，冲煮方式/滤杯/磨豆机快捷选择
- 📈 **统计分析**：统一概览横条、冲煮日历（每日杯数热力图、翻月、回到本月）、最近 12 个月出入库、各国产地世界地图（按累计喝过克数着色排序）、已喝完豆子的消耗周期
- 🔐 **用户认证**：基于 JWT 的身份验证，登录状态可保持 30 天
- 🔑 **只读访问令牌（Auth Token）**：在「我的 → 令牌管理」创建/吊销只读令牌，供 AI Agents 只读访问四个数据接口；默认永不过期（除非主动吊销），明文只显示一次，数据库只存哈希与前缀
- 📷 **AI 识图录入（H5）**：添加咖啡豆页可拍摄/选择豆袋照片，H5 本地压缩与 EXIF 方向处理后调用视觉模型识别，自动填表并标记待确认 / 未识别字段；识别失败不阻塞手动录入，旧手动流程不变
- 🖼️ **豆袋图片保存（只存不显）**：保存时上传压缩图到 Vercel Blob Public store（OIDC 认证），URL 写入 `coffee_beans.image_url`；列表、卡片和快捷操作面板暂不显示图片，JSON 导出含 `imageUrl`，Markdown 导出含封面 URL 列
- 📊 **库存 / 统计概览横条**：两页统一显示「在喝 N 支，总库存 Ng，约 M 杯 / 总计 T 支」，在喝支数取 `stock > 0` 且未软删除的豆子数
- 📝 **AI 调用日志**：识图与图片上传的成功、失败、每日限额拒绝写入 `ai_recognition_logs`（不存图片本体、base64、密钥或请求头）
- 👤 **我的**：身份区、导出 JSON/Markdown 全量备份（含豆袋图片 URL）、退出登录
- 🗄️ **数据持久化**：服务端 PostgreSQL（Neon）为唯一数据源；前端仅保留只读缓存兜底

## 技术栈

- **前端框架**：Vue 3 + Uni-app 3
- **开发语言**：TypeScript
- **构建工具**：Vite 4
- **测试框架**：Jest + @dcloudio/uni-automator
- **后端**：Vercel Serverless Functions（Node.js + TypeScript）
- **数据库**：PostgreSQL (Neon)
- **部署平台**：Vercel

## 项目结构

```
coffee-inventory-app/
├── api/              # 后端 API（Vercel Serverless Functions，TypeScript）
│   ├── auth/         # 登录、令牌管理与鉴权中间件
│   ├── beans.ts      # 咖啡豆管理（含 image_url 读写）
│   ├── beans/        # AI 识图与豆袋图片上传 Function（recognize.ts / image.ts）
│   ├── inventory.ts  # 出入库记录
│   ├── stats.ts      # 统计
│   └── tasting.ts    # 品饮记录
├── shared/           # 共享纯函数（token / bean-recognition / blob-store / ai-quota / ai-log）
├── src/              # 前端源码
│   ├── pages/        # 页面组件
│   │   ├── login/    # 登录页面
│   │   │   ├── index.vue
│   │   │   └── index.test.js    # 登录页面测试
│   │   ├── index/    # 库存首页
│   │   │   ├── index.vue
│   │   │   └── index.test.js    # 首页测试
│   │   ├── beans/    # 咖啡豆管理
│   │   │   ├── add.vue
│   │   │   └── add.test.js      # 添加咖啡豆测试
│   │   ├── inventory/ # 出入库记录
│   │   │   ├── log.vue
│   │   │   └── log.test.js      # 出入库记录测试
│   │   ├── tasting/  # 品饮记录
│   │   │   ├── record.vue
│   │   │   └── record.test.js   # 品饮记录测试
│   │   ├── stats/     # 统计页
│   │   │   └── index.vue
│   │   └── profile/   # 我的页与令牌管理
│   │       ├── index.vue
│   │       └── tokens.vue
│   ├── utils/        # 工具函数
│   └── types/        # TypeScript 类型定义
├── tests/            # Jest 测试（接口与共享函数）
├── db/               # 数据库迁移和 schema
├── documents/        # 项目文档
├── scripts/          # 运维脚本
├── jest.config.js    # Jest 测试配置
├── jest.setup.js     # Jest 环境初始化
└── dist/             # 构建输出（忽略）
```

## 快速开始

### 环境要求

- Node.js 24.x（`package.json` 已声明 `engines.node`；Vercel 当前支持 22.x / 24.x / 26.x）
- npm 或 yarn
- PostgreSQL 数据库（推荐使用 [Neon](https://neon.tech)）

### 本地开发

1. 克隆项目
```bash
git clone <your-repo-url>
cd coffee-inventory-app
```

2. 安装依赖
```bash
npm install
```

3. 配置环境变量
```bash
cp .env.example .env.local
# 编辑 .env.local，填入实际的数据库连接信息和 JWT 密钥
```

4. 执行数据库迁移
```sql
-- 按顺序执行 db/migrations/ 下的迁移：001–007、009–013
-- 008 迁移号已废弃/空缺（旧 MCP 计划不再执行），不再补 008 文件
-- 010_create_api_tokens.sql 创建只读访问令牌表 api_tokens
-- 011_add_image_url_to_coffee_beans.sql 给 coffee_beans 增加可空 image_url 列
-- 012_create_ai_recognition_usage.sql 创建 ai_recognition_usage 每日识图限额表
-- 013_create_ai_recognition_logs.sql 创建 ai_recognition_logs AI 调用日志表（幂等）
-- 以上迁移开发库与生产库都必须在部署对应代码前先执行
```

说明：
- `db/migrations/` 是数据库结构的唯一真相源
- `db/schema.sql` 是当前结构快照
- `api/db/init.ts` 只做 schema 校验，不再负责业务表建表
- 迁移顺序为 `001`–`007`、`009`–`013`（`008` 空缺）
- 开发库同样必须先执行 `010`、`011`、`012`、`013` 迁移
- 本仓库不提供本地后端（原 `server.js` 已移除）：前端本地开发仅用于页面调试，`/api` 请求不会在本地得到响应；接口与令牌管理验收请以线上 Vercel Preview / 生产环境为准
- 识图与图片保存的环境变量（`GEMINI_API_KEY`、`OPENROUTER_API_KEY`、`BLOB_STORE_ID` 等）按 `.env.example` 配置；密钥只放本地 `.env.local` 与 Vercel 环境变量，禁止 `VITE_` 前缀，不进前端 bundle

5. 按需初始化默认用户
```bash
npm run seed:users
```

说明：
- `USERS_CONFIG` 用于定义默认账号
- 登录接口不再自动创建用户
- 如果更新了默认账号配置，需要显式重新执行 `npm run seed:users`

6. 启动前端开发服务器
```bash
npm run dev
```

7. 访问前端
- H5 端：http://localhost:5173
- 微信小程序：使用微信开发者工具打开 `dist/dev/mp-weixin`
- 说明：原本地 Express 后端 `server.js` 已移除，本地仅用于前端页面调试；接口与完整流程请以线上 Vercel Preview / 生产环境验收为准

### 构建生产版本

```bash
npm run build
```

构建产物将生成在 `dist/build/h5` 目录。

### 运行自动化测试

项目使用 Jest 运行自动化测试，覆盖页面测试（`.test.js`）、纯函数测试（`.test.ts`）以及接口层 mock 测试（mock `api/db` 与 `api/db/init`，不连接真实数据库，可离线重复运行）：

```bash
# 运行全部 Jest 测试（页面、工具函数、接口层 mock 与 E2E 流程）
npm run test:web

# 仅运行识图相关 E2E 流程
npm run test:e2e

# 发布前一条命令门禁：Function 数（≤12）、迁移/schema、类型检查、Jest、H5 构建、产物密钥扫描
npm run verify
```

**测试覆盖范围**：
- 登录页面：页面渲染、输入验证、登录成功
- 库存首页：列表展示、空状态、页面导航
- 添加咖啡豆：表单验证、提交成功
- 出入库记录：记录列表、分页、空状态
- 品饮记录：CRUD 操作、模态框交互
- AI 识图与图片保存：共享模块（提示词/清洗/主备切换、Blob 路径/URL 校验、共享每日限额）、接口 mock（401/400/429/502/200、image_url 读写）、前端状态机 reducer、EXIF/HEIC/压缩阈值、识别结果映射、E2E 流程（拍照→识别→上传→创建→读取，以及识别失败后手动录入）

说明：E2E 采用 Jest 门禁 + Vercel Preview / H5 人工验收记录，不引入 Playwright；真实模型识图准确率与 H5 线上全流程另按发布验收执行。

详细测试报告请参考 [documents/archive/Automated_Test_Report_20260405.md](documents/archive/Automated_Test_Report_20260405.md)

## 部署到 Vercel

1. Fork 或克隆此仓库到你的 GitHub 账户

2. 在 Vercel 中导入项目
   - 访问 [Vercel](https://vercel.com) 并登录
   - 点击 "New Project"
   - 导入你的 GitHub 仓库
   - 配置环境变量（参考 `.env.example`）

3. 配置数据库
   - 创建 Neon PostgreSQL 数据库
   - 运行 `db/schema.sql` 中的 SQL 创建表结构，或按顺序执行 `db/migrations/` 迁移（`001`–`007`、`009`–`013`）
   - 在 Vercel 环境变量中配置 `DATABASE_URL_PROD`
   - 含识图功能的新版本部署前，必须先在**生产库**执行 `011_add_image_url_to_coffee_beans.sql` 与 `012_create_ai_recognition_usage.sql`；v1.0.58 起还须先执行 `013_create_ai_recognition_logs.sql`，再推送 `main` 触发 Vercel Git 自动部署

4. 配置识图与 Blob 环境变量
   - 在 Vercel 项目环境变量配置 `GEMINI_API_KEY`、`OPENROUTER_API_KEY`、`BLOB_STORE_ID`（可选 `BLOB_STORE_HOST`、`GEMINI_MODEL`、`OPENROUTER_MODEL`、`AI_DAILY_LIMIT`、`AI_GLOBAL_DAILY_LIMIT`）
   - Vercel Blob 使用 Public store + OIDC：不需要配置 `BLOB_READ_WRITE_TOKEN`，由平台注入 `VERCEL_OIDC_TOKEN`
   - 本项目 `api/` 下 Function 数已到 Vercel Hobby 上限 12 个，新增接口前先确认计划或移除旧 Function

5. 部署
   - Vercel 会自动检测到 `vercel.json` 配置
   - 点击 "Deploy" 完成部署（或推送 `main` 触发自动部署）
   - 发布前本地运行 `npm run verify`，并完成 Vercel Preview 与 H5 人工验收

### 回滚预案（识图功能）

若线上识图出现严重问题：仅隐藏前端拍豆袋入口（H5 条件编译块）即可停止新图片录入；数据库 `coffee_beans.image_url` 列与已上传的 Blob 图片保留，不先删列、不删 Blob。修复后可重新放开入口。

## 环境变量配置

| 变量名 | 说明 | 必需 |
|--------|------|------|
| `NODE_ENV` | 运行环境 | 是 |
| `DATABASE_URL_PROD` | 生产数据库连接 URL | 是 |
| `JWT_SECRET` | JWT 签名密钥（建议使用强随机字符串） | 是 |
| `USERS_CONFIG` | 用户配置（格式：username:password:display_name;...） | 是 |
| `GEMINI_API_KEY` | 主识图模型 Gemini API key（请求头 `x-goog-api-key` 传递） | 识图功能需要 |
| `OPENROUTER_API_KEY` | 备路 OpenRouter API key | 识图功能需要 |
| `GEMINI_MODEL` | 主模型名，默认 `gemini-3.5-flash-lite` | 否 |
| `OPENROUTER_MODEL` | 备路模型名，默认 `google/gemma-4-31b-it:free` | 否 |
| `BLOB_STORE_ID` | Vercel Blob Public store ID（OIDC 上传用） | 图片保存需要 |
| `BLOB_STORE_HOST` | Blob 访问域名，默认由 `BLOB_STORE_ID` 去掉 `store_` 前缀后推导为 `<storeId>.public.blob.vercel-storage.com` | 否 |
| `BLOB_READ_WRITE_TOKEN` | 非 OIDC 场景的 Blob read-write token；使用 OIDC 时不要配置 | 否 |
| `VERCEL_OIDC_TOKEN` | 由 Vercel 平台自动注入，用于 Blob OIDC 上传 | 平台自动 |
| `AI_DAILY_LIMIT` | 每用户每日识图与图片上传共享次数，默认 20（Asia/Shanghai 自然日） | 否 |
| `AI_GLOBAL_DAILY_LIMIT` | 全局每日识图与图片上传共享总次数，默认 100 | 否 |

详细配置请参考 [.env.example](.env.example) 文件。所有密钥只配置在 Vercel / 本地 `.env.local`，不写 `VITE_` 前缀、不进前端 bundle、不写日志。

## API 接口

### 认证接口
- `POST /api/auth/login` - 用户登录（返回 JWT）
- `POST /api/auth/verify-token` - 验证 JWT（仅接受登录 JWT）

### 只读访问令牌（Auth Token）接口
令牌管理接口仅接受登录后的 JWT；携带 `cb_ro_` 只读令牌访问令牌管理接口或 `verify-token` 返回 403 `TOKEN_NOT_ALLOWED`。所有令牌接口响应（含错误响应）均设置 `Cache-Control: no-store`。

- `GET /api/auth/tokens` - 获取当前用户的令牌列表（按创建时间倒序，返回 `id`、`name`、`token_prefix`、`created_at`、`last_used_at`、`expires_at`、`revoked_at`，不返回哈希与明文）
- `POST /api/auth/tokens` - 创建只读令牌，请求体 `{ "name": "令牌名称" }`（字符串，去首尾空格后 1–50 字符）；返回 201 与本次仅出现一次的明文 `token`（`cb_ro_` + 43 字符 base64url，总长 49 字符），`expires_at` 写入 `NULL` 表示永不过期；每个用户最多 20 个有效令牌（未吊销且未过期），超限返回 409 `TOKEN_LIMIT_REACHED`
- `DELETE /api/auth/tokens?id=<id>` - 吊销（停用）本人令牌（软删除，立即失效且记录保留；重复吊销返回 200 且不改变原吊销时间；不存在或他人的 id 返回 404 `TOKEN_NOT_FOUND`）

只读令牌使用方式：`Authorization: Bearer cb_ro_...`，仅允许 GET 访问四个数据接口（`/api/beans` 含 `includeDeleted=true`、`/api/inventory`、`/api/tasting`、`/api/stats`）。有效令牌发起非 GET 请求返回 403 `READ_ONLY_TOKEN`；无效、已吊销、已过期或所属用户被禁用的 `cb_ro_` 令牌返回 401；访问令牌管理接口或 `/api/auth/verify-token` 返回 403 `TOKEN_NOT_ALLOWED`；管理接口参数校验失败返回 400 `VALIDATION_ERROR`；每个用户最多 20 个有效令牌，超限返回 409 `TOKEN_LIMIT_REACHED`。数据库只保存令牌的 SHA-256 哈希与前 12 字符前缀，明文只在创建成功响应中返回一次，不写入日志、不落本地存储。

错误响应统一为 `{ error, error_code }`（现有中间件的 401 响应保持仅含 `{ error }`）。

### 咖啡豆管理
- `GET /api/beans` - 获取咖啡豆列表（分页），返回记录含 `image_url`（可空）
- `POST /api/beans` - 添加咖啡豆（`stock > 0` 时同时写入 `initial_weight`；`imageUrl` 可选，合法 Blob URL 写入 `image_url`，`stock > 0` 与 `stock = 0` 两个分支都写入）
- `PUT /api/beans?id=<id>` - 更新咖啡豆（不接受修改 `stock`，传入不一致的值返回 400；仅当请求体显式带 `imageUrl` 时才更新图片：合法 URL 更新、`null` 清空、未带保持原值；非法返回 400 `INVALID_IMAGE_URL`）
- `PATCH /api/beans?id=<id>` - 调整库存（受控的原子增减）
- `DELETE /api/beans?id=<id>` - 删除咖啡豆（软删除）

### AI 识图与豆袋图片接口
两个接口仅接受登录 JWT（不接受只读访问令牌，返回 403 `TOKEN_NOT_ALLOWED`），响应 `Cache-Control: no-store`，不设置 CORS，Function `maxDuration: 30`。请求体为 `{ "imageBase64": "...", "imageMimeType": "image/jpeg" | "image/png" }`（前端发送不带 data URL 前缀；后端兼容 data URL 前缀且 MIME 必须与 `imageMimeType` 一致；单图解码后不超过 2MB，JPEG/PNG 按文件头校验）。

- `POST /api/beans/recognize` - 识别豆袋并返回结构化字段（`success`、`model`、`fallbackUsed`、`latencyMs`、`data`）。主模型 Gemini 超时 12 秒切备路 OpenRouter 免费视觉模型，总超时 25 秒；前端超时 35 秒可取消。`data` 含豆名（包装中英文主标题并存时优先完整中文主标题）、品牌/烘焙者、产地国/产区、生产者、海拔、豆种、处理法（`process` 五选一；英文经典写法 `Washed` / `Classic Washed` 映射为水洗、`Natural` 为日晒、`Honey` 为蜜处理、`Wet Hulled` / `Wet-Hulled` 为湿刨法，后端规范化后精确匹配，带修饰词或未知写法归「其他」并完整写入 `processCustom`）、烘焙度、Agtron（兼容 `#95 Light` 等标签文本并规范化为 0-100 数字）、烘焙日期、风味描述、包装净重（转克）、备注、逐字段 `confidence`、`rawText` 与 `warnings`。`warnings` 只保留后端归一化产生的警告（如日期格式无效、字段越界），不透传模型自带 warnings。
- `GET /api/beans/recognize` - 查询当前用户今日识图与图片上传共享额度（不消费额度），返回 `{ success, quota: { dailyLimit, globalLimit, userUsed, globalUsed, userRemaining, globalRemaining, remaining } }`，其中 `remaining` 为用户额度与全局额度中较小的一项。H5 拍豆袋识别区块会展示「今日剩余 N 次」，识别/上传结束后自动刷新。
- `POST /api/beans/image` - 上传已压缩的豆袋图片到 Vercel Blob（Public、路径 `beans/YYYY-MM-DD/<uuid>.jpg|png`，日期按 Asia/Shanghai，文件名随机 UUID，不含用户 id 与豆名），返回 `success`、`imageUrl`、`mimeType`、`sizeBytes`。不做二次识别、不压缩。
- 限流：两接口共用 `ai_recognition_usage` 每日计数（Asia/Shanghai 自然日），默认每用户 20 次、全局 100 次，可用 `AI_DAILY_LIMIT` / `AI_GLOBAL_DAILY_LIMIT` 调整。后端先占用额度再调用模型/上传，成功或失败都计数；超限返回 429 `DAILY_LIMIT_EXCEEDED` / `GLOBAL_LIMIT_EXCEEDED`。
- 常见错误码：`INVALID_IMAGE_PAYLOAD`、`UNSUPPORTED_IMAGE_TYPE`（400）、`DAILY_LIMIT_EXCEEDED` / `GLOBAL_LIMIT_EXCEEDED`（429）、`MODEL_RATE_LIMITED`（429，带 `Retry-After` 响应头）、`MODEL_TIMEOUT`（504）、`INVALID_MODEL_RESPONSE` / `ALL_MODELS_FAILED`（502）、`AI_NOT_CONFIGURED` / `BLOB_NOT_CONFIGURED`（500）。
- 图片只存不显：`image_url` 仅用于后续展示功能与导出，本期库存列表、卡片、快捷面板不展示图片。
- 调用日志：`POST /api/beans/recognize` 与 `POST /api/beans/image` 每次请求最多写一条 `ai_recognition_logs`，覆盖成功、模型/上传失败、配置缺失、429 每日限额拒绝；未登录、参数非法、`GET` 额度查询不写日志。写日志 `await` 但异常被独立捕获，失败只打脱敏错误码、不影响接口响应。识图成功时 `model` 为实际使用模型、`fallback_used` 表示是否使用 OpenRouter；失败时 `model` 为最后尝试的模型（未调用为 `null`）、`fallback_used` 表示是否尝试过 OpenRouter；`latency_ms` 为请求处理耗时；`image_size_bytes` 为解码后图片字节数；`image_url` 仅在图片上传成功时写入；`result_json` 仅存已归一化且过滤后的识别结果（失败与上传为 `null`）。不存图片本体、base64、密钥或请求头。

### 统计接口
- `GET /api/stats?type=all|monthly|countries|depleted|daily` - 统计数据；`countries` 按产地返回 `country`、`beans`（累计豆子数，含已喝完、不含软删除）、`activeBeans`（`stock > 0` 且未软删除的在喝豆子数）、`stockGrams`（当前库存克数求和）、`outGrams`（累计出库克数）
- 只读访问令牌可 GET 访问该接口，`activeBeans` 为 v1.0.58 新增字段，旧响应缺少该字段时前端显示「—」而不显示 0

### 出入库记录
- `GET /api/inventory` - 获取出入库记录
- `POST /api/inventory` - 创建出入库记录

### 品饮记录
- `GET /api/tasting` - 获取品饮记录
- `POST /api/tasting` - 创建品饮记录

## 数据库表结构

项目包含以下主要数据表：

- `coffee_beans` - 咖啡豆基本信息（`reference_price` 参考价、`initial_weight` 建豆时这一批的初始重量、`stock` 当前库存、`image_url` 豆袋图片 URL 可空）
- `inventory_logs` - 出入库流水
- `tasting_records` - 品饮记录
- `api_tokens` - 只读访问令牌（只存 `token_hash` 的 SHA-256 哈希与 `token_prefix` 前 12 字符前缀，不存明文；`expires_at` 为空表示永不过期，`revoked_at` 非空表示已吊销）
- `ai_recognition_usage` - AI 识图/图片上传每日限额计数（主键 `(user_id, usage_date)`，`usage_date` 按 Asia/Shanghai 自然日，`count >= 0`，用户删除时级联清理）
- `ai_recognition_logs` - AI 识图与图片上传调用日志（长期保留，不做自动清理；主键 `id`，`user_id` 外键 `users(id) ON DELETE CASCADE`，`kind` 为 `recognize` / `image`，记录 `model`、`fallback_used`、`success`、`error_code`、`latency_ms`、`image_size_bytes`、`image_url`、`result_json`（仅归一化识别结果）、`created_at`；索引 `(user_id, created_at DESC)` 与 `(created_at DESC)`；不存图片本体、base64、密钥或请求头；本期不开放查询界面/接口，只读令牌不开放该表）

详见 [db/schema.sql](db/schema.sql)。

升级到含 `initial_weight` 的版本前，需先执行 `db/migrations/009_add_initial_weight_to_coffee_beans.sql`。历史数据回填已完成，无法确认的记录保持 `NULL` 并回退显示参考价；一次性回填脚本已在 v1.0.56 清理中移除，可在 Git 历史中查阅。

升级到 v1.0.55（只读访问令牌）前，必须先在生产库和开发库执行 `db/migrations/010_create_api_tokens.sql` 创建 `api_tokens` 表（需先于代码部署，否则 API 结构校验会报错）。迁移顺序为 `001`–`007`、`009`、`010`，`008` 迁移号已废弃/空缺。

升级到含 AI 识图与豆袋图片保存的版本前，必须先在生产库和开发库执行 `db/migrations/011_add_image_url_to_coffee_beans.sql` 与 `db/migrations/012_create_ai_recognition_usage.sql`（均需先于代码部署；均为可重复执行的幂等迁移）。

升级到 v1.0.58 前，必须先在生产库和开发库执行 `db/migrations/013_create_ai_recognition_logs.sql` 创建 `ai_recognition_logs` 表并建立两个索引（幂等，可重复执行；需先于代码部署）。完整迁移顺序为 `001`–`007`、`009`–`013`，`008` 仍空缺。

## 贡献指南

欢迎提交 Issue 和 Pull Request！

1. Fork 本仓库
2. 创建特性分支 (`git checkout -b feature/AmazingFeature`)
3. 提交更改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 开启 Pull Request

## 许可证

[MIT License](LICENSE)

## 联系方式

如有问题或建议，请提交 [Issue](https://github.com/your-username/coffee-inventory-app/issues)。

---

**注意**：本项目为个人学习项目，生产环境使用前请确保做好安全配置和测试。
