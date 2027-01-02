#!/usr/bin/env node
/**
 * 发布前本地门禁：
 * 1. 检查 Vercel Function 文件数不超过 Hobby 上限 12
 * 2. 检查迁移 011/012/013 与 db/schema.sql 一致
 * 3. TypeScript 类型检查（api/shared/types）
 * 4. Jest 全量测试（单元 + 接口 + E2E 流程）
 * 5. H5 构建
 * 6. 检查构建产物不包含模型/Blob 密钥变量或常见密钥前缀
 *
 * 任何一步失败都以非零退出码终止，用于阻断发布。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

const isWindows = process.platform === 'win32';
const npx = isWindows ? 'npx.cmd' : 'npx';
const npm = isWindows ? 'npm.cmd' : 'npm';

function fail(message) {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

function walkFiles(dir, predicate) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) {
      results.push(...walkFiles(full, predicate));
    } else if (predicate(full)) {
      results.push(full);
    }
  }
  return results;
}

function toPosix(filePath) {
  return filePath.split(path.sep).join('/');
}

function checkApiFunctionCount() {
  const apiFiles = walkFiles('api', file =>
    file.endsWith('.ts') && !file.endsWith('.d.ts') && !file.endsWith('.test.ts')
  )
    .map(toPosix)
    .sort();
  if (apiFiles.length > 12) {
    fail(`Vercel Hobby Function 上限为 12，当前 api/ 下有 ${apiFiles.length} 个 .ts 文件`);
  }
  console.log(`✓ API Function 文件数：${apiFiles.length}/12（Hobby 上限）`);
  console.log(`  ${apiFiles.join('\n  ')}`);
}

function checkMigrationsAndSchema() {
  const required = [
    'db/migrations/011_add_image_url_to_coffee_beans.sql',
    'db/migrations/012_create_ai_recognition_usage.sql',
    'db/migrations/013_create_ai_recognition_logs.sql'
  ];
  for (const file of required) {
    if (!existsSync(file)) fail(`缺少迁移文件：${file}`);
  }
  const schema = readFileSync('db/schema.sql', 'utf8');
  if (!/image_url\s+TEXT/i.test(schema)) {
    fail('db/schema.sql 缺少 coffee_beans.image_url 定义');
  }
  if (!/CREATE TABLE IF NOT EXISTS\s+ai_recognition_usage/i.test(schema)) {
    fail('db/schema.sql 缺少 ai_recognition_usage 表定义');
  }
  if (!/CREATE TABLE IF NOT EXISTS\s+ai_recognition_logs/i.test(schema)) {
    fail('db/schema.sql 缺少 ai_recognition_logs 表定义');
  }
  const logColumns = [
    'id', 'user_id', 'kind', 'model', 'fallback_used', 'success', 'error_code',
    'latency_ms', 'image_size_bytes', 'image_url', 'result_json', 'created_at'
  ];
  const logTableMatch = schema.match(/CREATE TABLE IF NOT EXISTS\s+ai_recognition_logs\s*\(([\s\S]*?)\);/i);
  if (!logTableMatch) fail('db/schema.sql 中 ai_recognition_logs 表定义无法解析');
  for (const column of logColumns) {
    if (!new RegExp(`\\b${column}\\b`, 'i').test(logTableMatch[1])) {
      fail(`ai_recognition_logs 缺少字段定义：${column}`);
    }
  }
  console.log('✓ 迁移 011/012/013 与 db/schema.sql 检查通过');
}

function runStep(label, command, args) {
  console.log(`\n▶ ${label}`);
  const result = spawnSync(command, args, {
    cwd: root,
    env: process.env,
    stdio: 'inherit',
    shell: isWindows
  });
  if (result.error) fail(`${label} 无法启动：${result.error.message}`);
  if (result.status !== 0) fail(`${label} 失败（exit ${result.status}）`);
  console.log(`✓ ${label}`);
}

function checkBundleSecrets() {
  const distDir = 'dist/build/h5';
  if (!existsSync(distDir)) fail(`构建产物目录不存在：${distDir}`);
  const files = walkFiles(distDir, file => /\.(js|mjs|html|css|json)$/i.test(file));
  const text = files.map(file => readFileSync(file, 'utf8')).join('\n');
  const forbidden = [
    'GEMINI_API_KEY',
    'OPENROUTER_API_KEY',
    'BLOB_READ_WRITE_TOKEN',
    'VERCEL_OIDC_TOKEN',
    'vercel_blob_rw_',
    'sk-or-v1-'
  ];
  for (const token of forbidden) {
    if (text.includes(token)) {
      fail(`H5 构建产物疑似包含敏感变量/密钥标记：${token}`);
    }
  }
  if (/AIza[0-9A-Za-z_-]{20,}/.test(text)) {
    fail('H5 构建产物疑似包含 Google API key');
  }
  console.log(`✓ H5 构建产物密钥扫描通过（${files.length} 个文件）`);
}

console.log('Coffee Box 发布前验证');
checkApiFunctionCount();
checkMigrationsAndSchema();
runStep('TypeScript 类型检查', npx, ['tsc', '--noEmit']);
runStep('Jest 全量测试', npx, ['jest', '--runInBand']);
runStep('H5 构建', npm, ['run', 'build:h5']);
checkBundleSecrets();
console.log('\n✓ verify 全部通过');
