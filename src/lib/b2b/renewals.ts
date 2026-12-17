export type RenewalUrgency = 'expired' | 'critical' | 'upcoming' | 'watch' | 'healthy';

export interface RenewalAlert {
  clientId: string;
  clientName: string;
  monthlyRetainerInr: number;
  contractEnd: string;
  daysRemaining: number;
  urgency: RenewalUrgency;
}

export interface OnboardingTemplateItem {
  category: 'ads' | 'analytics' | 'social' | 'web' | 'brand' | 'billing';
  item_key: string;
  label: string;
}

export const DEFAULT_ONBOARDING_ITEMS: OnboardingTemplateItem[] = [
  {
    category: 'ads',
    item_key: 'meta_business_manager',
    label: 'Meta Business Manager & Ad Account Access',
  },
  {
    category: 'ads',
    item_key: 'google_ads',
    label: 'Google Ads MCC Link & Billing Verification',
  },
  {
    category: 'ads',
    item_key: 'linkedin_campaign_manager',
    label: 'LinkedIn Campaign Manager & Company Page Admin',
  },
  {
    category: 'analytics',
    item_key: 'ga4_property',
    label: 'Google Analytics 4 (GA4) Admin/Editor Access',
  },
  {
    category: 'analytics',
    item_key: 'gsc_property',
    label: 'Google Search Console (GSC) Full User Access',
  },
  {
    category: 'analytics',
    item_key: 'gtm_container',
    label: 'Google Tag Manager (GTM) Publish Access',
  },
  {
    category: 'web',
    item_key: 'website_cms_dns',
    label: 'Website CMS (WordPress / Webflow / Shopify) & DNS Access',
  },
  {
    category: 'brand',
    item_key: 'brand_kit',
    label: 'Brand Kit, Logos, Fonts & Creative Guidelines',
  },
  {
    category: 'billing',
    item_key: 'gst_billing_sow',
    label: 'Signed SOW, GSTIN & Primary Billing Contact Confirmed',
  },
];

export function computeDaysUntil(isoDate: string, now = new Date()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return null;
  const target = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(target.getTime())) return null;
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((target.getTime() - todayUtc) / 86_400_000);
}

export function classifyRenewalUrgency(daysRemaining: number): RenewalUrgency {
  if (daysRemaining < 0) return 'expired';
  if (daysRemaining <= 15) return 'critical';
  if (daysRemaining <= 30) return 'upcoming';
  if (daysRemaining <= 60) return 'watch';
  return 'healthy';
}

export function buildRenewalAlerts(
  clients: {
    id: string;
    name: string;
    status: string;
    monthly_retainer_inr: number | null;
    contract_end: string | null;
  }[],
  windowDays = 60,
  now = new Date()
): RenewalAlert[] {
  const alerts: RenewalAlert[] = [];

  for (const c of clients) {
    if (c.status === 'churned' || !c.contract_end) continue;
    const days = computeDaysUntil(c.contract_end, now);
    if (days === null || days > windowDays) continue;

    alerts.push({
      clientId: c.id,
      clientName: c.name,
      monthlyRetainerInr: Number(c.monthly_retainer_inr || 0),
      contractEnd: c.contract_end.slice(0, 10),
      daysRemaining: days,
      urgency: classifyRenewalUrgency(days),
    });
  }

  return alerts.sort((a, b) => a.daysRemaining - b.daysRemaining);
}

export function computeOnboardingProgress(
  items: { status: string }[]
): { granted: number; applicable: number; pct: number } {
  const applicableItems = items.filter((i) => i.status !== 'not_applicable');
  const granted = applicableItems.filter((i) => i.status === 'granted').length;
  const applicable = applicableItems.length;
  const pct = applicable > 0 ? Math.round((granted / applicable) * 100) : 0;
  return { granted, applicable, pct };
}
