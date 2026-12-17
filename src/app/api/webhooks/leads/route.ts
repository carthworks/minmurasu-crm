import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { getCurrentUserContext } from '@/lib/auth/session';
import { isAgencyStaffRole } from '@/lib/auth/rbac';
import {
  normalizeLeadWebhookPayload,
  verifyLeadWebhookSecret,
} from '@/lib/b2b/lead-webhook';

const MAX_BODY_BYTES = 250_000;

function extractProvidedSecret(request: Request): string | null {
  const headerSecret = request.headers.get('x-webhook-secret');
  if (headerSecret) return headerSecret;
  const authHeader = request.headers.get('authorization');
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^Bearer\s+/i, '').trim();
  }
  return null;
}

export async function POST(request: Request) {
  const configuredSecret = process.env.LEAD_WEBHOOK_SECRET;
  const providedSecret = extractProvidedSecret(request);

  // Allow either a valid webhook secret OR an authenticated agency staff session (for in-app Test Webhook)
  let authorized = false;
  let staffOrgId: string | null = null;
  let staffUserId: string | null = null;

  if (configuredSecret && verifyLeadWebhookSecret(providedSecret, configuredSecret)) {
    authorized = true;
  } else {
    const ctx = await getCurrentUserContext();
    if (ctx && isAgencyStaffRole(ctx.role)) {
      authorized = true;
      staffOrgId = ctx.organizationId;
      staffUserId = ctx.userId;
    }
  }

  if (!authorized) {
    if (!configuredSecret) {
      return NextResponse.json(
        { error: 'LEAD_WEBHOOK_SECRET is not configured on the server.' },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: 'Invalid or missing webhook secret.' }, { status: 401 });
  }

  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
  }

  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
  }

  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'Payload must be a JSON object' }, { status: 400 });
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const normalized = normalizeLeadWebhookPayload(payload);
  if (!normalized.ok) {
    return NextResponse.json({ error: normalized.error }, { status: 400 });
  }

  const adminBundle = await createAdminClient();
  if (!adminBundle) {
    return NextResponse.json({ error: 'Database unavailable' }, { status: 503 });
  }

  const { client: admin, isLocal } = adminBundle;
  const storageMode = isLocal ? 'local-fallback' : 'supabase';

  // Resolve target organization
  let organizationId = staffOrgId;
  if (!organizationId) {
    const { data: org } = await admin
      .from('organizations')
      .select('id')
      .is('deleted_at', null)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    organizationId = org?.id ?? null;
  }

  if (!organizationId) {
    return NextResponse.json({ error: 'No workspace organization initialized.' }, { status: 503 });
  }

  const lead = normalized.lead;

  // Deduplication check by email or phone within the organization
  let existingLeadId: string | null = null;
  if (lead.email) {
    const { data } = await admin
      .from('leads')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('email', lead.email)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle();
    if (data?.id) existingLeadId = data.id;
  }
  if (!existingLeadId && lead.phone) {
    const { data } = await admin
      .from('leads')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('phone', lead.phone)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle();
    if (data?.id) existingLeadId = data.id;
  }

  if (existingLeadId) {
    await admin.from('lead_activities').insert({
      organization_id: organizationId,
      lead_id: existingLeadId,
      actor_id: staffUserId,
      activity_type: 'webhook_resubmission',
      summary: `Inbound ${lead.source} inquiry matched existing lead${lead.notes ? `: ${lead.notes.slice(0, 120)}` : ''}`,
    });

    await admin.from('lead_webhook_events').insert({
      organization_id: organizationId,
      source: lead.source,
      status: 'duplicate_logged',
      lead_id: existingLeadId,
      payload,
      received_at: new Date().toISOString(),
    });

    return NextResponse.json({
      received: true,
      deduplicated: true,
      leadId: existingLeadId,
      source: lead.source,
      storageMode,
    });
  }

  const { data: created, error: insertErr } = await admin
    .from('leads')
    .insert({
      organization_id: organizationId,
      client_id: lead.client_id,
      name: lead.name,
      company: lead.company,
      email: lead.email,
      phone: lead.phone,
      interested_service: lead.interested_service,
      source: lead.source,
      lead_score: 65,
      budget_inr: lead.budget_inr,
      expected_deal_value_inr: lead.expected_deal_value_inr,
      stage: 'new',
      notes: lead.notes,
    })
    .select('id')
    .single();

  if (insertErr || !created) {
    await admin.from('lead_webhook_events').insert({
      organization_id: organizationId,
      source: lead.source,
      status: 'rejected',
      payload,
      error_message: insertErr?.message ?? 'Insert failed',
      received_at: new Date().toISOString(),
    });
    return NextResponse.json({ error: 'Failed to store inbound lead' }, { status: 500 });
  }

  await Promise.all([
    admin.from('lead_activities').insert({
      organization_id: organizationId,
      lead_id: created.id,
      actor_id: staffUserId,
      activity_type: 'inbound_webhook',
      summary: `Captured automatically via ${lead.source}`,
    }),
    admin.from('lead_webhook_events').insert({
      organization_id: organizationId,
      source: lead.source,
      status: 'created',
      lead_id: created.id,
      payload,
      received_at: new Date().toISOString(),
    }),
  ]);

  return NextResponse.json(
    {
      received: true,
      deduplicated: false,
      leadId: created.id,
      source: lead.source,
      storageMode,
    },
    { status: 201 }
  );
}
