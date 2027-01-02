# Coffee Box AI 识图录入 + 豆袋图片保存开发计划

> **迁移编号冲突说明（2026-12-26）**：`010` 已被《Coffee Box 只读访问令牌开发计划 v1.0.55》占用（`db/migrations/010_create_api_tokens.sql` 创建 `api_tokens` 表）。本计划原定的 `010_add_image_url_to_coffee_beans.sql` 请顺延改为 `011_add_image_url_to_coffee_beans.sql`（或执行时当时下一个可用迁移号）；`008` 仍保持废弃空缺，不要补。下文出现的 `010` 均按此说明顺延。

- 仓库：evilexist/coffee-inventory-app
- 基线：v1.0.50，提交 a181e64，2026-12-08
- 日期：2026-12-09
- 目标读者：接手执行的另一位开发（OpenCode）
- 原则：这份计划只做三件事，AI 识图自动填表、保存豆袋图片、把图片用作封面和贴纸底图，不顺手改统计页、滤杯默认值、MCP、每克价格口径等其他问题

## 1. 目标

在添加豆子页加一个拍豆袋的功能，用户拍一张豆袋正面照片，AI 读出袋子上的信息，先填进表单，用户确认改对之后再保存，同时把这张照片存下来，以后在首页当这支豆子的封面，也能拿去生成贴纸。

做完之后应该达到三点，第一，拍一张照片就能把豆名、品牌、产地、豆种、处理法、烘焙度、烘焙日期、包装重量这些能认出来的字段填好，不用一个个手打，第二，照片不是只用一次就扔掉，保存之后首页和详情里都能看到，第三，贴纸是第二阶段，先把底图和字段准备好，不要一上来就做抠图和印刷。

## 2. 现状（已核对代码，2026-12-09）

添加豆子页是 src/pages/beans/add.vue，字段已经很全，豆名、品牌烘焙者、产地国、产区、庄园生产者、海拔、豆种、烘焙程度、Agtron、处理法、烘焙日期、参考价格、初始重量、风味描述、备注，烘焙程度是七档选择，极浅、浅、浅中、中、中深、深、极深，处理法是日晒、水洗、蜜处理、湿刨法、其他，保存时校验豆名必填，初始重量和烘焙日期必须成对出现，初始重量在保存时用 Math.round 取整，参考价格和初始重量成对出现，建豆时后端把 stock 同时写进 initial_weight，这就是 v1.0.50 的每克价格逻辑。

后端是 api/beans.ts，mapBeanFields 把前端驼峰转成数据库下划线，createBean 在 stock 大于 0 时用一个 CTE 同时插豆子和一条由系统初始化入库的 IN 记录，PUT 全量更新时不碰 initial_weight，库存只能走 PATCH，GET 用 SELECT 星号返回整行。

类型在 src/types/index.ts，CoffeeBean 里有 name、originCountry、originRegion、brandRoaster、producer、altitude、variety、flavorNotes、roastLevel、agtron、process、roastDate、referencePrice、initialWeight、stock、description，没有任何图片字段，src/utils/storage.ts 的 normalizeCoffeeBean 也没有图片映射，首页 src/pages/index/index.vue 现在是纯文字卡片，没有图片位置。

全仓库搜过 image、cover、photo、chooseImage、upload，只有登录页和首页用了本地 logo，没有任何上传、拍照、图片存储的代码，package.json 里也没有 @vercel/blob、图片处理、AI SDK 这类依赖，vercel.json 把 api 映射到 api 下的 Serverless 函数，把其余路径重写到 index.html。

数据库是 db/schema.sql 加 api/db/init.ts 加 server.js 三处同步维护，coffee_beans 表现在有 initial_weight，迁移已经到 009，008 空着，推测是留给 MCP 的 agent tokens，不要抢 008，本次用 010。

## 3. 范围和分阶段

### 3.1 第一阶段，v1.1.0，必须做

拍豆袋、AI 识图、自动填表、用户确认、保存图片、首页封面。

具体是添加页加拍照入口，压缩后发给后端识别，后端调视觉模型返回结构化字段，前端填表并标出低置信度字段，用户改完再保存，保存时图片上传到对象存储，豆子记录里存图片地址，首页卡片和详情面板显示这张封面图。

### 3.2 第二阶段，v1.2.0，再做贴纸

贴纸只在客户端做，不调新的 AI 服务，底图就是第一阶段存下来的豆袋图片，生成一张 1080 乘 1080 的方形 PNG，图片按 cover 方式铺满，留白边和圆角，上面叠加豆名、产地、烘焙日期、烘焙度，支持下载保存到相册，H5 支持直接下载文件。

抠图去背景不在第二阶段做，如果以后要做，再单独评估 remove.bg、客户端抠图库或新的视觉模型，单独立项，不要混进本次。

### 3.3 明确不做

不做多张照片，不做背面标签第二张图，不做自动保存，不做 OCR 纯文本识别分支，不做图片搜索和去重，不做贴纸印刷下单，不做统计页，不改滤杯默认值，不改每克价格口径，不做 MCP。

## 4. 设计决策，先定死再写代码

### 4.1 图片存哪里

用 Vercel Blob，理由是项目已经部署在 Vercel，Blob 和 Vercel 是同一套账单和权限，不用再开一个新服务，文件地址是公开可访问的 URL，前端直接用 image 标签就能显示。

免费额度执行时要去 Vercel 官方定价页再核对一次，因为不同时间查到的数字有出入，一份 2026 年 12 月的核对写的是 Hobby 每月 1GB 存储、10GB 传输、10000 次简单操作、2000 次高级操作，超了会直接停用直到 30 天窗口重置，另一份写的是 5GB 存储，执行者以官方页为准，不要把计划里的数字当成最终值写进代码注释。按一张压缩后 300KB 到 800KB 算，1GB 能存 1300 到 3300 张豆袋图，个人使用完全够用。

备选是 Cloudflare R2 或用户已有的 AWS S3，备选只在 Vercel Blob 开通失败或额度不够时启用，切换时只换存储层封装，不要改业务代码，所以上传和删除要包一层，例如 api/lib/blob-store.ts，只暴露 putBeanImage 和 deleteBeanImage 两个函数，里面再调 Blob。

不要把图片存进 Postgres，不管是 bytea 还是 base64 文本，数据库会迅速变大，备份和查询都会变慢，也不要存进 uni 本地存储，换手机和清缓存就丢了。

### 4.2 图片走哪条路上传

第一阶段走后端中转，不要一上来就做客户端直传，流程是前端先压缩，base64 发给后端识别接口，后端识别完不存图，只返回字段，用户确认保存时，前端再把同一张压缩图 base64 发给上传接口，后端写进 Blob，返回 URL，再带着这个 URL 调现有的 POST /api/beans 创建豆子。

这样做的好处是只有一条上传代码，Vercel 版和本地版都能复用，测试也简单，代价是图片要经过一次 Serverless 函数，Vercel 函数请求体默认上限 4.5MB，执行时要先在前端把关，压缩后目标是单张不超过 1MB，超过就直接在前端提示重拍或等压缩，不要等到后端报 413 才处理。以后如果要传原图大文件，再改成客户端直传，那是另一个任务。

文件命名不要用豆名和用户 id 明文拼路径，用随机 UUID 做文件名，例如 beans/2026-12-09/uuid.jpg，目录按日期分，方便以后清理，URL 本身是公开的，随机文件名就是唯一的保护，不要在文件名里放用户 id 和豆名。

### 4.3 模型怎么选，怎么调

不要走 AWS 上那个 OpenCode 的 serve 接口当生产接口，它是按会话走的，要建会话、发消息、轮询结果，还可能调工具改文件，速度慢、不好并发，Vercel 也连不到它本机端口，之前已经和用户确认过这条路不走。

直接调模型商接口，分主备两路，主路是 Google AI Studio 的 Gemini Flash，直接调 Gemini API，备路是 OpenRouter，模型固定写死，不要用 openrouter/free 自动路由，它每次随机挑模型，质量不稳定，也保证不了结构化输出。

主路模型写 gemini-2.5-flash，执行时如果 Gemini 官方已经把 2.5 换成新一代 Flash，先在官方限额页核对型号和额度再换，不要凭记忆写一个旧型号。备路第一备选是 google/gemma-4-31b-it:free，第二备选是 nvidia/nemotron-3.5-super-vl:free，两个都是 OpenRouter 免费列表里明确支持图片输入的模型，gemma-4-31b 是 2026 年 12 月 8 日核对时还在免费列表里的，nemotron-3.5-super-vl 本来就是为看图和读文档设计的。

额度按用户现在的账号算，主路 Gemini Flash 免费层每天 1500 次，每分钟 15 次，备路 OpenRouter 免费模型在 0 美元没预存时每天 50 次，每分钟 20 次，累计买过 10 美元之后每天 1000 次，这个 50 次是全账号所有免费模型共用的，如果 AWS 上的 OpenCode 也用同一个 OpenRouter key，会一起吃掉额度，所以正式环境里 OpenRouter 只当备用，不要当主路。个人使用一天加一两包豆子，主路 1500 次完全够用，备路 50 次也够用，测试时要注意别在 OpenRouter 上反复刷，测试主攻 Gemini。

密钥只放 Vercel 环境变量，名字定死，GEMINI_API_KEY 和 OPENROUTER_API_KEY，本地开发放 .env.local，不要写进代码，不要写进前端，不要提交到仓库，.env.example 里只写变量名和注释，不写真实值。

调用方式上，Gemini 走官方 REST 或官方 SDK，OpenRouter 走 OpenAI 兼容的 chat completions，地址是 https://openrouter.ai/api/v1/chat/completions，图片用 image_url 加 base64 data URL 传，两个渠道都要设超时，后端总超时 25 秒，单模型超时 12 秒，主路失败或 429 再走备路，备路也失败就直接返回错误，不要无限重试。

### 4.4 识别结果是什么格式

后端只返回 JSON，前端只接受 JSON，模型输出必须是一个固定对象，不要返回自然语言段落，字段和添加页一一对应，字段名用前端驼峰，空值用 null，不要用空字符串冒充，也不要猜一个值填进去。

字段清单是 name、brandRoaster、originCountry、originRegion、producer、altitude、variety、process、roastLevel、roastDate、flavorNotes、bagWeightGrams，另外加三个辅助字段，confidence、rawText、warnings，confidence 是每个字段 0 到 1 的置信度，没有把握就写低一点，不要写 1，rawText 是模型从图上读到的原始文字，方便用户对照，warnings 是字符串数组，例如袋子上没有烘焙日期、重量单位不明确这种提醒。

下面这些字段模型不要给，referencePrice 是你买的时候付的钱，袋子上没有，agtron 是烘焙色值，袋子上一般也没有，stock 和 initialWeight 不要由模型直接写，前端用 bagWeightGrams 填进初始重量那一栏，用户确认后保存时后端再按 v1.0.50 的老逻辑把 stock 写进 initialWeight。

烘焙度映射要写死，袋子上常见的浅烘焙对应浅度烘焙，中浅对应浅中度烘焙，中烘焙对应中度烘焙，中深对应中深度烘焙，深烘焙对应深烘焙，极浅和极深只有袋子上明确写了才用，映射不上就返回 null，让用户自己选，不要硬凑一个最接近的。

烘焙日期只接受 YYYY-MM-DD，袋子上常见的 2026.12.01、2026/12/01、2026-12-01、Dec 1 2026 都要先转成这个格式再返回，日期不能是未来，也不能早于一年前，超过这个范围就返回 null 并在 warnings 里写清楚。

包装重量只接受克，100g、200g、250g、500g 直接取数字，1kg 转成 1000，250克转成 250，单位写不清的返回 null，重量超过 5000 克或小于 10 克的也返回 null 并警告，可能是把净含量和毛重认混了。

风味描述按袋子上的原词返回，用中文逗号分隔，例如茉莉、柑橘、白桃，不要让模型自己发挥写一段品饮感受。

提示词不要写在两个地方各一份，Vercel 版和本地版要共用同一份提示词文本和同一个字段清单，执行时把提示词抽成一个单独文件，例如 api/ai/bean-recognition-prompt.ts，本地 server.js 通过读同一个 JSON 文件或复制同一份文本来用，并在测试里加一条断言，两个地方的字段清单必须一致，改了一处没改另一处测试就失败。

### 4.5 图片字段怎么存

在 coffee_beans 表加一列 image_url TEXT，允许 NULL，NULL 就是这支豆子没有封面图，不要用空字符串。

不要在第一阶段建 bean_images 多图表，一支豆子一张豆袋图是这次的真实需求，多图是以后再说的事，如果以后要支持多张，再建表并把 image_url 迁移过去，本次不要为没发生的需求多建一张表。

image_url 只存 Blob 返回的公开 URL，不存 base64，不存本地临时路径，URL 里的随机文件名不要包含用户 id 和豆名。

删除豆子现在是软删除，deleted_at 打时间戳，图片不要跟着删，以后恢复还能用，真正物理删除或清理孤儿图片是另一个任务，本次只要求上传失败和创建失败时不要留下不可追踪的孤儿文件，上传接口要记一条日志，包含用户 id、文件名、时间、是否被创建接口引用上，清理脚本以后靠这条日志对账。

### 4.6 封面和贴纸怎么显示

首页卡片有图就显示图，没图就保持现在的纯文字卡片，不要因为没图就留一个空白框，图片用 4 比 3 裁剪显示，懒加载，加载失败就隐藏图片回到文字卡片，不要显示破图图标，详情面板里显示大图，点击可以放大查看原图。

贴纸是第二阶段，客户端用 canvas 画，尺寸 1080 乘 1080，图片按 cover 铺满，上下左右各留 48 像素白边，圆角 48 像素，底部叠加豆名、产地、烘焙日期、烘焙度四行字，字不够就截断，不要自动换行把版式撑乱，导出 PNG，H5 直接下载，App 端保存到相册，贴纸上不要放价格和库存。

## 5. 数据库迁移

### 5.1 迁移文件

在 db/migrations 新建 010_add_image_url_to_coffee_beans.sql，内容只有一件事：

```sql
ALTER TABLE coffee_beans ADD COLUMN IF NOT EXISTS image_url TEXT;
```

执行前先确认 008、009、010 的状态：008 空着不要动，009 是 initial_weight 已经在用，010 已被只读访问令牌占用；按顶部冲突说明，本次 `image_url` 顺延使用 011（或执行时下一个可用号），不要抢号。

### 5.2 同步更新的三处

只加列不够，下面三处必须一起改，否则线上会报缺列或返回里没有图片：

1. db/schema.sql，coffee_beans 表定义里加上 image_url TEXT，放在 description 附近。
2. api/db/init.ts，BUSINESS_SCHEMA 里 coffee_beans 的列清单加上 image_url。
3. server.js，本地 Express 镜像里对应的 schema 清单也加上 image_url。

### 5.3 执行顺序

先在开发库跑迁移，验证通过后再在生产库跑，不要先部署代码再跑迁移，代码上线时表里必须已经有这一列。

回滚方案是先把前端显示改回不依赖 image_url 再部署，确认无误后才考虑是否删列，不要把删列当作第一步回滚手段。

## 6. 后端改动

### 6.1 新增识别接口 POST /api/beans/recognize

这是本次最核心的新接口，放在 api/beans/recognize.ts 或 api/ai/recognize-bean.ts，二选一，选定之后 README 和前端调用都要用同一个路径，不要两处各写一个。

请求必须带登录 token，走现有的 authenticate，请求体是 JSON，字段是 imageBase64 和可选的 imageMimeType，只接受 image/jpeg 和 image/png，base64 解码后不超过 2MB，前端压缩后一般在 300KB 到 800KB，超过 2MB 直接返回 400 IMAGE_TOO_LARGE，不要等模型报错。

后端流程按顺序是校验登录、校验图片大小和类型、按主备顺序调模型、解析模型返回的 JSON、按第 4.4 节的规则清洗字段、返回给前端，全程不要把图片存进 Blob，也不要写进数据库，识别失败不留数据。

返回体是 success、data、model、latencyMs，data 就是第 4.4 节那个对象，model 写清楚实际是哪个模型答的，例如 gemini-2.5-flash 或 google/gemma-4-31b-it:free，方便以后对账和排错。

错误码要分清，401 未登录，400 图片太大或类型不对，429 当天识别次数超限或模型限流，502 模型返回的不是合法 JSON 或字段缺失，500 其他内部错误，前端按错误码给不同的提示，不要把所有错误都显示成识别失败。

限流按用户做，每人每天最多 20 次识别，存在内存里不够，要存在数据库或 Vercel KV 里，至少要做到重启不丢和跨函数实例共享，如果第一阶段没有 KV，就用一张简单的表或在现有表上加计数，执行时选一种并写进 README，不要用内存 Map 凑合。

超时和重试写死，主路 12 秒超时，备路 12 秒超时，总共不超过 25 秒，429 时不要立即重试，等模型返回的 Retry-After 或至少等 2 秒再走备路，同一张图一天内重复识别可以按图片 SHA256 做缓存，缓存 24 小时，命中缓存不计次数，这个缓存是可选优化，没有它也能上线，有它要写进验收。

日志只记模型名、耗时、token 数、错误码、用户 id，不要记 base64 图片，不要记完整提示词，不要记图片 URL 之外的隐私信息。

### 6.2 新增上传接口 POST /api/beans/image

放在 api/beans/image.ts，同样要登录，请求体是 imageBase64、imageMimeType、beanId 可选，大小限制和识别接口一致，超过 2MB 返回 400。

后端流程是校验登录、校验图片、写进 Blob，文件名用随机 UUID，路径按日期分，返回 imageUrl、width、height、sizeBytes，前端拿到 URL 之后再调 POST /api/beans 创建豆子，创建接口的请求体里加上 imageUrl。

上传接口不要自己再调一次识别，不要在上传时顺手做压缩，前端已经压缩过，后端只做类型和大小校验。

### 6.3 改动现有创建和更新接口 api/beans.ts

mapBeanFields 加上 image_url: body.imageUrl 的映射，createBean 的两个 INSERT 分支都要加上 image_url 列和值，stock 大于 0 那个分支和 stock 等于 0 那个分支都要加，漏一个就会出现有图和没图的两支豆子行为不一致。

updateBean 的 UPDATE 里加上 image_url = 新值，只有请求明确带了 imageUrl 才更新，没带就不碰这一列，不要因为请求里没带就把它写成 NULL，这和 initial_weight 的处理原则一样。

getBeans 和 getBeanById 现在是 SELECT 星号，新列会自动带出来，不用改查询，但要确认返回的 JSON 里 image_url 是下划线，前端归一化见第 7 节。

### 6.4 本地版 server.js

和 Vercel 版做同一套改动，POST /api/beans/recognize、POST /api/beans/image、POST /api/beans 和 PUT /api/beans 都要改，提示词和字段清单要和 Vercel 版一致，本地版的 GET 目前没有分页和 deleted_at 过滤，本次不要顺手重构它，只保证返回的行里包含 image_url。

本地开发时密钥从 .env.local 读，Vercel 上从环境变量读，两边变量名一致，都是 GEMINI_API_KEY 和 OPENROUTER_API_KEY。

### 6.5 依赖

加 @vercel/blob，用来写 Blob，加 @google/genai 或直接用 fetch 调 Gemini REST，二选一，选 SDK 就全项目用 SDK，选 fetch 就全项目用 fetch，不要两处各用一种，OpenRouter 不用再加 SDK，直接用 fetch 调 OpenAI 兼容接口。

加完依赖要跑 npm run build:h5 和 npm run test:web，确认包体积和类型检查都通过。

## 7. 前端改动

### 7.1 类型与归一化

src/types/index.ts 的 CoffeeBean 加上 imageUrl?: string，注释写明是豆袋封面图公开 URL，允许为空。

src/utils/storage.ts 的 normalizeCoffeeBean 加上 imageUrl 的映射，处理 raw.image_url 和 raw.imageUrl 两种写法，空字符串归一化成 undefined，不要让空字符串跑到首页去加载一张空图。

src/utils/api.ts 加上两个新方法，recognizeBeanImage 和 uploadBeanImage，路径和第 6 节的后端路径一致，超时设 30 秒，429 时把后端返回的错误码原样透给页面，不要在 api 层吞掉。

### 7.2 添加页 src/pages/beans/add.vue

在基础信息上面加一个拍豆袋区域，两个按钮，拍照和从相册选择，uni.chooseImage，count 1，sizeType 选 compressed，sourceType 同时允许 album 和 camera，H5 和 App 都要能用，微信小程序如果以后要上，sourceType 和权限要单独测，本次先保证 H5 和 App。

选完图先在本地显示预览，再调 uni.compressImage，目标宽度 1280，质量 80，压缩后检查大小，超过 1MB 再压一次到宽度 1024 质量 70，还是超过就提示用户换一张，不要直接发原图。

压缩完调识别接口，按钮显示识别中，禁止重复点击，识别成功后把返回的字段填进表单，bagWeightGrams 填进初始重量那一栏，roastLevel 映射到七档选择的下标，process 映射到五项选择的下标，映射不上的留在其他并把原词填进自定义框，roastDate 填进日期选择器，flavorNotes 填进风味描述。

低置信度字段要标出来，confidence 小于 0.7 的字段旁边显示待确认，颜色用现有的 danger 色，不要引入新颜色，用户改完之后这个标记消失。

用户点保存时流程是先调上传接口拿 imageUrl，再带着 imageUrl 调 storage.createBean，如果上传成功但创建失败，不要重新上传，把已经拿到的 imageUrl 留在表单状态里，下次点保存直接复用，创建成功后清空临时图片状态再返回上一页。

识别失败时不要清空用户已经手填的内容，不要自动填一个错误值，只显示错误提示并保留手动输入入口，拍照是辅助，不是必经步骤，不拍照也能正常添加豆子。

### 7.3 首页 src/pages/index/index.vue

豆子卡片顶部加封面图，有 imageUrl 就显示 image，mode 用 aspectFill，高度固定，圆角和卡片一致，懒加载，加载失败时隐藏图片回到纯文字卡片，不要显示破图。

详情面板里在标题下面加一张大图，点击放大查看原图，图片加载失败同样隐藏，不要挡住其他信息。

列表分页、触底加载、风味标签、每克价格、库存为 0 时不显示养豆期图标，这些逻辑都不要动，只加图片显示。

### 7.4 导出

src/utils/export.ts 里如果原来有导出豆子列表，执行时看一下要不要顺带导出 imageUrl，本次不强制，但不要让导出结果和页面显示对不上，如果决定不改导出，就在验收里注明导出口径不变，图片本身不放进 Markdown 导出正文，只放 URL。

## 8. 贴纸，第二阶段 v1.2.0

### 8.1 做法

新增一个贴纸页或在详情面板里加一个生成贴纸按钮，入口放在有封面图的豆子详情里，没有图的豆子不显示这个按钮。

生成时用 canvas，尺寸 1080 乘 1080，先画白底，再把封面图按 cover 铺满，留 48 像素白边，圆角 48 像素，底部叠加四行字，豆名、产地、烘焙日期、烘焙度，字号按豆名长度自动缩小，超过一行截断加省略号，不要换行。

导出 PNG，H5 用下载链接，App 用 uni.saveImageToPhotosAlbum，保存前要申请相册权限，被拒绝时给明确提示，不要静默失败。

### 8.2 模板

第一阶段只做一个模板，就是上面这个白底方形模板，不要做多模板选择、多配色、自定义文字位置，这些是以后再说的事，模板代码要单独放一个文件，例如 src/utils/sticker.ts，不要和详情页逻辑混在一起。

### 8.3 不做

不做抠图，不做背景替换，不做印刷尺寸和出血线，不做分享到微信和朋友圈的直接跳转，不做贴纸商城。

## 9. 测试与验收

### 9.1 代码检查

npm run build:h5 能通过，tsc 类型检查能通过，npm run test:web 现有 Jest 用例能通过，新增的单元测试也要通过。

单元测试至少覆盖下面几项，烘焙度映射表，日期格式转换，重量单位转换，JSON 解析失败时返回 502，图片超过 2MB 时返回 400，未登录时返回 401，PUT 更新时没带 imageUrl 不会把原图清掉，normalizeCoffeeBean 能处理 image_url 和 imageUrl 两种写法。

### 9.2 识别准确率验收

准备 8 到 10 张真实豆袋照片，覆盖中文袋、英文袋、浅色袋、深色袋、反光袋、皱褶袋、有背面标签的袋，分别用 Gemini Flash 和 OpenRouter gemma 各跑一遍，记录每张图每个字段的识别结果，验收标准是豆名、品牌、产地国、包装重量四项正确率不低于 80%，烘焙日期正确率不低于 70%，处理法和烘焙度正确率不低于 60%，低于这个标准先调提示词，不要直接上线。

测试记录要写成一个表格文件放在 documents 里，包含图片编号、模型名、每个字段的识别结果和人工判断对错，不要只写一句测过了。

### 9.3 功能验收

1. 拍一张豆袋照片，识别成功后表单自动填好，低置信度字段有待确认标记。
2. 用户改掉一个识别错的字段再保存，保存后数据库里是改对的值，不是模型原值。
3. 保存后首页卡片显示封面图，详情面板显示大图，点击能放大。
4. 没有图片的豆子首页还是纯文字卡片，没有空白框和破图。
5. 不拍照直接添加豆子，流程和以前一样，能正常保存。
6. 识别接口 429 时前端显示次数超限，不要显示成网络错误，换备路模型后能继续用。
7. 图片超过 2MB 时前端先拦截，不发请求。
8. 退出登录后调识别和上传接口返回 401。
9. PUT 更新豆子名称时 image_url 不变，PUT 时明确传了新 imageUrl 才能换图。
10. 贴纸页用一张有图的豆子生成 1080 乘 1080 的 PNG，图片和文字都不溢出，下载后能正常打开。

### 9.4 回归点

登录、记住我、出入库、品饮记录、每克价格、风味标签、列表分页、导出都不受影响，库存为 0 的豆子仍然不显示养豆期图标。

## 10. 发布步骤

按下面顺序做，不要调换：

1. 确认迁移编号是 010，确认 Vercel Blob 已经开通，确认 GEMINI_API_KEY 和 OPENROUTER_API_KEY 已经在 Vercel 环境变量里配好，本地 .env.local 也配好。
2. 在开发库跑迁移，跑通第 9 节的单元测试和识别准确率测试。
3. 在开发环境用真实豆袋照片走通拍照、识别、确认、保存、首页封面全流程。
4. 合并代码，版本号升到 1.1.0，package.json、src/manifest.json、README 都要改，README 里加一行，写清楚这次加了 AI 识图、豆袋图片保存、首页封面，贴纸是下一阶段。
5. 在生产库跑迁移，部署到 Vercel，打开线上站用一张真实豆袋照片再走一遍全流程，确认首页封面能显示。
6. 观察 Vercel 函数日志，确认没有因为缺列、密钥缺失、模型 429 导致的 500 报错，确认 Blob 存储量在免费额度内。
7. 第二阶段贴纸按第 8 节单独走一遍测试和发布，版本号升到 1.2.0，不要和第一阶段混在一次发布里。

## 11. 风险与未决事项

- 免费模型名单变得很快，gemma-4-31b-it:free 和 nemotron-3.5-super-vl:free 在 2026 年 12 月 8 日还在免费列表里，执行时要去 OpenRouter 官方免费模型页再核对一次，名单变了就按主备顺序换下一个，不要硬用一个已经下线的模型。
- Gemini 免费额度按模型分，Flash 每天 1500 次，Pro 每天只有 50 次，执行时不要把主路模型写成 Pro，写错了当天很快就会被限流。
- Vercel Blob 免费额度不同来源数字不一致，执行时以 Vercel 官方定价页为准，超了会直接停用，发布后要在 Vercel 控制台看一眼存储量。
- Vercel 函数请求体默认 4.5MB，本次用压缩后 1MB 以内的图片走后端中转是安全的，如果以后要传原图，必须改成客户端直传，不要把请求体上限当成可以调大的配置。
- 模型会看错字，烘焙日期和重量最容易错，所以必须保留用户确认这一步，不要做自动保存，低置信度标记不要省略。
- Blob URL 是公开的，随机文件名是唯一的保护，不要在文件名里放用户 id 和豆名，不要在日志里记图片 base64。
- 本地 server.js 和 Vercel api 本来就有分叉，本次只要求两者在识别、上传、创建、更新这四件事上保持一致，不要求一次性修掉全部历史分叉。
- 贴纸的 canvas 在 H5、App、小程序三端表现可能不一致，第二阶段要分端测试，不要只测 H5 就发布。

## 12. 任务拆分（建议顺序）

1. 数据库：写迁移 010，更新 db/schema.sql、api/db/init.ts、server.js 的 schema 清单。
2. 存储：开通 Vercel Blob，加 @vercel/blob，写 api/lib/blob-store.ts 封装上传和删除。
3. 模型：写提示词和字段清单，抽成单独文件，配好 GEMINI_API_KEY 和 OPENROUTER_API_KEY，加主备调用和限流。
4. 后端：写 POST /api/beans/recognize 和 POST /api/beans/image，改 api/beans.ts 的创建和更新，再改 server.js 的对应四处。
5. 前端类型与归一化：改 src/types/index.ts 和 src/utils/storage.ts，加 api 层的两个新方法。
6. 前端添加页：加拍照入口、压缩、预览、识别、填表、待确认标记、保存时先上传再创建。
7. 前端首页：加封面图和详情大图，加载失败回退到纯文字卡片。
8. 测试：跑第 9 节的全部验收，写识别准确率测试记录，修掉失败项。
9. 发布：按第 10 节的顺序走开发库、生产库、部署、线上核对，版本号升到 1.1.0 并更新 README。
10. 第二阶段贴纸：写 src/utils/sticker.ts，加贴纸入口和导出，单独测试和发布，版本号升到 1.2.0。

## 附录 A：识别接口请求和返回示例

请求示例，POST /api/beans/recognize：

```json
{
  "imageBase64": "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD...",
  "imageMimeType": "image/jpeg"
}
```

返回示例：

```json
{
  "success": true,
  "model": "gemini-2.5-flash",
  "latencyMs": 4200,
  "data": {
    "name": "耶加雪菲",
    "brandRoaster": "Seesaw",
    "originCountry": "埃塞俄比亚",
    "originRegion": "耶加雪菲",
    "producer": "Gedeo Zone Cooperative",
    "altitude": "1800-2000m",
    "variety": "Heirloom",
    "process": "水洗",
    "roastLevel": "浅度烘焙",
    "roastDate": "2026-12-01",
    "flavorNotes": "茉莉、柑橘、白桃",
    "bagWeightGrams": 250,
    "confidence": {
      "name": 0.95,
      "brandRoaster": 0.9,
      "originCountry": 0.92,
      "roastDate": 0.65,
      "bagWeightGrams": 0.98
    },
    "rawText": "Yirgacheffe Ethiopia Washed 250g Roast Date 2026.12.01",
    "warnings": ["烘焙日期字迹较小，请核对"]
  }
}
```

## 附录 B：提示词草稿（执行时可微调，字段清单不要改）

你是一位咖啡豆袋信息提取助手，只看图片上印着的文字，不要猜测，不要编造，没有的信息返回 null。

只返回一个 JSON 对象，不要返回 Markdown，不要返回解释文字，字段是 name、brandRoaster、originCountry、originRegion、producer、altitude、variety、process、roastLevel、roastDate、flavorNotes、bagWeightGrams、confidence、rawText、warnings。

roastLevel 只能从极浅烘焙、浅度烘焙、浅中度烘焙、中度烘焙、中深度烘焙、深烘焙、极深烘焙里选，选不上返回 null，roastDate 只返回 YYYY-MM-DD，bagWeightGrams 只返回克数，不要带单位，referencePrice 和 agtron 不要返回。

confidence 里每个字段给 0 到 1 的数字，rawText 是图上读到的原始文字，warnings 里写袋子上没有烘焙日期、重量单位不明确这类提醒。
