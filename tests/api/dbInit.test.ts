jest.mock('../../api/db', () => ({ __esModule: true, default: jest.fn() }));

function mockColumns(columnsByTable: Record<string, string[]>) {
  return async (strings: TemplateStringsArray, ...values: any[]) => {
    const text = strings.join(' ');
    if (text.includes('information_schema.columns')) {
      const tableName = values[0];
      return (columnsByTable[tableName] || []).map(column_name => ({ column_name }));
    }
    return [];
  };
}

const FULL_AUTH_COLUMNS = [
  'id',
  'username',
  'password_hash',
  'display_name',
  'is_active',
  'created_at',
  'last_login'
];
const FULL_BEANS_COLUMNS = [
  'id',
  'user_id',
  'name',
  'origin_country',
  'origin_region',
  'origin',
  'brand_roaster',
  'producer',
  'altitude',
  'variety',
  'flavor_notes',
  'roast_level',
  'agtron',
  'process',
  'roast_date',
  'reference_price',
  'initial_weight',
  'stock',
  'description',
  'image_url',
  'deleted_at',
  'created_at',
  'updated_at'
];
const FULL_INVENTORY_COLUMNS = [
  'id',
  'user_id',
  'bean_id',
  'name',
  'type',
  'amount',
  'date',
  'roast_date',
  'note',
  'created_at'
];
const FULL_TASTING_COLUMNS = [
  'id',
  'user_id',
  'bean_id',
  'date',
  'dose',
  'brew_method',
  'dripper',
  'filter_paper',
  'grinder',
  'grind_size',
  'water_temp',
  'water_quality',
  'ratio',
  'rating',
  'notes',
  'improvement',
  'created_at'
];

function setupSchema(columnsByTable: Record<string, string[]>) {
  jest.resetModules();
  const sql = require('../../api/db').default as jest.Mock;
  sql.mockReset();
  sql.mockImplementation(mockColumns(columnsByTable));
  return require('../../api/db/init');
}

describe('api/db/init schema validation migration hints', () => {
  it('points missing api_tokens to migration 010 only', async () => {
    const { ensureAuthSchemaReady } = setupSchema({
      users: FULL_AUTH_COLUMNS,
      api_tokens: []
    });

    let message = '';
    try {
      await ensureAuthSchemaReady();
    } catch (error: any) {
      message = error.message;
    }
    expect(message).toContain('db/migrations/010_create_api_tokens.sql');
    expect(message).not.toContain('db/migrations/007_reconcile_current_schema.sql');
  });

  it('points missing coffee_beans.initial_weight to migration 009', async () => {
    const { ensureBusinessSchemaReady } = setupSchema({
      coffee_beans: FULL_BEANS_COLUMNS.filter(column => column !== 'initial_weight'),
      inventory_logs: FULL_INVENTORY_COLUMNS,
      tasting_records: FULL_TASTING_COLUMNS
    });

    let message = '';
    try {
      await ensureBusinessSchemaReady();
    } catch (error: any) {
      message = error.message;
    }
    expect(message).toContain('db/migrations/009_add_initial_weight_to_coffee_beans.sql');
    expect(message).not.toContain('db/migrations/007_reconcile_current_schema.sql');
  });

  it('points other missing tables/columns to migration 007', async () => {
    const { ensureBusinessSchemaReady } = setupSchema({
      coffee_beans: FULL_BEANS_COLUMNS,
      inventory_logs: [],
      tasting_records: FULL_TASTING_COLUMNS
    });

    let message = '';
    try {
      await ensureBusinessSchemaReady();
    } catch (error: any) {
      message = error.message;
    }
    expect(message).toContain('db/migrations/007_reconcile_current_schema.sql');
    expect(message).not.toContain('db/migrations/010_create_api_tokens.sql');
  });

  it('points missing coffee_beans.image_url to migration 011 only', async () => {
    const { ensureBusinessSchemaReady } = setupSchema({
      coffee_beans: FULL_BEANS_COLUMNS.filter(column => column !== 'image_url'),
      inventory_logs: FULL_INVENTORY_COLUMNS,
      tasting_records: FULL_TASTING_COLUMNS
    });

    let message = '';
    try {
      await ensureBusinessSchemaReady();
    } catch (error: any) {
      message = error.message;
    }
    expect(message).toContain('db/migrations/011_add_image_url_to_coffee_beans.sql');
    expect(message).not.toContain('db/migrations/007_reconcile_current_schema.sql');
  });

  it('points missing ai_recognition_usage to migration 012 only', async () => {
    const { ensureAiSchemaReady } = setupSchema({
      ai_recognition_usage: []
    });

    let message = '';
    try {
      await ensureAiSchemaReady();
    } catch (error: any) {
      message = error.message;
    }
    expect(message).toContain('db/migrations/012_create_ai_recognition_usage.sql');
    expect(message).not.toContain('db/migrations/007_reconcile_current_schema.sql');
  });

  it('reports 010, 012, 013 and 007 when multiple schemas are missing', async () => {
    const { ensureApplicationSchemaReady } = setupSchema({
      users: FULL_AUTH_COLUMNS,
      api_tokens: [],
      coffee_beans: FULL_BEANS_COLUMNS,
      inventory_logs: [],
      tasting_records: FULL_TASTING_COLUMNS,
      ai_recognition_usage: [],
      ai_recognition_logs: []
    });

    let message = '';
    try {
      await ensureApplicationSchemaReady();
    } catch (error: any) {
      message = error.message;
    }
    expect(message).toContain('db/migrations/010_create_api_tokens.sql');
    expect(message).toContain('db/migrations/012_create_ai_recognition_usage.sql');
    expect(message).toContain('db/migrations/013_create_ai_recognition_logs.sql');
    expect(message).toContain('db/migrations/007_reconcile_current_schema.sql');
  });

  it('points missing ai_recognition_logs to migration 013 only', async () => {
    const { ensureAiSchemaReady } = setupSchema({
      ai_recognition_usage: ['user_id', 'usage_date', 'count', 'updated_at'],
      ai_recognition_logs: []
    });

    let message = '';
    try {
      await ensureAiSchemaReady();
    } catch (error: any) {
      message = error.message;
    }
    expect(message).toContain('db/migrations/013_create_ai_recognition_logs.sql');
    expect(message).not.toContain('db/migrations/012_create_ai_recognition_usage.sql');
    expect(message).not.toContain('db/migrations/007_reconcile_current_schema.sql');
  });

  it('passes when all schemas including image_url, ai_recognition_usage and ai_recognition_logs exist', async () => {
    const { ensureApplicationSchemaReady, ensureAiSchemaReady } = setupSchema({
      users: FULL_AUTH_COLUMNS,
      api_tokens: ['id', 'user_id', 'name', 'token_hash', 'token_prefix', 'created_at', 'last_used_at', 'expires_at', 'revoked_at'],
      coffee_beans: FULL_BEANS_COLUMNS,
      inventory_logs: FULL_INVENTORY_COLUMNS,
      tasting_records: FULL_TASTING_COLUMNS,
      ai_recognition_usage: ['user_id', 'usage_date', 'count', 'updated_at'],
      ai_recognition_logs: [
        'id', 'user_id', 'kind', 'model', 'fallback_used', 'success', 'error_code',
        'latency_ms', 'image_size_bytes', 'image_url', 'result_json', 'created_at'
      ]
    });
    await expect(ensureApplicationSchemaReady()).resolves.toBeUndefined();
    await expect(ensureAiSchemaReady()).resolves.toBeUndefined();
  });
});
