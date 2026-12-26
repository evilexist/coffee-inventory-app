-- 只读访问令牌（Auth Token）
-- 迁移版本: 010
-- 说明:
--   明文格式为 cb_ro_ + 32 字节随机数的 base64url 编码（总长 49 字符）。
--   数据库只存 SHA-256 哈希与前 12 个字符前缀，不存明文。
--   expires_at 为 NULL 表示永不过期；revoked_at 非空表示已吊销（软删除）。
--   本迁移在事务内幂等执行。

BEGIN;

CREATE TABLE IF NOT EXISTS api_tokens (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(50) NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 50),
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  token_prefix VARCHAR(12) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_api_tokens_user_id ON api_tokens(user_id);

COMMIT;
