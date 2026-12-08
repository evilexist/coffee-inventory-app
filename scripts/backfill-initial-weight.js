#!/usr/bin/env node
/**
 * 回填 coffee_beans.initial_weight（建豆时这一批的初始重量）
 *
 * 用法：
 *   node scripts/backfill-initial-weight.js --db=dev --check   # 只统计，不写库
 *   node scripts/backfill-initial-weight.js --db=dev           # 预演（dry-run）
 *   node scripts/backfill-initial-weight.js --db=dev --write   # 真正写库
 *   node scripts/backfill-initial-weight.js --db=prod --write --yes
 *
 * 安全约束：
 *   - 默认 dry-run，只有 --write 才落库；
 *   - --db=prod --write 必须再加 --yes；
 *   - 更新条件始终包含 initial_weight IS NULL，可重复执行且不覆盖人工修正；
 *   - 所有更新在同一事务内，任何一条失败整体回滚。
 */

const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const { Pool } = require('pg');

dotenv.config({ path: path.join(__dirname, '..', '.env.local'), quiet: true });

const SAME_BATCH_TOLERANCE_SECONDS = 300;
const INIT_NOTE_PATTERN = '%由系统初始化入库%';
const REASON_LABELS = {
  no_in_log: '没有任何 IN 记录',
  amount_le_0: 'IN 记录重量 <= 0',
  earliest_in_not_same_batch: '最早 IN 与建豆时间相差超过 5 分钟'
};

function parseArgs(argv) {
  const options = { db: null, write: false, yes: false, check: false, out: null, help: false };
  for (const arg of argv) {
    if (arg === '--write') options.write = true;
    else if (arg === '--yes') options.yes = true;
    else if (arg === '--check') options.check = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg.startsWith('--db=')) options.db = arg.slice('--db='.length);
    else if (arg.startsWith('--out=')) options.out = arg.slice('--out='.length);
    else {
      console.error(`未知参数: ${arg}`);
      process.exit(1);
    }
  }
  return options;
}

function printUsage() {
  console.log(`用法:
  node scripts/backfill-initial-weight.js --db=dev --check
  node scripts/backfill-initial-weight.js --db=dev
  node scripts/backfill-initial-weight.js --db=dev --write
  node scripts/backfill-initial-weight.js --db=prod --write --yes`);
}

function resolveDatabaseUrl(db) {
  if (db === 'dev') return process.env.DATABASE_URL_DEV || process.env.DATABASE_URL || '';
  if (db === 'prod') return process.env.DATABASE_URL_PROD || '';
  return '';
}

function getTableColumns(pool, tableName) {
  return pool
    .query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1`,
      [tableName]
    )
    .then((res) => new Set(res.rows.map((row) => row.column_name)));
}

async function printCheckStats(pool) {
  const { rows } = await pool.query(`
    SELECT
      (SELECT COUNT(*) FROM coffee_beans WHERE deleted_at IS NULL) AS active_beans,
      (SELECT COUNT(*) FROM coffee_beans WHERE deleted_at IS NULL AND initial_weight IS NOT NULL) AS filled,
      (SELECT COUNT(*) FROM coffee_beans WHERE deleted_at IS NULL AND initial_weight IS NULL) AS pending,
      (SELECT COUNT(*) FROM coffee_beans b
         WHERE b.deleted_at IS NULL
           AND b.reference_price IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM inventory_logs l
             WHERE l.user_id = b.user_id AND l.bean_id = b.id AND l.type = 'IN'
           )) AS priced_without_in,
      (SELECT COUNT(*) FROM coffee_beans b
         WHERE b.deleted_at IS NULL
           AND EXISTS (
             SELECT 1 FROM inventory_logs l
             WHERE l.user_id = b.user_id AND l.bean_id = b.id AND l.type = 'IN'
           )
           AND NOT EXISTS (
             SELECT 1 FROM inventory_logs l
             WHERE l.user_id = b.user_id AND l.bean_id = b.id AND l.type = 'IN'
               AND l.note LIKE $1
           )) AS in_without_init_note
  `, [INIT_NOTE_PATTERN]);

  const { rows: duplicateInit } = await pool.query(`
    SELECT bean_id, COUNT(*)::int AS count
    FROM inventory_logs
    WHERE type = 'IN' AND note LIKE $1
    GROUP BY bean_id
    HAVING COUNT(*) > 1
    ORDER BY COUNT(*) DESC, bean_id
  `, [INIT_NOTE_PATTERN]);

  const stats = rows[0];
  console.log('=== --check 统计 ===');
  console.log(`未删除豆子总数        : ${stats.active_beans}`);
  console.log(`已回填 initial_weight : ${stats.filled}`);
  console.log(`待回填（IS NULL）     : ${stats.pending}`);
  console.log(`有参考价但无 IN 记录  : ${stats.priced_without_in}`);
  console.log(`有 IN 但无初始化 note : ${stats.in_without_init_note}`);
  console.log(`多条初始化 note 的豆子: ${duplicateInit.length}`);
  if (duplicateInit.length > 0) {
    for (const row of duplicateInit.slice(0, 20)) {
      console.log(`  - bean_id=${row.bean_id} 初始化记录=${row.count}`);
    }
    if (duplicateInit.length > 20) console.log(`  ... 其余 ${duplicateInit.length - 20} 条省略`);
  }
}

async function loadPendingBeans(pool) {
  const { rows } = await pool.query(
    `
    SELECT
      b.id,
      b.user_id,
      b.name,
      b.reference_price,
      b.stock,
      b.created_at,
      init.id AS init_log_id,
      init.amount AS init_amount,
      init.created_at AS init_created_at,
      init.date AS init_date,
      earliest.id AS earliest_log_id,
      earliest.amount AS earliest_amount,
      earliest.created_at AS earliest_created_at,
      earliest.date AS earliest_date,
      (SELECT COUNT(*)::int FROM inventory_logs l
        WHERE l.user_id = b.user_id AND l.bean_id = b.id
          AND l.type = 'IN' AND l.note LIKE $1) AS init_note_count
    FROM coffee_beans b
    LEFT JOIN LATERAL (
      SELECT id, amount, created_at, date
      FROM inventory_logs
      WHERE user_id = b.user_id AND bean_id = b.id
        AND type = 'IN' AND note LIKE $1
      ORDER BY created_at ASC
      LIMIT 1
    ) init ON true
    LEFT JOIN LATERAL (
      SELECT id, amount, created_at, date
      FROM inventory_logs
      WHERE user_id = b.user_id AND bean_id = b.id AND type = 'IN'
      ORDER BY created_at ASC
      LIMIT 1
    ) earliest ON true
    WHERE b.deleted_at IS NULL AND b.initial_weight IS NULL
    ORDER BY b.created_at ASC, b.id ASC
    `,
    [INIT_NOTE_PATTERN]
  );
  return rows;
}

function diffSeconds(a, b) {
  if (!a || !b) return null;
  return Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 1000;
}

function classify(bean) {
  const initAmount = bean.init_amount === null ? null : Number(bean.init_amount);
  if (bean.init_log_id && initAmount !== null && initAmount > 0) {
    return { weight: initAmount, source: 'init_note' };
  }
  if (bean.init_log_id && (initAmount === null || initAmount <= 0)) {
    return { weight: null, source: null, reason: 'amount_le_0' };
  }

  if (!bean.earliest_log_id) {
    return { weight: null, source: null, reason: 'no_in_log' };
  }

  const earliestAmount = bean.earliest_amount === null ? null : Number(bean.earliest_amount);
  if (earliestAmount === null || earliestAmount <= 0) {
    return { weight: null, source: null, reason: 'amount_le_0' };
  }

  const gap = diffSeconds(bean.earliest_created_at, bean.created_at);
  if (gap === null) {
    return { weight: null, source: null, reason: 'earliest_in_not_same_batch' };
  }
  if (gap > SAME_BATCH_TOLERANCE_SECONDS) {
    return { weight: null, source: null, reason: 'earliest_in_not_same_batch' };
  }

  return { weight: earliestAmount, source: 'same_batch' };
}

function buildReport(rows) {
  const toWrite = [];
  const pending = [];

  for (const bean of rows) {
    const decision = classify(bean);
    if (decision.weight !== null) {
      toWrite.push({ id: bean.id, name: bean.name, weight: decision.weight, source: decision.source });
    } else {
      pending.push({
        id: bean.id,
        name: bean.name,
        stock: bean.stock === null ? null : Number(bean.stock),
        referencePrice: bean.reference_price === null ? null : Number(bean.reference_price),
        hasInitNote: Number(bean.init_note_count) > 0,
        initNoteCount: Number(bean.init_note_count),
        earliestIn: bean.earliest_log_id
          ? {
              id: bean.earliest_log_id,
              amount: Number(bean.earliest_amount),
              date: bean.earliest_date,
              createdAt: bean.earliest_created_at
            }
          : null,
        beanCreatedAt: bean.created_at,
        reason: decision.reason,
        reasonLabel: REASON_LABELS[decision.reason] || decision.reason
      });
    }
  }

  return { toWrite, pending };
}

function printReport(report, db, write) {
  const initCount = report.toWrite.filter((item) => item.source === 'init_note').length;
  const batchCount = report.toWrite.filter((item) => item.source === 'same_batch').length;
  const total = report.toWrite.length + report.pending.length;

  console.log('');
  console.log(`=== 回填结果（db=${db}${write ? '，已写库' : '，dry-run 未写库'}）===`);
  console.log(`成功回填        : ${report.toWrite.length}（init_note=${initCount}, same_batch=${batchCount}）`);
  console.log(`保持 NULL       : ${report.pending.length}`);
  if (report.toWrite.length === 0) {
    console.log('本次没有新增可回填的豆子（幂等：已回填的不会被覆盖）');
  } else {
    console.log(`NULL 占本次待处理比例: ${((report.pending.length / total) * 100).toFixed(1)}%`);
  }

  if (report.toWrite.length > 0) {
    console.log('');
    console.log('将回填的豆子（最多展示 20 条）:');
    for (const item of report.toWrite.slice(0, 20)) {
      console.log(`  - ${item.id} | ${item.name} | ${item.weight}g | ${item.source}`);
    }
    if (report.toWrite.length > 20) console.log(`  ... 其余 ${report.toWrite.length - 20} 条省略`);
  }

  if (report.pending.length > 0) {
    console.log('');
    console.log('保持 NULL（需人工确认，最多展示 20 条）:');
    for (const item of report.pending.slice(0, 20)) {
      const earliest = item.earliestIn
        ? `${item.earliestIn.amount}g@${item.earliestIn.createdAt || item.earliestIn.date}`
        : '无';
      console.log(
        `  - ${item.id} | ${item.name} | stock=${item.stock} | 参考价=${item.referencePrice} | 最早IN=${earliest} | 原因=${item.reason}`
      );
    }
    if (report.pending.length > 20) console.log(`  ... 其余 ${report.pending.length - 20} 条省略`);
  }
}

function writeNullList(report, db, outPath) {
  const target =
    outPath ||
    path.join(
      __dirname,
      '..',
      'tmp',
      `backfill-initial-weight-${db}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    );
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(
    target,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        db,
        filled: report.toWrite,
        pending: report.pending
      },
      null,
      2
    ),
    'utf8'
  );
  return target;
}

async function applyUpdates(pool, toWrite) {
  if (toWrite.length === 0) return { updated: 0, skipped: 0 };

  const client = await pool.connect();
  let updated = 0;
  let skipped = 0;
  try {
    await client.query('BEGIN');
    for (const item of toWrite) {
      const result = await client.query(
        'UPDATE coffee_beans SET initial_weight = $1 WHERE id = $2 AND initial_weight IS NULL',
        [item.weight, item.id]
      );
      if (result.rowCount === 1) updated += 1;
      else skipped += 1;
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return { updated, skipped };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printUsage();
    return;
  }
  if (options.db !== 'dev' && options.db !== 'prod') {
    console.error('必须通过 --db=dev 或 --db=prod 明确指定数据库');
    printUsage();
    process.exitCode = 1;
    return;
  }
  if (options.db === 'prod' && options.write && !options.yes) {
    console.error('拒绝执行：对生产库写库必须显式追加 --yes');
    process.exitCode = 1;
    return;
  }

  const databaseUrl = resolveDatabaseUrl(options.db);
  if (!databaseUrl) {
    const envName = options.db === 'dev' ? 'DATABASE_URL_DEV / DATABASE_URL' : 'DATABASE_URL_PROD';
    console.error(`数据库连接未配置：请检查 .env.local 中的 ${envName}`);
    process.exitCode = 1;
    return;
  }

  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const beanColumns = await getTableColumns(pool, 'coffee_beans');
    if (!beanColumns.has('initial_weight')) {
      console.error('coffee_beans.initial_weight 不存在，请先执行 db/migrations/009_add_initial_weight_to_coffee_beans.sql');
      process.exitCode = 1;
      return;
    }

    if (options.check) {
      await printCheckStats(pool);
      return;
    }

    const rows = await loadPendingBeans(pool);
    const report = buildReport(rows);
    printReport(report, options.db, options.write);

    if (report.pending.length > 0) {
      const file = writeNullList(report, options.db, options.out);
      console.log('');
      console.log(`NULL 清单已写入: ${file}`);
    }

    if (!options.write) {
      console.log('');
      console.log('当前为 dry-run。确认无误后追加 --write 才会落库。');
      return;
    }

    if (report.toWrite.length === 0) {
      console.log('');
      console.log('没有需要回填的豆子。');
      return;
    }

    const { updated, skipped } = await applyUpdates(pool, report.toWrite);
    console.log('');
    console.log(`写库完成：更新 ${updated} 条，跳过 ${skipped} 条（已被其他写入改动）`);

    const after = await pool.query(
      'SELECT COUNT(*)::int AS pending FROM coffee_beans WHERE deleted_at IS NULL AND initial_weight IS NULL'
    );
    const afterFilled = await pool.query(
      'SELECT COUNT(*)::int AS filled FROM coffee_beans WHERE deleted_at IS NULL AND initial_weight IS NOT NULL'
    );
    console.log(`写库后：已回填 ${afterFilled.rows[0].filled} 条，仍为 NULL ${after.rows[0].pending} 条`);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('回填失败:', error);
    process.exitCode = 1;
  });
}

module.exports = { classify, buildReport, parseArgs };
