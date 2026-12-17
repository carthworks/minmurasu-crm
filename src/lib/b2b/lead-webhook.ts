import crypto from 'node:crypto';
import { isUuid, normalizePhone } from '../validation.ts';

export interface NormalizedWebhookLead {
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  interested_service: string | null;
  source: string;
  client_id: string | null;
  budget_inr: number | null;
  expected_deal_value_inr: number | null;
  notes: string | null;
}

function cleanStr(val: unknown, maxLen = 200): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function cleanNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) return val;
  if (typeof val === 'string') {
    const stripped = val.replace(/[^0-9.]/g, '');
    if (!stripped) return null;
    const num = Number(stripped);
    if (Number.isFinite(num) && num >= 0) return num;
  }
  return null;
}

/**
 * Extracts key/value pairs from Meta Lead Ads `field_data` array:
 * [{ name: "full_name", values: ["Ananya"] }, ...]
 */
function extractMetaFieldData(payload: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  const fields = payload.field_data;
  if (!Array.isArray(fields)) return out;
  for (const entry of fields) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as { name?: unknown; values?: unknown };
    const key = typeof rec.name === 'string' ? rec.name.toLowerCase() : '';
    const firstVal = Array.isArray(rec.values) ? rec.values[0] : undefined;
    if (key && typeof firstVal === 'string' && firstVal.trim()) {
      out[key] = firstVal.trim();
    }
  }
  return out;
}

/**
 * Normalizes inbound webhook payloads from Agency Website Forms, LinkedIn Lead Gen,
 * Meta Lead Ads, or n8n/Zapier into a unified CRM lead record.
 */
export function normalizeLeadWebhookPayload(
  payload: Record<string, unknown>
): { ok: true; lead: NormalizedWebhookLead } | { ok: false; error: string } {
  const metaFields = extractMetaFieldData(payload);

  const firstName =
    cleanStr(payload.firstName ?? payload.first_name ?? metaFields.first_name, 80) ?? '';
  const lastName =
    cleanStr(payload.lastName ?? payload.last_name ?? metaFields.last_name, 80) ?? '';
  const combinedName = [firstName, lastName].filter(Boolean).join(' ').trim();

  const rawEmail = cleanStr(
    payload.email ?? payload.emailAddress ?? payload.work_email ?? metaFields.email,
    160
  );
  const email = rawEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)
    ? rawEmail.toLowerCase()
    : null;

  const rawPhone = cleanStr(
    payload.phone ??
      payload.phoneNumber ??
      payload.phone_number ??
      payload.whatsapp ??
      metaFields.phone_number ??
      metaFields.phone,
    40
  );
  const phone = normalizePhone(rawPhone) ?? rawPhone;

  const name =
    cleanStr(payload.name ?? payload.full_name ?? payload.fullName ?? metaFields.full_name, 140) ||
    combinedName ||
    (email ? email.split('@')[0] : null);

  if (!name) {
    return { ok: false, error: 'Lead payload must include a name (or full_name / email).' };
  }

  if (!email && !phone) {
    return { ok: false, error: 'Lead payload must include at least an email or phone number.' };
  }

  const company = cleanStr(
    payload.company ??
      payload.companyName ??
      payload.company_name ??
      metaFields.company_name ??
      metaFields.company,
    140
  );

  const interestedService = cleanStr(
    payload.interested_service ??
      payload.service ??
      payload.campaignName ??
      payload.campaign_name ??
      metaFields.interested_service,
    160
  );

  const rawSource = cleanStr(payload.source ?? payload.platform, 40)?.toLowerCase();
  let source = rawSource || 'website_form';
  if (!rawSource) {
    if (Array.isArray(payload.field_data)) source = 'meta_lead_ads';
    else if ('emailAddress' in payload || 'firstName' in payload) source = 'linkedin_lead_gen';
  }

  const rawClientId = cleanStr(payload.client_id, 64);
  const clientId = rawClientId && isUuid(rawClientId) ? rawClientId : null;

  const budgetInr = cleanNumber(payload.budget_inr ?? payload.budget ?? metaFields.budget);
  const expectedDealValueInr = cleanNumber(
    payload.expected_deal_value_inr ?? payload.deal_value ?? budgetInr
  );

  const notes = cleanStr(
    payload.notes ?? payload.message ?? payload.comments ?? metaFields.message,
    1500
  );

  return {
    ok: true,
    lead: {
      name,
      company,
      email,
      phone,
      interested_service: interestedService,
      source,
      client_id: clientId,
      budget_inr: budgetInr,
      expected_deal_value_inr: expectedDealValueInr,
      notes,
    },
  };
}

export function verifyLeadWebhookSecret(
  providedSecret: string | null | undefined,
  expectedSecret: string | null | undefined
): boolean {
  if (!providedSecret || !expectedSecret) return false;
  const a = Buffer.from(providedSecret.trim(), 'utf8');
  const b = Buffer.from(expectedSecret.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
