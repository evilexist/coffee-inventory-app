import { createHash } from 'crypto';

export interface FakeUser {
  id: string;
  username: string;
  display_name?: string;
  is_active: boolean;
}

export interface FakeToken {
  id: string;
  user_id: string;
  name: string;
  token_hash: string;
  token_prefix: string;
  created_at: Date;
  last_used_at: Date | null;
  expires_at: Date | null;
  revoked_at: Date | null;
}

export interface FakeBean {
  id: string;
  user_id: string;
  name: string;
  stock: number;
  deleted_at: Date | null;
  created_at: Date;
  image_url?: string | null;
  [key: string]: any;
}

export interface FakeAiLog {
  id: string;
  user_id: string;
  kind: 'recognize' | 'image';
  model: string | null;
  fallback_used: boolean;
  success: boolean;
  error_code: string | null;
  latency_ms: number;
  image_size_bytes: number;
  image_url: string | null;
  result_json: any;
  created_at: Date;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function buildQuery(strings: TemplateStringsArray, values: any[]): string {
  let text = '';
  strings.forEach((part, index) => {
    text += part;
    if (index < values.length) text += ' ? ';
  });
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

function snapshot<T>(row: T): T {
  return { ...(row as any) };
}

export function createFakeDb(options: { now?: Date } = {}) {
  const state = {
    now: options.now ?? new Date('2026-12-26T10:00:00.000Z'),
    users: [] as FakeUser[],
    tokens: [] as FakeToken[],
    beans: [] as FakeBean[],
    inventoryLogs: [] as any[],
    tastingRecords: [] as any[],
    aiUsage: [] as Array<{ user_id: string; usage_date: string; count: number; updated_at: Date }>,
    aiLogs: [] as FakeAiLog[],
    queries: [] as Array<{ text: string; values: any[] }>,
    failNextTokenUpdate: false,
    failNextAiLogInsert: false,
    tokenUpdateGate: null as Promise<void> | null
  };

  const sql = jest.fn(async (strings: TemplateStringsArray, ...values: any[]) => {
    const text = buildQuery(strings, values);
    state.queries.push({ text, values });

    // 只读令牌鉴权查询
    if (text.includes('from api_tokens t') && text.includes('join users u')) {
      const tokenHash = String(values[0]);
      const token = state.tokens.find(
        row =>
          row.token_hash === tokenHash &&
          row.revoked_at === null &&
          (row.expires_at === null || row.expires_at.getTime() > state.now.getTime())
      );
      if (!token) return [];
      const owner = state.users.find(user => user.id === token.user_id);
      if (!owner) return [];
      return [{ token_id: token.id, user_id: token.user_id, is_active: owner.is_active }];
    }

    // 鉴权 JWT 用户查询
    if (text.startsWith('select id, username, is_active from users')) {
      const [id, username] = values;
      const user = state.users.find(row => row.id === id && row.username === username);
      return user
        ? [{ id: user.id, username: user.username, is_active: user.is_active }]
        : [];
    }

    // verify-token 用户查询
    if (text.startsWith('select id, username, display_name, is_active from users')) {
      const [id, username] = values;
      const user = state.users.find(row => row.id === id && row.username === username);
      return user
        ? [
            {
              id: user.id,
              username: user.username,
              display_name: user.display_name || '',
              is_active: user.is_active
            }
          ]
        : [];
    }

    // 令牌表：写入
    if (text.startsWith('insert into api_tokens')) {
      const [id, userId, name, tokenHash, tokenPrefix] = values;
      const row: FakeToken = {
        id,
        user_id: userId,
        name,
        token_hash: tokenHash,
        token_prefix: tokenPrefix,
        created_at: new Date(state.now),
        last_used_at: null,
        expires_at: null,
        revoked_at: null
      };
      state.tokens.push(row);
      return [snapshot(row)];
    }

    // 令牌表：节流更新 last_used_at
    if (text.startsWith('update api_tokens set last_used_at = now()')) {
      if (state.tokenUpdateGate) {
        await state.tokenUpdateGate;
      }
      if (state.failNextTokenUpdate) {
        state.failNextTokenUpdate = false;
        throw new Error('模拟 last_used_at 更新失败');
      }
      const tokenId = values[0];
      const token = state.tokens.find(row => row.id === tokenId);
      if (!token) return [];
      const oneHourAgo = state.now.getTime() - 60 * 60 * 1000;
      if (token.last_used_at !== null && token.last_used_at.getTime() >= oneHourAgo) {
        return [];
      }
      token.last_used_at = new Date(state.now);
      return [];
    }

    // 令牌表：吊销
    if (text.startsWith('update api_tokens set revoked_at = now()')) {
      const [id, userId] = values;
      const token = state.tokens.find(
        row => row.id === id && row.user_id === userId && row.revoked_at === null
      );
      if (!token) return [];
      token.revoked_at = new Date(state.now);
      return [snapshot(token)];
    }

    // 令牌表：有效名额计数
    if (text.startsWith('select count(*)::int as count from api_tokens')) {
      const userId = values[0];
      const count = state.tokens.filter(
        row =>
          row.user_id === userId &&
          row.revoked_at === null &&
          (row.expires_at === null || row.expires_at.getTime() > state.now.getTime())
      ).length;
      return [{ count }];
    }

    // 令牌表：列表
    if (text.includes('from api_tokens') && text.includes('order by created_at desc, id desc')) {
      const userId = values[0];
      return state.tokens
        .filter(row => row.user_id === userId)
        .slice()
        .sort((a, b) => {
          const diff = b.created_at.getTime() - a.created_at.getTime();
          if (diff !== 0) return diff;
          return b.id.localeCompare(a.id);
        })
        .map(snapshot);
    }

    // 令牌表：按 id + user_id 查询（重复吊销判断）
    if (
      text.includes('from api_tokens') &&
      text.includes('where id = ? and user_id = ? limit 1')
    ) {
      const [id, userId] = values;
      const token = state.tokens.find(row => row.id === id && row.user_id === userId);
      return token ? [snapshot(token)] : [];
    }

    // AI 调用日志：写入（失败注入用于验证日志异常不影响接口）
    if (text.startsWith('insert into ai_recognition_logs')) {
      if (state.failNextAiLogInsert) {
        state.failNextAiLogInsert = false;
        throw new Error('模拟 AI 调用日志写入失败');
      }
      const [
        id,
        userId,
        kind,
        model,
        fallbackUsed,
        success,
        errorCode,
        latencyMs,
        imageSizeBytes,
        imageUrl,
        resultJson
      ] = values;
      const row: FakeAiLog = {
        id,
        user_id: userId,
        kind,
        model: model ?? null,
        fallback_used: Boolean(fallbackUsed),
        success: Boolean(success),
        error_code: errorCode ?? null,
        latency_ms: Number(latencyMs),
        image_size_bytes: Number(imageSizeBytes),
        image_url: imageUrl ?? null,
        result_json: typeof resultJson === 'string' ? JSON.parse(resultJson) : null,
        created_at: new Date(state.now)
      };
      state.aiLogs.push(row);
      return [row];
    }

    // AI 识图/图片上传每日限额：只读查询今日剩余额度
    if (
      text.includes('ai_recognition_usage') &&
      text.includes('as user_count') &&
      text.includes('as global_count') &&
      !text.includes('pg_advisory_xact_lock')
    ) {
      const userId = values[0];
      const date = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(state.now);
      const userRow = state.aiUsage.find(
        row => row.user_id === userId && row.usage_date === date
      );
      const globalCount = state.aiUsage
        .filter(row => row.usage_date === date)
        .reduce((sum, row) => sum + row.count, 0);
      return [{ user_count: userRow ? userRow.count : 0, global_count: globalCount }];
    }

    // AI 识图/图片上传共享每日限额（单条 CTE 语句）
    if (text.includes('pg_advisory_xact_lock') && text.includes('ai_recognition_usage')) {
      const userId = values[0];
      const dailyLimit = Number(values[2]);
      const globalLimit = Number(values[3]);
      const date = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(state.now);
      const userRow = state.aiUsage.find(
        row => row.user_id === userId && row.usage_date === date
      );
      const userCount = userRow ? userRow.count : 0;
      const globalCount = state.aiUsage
        .filter(row => row.usage_date === date)
        .reduce((sum, row) => sum + row.count, 0);
      if (userCount < dailyLimit && globalCount < globalLimit) {
        if (userRow) {
          userRow.count += 1;
          userRow.updated_at = new Date(state.now);
        } else {
          state.aiUsage.push({
            user_id: userId,
            usage_date: date,
            count: 1,
            updated_at: new Date(state.now)
          });
        }
        return [{ user_count: userCount, global_count: globalCount, new_count: userCount + 1 }];
      }
      return [{ user_count: userCount, global_count: globalCount, new_count: null }];
    }

    // 业务表：ensureActiveBeanExists
    if (text.startsWith('select deleted_at from coffee_beans where id = ?')) {
      const [id, userId] = values;
      const bean = state.beans.find(row => row.id === id && row.user_id === userId);
      return bean ? [{ deleted_at: bean.deleted_at }] : [];
    }

    // 业务表：咖啡豆数量
    if (text.startsWith('select count(*) as total from coffee_beans')) {
      const userId = values[0];
      const total = state.beans.filter(
        row => row.user_id === userId && row.deleted_at === null
      ).length;
      return [{ total: String(total) }];
    }

    // 业务表：按 id 查咖啡豆（含 includeDeleted）
    if (
      text.startsWith('select * from coffee_beans where id = ?') &&
      text.includes('and ( ? or deleted_at is null)')
    ) {
      const [id, userId, includeDeleted] = values;
      const bean = state.beans.find(
        row =>
          row.id === id &&
          row.user_id === userId &&
          (Boolean(includeDeleted) || row.deleted_at === null)
      );
      return bean ? [{ ...bean }] : [];
    }

    // 业务表：咖啡豆分页
    if (
      text.startsWith(
        'select * from coffee_beans where user_id = ? and deleted_at is null order by created_at desc limit ? offset ?'
      )
    ) {
      const [userId, limit, offset] = values;
      return state.beans
        .filter(row => row.user_id === userId && row.deleted_at === null)
        .slice()
        .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
        .slice(offset, offset + limit)
        .map(snapshot);
    }

    // 业务表：新增咖啡豆（CTE，stock>0）
    if (text.includes('with inserted_bean as (')) {
      const row: FakeBean = {
        id: values[0],
        user_id: values[1],
        name: values[2],
        stock: values[16],
        image_url: values[19] ?? null,
        deleted_at: null,
        created_at: new Date(state.now)
      };
      state.beans.push(row);
      state.inventoryLogs.push({
        id: values[20],
        user_id: values[21],
        bean_id: values[22],
        type: 'IN',
        amount: values[23],
        date: values[24],
        roast_date: values[25]
      });
      return [snapshot(row)];
    }

    // 业务表：新增咖啡豆（非 CTE，stock=0）
    if (text.startsWith('insert into coffee_beans')) {
      const row: FakeBean = {
        id: values[0],
        user_id: values[1],
        name: values[2],
        stock: values[16],
        description: values[17],
        image_url: values[18] ?? null,
        deleted_at: null,
        created_at: new Date(state.now)
      };
      state.beans.push(row);
      return [snapshot(row)];
    }

    // 业务表：更新咖啡豆（不含库存原子更新）
    if (text.startsWith('update coffee_beans set') && !text.includes('stock = stock')) {
      const id = values[values.length - 2];
      const userId = values[values.length - 1];
      const bean = state.beans.find(
        row => row.id === id && row.user_id === userId && row.deleted_at === null
      );
      if (!bean) return [];
      bean.name = values[0];
      bean.description = values[14];
      if (text.includes('image_url = ?')) {
        bean.image_url = values[15] ?? null;
      }
      return [snapshot(bean)];
    }

    // 业务表：出入库计数
    if (text.includes('select count(*) as total from inventory_logs')) {
      const userId = values[0];
      const beanId = text.includes('bean_id = ?') ? values[1] : null;
      const total = state.inventoryLogs.filter(
        row => row.user_id === userId && (beanId === null || row.bean_id === beanId)
      ).length;
      return [{ total: String(total) }];
    }

    // 统计查询：countries 按产地聚合（含 activeBeans = stock > 0 且未软删除）
    if (text.includes('with bean as') && text.includes('as active_beans')) {
      const userId = values[0];
      const beans = state.beans.filter(
        row => row.user_id === userId && row.deleted_at === null
      );
      const groups = new Map<
        string,
        { country: string; beans: number; active_beans: number; stock_g: number; out_g: number }
      >();
      for (const bean of beans) {
        const rawCountry = typeof bean.origin_country === 'string' ? bean.origin_country : '';
        const country = rawCountry !== '' ? rawCountry : '未知';
        let group = groups.get(country);
        if (!group) {
          group = { country, beans: 0, active_beans: 0, stock_g: 0, out_g: 0 };
          groups.set(country, group);
        }
        group.beans += 1;
        const stock = Number(bean.stock);
        if (Number.isFinite(stock)) {
          if (stock > 0) group.active_beans += 1;
          group.stock_g += stock;
        }
        const outGrams = state.inventoryLogs
          .filter(
            log =>
              log.user_id === userId &&
              log.bean_id === bean.id &&
              log.type === 'OUT'
          )
          .reduce((sum, log) => sum + (Number(log.amount) || 0), 0);
        group.out_g += outGrams;
      }
      return Array.from(groups.values())
        .sort((a, b) => b.beans - a.beans || a.country.localeCompare(b.country))
        .map(group => ({ ...group }));
    }

    // 业务表：出入库列表
    if (text.includes('from inventory_logs il')) {
      return [];
    }

    // 业务表：品饮计数
    if (text.includes('select count(*) as total from tasting_records tr')) {
      const userId = values[0];
      const beanId = text.includes('tr.bean_id = ?') ? values[1] : null;
      const total = state.tastingRecords.filter(
        row => row.user_id === userId && (beanId === null || row.bean_id === beanId)
      ).length;
      return [{ total: String(total) }];
    }

    // 业务表：品饮列表
    if (text.includes('from tasting_records tr')) {
      return [];
    }

    // 统计查询：返回空数组即可验证接口 200
    if (
      text.includes('from inventory_logs il') ||
      text.includes('with bean as') ||
      text.includes('and (cb.stock = 0 or cb.stock is null)') ||
      text.includes("at time zone 'asia/shanghai'")
    ) {
      return [];
    }

    return [];
  });

  return Object.assign(state, {
    sql,
    addUser(user: FakeUser) {
      state.users.push(user);
      return user;
    },
    addToken(input: Partial<FakeToken> & { token?: string } = {}) {
      const raw = input.token;
      const row: FakeToken = {
        id: input.id ?? `token-${state.tokens.length + 1}`,
        user_id: input.user_id ?? '',
        name: input.name ?? `token-${state.tokens.length + 1}`,
        token_hash: input.token_hash ?? (raw ? hashToken(raw) : `hash-${state.tokens.length + 1}`),
        token_prefix: input.token_prefix ?? (raw ? raw.slice(0, 12) : 'cb_ro_abc123'),
        created_at: input.created_at ?? new Date(state.now),
        last_used_at: input.last_used_at ?? null,
        expires_at: input.expires_at ?? null,
        revoked_at: input.revoked_at ?? null
      };
      state.tokens.push(row);
      return row;
    }
  });
}

export type FakeDb = ReturnType<typeof createFakeDb>;
