-- 012: AI 识图与图片上传共用每日限额计数表（日期口径为 Asia/Shanghai 自然日）
CREATE TABLE IF NOT EXISTS ai_recognition_usage (
  user_id VARCHAR(36) NOT NULL,
  usage_date DATE NOT NULL,
  count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, usage_date),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ai_recognition_usage_date ON ai_recognition_usage(usage_date);
