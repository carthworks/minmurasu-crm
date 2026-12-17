'use client';

import { useState } from 'react';
import { Check, Copy, Send, Webhook } from 'lucide-react';
import { useToast } from '@/components/ui/toast-provider';

interface WebhookEventRow {
  id: string;
  source: string;
  status: string;
  lead_id: string | null;
  received_at: string;
}

interface Props {
  secretConfigured: boolean;
  appUrl: string;
  recentEvents: WebhookEventRow[];
}

const SAMPLE_PAYLOADS = {
  website: {
    label: 'Website Form',
    body: {
      source: 'website_form',
      name: 'Arjun Natarajan',
      company: 'Apex Precision Tech',
      email: 'arjun@apexprecision.example',
      phone: '+91 98401 11223',
      interested_service: 'B2B SEO & LinkedIn ABM',
      budget_inr: 150000,
      notes: 'Looking for Q2 B2B pipeline generation.',
    },
  },
  linkedin: {
    label: 'LinkedIn Lead Gen',
    body: {
      source: 'linkedin_lead_gen',
      firstName: 'Divya',
      lastName: 'Krishnan',
      emailAddress: 'divya@cloudscale.example',
      phoneNumber: '+91 99002 33445',
      companyName: 'CloudScale SaaS',
      campaignName: 'Enterprise CTO ABM Q1',
    },
  },
  meta: {
    label: 'Meta Lead Ads',
    body: {
      source: 'meta_lead_ads',
      field_data: [
        { name: 'full_name', values: ['Rohan Verma'] },
        { name: 'email', values: ['rohan@vermamotors.example'] },
        { name: 'phone_number', values: ['+91 98201 55667'] },
        { name: 'company_name', values: ['Verma Industrial EV'] },
      ],
    },
  },
  n8n: {
    label: 'n8n / Zapier',
    body: {
      source: 'n8n_automation',
      name: 'Priya Menon',
      company: 'FinEdge Analytics',
      email: 'priya@finedge.example',
      interested_service: 'Performance Marketing + GEO',
      expected_deal_value_inr: 180000,
    },
  },
} as const;

type SourceKey = keyof typeof SAMPLE_PAYLOADS;

export function LeadWebhookPanel({ secretConfigured, appUrl, recentEvents }: Props) {
  const toast = useToast();
  const [selectedSource, setSelectedSource] = useState<SourceKey>('website');
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  const [lastResult, setLastResult] = useState<string | null>(null);

  const endpointUrl = `${appUrl.replace(/\/$/, '')}/api/webhooks/leads`;

  function handleCopy() {
    navigator.clipboard?.writeText(endpointUrl).catch(() => {});
    setCopied(true);
    toast.info('Webhook URL copied');
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleTestWebhook() {
    setSending(true);
    setLastResult(null);
    try {
      const sample = SAMPLE_PAYLOADS[selectedSource].body;
      const res = await fetch('/api/webhooks/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sample),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        leadId?: string;
        deduplicated?: boolean;
        storageMode?: string;
      };
      if (!res.ok) {
        toast.error(json.error ?? 'Test webhook failed');
        setLastResult(`Error: ${json.error ?? res.statusText}`);
        return;
      }
      const msg = json.deduplicated
        ? `Matched existing lead (${json.leadId?.slice(0, 8)}) — activity logged (${json.storageMode})`
        : `Created new lead (${json.leadId?.slice(0, 8)}) in /leads (${json.storageMode})`;
      toast.success(msg);
      setLastResult(msg);
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="bg-white dark:bg-brand-navy rounded-2xl border border-slate-200/80 dark:border-white/10 p-6 card-shadow space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="h-9 w-9 rounded-xl bg-brand-orange/12 text-brand-orange flex items-center justify-center shrink-0">
            <Webhook className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-brand-navy dark:text-white">
              Inbound Lead Capture Webhook
            </h2>
            <p className="text-xs text-brand-slate dark:text-slate-300 mt-0.5">
              Auto-ingest leads from Website Forms, LinkedIn Lead Gen, Meta Lead Ads, or n8n directly into <code>/leads</code> with automatic deduplication.
            </p>
          </div>
        </div>

        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold self-start ${
            secretConfigured
              ? 'bg-emerald-500/10 text-emerald-600 dark:text-brand-whatsapp'
              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
          }`}
        >
          {secretConfigured ? 'Secret Configured' : 'Set LEAD_WEBHOOK_SECRET'}
        </span>
      </div>

      {/* Endpoint bar */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="flex-1 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark px-3.5 py-2 text-xs font-mono truncate">
          POST {endpointUrl}
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/15 px-3.5 py-2 text-xs font-semibold hover:border-brand-blue cursor-pointer"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
          Copy URL
        </button>
        <button
          type="button"
          disabled={sending}
          onClick={handleTestWebhook}
          className="btn-brand-primary inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs disabled:opacity-60 cursor-pointer"
        >
          <Send className="h-3.5 w-3.5" />
          {sending ? 'Sending...' : 'Send Test Lead'}
        </button>
      </div>

      {lastResult && (
        <p className="text-xs font-medium text-emerald-600 dark:text-brand-whatsapp bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3 py-2">
          {lastResult}
        </p>
      )}

      {/* Source Tabs + Sample Payload */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(SAMPLE_PAYLOADS) as SourceKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedSource(key)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                  selectedSource === key
                    ? 'bg-brand-navy text-white dark:bg-brand-orange'
                    : 'bg-slate-100 dark:bg-white/10 text-brand-slate dark:text-slate-300'
                }`}
              >
                {SAMPLE_PAYLOADS[key].label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-slate-400">
            Header: <code>x-webhook-secret: &lt;LEAD_WEBHOOK_SECRET&gt;</code>
          </span>
        </div>

        <pre className="rounded-xl bg-slate-950 text-slate-100 p-3.5 text-[11px] overflow-x-auto leading-relaxed">
          {JSON.stringify(SAMPLE_PAYLOADS[selectedSource].body, null, 2)}
        </pre>
      </div>

      {/* Recent Ingestions */}
      {recentEvents.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-white/10">
          <p className="text-xs font-bold text-brand-navy dark:text-white">
            Recent Webhook Events ({recentEvents.length})
          </p>
          <ul className="divide-y divide-slate-100 dark:divide-white/10 text-xs">
            {recentEvents.map((ev) => (
              <li key={ev.id} className="py-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{ev.source}</span>
                  <span className="rounded-full bg-slate-100 dark:bg-white/10 px-2 py-0.5 text-[10px] font-semibold">
                    {ev.status}
                  </span>
                </div>
                <span className="text-[11px] text-slate-400">
                  {new Date(ev.received_at).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
