const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { Pool } = require('pg');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env.local') });

const app = express();
const PORT = process.env.PORT || 3000;

// 中间件
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 数据库连接池
const pool = new Pool({
  connectionString: process.env.DATABASE_URL_DEV || process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// JWT密钥
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is required');
}
// 勾选「记住我」时 30 天免登录；未勾选时仅维持 1 天
const REMEMBER_EXPIRES_IN = '30d';
const SESSION_EXPIRES_IN = '1d';

// ==================== 数据库初始化 ====================
// 业务表结构以 db/migrations 与 db/schema.sql 为准；本地服务器只做校验，不再偷偷建表。

const AUTH_SCHEMA = {
  users: ['id', 'username', 'password_hash', 'display_name', 'is_active', 'created_at', 'last_login'],
  api_tokens: [
    'id', 'user_id', 'name', 'token_hash', 'token_prefix',
    'created_at', 'last_used_at', 'expires_at', 'revoked_at'
  ]
};

const BUSINESS_SCHEMA = {
  coffee_beans: [
    'id', 'user_id', 'name', 'origin_country', 'origin_region', 'origin', 'brand_roaster',
    'producer', 'altitude', 'variety', 'flavor_notes', 'roast_level', 'agtron', 'process',
    'roast_date', 'reference_price', 'initial_weight', 'stock', 'description', 'deleted_at', 'created_at', 'updated_at'
  ],
  inventory_logs: ['id', 'user_id', 'bean_id', 'name', 'type', 'amount', 'date', 'roast_date', 'note', 'created_at'],
  tasting_records: [
    'id', 'user_id', 'bean_id', 'date', 'dose', 'brew_method', 'dripper', 'filter_paper',
    'grinder', 'grind_size', 'water_temp', 'water_quality', 'ratio', 'rating', 'notes',
    'improvement', 'created_at'
  ]
};

const MIGRATION_007 = 'db/migrations/007_reconcile_current_schema.sql';
const MIGRATION_009 = 'db/migrations/009_add_initial_weight_to_coffee_beans.sql';
const MIGRATION_010 = 'db/migrations/010_create_api_tokens.sql';

function getMigrationFilesForMissing(missing) {
  const files = new Set();
  for (const item of missing) {
    if (item.table === 'api_tokens') {
      files.add(MIGRATION_010);
      continue;
    }
    if (item.table === 'coffee_beans' && item.columns.includes('initial_weight')) {
      const otherMissing = item.columns.filter((column) => column !== 'initial_weight');
      if (otherMissing.length > 0) {
        files.add(MIGRATION_007);
      }
      files.add(MIGRATION_009);
      continue;
    }
    files.add(MIGRATION_007);
  }
  return Array.from(files);
}

const schemaValidationState = {
  auth: false,
  business: false,
  application: false
};

async function getTableColumns(tableName) {
  const result = await pool.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1`,
    [tableName]
  );
  return new Set(result.rows.map((row) => row.column_name));
}

async function ensureSchemaReady(requiredSchema, cacheKey) {
  try {
    if (schemaValidationState[cacheKey]) {
      return;
    }

    const missing = [];

    for (const [tableName, requiredColumns] of Object.entries(requiredSchema)) {
      const existingColumns = await getTableColumns(tableName);
      const missingColumns = requiredColumns.filter((column) => !existingColumns.has(column));
      if (missingColumns.length > 0) {
        missing.push({ table: tableName, columns: missingColumns });
      }
    }

    if (missing.length > 0) {
      const migrationFiles = getMigrationFilesForMissing(missing);
      const display = missing.map((item) => `${item.table}: ${item.columns.join(', ')}`).join(' | ');
      throw new Error(
        `数据库结构不完整，请先执行 ${migrationFiles.join('、')}。缺失项: ${display}`
      );
    }

    schemaValidationState[cacheKey] = true;
  } catch (error) {
    console.error('数据库初始化失败:', error);
    throw error;
  }
}

async function ensureAuthSchemaReady() {
  await ensureSchemaReady(AUTH_SCHEMA, 'auth');
}

async function ensureBusinessSchemaReady() {
  await ensureSchemaReady(BUSINESS_SCHEMA, 'business');
}

async function ensureApplicationSchemaReady() {
  await ensureSchemaReady({ ...AUTH_SCHEMA, ...BUSINESS_SCHEMA }, 'application');
}

// ==================== 用户管理 ====================
// 默认用户初始化已迁移到独立脚本：npm run seed:users

// ==================== 认证中间件 ====================

async function authenticateReadOnlyToken(token, req, res) {
  const tokenHash = crypto.createHash('sha256').update(token, 'utf8').digest('hex');
  const rows = await pool.query(
    `SELECT t.id AS token_id, t.user_id, u.is_active
     FROM api_tokens t
     JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = $1
       AND t.revoked_at IS NULL
       AND (t.expires_at IS NULL OR t.expires_at > NOW())
     LIMIT 1`,
    [tokenHash]
  );

  if (rows.rows.length === 0 || !rows.rows[0].is_active) {
    res.status(401).json({ error: '无效的认证令牌' });
    return null;
  }

  if (req.method !== 'GET') {
    res.status(403).json({
      error: '只读令牌仅允许 GET 请求',
      error_code: 'READ_ONLY_TOKEN'
    });
    return null;
  }

  try {
    await pool.query(
      `UPDATE api_tokens
       SET last_used_at = NOW()
       WHERE id = $1
         AND (last_used_at IS NULL OR last_used_at < NOW() - INTERVAL '1 hour')`,
      [rows.rows[0].token_id]
    );
  } catch (updateError) {
    console.error('更新令牌最近使用时间失败:', updateError);
  }

  return rows.rows[0].user_id;
}

async function authenticate(req, res, options = {}) {
  try {
    await ensureAuthSchemaReady();

    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: '未提供认证令牌' });
      return null;
    }

    const token = authHeader.substring(7);

    if (token.startsWith('cb_ro_')) {
      if (!options.allowReadOnlyToken) {
        res.status(403).json({
          error: '只读令牌不能访问该接口',
          error_code: 'TOKEN_NOT_ALLOWED'
        });
        return null;
      }
      return await authenticateReadOnlyToken(token, req, res);
    }

    try {
      const decoded = jwt.verify(token, JWT_SECRET);

      // 检查用户是否存在且激活
      const user = await pool.query(
        'SELECT id, username, is_active FROM users WHERE id = $1 AND username = $2',
        [decoded.userId, decoded.username]
      );

      if (user.rows.length === 0 || !user.rows[0].is_active) {
        res.status(401).json({ error: '用户不存在或已禁用' });
        return null;
      }

      return user.rows[0].id;
    } catch (jwtError) {
      res.status(401).json({ error: '无效的认证令牌' });
      return null;
    }
  } catch (error) {
    console.error('认证失败:', error);
    res.status(500).json({ error: '认证服务错误' });
    return null;
  }
}

// ==================== 认证 API ====================

// 登录API (Vercel Serverless Functions 使用 /api/auth/login)
app.post('/api/login', async (req, res) => {
  try {
    return await performLogin(req, res);
  } catch (error) {
    console.error('登录失败:', error);
    return res.status(500).json({ error: '登录服务错误' });
  }
});

// 登录API (带 /auth 前缀，用于本地开发)
app.post('/api/auth/login', async (req, res) => {
  try {
    return await performLogin(req, res);
  } catch (error) {
    console.error('登录失败:', error);
    return res.status(500).json({ error: '登录服务错误' });
  }
});

async function performLogin(req, res) {
  await ensureAuthSchemaReady();

  const { username, password, rememberMe } = req.body;
  // 兼容旧客户端：未传 rememberMe 时按「记住我」处理
  const remember = rememberMe !== false;

  if (!username || !password) {
    return res.status(400).json({ error: '用户名和密码不能为空' });
  }

  // 查找用户
  const users = await pool.query(
    'SELECT id, username, password_hash, display_name, is_active FROM users WHERE username = $1',
    [username]
  );

  if (users.rows.length === 0) {
    return res.status(401).json({ error: '用户名或密码错误' });
  }

  const user = users.rows[0];

  if (!user.is_active) {
    return res.status(401).json({ error: '用户账户已禁用' });
  }

  // 验证密码
  const isValidPassword = await bcrypt.compare(password, user.password_hash);
  if (!isValidPassword) {
    return res.status(401).json({ error: '用户名或密码错误' });
  }

  // 更新最后登录时间
  await pool.query(
    'UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1',
    [user.id]
  );

  // 生成JWT token
  const expiresIn = remember ? REMEMBER_EXPIRES_IN : SESSION_EXPIRES_IN;
  const token = jwt.sign(
    { userId: user.id, username: user.username },
    JWT_SECRET,
    { expiresIn }
  );

  return res.status(200).json({
    success: true,
    token,
    // 秒，供前端计算本地过期时间
    expiresIn: remember ? 30 * 24 * 60 * 60 : 24 * 60 * 60,
    user: {
      id: user.id,
      username: user.username,
      display_name: user.display_name
    }
  });
}

// 验证token API
app.get('/api/verify', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: '未提供认证令牌' });
    }

    const token = authHeader.substring(7);

    if (token.startsWith('cb_ro_')) {
      return res.status(403).json({
        error: '只读令牌不能访问该接口',
        error_code: 'TOKEN_NOT_ALLOWED'
      });
    }

    try {
      const decoded = jwt.verify(token, JWT_SECRET);

      // 检查用户是否存在
      const users = await pool.query(
        'SELECT id, username, display_name, is_active FROM users WHERE id = $1 AND username = $2',
        [decoded.userId, decoded.username]
      );

      if (users.rows.length === 0 || !users.rows[0].is_active) {
        return res.status(401).json({ error: '用户不存在或已禁用' });
      }

      return res.status(200).json({
        success: true,
        user: {
          id: users.rows[0].id,
          username: users.rows[0].username,
          display_name: users.rows[0].display_name
        }
      });
    } catch (jwtError) {
      return res.status(401).json({ error: '无效的认证令牌' });
    }
  } catch (error) {
    console.error('验证token失败:', error);
    return res.status(500).json({ error: '验证服务错误' });
  }
});

// ==================== 咖啡豆 API ====================

// 字段名映射：前端驼峰 -> 数据库下划线
function mapBeanFields(body) {
  return {
    id: body.id || `bean-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    user_id: '', // 由authenticate提供
    name: body.name,
    origin_country: body.originCountry,
    origin_region: body.originRegion,
    origin: body.origin,
    brand_roaster: body.brandRoaster,
    producer: body.producer,
    altitude: body.altitude,
    variety: body.variety,
    flavor_notes: body.flavorNotes,
    roast_level: body.roastLevel,
    process: body.process,
    roast_date: body.roastDate,
    reference_price: body.referencePrice,
    stock: body.stock || 0,
    description: body.description
  };
}

app.get('/api/beans', async (req, res) => {
  try {
    const userId = await authenticate(req, res, { allowReadOnlyToken: true });
    if (!userId) return;

    const beans = await pool.query(
      'SELECT * FROM coffee_beans WHERE user_id = $1 ORDER BY created_at DESC',
      [userId]
    );

    return res.status(200).json(beans.rows);
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/beans', async (req, res) => {
  try {
    const userId = await authenticate(req, res, { allowReadOnlyToken: true });
    if (!userId) return;

    const fields = mapBeanFields(req.body);
    fields.user_id = userId;

    // 验证必填字段
    if (!fields.name || !fields.name.trim()) {
      return res.status(400).json({ error: '咖啡豆名称不能为空' });
    }

    const result = await pool.query(`
      INSERT INTO coffee_beans (
        id, user_id, name, origin_country, origin_region, origin, brand_roaster,
        producer, altitude, variety, flavor_notes, roast_level, process,
        roast_date, reference_price, stock, initial_weight, description
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
      RETURNING *
    `, [
      fields.id, fields.user_id, fields.name, fields.origin_country,
      fields.origin_region, fields.origin, fields.brand_roaster,
      fields.producer, fields.altitude, fields.variety,
      fields.flavor_notes, fields.roast_level, fields.process,
      fields.roast_date, fields.reference_price, fields.stock,
      Number(fields.stock) > 0 ? fields.stock : null,
      fields.description
    ]);

    return res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.put('/api/beans', async (req, res) => {
  try {
    const userId = await authenticate(req, res, { allowReadOnlyToken: true });
    if (!userId) return;

    const { id } = req.query;
    const fields = mapBeanFields(req.body);

    // 验证必填字段
    if (!fields.name || !fields.name.trim()) {
      return res.status(400).json({ error: '咖啡豆名称不能为空' });
    }

    // 库存必须走 PATCH / 出入库 / 品饮等受控链路，禁止通过通用编辑接口直接改写
    if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'stock')) {
      const current = await pool.query(
        'SELECT stock FROM coffee_beans WHERE id = $1 AND user_id = $2',
        [id, userId]
      );
      if (current.rows.length === 0) {
        return res.status(409).json({ error: '该咖啡豆已删除，无法继续操作' });
      }
      if (Number(req.body.stock) !== Number(current.rows[0].stock)) {
        return res.status(400).json({ error: '库存不能通过编辑接口直接修改，请使用出入库或品饮接口调整库存' });
      }
    }

    const result = await pool.query(`
      UPDATE coffee_beans SET
        name = $1,
        origin_country = $2,
        origin_region = $3,
        origin = $4,
        brand_roaster = $5,
        producer = $6,
        altitude = $7,
        variety = $8,
        flavor_notes = $9,
        roast_level = $10,
        process = $11,
        roast_date = $12,
        reference_price = $13,
        description = $14,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $15 AND user_id = $16
      RETURNING *
    `, [
      fields.name, fields.origin_country, fields.origin_region, fields.origin,
      fields.brand_roaster, fields.producer, fields.altitude, fields.variety,
      fields.flavor_notes, fields.roast_level, fields.process, fields.roast_date,
      fields.reference_price, fields.description, id, userId
    ]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: '咖啡豆不存在或无权限' });
    }

    return res.status(200).json(result.rows[0]);
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.delete('/api/beans', async (req, res) => {
  try {
    const userId = await authenticate(req, res, { allowReadOnlyToken: true });
    if (!userId) return;

    const { id } = req.query;
    await pool.query(
      'DELETE FROM coffee_beans WHERE id = $1 AND user_id = $2',
      [id, userId]
    );

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// ==================== 出入库记录 API ====================

// 字段名映射：前端驼峰 -> 数据库下划线
function mapInventoryFields(body) {
  return {
    id: body.id || `log-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    user_id: '', // 由authenticate提供
    bean_id: body.beanId,
    type: body.type,
    amount: body.amount,
    date: body.date,
    roast_date: body.roastDate,
    note: body.note
  };
}

app.get('/api/inventory', async (req, res) => {
  try {
    const userId = await authenticate(req, res, { allowReadOnlyToken: true });
    if (!userId) return;

    const { beanId } = req.query;

    let logs;
    if (beanId) {
      logs = await pool.query(
        `SELECT * FROM inventory_logs 
         WHERE user_id = $1 AND bean_id = $2
         ORDER BY date DESC, created_at DESC`,
        [userId, beanId]
      );
    } else {
      logs = await pool.query(
        `SELECT * FROM inventory_logs 
         WHERE user_id = $1
         ORDER BY date DESC, created_at DESC`,
        [userId]
      );
    }

    return res.status(200).json(logs.rows);
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/inventory', async (req, res) => {
  try {
    const userId = await authenticate(req, res, { allowReadOnlyToken: true });
    if (!userId) return;

    const fields = mapInventoryFields(req.body);
    fields.user_id = userId;

    // 验证必填字段
    if (!fields.bean_id || !fields.type || !fields.amount || !fields.date) {
      return res.status(400).json({ error: '缺少必填字段：bean_id, type, amount, date' });
    }

    const result = await pool.query(`
      INSERT INTO inventory_logs (
        id, user_id, bean_id, type, amount, date, roast_date, note
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *
    `, [
      fields.id, fields.user_id, fields.bean_id, fields.type,
      fields.amount, fields.date, fields.roast_date, fields.note
    ]);

    return res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.delete('/api/inventory', async (req, res) => {
  try {
    const userId = await authenticate(req, res, { allowReadOnlyToken: true });
    if (!userId) return;

    const { id } = req.query;
    await pool.query(
      'DELETE FROM inventory_logs WHERE id = $1 AND user_id = $2',
      [id, userId]
    );

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// ==================== 品饮记录 API ====================

// 字段名映射：前端驼峰 -> 数据库下划线
function mapTastingFields(body) {
  return {
    id: body.id || `tasting-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    user_id: '', // 由authenticate提供
    bean_id: body.beanId,
    date: body.date,
    dose: body.dose,
    brew_method: body.brewMethod,
    dripper: body.dripper,
    filter_paper: body.filterPaper,
    grinder: body.grinder,
    grind_size: body.grindSize,
    water_temp: body.waterTemp,
    ratio: body.ratio,
    rating: body.rating,
    notes: body.notes,
    improvement: body.improvement
  };
}

app.get('/api/tasting', async (req, res) => {
  try {
    const userId = await authenticate(req, res, { allowReadOnlyToken: true });
    if (!userId) return;

    const { beanId } = req.query;

    let records;
    if (beanId) {
      records = await pool.query(`
        SELECT tr.*, cb.name as bean_name
        FROM tasting_records tr
        JOIN coffee_beans cb ON tr.bean_id = cb.id
        WHERE tr.user_id = $1 AND tr.bean_id = $2
        ORDER BY tr.date DESC
      `, [userId, beanId]);
    } else {
      records = await pool.query(`
        SELECT tr.*, cb.name as bean_name
        FROM tasting_records tr
        JOIN coffee_beans cb ON tr.bean_id = cb.id
        WHERE tr.user_id = $1
        ORDER BY tr.date DESC
      `, [userId]);
    }

    return res.status(200).json(records.rows);
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/tasting', async (req, res) => {
  try {
    const userId = await authenticate(req, res, { allowReadOnlyToken: true });
    if (!userId) return;

    const fields = mapTastingFields(req.body);
    fields.user_id = userId;

    // 验证必填字段
    if (!fields.bean_id || !fields.date) {
      return res.status(400).json({ error: '缺少必填字段：bean_id, date' });
    }

    const result = await pool.query(`
      INSERT INTO tasting_records (
        id, user_id, bean_id, date, dose, brew_method, dripper, filter_paper,
        grinder, grind_size, water_temp, ratio, rating, notes, improvement
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
      RETURNING *
    `, [
      fields.id, fields.user_id, fields.bean_id, fields.date,
      fields.dose, fields.brew_method, fields.dripper, fields.filter_paper,
      fields.grinder, fields.grind_size, fields.water_temp, fields.ratio,
      fields.rating, fields.notes, fields.improvement
    ]);

    return res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.put('/api/tasting', async (req, res) => {
  try {
    const userId = await authenticate(req, res, { allowReadOnlyToken: true });
    if (!userId) return;

    const { id } = req.query;
    const fields = mapTastingFields(req.body);

    const result = await pool.query(`
      UPDATE tasting_records SET
        bean_id = $1,
        date = $2,
        dose = $3,
        brew_method = $4,
        dripper = $5,
        filter_paper = $6,
        grinder = $7,
        grind_size = $8,
        water_temp = $9,
        ratio = $10,
        rating = $11,
        notes = $12,
        improvement = $13
      WHERE id = $14 AND user_id = $15
      RETURNING *
    `, [
      fields.bean_id, fields.date, fields.dose, fields.brew_method,
      fields.dripper, fields.filter_paper, fields.grinder, fields.grind_size,
      fields.water_temp, fields.ratio, fields.rating, fields.notes,
      fields.improvement, id, userId
    ]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: '未找到该记录或无权限修改' });
    }

    return res.status(200).json(result.rows[0]);
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.delete('/api/tasting', async (req, res) => {
  try {
    const userId = await authenticate(req, res, { allowReadOnlyToken: true });
    if (!userId) return;

    const { id } = req.query;
    await pool.query(
      'DELETE FROM tasting_records WHERE id = $1 AND user_id = $2',
      [id, userId]
    );

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// ==================== 统计 API（与 api/stats.ts 保持一致） ====================

async function queryStatsMonthly(userId) {
  const result = await pool.query(
    `SELECT
       LEFT(il.date, 7) AS ym,
       COUNT(*) FILTER (WHERE il.type = 'IN') AS in_cnt,
       COUNT(*) FILTER (WHERE il.type = 'OUT') AS out_cnt,
       COUNT(DISTINCT il.bean_id) FILTER (WHERE il.type = 'IN') AS in_beans,
       COUNT(DISTINCT il.bean_id) FILTER (WHERE il.type = 'OUT') AS out_beans,
       COALESCE(SUM(il.amount) FILTER (WHERE il.type = 'IN'), 0) AS in_g,
       COALESCE(SUM(il.amount) FILTER (WHERE il.type = 'OUT'), 0) AS out_g
     FROM inventory_logs il
     WHERE il.user_id = $1
     GROUP BY ym
     ORDER BY ym`,
    [userId]
  );

  return result.rows.map((r) => ({
    ym: r.ym,
    inCnt: parseInt(r.in_cnt, 10),
    outCnt: parseInt(r.out_cnt, 10),
    inBeans: parseInt(r.in_beans, 10),
    outBeans: parseInt(r.out_beans, 10),
    inGrams: Number(r.in_g),
    outGrams: Number(r.out_g)
  }));
}

async function queryStatsCountries(userId) {
  const result = await pool.query(
    `WITH bean AS (
       SELECT
         cb.id,
         COALESCE(NULLIF(cb.origin_country, ''), '未知') AS country,
         cb.stock
       FROM coffee_beans cb
       WHERE cb.user_id = $1 AND cb.deleted_at IS NULL
     ),
     consumed AS (
       SELECT
         il.bean_id,
         COALESCE(SUM(il.amount) FILTER (WHERE il.type = 'OUT'), 0) AS out_g
       FROM inventory_logs il
       WHERE il.user_id = $1
       GROUP BY il.bean_id
     )
     SELECT
       b.country,
       COUNT(*) AS beans,
       COALESCE(SUM(b.stock), 0) AS stock_g,
       COALESCE(SUM(c.out_g), 0) AS out_g
     FROM bean b
     LEFT JOIN consumed c ON c.bean_id = b.id
     GROUP BY b.country
     ORDER BY beans DESC, country`,
    [userId]
  );

  return result.rows.map((r) => ({
    country: r.country,
    beans: parseInt(r.beans, 10),
    stockGrams: Number(r.stock_g),
    outGrams: Number(r.out_g)
  }));
}

async function queryStatsDepleted(userId) {
  const result = await pool.query(
    `SELECT
       cb.id,
       cb.name,
       COALESCE(cb.origin_country, '') AS country,
       MIN(CASE WHEN il.type = 'OUT' THEN il.date END) AS first_out,
       MAX(CASE WHEN il.type = 'OUT' THEN il.date END) AS last_out,
       COALESCE(SUM(il.amount) FILTER (WHERE il.type = 'OUT'), 0) AS out_g,
       COALESCE(SUM(il.amount) FILTER (WHERE il.type = 'IN'), 0) AS in_g
     FROM coffee_beans cb
     LEFT JOIN inventory_logs il ON il.bean_id = cb.id AND il.user_id = cb.user_id
     WHERE cb.user_id = $1
       AND cb.deleted_at IS NULL
       AND (cb.stock = 0 OR cb.stock IS NULL)
     GROUP BY cb.id, cb.name, cb.origin_country
     ORDER BY first_out`,
    [userId]
  );

  return result.rows.map((r) => {
    const first = r.first_out ? new Date(r.first_out) : null;
    const last = r.last_out ? new Date(r.last_out) : null;
    const spanDays = first && last
      ? Math.max(0, Math.round((last.getTime() - first.getTime()) / 86400000))
      : null;
    return {
      id: r.id,
      name: r.name,
      country: r.country || '',
      firstOut: r.first_out || null,
      lastOut: r.last_out || null,
      spanDays,
      outGrams: Number(r.out_g),
      inGrams: Number(r.in_g)
    };
  });
}

async function queryStatsDaily(userId, month) {
  const result = await pool.query(
    `SELECT
       to_char((tr.date::timestamptz AT TIME ZONE 'Asia/Shanghai'), 'YYYY-MM-DD') AS d,
       COUNT(*)::int AS cnt
     FROM tasting_records tr
     WHERE tr.user_id = $1
       AND to_char((tr.date::timestamptz AT TIME ZONE 'Asia/Shanghai'), 'YYYY-MM') = $2
     GROUP BY d
     ORDER BY d`,
    [userId, month]
  );

  return result.rows.map((r) => ({
    date: r.d,
    count: Number(r.cnt) || 0
  }));
}

app.get('/api/stats', async (req, res) => {
  try {
    const userId = await authenticate(req, res, { allowReadOnlyToken: true });
    if (!userId) return;

    const type = req.query.type || 'all';
    const validTypes = ['all', 'monthly', 'countries', 'depleted', 'daily'];
    if (!validTypes.includes(type)) {
      return res.status(400).json({
        error: 'type 仅支持 all | monthly | countries | depleted | daily',
        error_code: 'INVALID_TYPE'
      });
    }

    if (type === 'monthly') {
      return res.status(200).json({ success: true, data: await queryStatsMonthly(userId) });
    }
    if (type === 'countries') {
      return res.status(200).json({ success: true, data: await queryStatsCountries(userId) });
    }
    if (type === 'depleted') {
      return res.status(200).json({ success: true, data: await queryStatsDepleted(userId) });
    }
    if (type === 'daily') {
      const month = String(req.query.month || '');
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        return res.status(400).json({
          error: 'month 必须为 YYYY-MM',
          error_code: 'INVALID_MONTH'
        });
      }
      return res.status(200).json({ success: true, data: await queryStatsDaily(userId, month) });
    }

    const [monthly, countries, depleted] = await Promise.all([
      queryStatsMonthly(userId),
      queryStatsCountries(userId),
      queryStatsDepleted(userId)
    ]);
    return res.status(200).json({ success: true, monthly, countries, depleted });
  } catch (error) {
    console.error('API Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// ==================== 测试端点 ====================

app.get('/api/ping', (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  return res.status(200).json({
    success: true,
    message: 'pong',
    timestamp: new Date().toISOString()
  });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ==================== 启动服务器 ====================

app.listen(PORT, async () => {
  console.log(`🚀 API服务器运行在 http://localhost:${PORT}`);
  console.log(`📝 登录API: http://localhost:${PORT}/api/login`);
  console.log(`🔍 验证API: http://localhost:${PORT}/api/verify`);
  console.log(`📦 咖啡豆API: http://localhost:${PORT}/api/beans`);
  console.log(`📊 出入库API: http://localhost:${PORT}/api/inventory`);
  console.log(`☕ 品饮记录API: http://localhost:${PORT}/api/tasting`);
  await ensureApplicationSchemaReady();
  console.log('✅ Database schema validated');
  console.log('ℹ️ 默认用户初始化已独立，请按需执行 npm run seed:users');
});
