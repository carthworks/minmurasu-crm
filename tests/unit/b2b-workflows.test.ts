import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRenewalAlerts,
  computeOnboardingProgress,
  DEFAULT_ONBOARDING_ITEMS,
} from '../../src/lib/b2b/renewals.ts';
import {
  normalizeLeadWebhookPayload,
  verifyLeadWebhookSecret,
} from '../../src/lib/b2b/lead-webhook.ts';

test('buildRenewalAlerts classifies urgency, sorts soonest first, and ignores churned/distant contracts', () => {
  const fixedNow = new Date('2026-12-01T00:00:00Z');
  const alerts = buildRenewalAlerts(
    [
      { id: 'c1', name: 'Healthy Co', status: 'active', monthly_retainer_inr: 100000, contract_end: '2027-06-01' },
      { id: 'c2', name: 'Churned Co', status: 'churned', monthly_retainer_inr: 50000, contract_end: '2026-12-05' },
      { id: 'c3', name: 'Watch Co', status: 'active', monthly_retainer_inr: 80000, contract_end: '2027-01-15' },
      { id: 'c4', name: 'Critical Co', status: 'active', monthly_retainer_inr: 120000, contract_end: '2026-12-10' },
      { id: 'c5', name: 'Expired Co', status: 'active', monthly_retainer_inr: 90000, contract_end: '2026-11-25' },
    ],
    60,
    fixedNow
  );

  assert.equal(alerts.length, 3);
  assert.equal(alerts[0].clientId, 'c5');
  assert.equal(alerts[0].urgency, 'expired');
  assert.equal(alerts[1].clientId, 'c4');
  assert.equal(alerts[1].urgency, 'critical');
  assert.equal(alerts[2].clientId, 'c3');
  assert.equal(alerts[2].urgency, 'watch');
});

test('computeOnboardingProgress excludes not_applicable items and DEFAULT_ONBOARDING_ITEMS covers core B2B stack', () => {
  const keys = DEFAULT_ONBOARDING_ITEMS.map((i) => i.item_key);
  assert.ok(keys.includes('meta_business_manager'));
  assert.ok(keys.includes('google_ads'));
  assert.ok(keys.includes('ga4_property'));
  assert.ok(keys.includes('gsc_property'));
  assert.ok(keys.includes('linkedin_campaign_manager'));
  assert.ok(keys.includes('website_cms_dns'));
  assert.ok(keys.includes('brand_kit'));

  const prog = computeOnboardingProgress([
    { status: 'granted' },
    { status: 'granted' },
    { status: 'pending' },
    { status: 'requested' },
    { status: 'not_applicable' },
  ]);
  assert.deepEqual(prog, { granted: 2, applicable: 4, pct: 50 });
});

test('normalizeLeadWebhookPayload parses Website, LinkedIn, Meta Lead Ads, and rejects incomplete payloads', () => {
  const linkedin = normalizeLeadWebhookPayload({
    firstName: 'Divya',
    lastName: 'Krishnan',
    emailAddress: 'Divya@CloudScale.example',
    phoneNumber: '+91 99002 33445',
    companyName: 'CloudScale SaaS',
    campaignName: 'Enterprise ABM',
  });
  assert.equal(linkedin.ok, true);
  if (linkedin.ok) {
    assert.equal(linkedin.lead.name, 'Divya Krishnan');
    assert.equal(linkedin.lead.email, 'divya@cloudscale.example');
    assert.equal(linkedin.lead.source, 'linkedin_lead_gen');
    assert.equal(linkedin.lead.company, 'CloudScale SaaS');
  }

  const meta = normalizeLeadWebhookPayload({
    field_data: [
      { name: 'full_name', values: ['Rohan Verma'] },
      { name: 'email', values: ['rohan@verma.example'] },
      { name: 'phone_number', values: ['9820155667'] },
      { name: 'company_name', values: ['Verma EV'] },
    ],
  });
  assert.equal(meta.ok, true);
  if (meta.ok) {
    assert.equal(meta.lead.name, 'Rohan Verma');
    assert.equal(meta.lead.source, 'meta_lead_ads');
    assert.equal(meta.lead.phone, '+919820155667');
  }

  const missingContact = normalizeLeadWebhookPayload({ name: 'No Contact' });
  assert.equal(missingContact.ok, false);
});

test('verifyLeadWebhookSecret validates exact matches and rejects mismatches', () => {
  assert.equal(verifyLeadWebhookSecret('secret-123', 'secret-123'), true);
  assert.equal(verifyLeadWebhookSecret('secret-124', 'secret-123'), false);
  assert.equal(verifyLeadWebhookSecret(null, 'secret-123'), false);
  assert.equal(verifyLeadWebhookSecret('secret-123', undefined), false);
});
