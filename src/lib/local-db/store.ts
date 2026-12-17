import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from './session.ts';

export type Row = Record<string, unknown>;

export interface LocalAuthUser {
  id: string;
  email: string;
  password_hash: string;
  user_metadata: { full_name?: string };
  created_at: string;
}

export interface LocalDatabase {
  version: number;
  auth_users: LocalAuthUser[];
  tables: Record<string, Row[]>;
}

export const DEFAULT_LOCAL_ORG_ID = '11111111-1111-1111-1111-111111111111';
export const DEFAULT_LOCAL_ADMIN_ID = '00000000-0000-4000-8000-000000000001';
export const DEFAULT_LOCAL_ADMIN_EMAIL =
  process.env.LOCAL_FALLBACK_ADMIN_EMAIL || 'admin@minmurasu.digital';
export const DEFAULT_LOCAL_ADMIN_PASSWORD =
  process.env.LOCAL_FALLBACK_ADMIN_PASSWORD || 'MurasuLocal#2026';

const ALL_TABLES = [
  'organizations',
  'profiles',
  'organization_members',
  'marketing_channels',
  'clients',
  'client_contacts',
  'campaigns',
  'campaign_metrics',
  'leads',
  'lead_activities',
  'prospects',
  'projects',
  'tasks',
  'deliverables',
  'client_approvals',
  'social_posts',
  'seo_projects',
  'invoices',
  'payments',
  'notifications',
  'conversations',
  'whatsapp_contacts',
  'whatsapp_webhook_events',
  'integrations',
  'audit_logs',
  'proposals',
  'client_onboarding_items',
  'lead_webhook_events',
] as const;

let customDbPath: string | null = null;
let cachedDb: LocalDatabase | null = null;
let cachedMtimeMs = 0;

export function getLocalDbPath(): string {
  return (
    customDbPath ||
    process.env.LOCAL_DB_PATH ||
    path.join(process.cwd(), '.local-db', 'murasu-db.json')
  );
}

export function resetLocalDbStoreForTests(dbPath?: string | null): void {
  customDbPath = dbPath ?? null;
  cachedDb = null;
  cachedMtimeMs = 0;
}

function createSeedDatabase(): LocalDatabase {
  const now = new Date().toISOString();
  const tables: Record<string, Row[]> = {};
  for (const name of ALL_TABLES) {
    tables[name] = [];
  }

  tables.organizations = [
    {
      id: DEFAULT_LOCAL_ORG_ID,
      name: 'MIN MURASU',
      slug: 'min-murasu',
      domain: 'minmurasu.digital',
      deleted_at: null,
      created_at: now,
      updated_at: now,
    },
  ];

  tables.profiles = [
    {
      id: DEFAULT_LOCAL_ADMIN_ID,
      email: DEFAULT_LOCAL_ADMIN_EMAIL,
      full_name: 'Local Agency Admin',
      job_title: 'Managing Director',
      created_at: now,
      updated_at: now,
    },
  ];

  tables.organization_members = [
    {
      id: '00000000-0000-4000-8000-000000000010',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      profile_id: DEFAULT_LOCAL_ADMIN_ID,
      role: 'super_admin',
      client_id: null,
      is_active: true,
      created_at: now,
      updated_at: now,
    },
  ];

  tables.marketing_channels = [
    {
      id: '22222222-2222-2222-2222-222222222201',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      name: 'Google Ads',
      slug: 'google-ads',
      category: 'paid',
      created_at: now,
    },
    {
      id: '22222222-2222-2222-2222-222222222202',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      name: 'Meta Ads & Instagram',
      slug: 'meta-ads',
      category: 'social',
      created_at: now,
    },
    {
      id: '22222222-2222-2222-2222-222222222203',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      name: 'LinkedIn B2B',
      slug: 'linkedin',
      category: 'social',
      created_at: now,
    },
    {
      id: '22222222-2222-2222-2222-222222222204',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      name: 'SEO & GEO',
      slug: 'seo-geo',
      category: 'organic',
      created_at: now,
    },
    {
      id: '22222222-2222-2222-2222-222222222205',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      name: 'WhatsApp Marketing',
      slug: 'whatsapp',
      category: 'messaging',
      created_at: now,
    },
  ];

  const addDaysIso = (days: number) =>
    new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

  tables.clients = [
    {
      id: '33333333-3333-3333-3333-333333333301',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      name: 'Kaveri Organics',
      industry: 'D2C & Organic FMCG',
      website: 'https://kaveriorganics.example',
      location: 'Coimbatore, TN',
      contract_start: addDaysIso(-160),
      contract_end: addDaysIso(18),
      monthly_retainer_inr: 85000,
      service_package: 'Growth + WhatsApp CRM',
      status: 'active',
      deleted_at: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: '33333333-3333-3333-3333-333333333302',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      name: 'Veloce EV',
      industry: 'Electric Mobility',
      website: 'https://veloceev.example',
      location: 'Chennai, TN',
      contract_start: addDaysIso(-90),
      contract_end: addDaysIso(42),
      monthly_retainer_inr: 140000,
      service_package: 'Full-Funnel Performance',
      status: 'active',
      deleted_at: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: '33333333-3333-3333-3333-333333333303',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      name: 'Aether Cloud',
      industry: 'B2B SaaS',
      website: 'https://aethercloud.example',
      location: 'Bengaluru, KA',
      contract_start: addDaysIso(-30),
      contract_end: addDaysIso(150),
      monthly_retainer_inr: 120000,
      service_package: 'ABM + SEO/GEO',
      status: 'active',
      deleted_at: null,
      created_at: now,
      updated_at: now,
    },
  ];

  tables.proposals = [
    {
      id: '66666666-6666-6666-6666-666666666601',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      client_id: '33333333-3333-3333-3333-333333333301',
      lead_id: null,
      proposal_number: 'PROP-2026-001',
      title: 'Q1–Q2 Growth Retainer Renewal + WhatsApp Automation',
      proposal_type: 'renewal',
      status: 'sent',
      monthly_retainer_inr: 95000,
      one_time_fee_inr: 15000,
      billing_cycle: 'monthly',
      scope_summary: 'Paid Meta/Google retargeting, WhatsApp Cloud drip flows, and monthly CRO audits.',
      deliverables_text: '12 ad creatives/mo, 4 WhatsApp flows, bi-weekly performance QBR.',
      valid_until: addDaysIso(14),
      sent_at: now,
      accepted_at: null,
      created_by: DEFAULT_LOCAL_ADMIN_ID,
      deleted_at: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: '66666666-6666-6666-6666-666666666602',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      client_id: '33333333-3333-3333-3333-333333333303',
      lead_id: null,
      proposal_number: 'SOW-2026-002',
      title: 'Enterprise B2B LinkedIn ABM & GEO Visibility SOW',
      proposal_type: 'sow',
      status: 'accepted',
      monthly_retainer_inr: 120000,
      one_time_fee_inr: 35000,
      billing_cycle: 'monthly',
      scope_summary: 'Account-based LinkedIn ads targeting CTOs/VPs + AI search (GEO) authority pages.',
      deliverables_text: 'ABM campaign setup, 8 technical SEO/GEO articles/mo, monthly attribution report.',
      valid_until: addDaysIso(30),
      sent_at: now,
      accepted_at: now,
      created_by: DEFAULT_LOCAL_ADMIN_ID,
      deleted_at: null,
      created_at: now,
      updated_at: now,
    },
  ];

  tables.client_onboarding_items = [
    {
      id: '77777777-7777-7777-7777-777777777701',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      client_id: '33333333-3333-3333-3333-333333333301',
      category: 'ads',
      item_key: 'meta_business_manager',
      label: 'Meta Business Manager & Ad Account Access',
      status: 'granted',
      account_reference: 'BM-8841203',
      notes: 'Partner access verified',
      updated_by: DEFAULT_LOCAL_ADMIN_ID,
      created_at: now,
      updated_at: now,
    },
    {
      id: '77777777-7777-7777-7777-777777777702',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      client_id: '33333333-3333-3333-3333-333333333301',
      category: 'analytics',
      item_key: 'ga4_property',
      label: 'Google Analytics 4 (GA4) Admin/Editor Access',
      status: 'granted',
      account_reference: 'G-KAV8821',
      notes: 'Conversion events verified',
      updated_by: DEFAULT_LOCAL_ADMIN_ID,
      created_at: now,
      updated_at: now,
    },
    {
      id: '77777777-7777-7777-7777-777777777703',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      client_id: '33333333-3333-3333-3333-333333333301',
      category: 'ads',
      item_key: 'google_ads',
      label: 'Google Ads MCC Link & Billing Verification',
      status: 'requested',
      account_reference: '',
      notes: 'Invite sent to client marketing head',
      updated_by: DEFAULT_LOCAL_ADMIN_ID,
      created_at: now,
      updated_at: now,
    },
    {
      id: '77777777-7777-7777-7777-777777777704',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      client_id: '33333333-3333-3333-3333-333333333301',
      category: 'brand',
      item_key: 'brand_kit',
      label: 'Brand Kit, Logos, Fonts & Tone Guidelines',
      status: 'pending',
      account_reference: '',
      notes: 'Awaiting Drive folder link',
      updated_by: DEFAULT_LOCAL_ADMIN_ID,
      created_at: now,
      updated_at: now,
    },
  ];

  tables.campaigns = [
    {
      id: '44444444-4444-4444-4444-444444444401',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      client_id: '33333333-3333-3333-3333-333333333301',
      channel_id: '22222222-2222-2222-2222-222222222202',
      name: 'Festive D2C Reels & Retargeting',
      objective: 'Direct Inquiries & Orders',
      start_date: '2026-10-01',
      budget_inr: 150000,
      status: 'active',
      deleted_at: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: '44444444-4444-4444-4444-444444444402',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      client_id: '33333333-3333-3333-3333-333333333302',
      channel_id: '22222222-2222-2222-2222-222222222201',
      name: 'Test-Ride Lead Gen Search',
      objective: 'Qualified Test-Ride Bookings',
      start_date: '2026-10-15',
      budget_inr: 220000,
      status: 'active',
      deleted_at: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: '44444444-4444-4444-4444-444444444403',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      client_id: '33333333-3333-3333-3333-333333333303',
      channel_id: '22222222-2222-2222-2222-222222222203',
      name: 'Enterprise SaaS ABM Funnel',
      objective: 'Demo Requests',
      start_date: '2026-11-01',
      budget_inr: 180000,
      status: 'optimization',
      deleted_at: null,
      created_at: now,
      updated_at: now,
    },
  ];

  tables.campaign_metrics = [
    {
      id: '55555555-5555-5555-5555-555555555501',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      client_id: '33333333-3333-3333-3333-333333333301',
      campaign_id: '44444444-4444-4444-4444-444444444401',
      metric_date: '2026-11-01',
      spend_inr: 42000,
      impressions: 185000,
      reach: 142000,
      clicks: 4800,
      engagements: 14200,
      leads_count: 195,
      conversions: 48,
      revenue_attributed_inr: 245000,
      created_at: now,
    },
    {
      id: '55555555-5555-5555-5555-555555555502',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      client_id: '33333333-3333-3333-3333-333333333302',
      campaign_id: '44444444-4444-4444-4444-444444444402',
      metric_date: '2026-11-01',
      spend_inr: 68000,
      impressions: 112000,
      reach: 94000,
      clicks: 6100,
      engagements: 5200,
      leads_count: 260,
      conversions: 62,
      revenue_attributed_inr: 390000,
      created_at: now,
    },
    {
      id: '55555555-5555-5555-5555-555555555503',
      organization_id: DEFAULT_LOCAL_ORG_ID,
      client_id: '33333333-3333-3333-3333-333333333303',
      campaign_id: '44444444-4444-4444-4444-444444444403',
      metric_date: '2026-11-01',
      spend_inr: 54000,
      impressions: 64000,
      reach: 51000,
      clicks: 2250,
      engagements: 3100,
      leads_count: 88,
      conversions: 19,
      revenue_attributed_inr: 285000,
      created_at: now,
    },
  ];

  return {
    version: 1,
    auth_users: [
      {
        id: DEFAULT_LOCAL_ADMIN_ID,
        email: DEFAULT_LOCAL_ADMIN_EMAIL.toLowerCase(),
        password_hash: hashPassword(DEFAULT_LOCAL_ADMIN_PASSWORD),
        user_metadata: { full_name: 'Local Agency Admin' },
        created_at: now,
      },
    ],
    tables,
  };
}

function ensureTables(db: LocalDatabase): LocalDatabase {
  for (const name of ALL_TABLES) {
    if (!Array.isArray(db.tables[name])) {
      db.tables[name] = [];
    }
  }
  if (!Array.isArray(db.auth_users)) {
    db.auth_users = [];
  }
  return db;
}

function persistDb(db: LocalDatabase): void {
  const filePath = getLocalDbPath();
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
  try {
    cachedMtimeMs = fs.statSync(/*turbopackIgnore: true*/ filePath).mtimeMs;
  } catch {
    cachedMtimeMs = Date.now();
  }
  cachedDb = db;
}

export function readLocalDb(): LocalDatabase {
  const filePath = getLocalDbPath();
  if (fs.existsSync(/*turbopackIgnore: true*/ filePath)) {
    const stat = fs.statSync(/*turbopackIgnore: true*/ filePath);
    if (cachedDb && stat.mtimeMs === cachedMtimeMs) {
      return cachedDb;
    }
    try {
      const parsed = JSON.parse(
        fs.readFileSync(/*turbopackIgnore: true*/ filePath, 'utf8')
      ) as LocalDatabase;
      cachedDb = ensureTables(parsed);
      cachedMtimeMs = stat.mtimeMs;
      return cachedDb;
    } catch {
      // Corrupt file fallback: recreate clean seed
    }
  }

  const seeded = createSeedDatabase();
  persistDb(seeded);
  return seeded;
}

export function mutateLocalDb<T>(mutator: (db: LocalDatabase) => T): T {
  const db = readLocalDb();
  const result = mutator(db);
  persistDb(db);
  return result;
}
