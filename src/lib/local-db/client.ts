import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_LOCAL_ORG_ID,
  mutateLocalDb,
  readLocalDb,
  type LocalDatabase,
  type Row,
} from './store.ts';
import {
  hashPassword,
  LOCAL_SESSION_COOKIE,
  signLocalSessionToken,
  verifyLocalSessionToken,
  verifyPassword,
} from './session.ts';

export interface CookieAdapter {
  get(name: string): string | undefined;
  set?(name: string, value: string, options?: Record<string, unknown>): void;
  delete?(name: string): void;
}

interface QueryError {
  message: string;
  code?: string;
}

interface QueryResult<T = unknown> {
  data: T;
  error: QueryError | null;
  count?: number | null;
}

type FilterFn = (row: Row) => boolean;

const RELATION_FOREIGN_KEYS: Record<string, string> = {
  clients: 'client_id',
  leads: 'lead_id',
  marketing_channels: 'channel_id',
  projects: 'project_id',
  profiles: 'profile_id',
  whatsapp_contacts: 'whatsapp_contact_id',
  campaigns: 'campaign_id',
  organizations: 'organization_id',
};

// In-memory rate-limit buckets for local fallback mode
const rateLimitWindows = new Map<string, number[]>();

function parseSelectSpec(selectStr: string): {
  fields: string[] | '*';
  relations: { table: string; fields: string[] | '*' }[];
} {
  const relations: { table: string; fields: string[] | '*' }[] = [];
  const cleaned = selectStr.replace(
    /([a-zA-Z0-9_]+)\s*\(([^)]+)\)/g,
    (_match, relTable: string, inner: string) => {
      const trimmed = inner.trim();
      relations.push({
        table: relTable.trim(),
        fields:
          trimmed === '*'
            ? '*'
            : trimmed
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
      });
      return '';
    }
  );

  const rawFields = cleaned
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (rawFields.length === 0 || rawFields.includes('*')) {
    return { fields: '*', relations };
  }
  return { fields: rawFields, relations };
}

function projectRow(
  row: Row,
  selectStr: string | null,
  db: LocalDatabase
): Row {
  if (!selectStr) return { ...row };
  const { fields, relations } = parseSelectSpec(selectStr);

  const out: Row =
    fields === '*'
      ? { ...row }
      : Object.fromEntries(fields.map((f) => [f, row[f] ?? null]));

  for (const rel of relations) {
    const fkCol = RELATION_FOREIGN_KEYS[rel.table] ?? `${rel.table.replace(/s$/, '')}_id`;
    const fkVal = row[fkCol];
    if (!fkVal) {
      out[rel.table] = null;
      continue;
    }
    const targetRows = db.tables[rel.table] ?? [];
    const matched = targetRows.find((r) => r.id === fkVal);
    if (!matched) {
      out[rel.table] = null;
    } else if (rel.fields === '*') {
      out[rel.table] = { ...matched };
    } else {
      out[rel.table] = Object.fromEntries(rel.fields.map((f) => [f, matched[f] ?? null]));
    }
  }

  return out;
}

function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b));
}

class LocalQueryBuilder implements PromiseLike<QueryResult> {
  private table: string;
  private operation: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private selectSpec: string | null = '*';
  private countMode: 'exact' | null = null;
  private headOnly = false;
  private payload: unknown = null;
  private onConflict: string | null = null;
  private filters: FilterFn[] = [];
  private orders: { column: string; ascending: boolean }[] = [];
  private limitCount: number | null = null;
  private rangeBounds: [number, number] | null = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

  constructor(table: string) {
    this.table = table;
  }

  select(columns = '*', options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }) {
    if (this.operation === 'select') {
      this.selectSpec = columns;
    } else {
      // Returning projection after insert/update/upsert/delete
      this.selectSpec = columns;
    }
    if (options?.count) this.countMode = 'exact';
    if (options?.head) this.headOnly = true;
    return this;
  }

  insert(rows: Row | Row[]) {
    this.operation = 'insert';
    this.payload = Array.isArray(rows) ? rows : [rows];
    this.selectSpec = null;
    return this;
  }

  update(patch: Row) {
    this.operation = 'update';
    this.payload = patch;
    this.selectSpec = null;
    return this;
  }

  upsert(rows: Row | Row[], options?: { onConflict?: string }) {
    this.operation = 'upsert';
    this.payload = Array.isArray(rows) ? rows : [rows];
    this.onConflict = options?.onConflict ?? null;
    this.selectSpec = null;
    return this;
  }

  delete() {
    this.operation = 'delete';
    this.selectSpec = null;
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push((r) => r[col] === val);
    return this;
  }

  neq(col: string, val: unknown) {
    this.filters.push((r) => r[col] !== val);
    return this;
  }

  gt(col: string, val: unknown) {
    this.filters.push((r) => r[col] !== null && r[col] !== undefined && compareValues(r[col], val) > 0);
    return this;
  }

  gte(col: string, val: unknown) {
    this.filters.push((r) => r[col] !== null && r[col] !== undefined && compareValues(r[col], val) >= 0);
    return this;
  }

  lt(col: string, val: unknown) {
    this.filters.push((r) => r[col] !== null && r[col] !== undefined && compareValues(r[col], val) < 0);
    return this;
  }

  lte(col: string, val: unknown) {
    this.filters.push((r) => r[col] !== null && r[col] !== undefined && compareValues(r[col], val) <= 0);
    return this;
  }

  is(col: string, val: unknown) {
    if (val === null) {
      this.filters.push((r) => r[col] === null || r[col] === undefined);
    } else {
      this.filters.push((r) => r[col] === val);
    }
    return this;
  }

  in(col: string, vals: unknown[]) {
    const set = new Set(vals);
    this.filters.push((r) => set.has(r[col]));
    return this;
  }

  ilike(col: string, pattern: string) {
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.');
    const regex = new RegExp(`^${escaped}$`, 'i');
    this.filters.push((r) => typeof r[col] === 'string' && regex.test(r[col] as string));
    return this;
  }

  like(col: string, pattern: string) {
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.');
    const regex = new RegExp(`^${escaped}$`);
    this.filters.push((r) => typeof r[col] === 'string' && regex.test(r[col] as string));
    return this;
  }

  not(col: string, op: string, val: unknown) {
    if (op === 'is' && val === null) {
      this.filters.push((r) => r[col] !== null && r[col] !== undefined);
    } else if (op === 'eq') {
      this.filters.push((r) => r[col] !== val);
    }
    return this;
  }

  order(column: string, options?: { ascending?: boolean }) {
    this.orders.push({ column, ascending: options?.ascending ?? true });
    return this;
  }

  limit(n: number) {
    this.limitCount = n;
    return this;
  }

  range(from: number, to: number) {
    this.rangeBounds = [from, to];
    return this;
  }

  single() {
    this.singleMode = 'single';
    return this;
  }

  maybeSingle() {
    this.singleMode = 'maybeSingle';
    return this;
  }

  private applyFilters(rows: Row[]): Row[] {
    if (this.filters.length === 0) return [...rows];
    return rows.filter((r) => this.filters.every((fn) => fn(r)));
  }

  private applySortAndSlice(rows: Row[]): Row[] {
    let result = [...rows];
    if (this.orders.length > 0) {
      result.sort((a, b) => {
        for (const ord of this.orders) {
          const cmp = compareValues(a[ord.column], b[ord.column]);
          if (cmp !== 0) return ord.ascending ? cmp : -cmp;
        }
        return 0;
      });
    }
    if (this.rangeBounds) {
      result = result.slice(this.rangeBounds[0], this.rangeBounds[1] + 1);
    }
    if (this.limitCount !== null) {
      result = result.slice(0, this.limitCount);
    }
    return result;
  }

  private finalizeRows(rows: Row[], db: LocalDatabase, totalCount?: number): QueryResult {
    const count = this.countMode ? (totalCount ?? rows.length) : null;
    if (this.headOnly) {
      return { data: null, error: null, count };
    }
    const projected = rows.map((r) => projectRow(r, this.selectSpec, db));
    if (this.singleMode === 'single') {
      if (projected.length === 0) {
        return {
          data: null,
          error: { code: 'PGRST116', message: 'Row not found' },
          count,
        };
      }
      return { data: projected[0], error: null, count };
    }
    if (this.singleMode === 'maybeSingle') {
      return { data: projected[0] ?? null, error: null, count };
    }
    return { data: projected, error: null, count };
  }

  private execute(): QueryResult {
    try {
      if (this.operation === 'select') {
        const db = readLocalDb();
        const tableRows = db.tables[this.table] ?? [];
        const filtered = this.applyFilters(tableRows);
        const total = filtered.length;
        const sliced = this.applySortAndSlice(filtered);
        return this.finalizeRows(sliced, db, total);
      }

      if (this.operation === 'insert') {
        const incoming = (this.payload as Row[]) ?? [];
        const now = new Date().toISOString();
        return mutateLocalDb((db) => {
          if (!db.tables[this.table]) db.tables[this.table] = [];
          const inserted: Row[] = incoming.map((item) => {
            const row: Row = {
              id: item.id ?? crypto.randomUUID(),
              created_at: item.created_at ?? now,
              updated_at: item.updated_at ?? now,
              ...item,
            };
            if (!('deleted_at' in row)) {
              row.deleted_at = null;
            }
            return row;
          });
          db.tables[this.table].push(...inserted);
          if (!this.selectSpec && this.singleMode === 'none') {
            return { data: null, error: null };
          }
          return this.finalizeRows(inserted, db);
        });
      }

      if (this.operation === 'update') {
        const patch = (this.payload as Row) ?? {};
        const now = new Date().toISOString();
        return mutateLocalDb((db) => {
          const tableRows = db.tables[this.table] ?? [];
          const updated: Row[] = [];
          for (let i = 0; i < tableRows.length; i++) {
            const row = tableRows[i];
            if (this.filters.every((fn) => fn(row))) {
              const next = { ...row, ...patch, updated_at: now };
              tableRows[i] = next;
              updated.push(next);
            }
          }
          if (!this.selectSpec && this.singleMode === 'none') {
            return { data: null, error: null };
          }
          return this.finalizeRows(updated, db);
        });
      }

      if (this.operation === 'upsert') {
        const incoming = (this.payload as Row[]) ?? [];
        const conflictCols = (this.onConflict ?? 'id')
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean);
        const now = new Date().toISOString();

        return mutateLocalDb((db) => {
          if (!db.tables[this.table]) db.tables[this.table] = [];
          const tableRows = db.tables[this.table];
          const affected: Row[] = [];

          for (const item of incoming) {
            const existingIdx = tableRows.findIndex((r) =>
              conflictCols.every((col) => item[col] !== undefined && r[col] === item[col])
            );

            if (existingIdx >= 0) {
              const merged = { ...tableRows[existingIdx], ...item, updated_at: now };
              tableRows[existingIdx] = merged;
              affected.push(merged);
            } else {
              const row: Row = {
                id: item.id ?? crypto.randomUUID(),
                created_at: item.created_at ?? now,
                updated_at: item.updated_at ?? now,
                ...item,
              };
              tableRows.push(row);
              affected.push(row);
            }
          }

          if (!this.selectSpec && this.singleMode === 'none') {
            return { data: null, error: null };
          }
          return this.finalizeRows(affected, db);
        });
      }

      if (this.operation === 'delete') {
        return mutateLocalDb((db) => {
          const tableRows = db.tables[this.table] ?? [];
          const kept: Row[] = [];
          const removed: Row[] = [];
          for (const row of tableRows) {
            if (this.filters.every((fn) => fn(row))) {
              removed.push(row);
            } else {
              kept.push(row);
            }
          }
          db.tables[this.table] = kept;
          if (!this.selectSpec && this.singleMode === 'none') {
            return { data: null, error: null };
          }
          return this.finalizeRows(removed, db);
        });
      }

      return { data: null, error: { message: `Unsupported operation: ${this.operation}` } };
    } catch (err) {
      return {
        data: null,
        error: { message: err instanceof Error ? err.message : 'Local DB query failed' },
      };
    }
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

function executeLocalRpc(
  fnName: string,
  params: Record<string, unknown> = {},
  currentUserId: string | null
): QueryResult {
  if (fnName === 'dashboard_metrics') {
    const db = readLocalDb();
    const clientFilter = (params.p_client_id as string | null) ?? null;
    const from = (params.p_from as string | null) ?? null;
    const to = (params.p_to as string | null) ?? null;

    const clients = (db.tables.clients ?? []).filter(
      (c) => !c.deleted_at && (!clientFilter || c.id === clientFilter)
    );
    const activeClients = clients.filter((c) => c.status === 'active');
    const mrrInr = activeClients.reduce((sum, c) => sum + Number(c.monthly_retainer_inr || 0), 0);

    const leads = (db.tables.leads ?? []).filter(
      (l) => !l.deleted_at && (!clientFilter || l.client_id === clientFilter)
    );
    const qualifiedLeads = leads.filter((l) =>
      ['qualified', 'proposal_sent', 'negotiation', 'won'].includes(String(l.stage ?? ''))
    ).length;
    const wonLeads = leads.filter((l) => l.stage === 'won').length;

    const metrics = (db.tables.campaign_metrics ?? [])
      .filter((m) => {
        if (clientFilter && m.client_id !== clientFilter) return false;
        const d = String(m.metric_date ?? '');
        if (from && d < from) return false;
        if (to && d > to) return false;
        return true;
      })
      .sort((a, b) => String(a.metric_date ?? '').localeCompare(String(b.metric_date ?? '')));

    const trendMap = new Map<string, { leads: number; spend: number; revenue: number }>();
    const campMap = new Map<
      string,
      { leads: number; engagements: number; spend: number; revenue: number }
    >();
    let spendTotal = 0;
    let revTotal = 0;

    for (const m of metrics) {
      const s = Number(m.spend_inr || 0);
      const r = Number(m.revenue_attributed_inr || 0);
      const l = Number(m.leads_count || 0);
      const e = Number(m.engagements || 0);
      spendTotal += s;
      revTotal += r;

      const date = String(m.metric_date ?? '');
      const tCur = trendMap.get(date) ?? { leads: 0, spend: 0, revenue: 0 };
      tCur.leads += l;
      tCur.spend += s;
      tCur.revenue += r;
      trendMap.set(date, tCur);

      const cid = String(m.campaign_id ?? '');
      const cCur = campMap.get(cid) ?? { leads: 0, engagements: 0, spend: 0, revenue: 0 };
      cCur.leads += l;
      cCur.engagements += e;
      cCur.spend += s;
      cCur.revenue += r;
      campMap.set(cid, cCur);
    }

    return {
      data: {
        active_clients: activeClients.length,
        mrr_inr: mrrInr,
        total_leads: leads.length,
        qualified_leads: qualifiedLeads,
        won_leads: wonLeads,
        spend_inr: spendTotal,
        revenue_inr: revTotal,
        trends: Array.from(trendMap.entries()).map(([date, v]) => ({ date, ...v })),
        by_campaign: Array.from(campMap.entries()).map(([campaign_id, v]) => ({
          campaign_id,
          ...v,
        })),
      },
      error: null,
    };
  }

  if (fnName === 'create_client_with_contact') {
    const orgId = String(params.p_organization_id ?? DEFAULT_LOCAL_ORG_ID);
    const clientData = (params.p_client as Row) ?? {};
    const contactData = (params.p_contact as Row | null) ?? null;
    const now = new Date().toISOString();
    const clientId = crypto.randomUUID();

    return mutateLocalDb((db) => {
      db.tables.clients.push({
        id: clientId,
        organization_id: orgId,
        ...clientData,
        deleted_at: null,
        created_at: now,
        updated_at: now,
      });

      if (contactData && contactData.full_name) {
        db.tables.client_contacts.push({
          id: crypto.randomUUID(),
          organization_id: orgId,
          client_id: clientId,
          full_name: contactData.full_name,
          email: contactData.email ?? null,
          phone: contactData.phone ?? null,
          is_primary: true,
          deleted_at: null,
          created_at: now,
          updated_at: now,
        });
      }

      db.tables.audit_logs.push({
        id: crypto.randomUUID(),
        organization_id: orgId,
        actor_id: currentUserId,
        action: 'client.created',
        entity_type: 'client',
        entity_id: clientId,
        details: { name: clientData.name },
        created_at: now,
      });

      return { data: clientId, error: null };
    });
  }

  if (fnName === 'create_lead_with_activity') {
    const orgId = String(params.p_organization_id ?? DEFAULT_LOCAL_ORG_ID);
    const leadData = (params.p_lead as Row) ?? {};
    const now = new Date().toISOString();
    const leadId = crypto.randomUUID();

    return mutateLocalDb((db) => {
      db.tables.leads.push({
        id: leadId,
        organization_id: orgId,
        ...leadData,
        deleted_at: null,
        created_at: now,
        updated_at: now,
      });

      db.tables.lead_activities.push({
        id: crypto.randomUUID(),
        organization_id: orgId,
        lead_id: leadId,
        actor_id: currentUserId,
        activity_type: 'created',
        summary: `Lead created (${String(leadData.name ?? 'Lead')})`,
        created_at: now,
      });

      return { data: leadId, error: null };
    });
  }

  if (fnName === 'record_payment') {
    const invoiceId = String(params.p_invoice_id ?? '');
    const amountInr = Number(params.p_amount_inr ?? 0);
    const paymentMethod = String(params.p_payment_method ?? 'Bank Transfer / NEFT');
    const referenceNumber = String(params.p_reference_number ?? '').trim();
    const now = new Date().toISOString();

    return mutateLocalDb((db) => {
      const invoice = db.tables.invoices.find((inv) => inv.id === invoiceId);
      if (!invoice) {
        return { data: null, error: { code: 'P0002', message: 'Invoice not found' } };
      }

      if (referenceNumber) {
        const dup = db.tables.payments.find(
          (p) => p.invoice_id === invoiceId && p.reference_number === referenceNumber
        );
        if (dup) {
          return {
            data: null,
            error: {
              code: '23505',
              message: 'Duplicate payment reference number for this invoice',
            },
          };
        }
      }

      const existingPaid = db.tables.payments
        .filter((p) => p.invoice_id === invoiceId)
        .reduce((sum, p) => sum + Number(p.amount_inr || 0), 0);

      const invoiceAmount = Number(invoice.amount_inr || 0);
      const balanceBefore = Math.max(0, Math.round((invoiceAmount - existingPaid) * 100) / 100);
      if (amountInr > balanceBefore + 0.01) {
        return {
          data: null,
          error: {
            code: '22023',
            message: `Payment exceeds remaining balance (${balanceBefore}).`,
          },
        };
      }

      db.tables.payments.push({
        id: crypto.randomUUID(),
        organization_id: invoice.organization_id ?? DEFAULT_LOCAL_ORG_ID,
        invoice_id: invoiceId,
        amount_inr: amountInr,
        payment_method: paymentMethod,
        reference_number: referenceNumber || null,
        recorded_by: currentUserId,
        paid_at: now,
        created_at: now,
      });

      const newBalance = Math.max(0, Math.round((balanceBefore - amountInr) * 100) / 100);
      const newStatus = newBalance <= 0.01 ? 'paid' : 'partially_paid';
      invoice.status = newStatus;
      invoice.updated_at = now;

      return {
        data: { status: newStatus, balance_inr: newBalance },
        error: null,
      };
    });
  }

  if (fnName === 'get_ollama_config') {
    const orgId = String(params.p_org_id ?? DEFAULT_LOCAL_ORG_ID);
    const db = readLocalDb();
    const row = db.tables.integrations.find(
      (i) => i.organization_id === orgId && i.provider === 'ollama'
    );
    const config = (row?.config as { base_url?: string; model?: string } | undefined) ?? {};
    return {
      data: {
        base_url: config.base_url ?? null,
        model: config.model ?? null,
      },
      error: null,
    };
  }

  if (fnName === 'check_rate_limit') {
    const bucket = String(params.p_bucket ?? 'default');
    const limit = Number(params.p_limit ?? 10);
    const windowSeconds = Number(params.p_window_seconds ?? 60);
    const key = `${currentUserId ?? 'anon'}:${bucket}`;
    const now = Date.now();
    const cutoff = now - windowSeconds * 1000;
    const timestamps = (rateLimitWindows.get(key) ?? []).filter((t) => t > cutoff);

    if (timestamps.length >= limit) {
      rateLimitWindows.set(key, timestamps);
      return { data: false, error: null };
    }
    timestamps.push(now);
    rateLimitWindows.set(key, timestamps);
    return { data: true, error: null };
  }

  return {
    data: null,
    error: { code: '42883', message: `Local fallback RPC not implemented: ${fnName}` },
  };
}

export function createLocalClient(options?: {
  cookies?: CookieAdapter;
}): SupabaseClient {
  const cookieAdapter = options?.cookies;

  function resolveCurrentUser() {
    const token = cookieAdapter?.get(LOCAL_SESSION_COOKIE);
    const session = verifyLocalSessionToken(token);
    if (!session) return null;
    const db = readLocalDb();
    const user = db.auth_users.find((u) => u.id === session.userId);
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      user_metadata: user.user_metadata,
      app_metadata: { provider: 'local_fallback' },
      aud: 'authenticated',
      created_at: user.created_at,
    };
  }

  const client = {
    __isLocalFallback: true,

    from(table: string) {
      return new LocalQueryBuilder(table);
    },

    async rpc(fnName: string, params?: Record<string, unknown>) {
      const user = resolveCurrentUser();
      return executeLocalRpc(fnName, params ?? {}, user?.id ?? null);
    },

    auth: {
      async getUser() {
        const user = resolveCurrentUser();
        return { data: { user }, error: null };
      },

      async signInWithPassword({ email, password }: { email: string; password: string }) {
        const normalized = email.trim().toLowerCase();
        const db = readLocalDb();
        const user = db.auth_users.find((u) => u.email.toLowerCase() === normalized);
        if (!user || !verifyPassword(password, user.password_hash)) {
          return {
            data: { user: null, session: null },
            error: { message: 'Invalid login credentials (local fallback).' },
          };
        }

        const token = signLocalSessionToken(user.id, user.email);
        cookieAdapter?.set?.(LOCAL_SESSION_COOKIE, token, {
          httpOnly: true,
          sameSite: 'lax',
          path: '/',
          maxAge: 60 * 60 * 24 * 7,
        });

        return {
          data: {
            user: {
              id: user.id,
              email: user.email,
              user_metadata: user.user_metadata,
            },
            session: { access_token: token },
          },
          error: null,
        };
      },

      async signUp({
        email,
        password,
        options: signUpOptions,
      }: {
        email: string;
        password: string;
        options?: { data?: { full_name?: string } };
      }) {
        const normalized = email.trim().toLowerCase();
        const fullName = signUpOptions?.data?.full_name || normalized.split('@')[0] || 'User';

        const created = mutateLocalDb((db) => {
          const exists = db.auth_users.find((u) => u.email.toLowerCase() === normalized);
          if (exists) {
            return { error: 'An account with this email already exists.' as string };
          }
          const now = new Date().toISOString();
          const userId = crypto.randomUUID();
          const newUser = {
            id: userId,
            email: normalized,
            password_hash: hashPassword(password),
            user_metadata: { full_name: fullName },
            created_at: now,
          };
          db.auth_users.push(newUser);
          db.tables.profiles.push({
            id: userId,
            email: normalized,
            full_name: fullName,
            created_at: now,
            updated_at: now,
          });

          const orgId = String(db.tables.organizations[0]?.id ?? DEFAULT_LOCAL_ORG_ID);
          const activeMembers = db.tables.organization_members.filter(
            (m) => m.organization_id === orgId && m.is_active
          ).length;
          db.tables.organization_members.push({
            id: crypto.randomUUID(),
            organization_id: orgId,
            profile_id: userId,
            role: activeMembers === 0 ? 'super_admin' : 'team_member',
            client_id: null,
            is_active: true,
            created_at: now,
            updated_at: now,
          });

          return { user: newUser };
        });

        if ('error' in created) {
          return { data: { user: null, session: null }, error: { message: created.error } };
        }

        const token = signLocalSessionToken(created.user.id, created.user.email);
        cookieAdapter?.set?.(LOCAL_SESSION_COOKIE, token, {
          httpOnly: true,
          sameSite: 'lax',
          path: '/',
          maxAge: 60 * 60 * 24 * 7,
        });

        return {
          data: {
            user: {
              id: created.user.id,
              email: created.user.email,
              user_metadata: created.user.user_metadata,
            },
            session: { access_token: token },
          },
          error: null,
        };
      },

      async signOut() {
        cookieAdapter?.delete?.(LOCAL_SESSION_COOKIE);
        return { error: null };
      },

      async exchangeCodeForSession() {
        return { data: { session: null }, error: { message: 'OAuth is unavailable in local fallback mode.' } };
      },

      admin: {
        async listUsers() {
          const db = readLocalDb();
          return {
            data: {
              users: db.auth_users.map((u) => ({
                id: u.id,
                email: u.email,
                user_metadata: u.user_metadata,
                created_at: u.created_at,
              })),
            },
            error: null,
          };
        },

        async createUser({
          email,
          password,
          user_metadata,
        }: {
          email: string;
          password?: string;
          email_confirm?: boolean;
          user_metadata?: { full_name?: string };
        }) {
          const normalized = email.trim().toLowerCase();
          return mutateLocalDb((db) => {
            const exists = db.auth_users.find((u) => u.email.toLowerCase() === normalized);
            if (exists) {
              return {
                data: { user: null },
                error: { message: 'User already registered' },
              };
            }
            const now = new Date().toISOString();
            const newUser = {
              id: crypto.randomUUID(),
              email: normalized,
              password_hash: hashPassword(password || crypto.randomBytes(16).toString('hex')),
              user_metadata: user_metadata ?? {},
              created_at: now,
            };
            db.auth_users.push(newUser);
            return {
              data: {
                user: {
                  id: newUser.id,
                  email: newUser.email,
                  user_metadata: newUser.user_metadata,
                  created_at: newUser.created_at,
                },
              },
              error: null,
            };
          });
        },

        async inviteUserByEmail(email: string) {
          return this.createUser({ email });
        },

        async deleteUser(userId: string) {
          mutateLocalDb((db) => {
            db.auth_users = db.auth_users.filter((u) => u.id !== userId);
          });
          return { data: {}, error: null };
        },
      },
    },
  };

  return client as unknown as SupabaseClient;
}
