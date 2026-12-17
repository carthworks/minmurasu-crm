import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLocalClient, type CookieAdapter } from '../../src/lib/local-db/client.ts';
import {
  DEFAULT_LOCAL_ADMIN_EMAIL,
  DEFAULT_LOCAL_ADMIN_PASSWORD,
  DEFAULT_LOCAL_ORG_ID,
  resetLocalDbStoreForTests,
} from '../../src/lib/local-db/store.ts';
import {
  LOCAL_SESSION_COOKIE,
  signLocalSessionToken,
  verifyLocalSessionToken,
} from '../../src/lib/local-db/session.ts';
import {
  checkSupabaseAvailable,
  getSupabaseHealthSnapshot,
  isSupabaseNetworkError,
  markSupabaseDown,
  markSupabaseUp,
  resetHealthStateForTests,
} from '../../src/lib/local-db/health.ts';

function makeTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'murasu-local-db-'));
  return path.join(dir, 'db.json');
}

function makeMemoryCookies(): CookieAdapter & { jar: Map<string, string> } {
  const jar = new Map<string, string>();
  return {
    jar,
    get: (name: string) => jar.get(name),
    set: (name: string, value: string) => {
      jar.set(name, value);
    },
    delete: (name: string) => {
      jar.delete(name);
    },
  };
}

test('local DB seeds realistic data, supports relation joins, and persists CRUD writes', async () => {
  const dbPath = makeTempDbPath();
  resetLocalDbStoreForTests(dbPath);

  try {
    const client = createLocalClient();

    // Seeded clients exist
    const { data: clients, error: clientsErr } = await client
      .from('clients')
      .select('id, name, monthly_retainer_inr')
      .is('deleted_at', null)
      .order('name');

    assert.equal(clientsErr, null);
    assert.equal(clients?.length, 3);
    assert.equal(clients?.[0]?.name, 'Aether Cloud');

    // Relation join works on campaigns -> clients(name), marketing_channels(name)
    const { data: campaigns } = await client
      .from('campaigns')
      .select('id, name, clients(name), marketing_channels(name)')
      .is('deleted_at', null);

    assert.equal(campaigns?.length, 3);
    const firstCamp = campaigns?.[0] as unknown as {
      clients: { name: string } | null;
      marketing_channels: { name: string } | null;
    };
    assert.ok(firstCamp.clients?.name);
    assert.ok(firstCamp.marketing_channels?.name);

    // RPC: create_client_with_contact persists to disk across reloads
    const { data: newClientId, error: rpcErr } = await client.rpc('create_client_with_contact', {
      p_organization_id: DEFAULT_LOCAL_ORG_ID,
      p_client: {
        name: 'Tanjore Textiles',
        industry: 'Retail',
        monthly_retainer_inr: 60000,
        status: 'active',
      },
      p_contact: {
        full_name: 'Meenakshi Sundaram',
        email: 'ops@tanjoretextiles.example',
        phone: '+919876543210',
      },
    });

    assert.equal(rpcErr, null);
    assert.equal(typeof newClientId, 'string');
    assert.ok(fs.existsSync(dbPath));

    // Reload store from disk to verify persistence
    resetLocalDbStoreForTests(dbPath);
    const client2 = createLocalClient();
    const { data: found } = await client2
      .from('clients')
      .select('id, name')
      .eq('id', newClientId)
      .single();
    assert.equal(found?.name, 'Tanjore Textiles');

    // Dashboard metrics RPC reflects the new active client
    const { data: metrics } = await client2.rpc('dashboard_metrics', {
      p_client_id: null,
      p_from: null,
      p_to: null,
    });
    assert.equal((metrics as { active_clients: number }).active_clients, 4);
  } finally {
    resetLocalDbStoreForTests(null);
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test('local auth signs in, verifies signed cookies, rejects tampering, and signs out', async () => {
  const dbPath = makeTempDbPath();
  resetLocalDbStoreForTests(dbPath);

  try {
    const cookies = makeMemoryCookies();
    const client = createLocalClient({ cookies });

    const bad = await client.auth.signInWithPassword({
      email: DEFAULT_LOCAL_ADMIN_EMAIL,
      password: 'wrong-password',
    });
    assert.ok(bad.error);

    const good = await client.auth.signInWithPassword({
      email: DEFAULT_LOCAL_ADMIN_EMAIL,
      password: DEFAULT_LOCAL_ADMIN_PASSWORD,
    });
    assert.equal(good.error, null);
    assert.ok(cookies.jar.get(LOCAL_SESSION_COOKIE));

    const { data: userRes } = await client.auth.getUser();
    assert.equal(userRes.user?.email, DEFAULT_LOCAL_ADMIN_EMAIL.toLowerCase());

    // Tampered token must be rejected
    const token = signLocalSessionToken('user-1', 'test@example.com');
    assert.ok(verifyLocalSessionToken(token));
    assert.equal(verifyLocalSessionToken(`${token}tampered`), null);

    await client.auth.signOut();
    const { data: afterOut } = await client.auth.getUser();
    assert.equal(afterOut.user, null);
  } finally {
    resetLocalDbStoreForTests(null);
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test('local RPC check_rate_limit enforces bucket limits and record_payment updates invoice', async () => {
  const dbPath = makeTempDbPath();
  resetLocalDbStoreForTests(dbPath);

  try {
    const client = createLocalClient();

    // Rate limit allows up to 2 then blocks 3rd
    const r1 = await client.rpc('check_rate_limit', {
      p_bucket: 'test-bucket',
      p_limit: 2,
      p_window_seconds: 60,
    });
    const r2 = await client.rpc('check_rate_limit', {
      p_bucket: 'test-bucket',
      p_limit: 2,
      p_window_seconds: 60,
    });
    const r3 = await client.rpc('check_rate_limit', {
      p_bucket: 'test-bucket',
      p_limit: 2,
      p_window_seconds: 60,
    });
    assert.equal(r1.data, true);
    assert.equal(r2.data, true);
    assert.equal(r3.data, false);

    // Invoice + payment RPC
    const { data: inv } = await client
      .from('invoices')
      .insert({
        organization_id: DEFAULT_LOCAL_ORG_ID,
        client_id: '33333333-3333-3333-3333-333333333301',
        invoice_number: 'INV-LOCAL-001',
        amount_inr: 10000,
        status: 'sent',
      })
      .select('id')
      .single();

    const pay1 = await client.rpc('record_payment', {
      p_invoice_id: inv!.id,
      p_amount_inr: 4000,
      p_payment_method: 'UPI',
      p_reference_number: 'REF-1',
    });
    assert.equal(pay1.error, null);
    assert.deepEqual(pay1.data, { status: 'partially_paid', balance_inr: 6000 });

    // Duplicate reference rejected with 23505
    const dup = await client.rpc('record_payment', {
      p_invoice_id: inv!.id,
      p_amount_inr: 1000,
      p_payment_method: 'UPI',
      p_reference_number: 'REF-1',
    });
    assert.equal(dup.error?.code, '23505');

    // Final payment settles invoice
    const pay2 = await client.rpc('record_payment', {
      p_invoice_id: inv!.id,
      p_amount_inr: 6000,
      p_payment_method: 'NEFT',
      p_reference_number: 'REF-2',
    });
    assert.equal(pay2.error, null);
    assert.deepEqual(pay2.data, { status: 'paid', balance_inr: 0 });
  } finally {
    resetLocalDbStoreForTests(null);
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test('health circuit breaker detects network failures and respects LOCAL_DB_FALLBACK=force', async () => {
  const prevMode = process.env.LOCAL_DB_FALLBACK;
  resetHealthStateForTests();

  try {
    assert.equal(isSupabaseNetworkError(new Error('fetch failed: ENOTFOUND')), true);
    assert.equal(isSupabaseNetworkError({ message: 'Supabase returned 503' }), true);
    assert.equal(isSupabaseNetworkError(new Error('Invalid login credentials')), false);

    markSupabaseDown('Simulated outage');
    const downSnap = getSupabaseHealthSnapshot();
    assert.equal(downSnap.reachable, false);
    assert.equal(downSnap.fallbackActive, true);
    assert.equal(downSnap.reason, 'Simulated outage');

    markSupabaseUp();
    process.env.LOCAL_DB_FALLBACK = 'force';
    const available = await checkSupabaseAvailable();
    assert.equal(available, false);
    assert.equal(getSupabaseHealthSnapshot().fallbackForced, true);
  } finally {
    if (prevMode === undefined) delete process.env.LOCAL_DB_FALLBACK;
    else process.env.LOCAL_DB_FALLBACK = prevMode;
    resetHealthStateForTests();
  }
});
