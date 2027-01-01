-- 011: 给咖啡豆表增加豆袋图片 URL（Vercel Blob 公开地址），仅保存不展示
ALTER TABLE coffee_beans ADD COLUMN IF NOT EXISTS image_url TEXT;
