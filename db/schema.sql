-- 咖啡豆库存管理数据库表结构

-- 用户表
CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(36) PRIMARY KEY,
  username VARCHAR(100) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(100),
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_login TIMESTAMP
);

-- 咖啡豆表
CREATE TABLE IF NOT EXISTS coffee_beans (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  name VARCHAR(255) NOT NULL,
  origin_country VARCHAR(100),
  origin_region VARCHAR(100),
  origin VARCHAR(255),
  brand_roaster VARCHAR(255),
  producer VARCHAR(255),
  altitude VARCHAR(100),
  variety VARCHAR(100),
  flavor_notes TEXT,
  roast_level VARCHAR(50),
  agtron INTEGER CHECK (agtron >= 0 AND agtron <= 100),
  process VARCHAR(100),
  roast_date VARCHAR(50),
  reference_price DECIMAL(10,2),
  initial_weight DECIMAL(10,2) CHECK (initial_weight IS NULL OR initial_weight > 0),
  stock DECIMAL(10,2) DEFAULT 0,
  description TEXT,
  image_url TEXT,
  deleted_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 出入库记录表
CREATE TABLE IF NOT EXISTS inventory_logs (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  bean_id VARCHAR(36) NOT NULL,
  name VARCHAR(255),
  type VARCHAR(10) NOT NULL CHECK (type IN ('IN', 'OUT')),
  amount DECIMAL(10,2) NOT NULL,
  date VARCHAR(50) NOT NULL,
  roast_date VARCHAR(50),
  note TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (bean_id) REFERENCES coffee_beans(id) ON DELETE CASCADE
);

-- 品饮记录表
CREATE TABLE IF NOT EXISTS tasting_records (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  bean_id VARCHAR(36) NOT NULL,
  date VARCHAR(50) NOT NULL,
  dose DECIMAL(10,2),
  brew_method VARCHAR(100),
  dripper VARCHAR(100),
  filter_paper VARCHAR(100),
  grinder VARCHAR(100),
  grind_size VARCHAR(50),
  water_temp DECIMAL(5,2),
  water_quality VARCHAR(100),
  ratio VARCHAR(20),
  rating INTEGER CHECK (rating >= 1 AND rating <= 5),
  notes TEXT,
  improvement TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (bean_id) REFERENCES coffee_beans(id) ON DELETE CASCADE
);

-- 创建索引
CREATE INDEX IF NOT EXISTS idx_inventory_logs_bean_id ON inventory_logs(bean_id);
CREATE INDEX IF NOT EXISTS idx_tasting_records_bean_id ON tasting_records(bean_id);
CREATE INDEX IF NOT EXISTS idx_inventory_logs_date ON inventory_logs(date);
CREATE INDEX IF NOT EXISTS idx_tasting_records_date ON tasting_records(date);
CREATE INDEX IF NOT EXISTS idx_coffee_beans_user_id ON coffee_beans(user_id);
CREATE INDEX IF NOT EXISTS idx_coffee_beans_user_deleted ON coffee_beans(user_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_inventory_logs_user_id ON inventory_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_tasting_records_user_id ON tasting_records(user_id);
CREATE INDEX IF NOT EXISTS idx_tasting_records_user_date ON tasting_records(user_id, date DESC);

-- 只读访问令牌表（Auth Token）
-- 明文 cb_ro_ + base64url 49 字符，只存 SHA-256 哈希与前 12 字符前缀；expires_at 为空表示永不过期；revoked_at 非空表示已吊销（软删除）
CREATE TABLE IF NOT EXISTS api_tokens (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  name VARCHAR(50) NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 50),
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  token_prefix VARCHAR(12) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_api_tokens_user_id ON api_tokens(user_id);

-- AI 识图与图片上传每日限额计数表（Asia/Shanghai 自然日；识图与图片上传共享同一计数）
CREATE TABLE IF NOT EXISTS ai_recognition_usage (
  user_id VARCHAR(36) NOT NULL,
  usage_date DATE NOT NULL,
  count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, usage_date),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ai_recognition_usage_date ON ai_recognition_usage(usage_date);

-- AI 识图与图片上传调用日志（长期保留；不存图片本体、base64、密钥或请求头）
CREATE TABLE IF NOT EXISTS ai_recognition_logs (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  kind VARCHAR(16) NOT NULL CHECK (kind IN ('recognize', 'image')),
  model VARCHAR(100),
  fallback_used BOOLEAN NOT NULL DEFAULT FALSE,
  success BOOLEAN NOT NULL,
  error_code VARCHAR(64),
  latency_ms INTEGER NOT NULL CHECK (latency_ms >= 0),
  image_size_bytes INTEGER NOT NULL CHECK (image_size_bytes >= 0),
  image_url TEXT,
  result_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ai_recognition_logs_user_created
  ON ai_recognition_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_recognition_logs_created
  ON ai_recognition_logs(created_at DESC);
