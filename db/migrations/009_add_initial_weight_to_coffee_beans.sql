-- 为咖啡豆增加“建豆时这一批的初始重量”
-- 迁移版本: 009
-- 说明:
--   与 stock（当前库存，会随出入库/品饮变化）不同，
--   initial_weight 只在建豆时写入一次，用于计算每克价格。
--   NULL 表示“没有可信的初始重量”，0 没有意义。
-- 可独立执行：不依赖 001-008 的按序执行。

ALTER TABLE coffee_beans
ADD COLUMN IF NOT EXISTS initial_weight DECIMAL(10,2);

-- 历史脏数据：0 或负数一律视为未知
UPDATE coffee_beans
SET initial_weight = NULL
WHERE initial_weight <= 0;

-- 幂等添加约束：只允许 NULL 或正数
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'coffee_beans_initial_weight_check'
  ) THEN
    ALTER TABLE coffee_beans
    ADD CONSTRAINT coffee_beans_initial_weight_check
    CHECK (initial_weight IS NULL OR initial_weight > 0);
  END IF;
END $$;

-- 验证
-- SELECT column_name, data_type, is_nullable
-- FROM information_schema.columns
-- WHERE table_name = 'coffee_beans' AND column_name = 'initial_weight';
