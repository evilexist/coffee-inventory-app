import sql from '../db';

const AUTH_SCHEMA: Record<string, string[]> = {
  users: ['id', 'username', 'password_hash', 'display_name', 'is_active', 'created_at', 'last_login'],
  api_tokens: [
    'id', 'user_id', 'name', 'token_hash', 'token_prefix',
    'created_at', 'last_used_at', 'expires_at', 'revoked_at'
  ]
};

const BUSINESS_SCHEMA: Record<string, string[]> = {
  coffee_beans: [
    'id', 'user_id', 'name', 'origin_country', 'origin_region', 'origin', 'brand_roaster',
    'producer', 'altitude', 'variety', 'flavor_notes', 'roast_level', 'agtron', 'process',
    'roast_date', 'reference_price', 'initial_weight', 'stock', 'description', 'image_url',
    'deleted_at', 'created_at', 'updated_at'
  ],
  inventory_logs: ['id', 'user_id', 'bean_id', 'name', 'type', 'amount', 'date', 'roast_date', 'note', 'created_at'],
  tasting_records: [
    'id', 'user_id', 'bean_id', 'date', 'dose', 'brew_method', 'dripper', 'filter_paper',
    'grinder', 'grind_size', 'water_temp', 'water_quality', 'ratio', 'rating', 'notes',
    'improvement', 'created_at'
  ]
};

const AI_SCHEMA: Record<string, string[]> = {
  ai_recognition_usage: ['user_id', 'usage_date', 'count', 'updated_at'],
  ai_recognition_logs: [
    'id', 'user_id', 'kind', 'model', 'fallback_used', 'success', 'error_code',
    'latency_ms', 'image_size_bytes', 'image_url', 'result_json', 'created_at'
  ]
};

const MIGRATION_007 = 'db/migrations/007_reconcile_current_schema.sql';
const MIGRATION_009 = 'db/migrations/009_add_initial_weight_to_coffee_beans.sql';
const MIGRATION_010 = 'db/migrations/010_create_api_tokens.sql';
const MIGRATION_011 = 'db/migrations/011_add_image_url_to_coffee_beans.sql';
const MIGRATION_012 = 'db/migrations/012_create_ai_recognition_usage.sql';
const MIGRATION_013 = 'db/migrations/013_create_ai_recognition_logs.sql';

function getMigrationFilesForMissing(missing: Array<{ table: string; columns: string[] }>): string[] {
  const files = new Set<string>();
  for (const item of missing) {
    if (item.table === 'api_tokens') {
      files.add(MIGRATION_010);
      continue;
    }
    if (item.table === 'ai_recognition_usage') {
      files.add(MIGRATION_012);
      continue;
    }
    if (item.table === 'ai_recognition_logs') {
      files.add(MIGRATION_013);
      continue;
    }
    if (item.table === 'coffee_beans') {
      const knownColumns = ['initial_weight', 'image_url'];
      if (item.columns.includes('initial_weight')) files.add(MIGRATION_009);
      if (item.columns.includes('image_url')) files.add(MIGRATION_011);
      if (item.columns.some(column => !knownColumns.includes(column))) files.add(MIGRATION_007);
      continue;
    }
    files.add(MIGRATION_007);
  }
  return Array.from(files);
}

const schemaValidationState = {
  auth: false,
  business: false,
  application: false,
  ai: false
};

async function getTableColumns(tableName: string): Promise<Set<string>> {
  const columns = await sql`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = ${tableName}
  `;
  return new Set(columns.map((column: any) => column.column_name));
}

async function ensureSchemaReady(
  requiredSchema: Record<string, string[]>,
  cacheKey: keyof typeof schemaValidationState
): Promise<void> {
  if (schemaValidationState[cacheKey]) {
    return;
  }

  const missing: Array<{ table: string; columns: string[] }> = [];

  for (const [tableName, requiredColumns] of Object.entries(requiredSchema)) {
    const existingColumns = await getTableColumns(tableName);
    const missingColumns = requiredColumns.filter(column => !existingColumns.has(column));
    if (missingColumns.length > 0) {
      missing.push({ table: tableName, columns: missingColumns });
    }
  }

  if (missing.length > 0) {
    const migrationFiles = getMigrationFilesForMissing(missing);
    const display = missing.map(item => `${item.table}: ${item.columns.join(', ')}`).join(' | ');
    throw new Error(
      `数据库结构不完整，请先执行 ${migrationFiles.join('、')}。缺失项: ${display}`
    );
  }

  schemaValidationState[cacheKey] = true;
}

export async function ensureAuthSchemaReady(): Promise<void> {
  await ensureSchemaReady(AUTH_SCHEMA, 'auth');
}

export async function ensureBusinessSchemaReady(): Promise<void> {
  await ensureSchemaReady(BUSINESS_SCHEMA, 'business');
}

export async function ensureAiSchemaReady(): Promise<void> {
  await ensureSchemaReady(AI_SCHEMA, 'ai');
}

export async function ensureApplicationSchemaReady(): Promise<void> {
  await ensureSchemaReady({ ...AUTH_SCHEMA, ...BUSINESS_SCHEMA, ...AI_SCHEMA }, 'application');
}
