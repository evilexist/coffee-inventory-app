-- 013: AI 识图与图片上传调用日志（长期保留；不存图片本体、base64、密钥或请求头）
-- 本迁移可重复执行（幂等）。

BEGIN;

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

COMMIT;
