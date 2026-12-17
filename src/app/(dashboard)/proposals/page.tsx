import { Suspense } from 'react';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { ProposalsManager, type ProposalRow } from '@/components/crm/proposals-manager';
import { buildRenewalAlerts } from '@/lib/b2b/renewals';

async function ProposalsContent() {
  if (!isSupabaseConfigured()) {
    return <ProposalsManager proposals={[]} renewalAlerts={[]} clients={[]} leads={[]} />;
  }

  const supabase = await createClient();
  const [{ data: proposals }, { data: clients }, { data: leads }] = await Promise.all([
    supabase
      .from('proposals')
      .select(
        'id, proposal_number, title, proposal_type, status, monthly_retainer_inr, one_time_fee_inr, billing_cycle, scope_summary, deliverables_text, valid_until, client_id, lead_id, clients(name), leads(name)'
      )
      .is('deleted_at', null)
      .order('created_at', { ascending: false }),
    supabase
      .from('clients')
      .select('id, name, status, monthly_retainer_inr, contract_end')
      .is('deleted_at', null)
      .order('name'),
    supabase
      .from('leads')
      .select('id, name, company')
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(100),
  ]);

  const clientList = (clients ?? []) as {
    id: string;
    name: string;
    status: string;
    monthly_retainer_inr: number;
    contract_end: string | null;
  }[];

  const renewalAlerts = buildRenewalAlerts(clientList, 60);

  return (
    <ProposalsManager
      proposals={(proposals ?? []) as unknown as ProposalRow[]}
      renewalAlerts={renewalAlerts}
      clients={clientList}
      leads={(leads ?? []) as { id: string; name: string; company: string | null }[]}
    />
  );
}

export default function ProposalsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-brand-slate">Loading proposals &amp; renewals...</div>}>
      <ProposalsContent />
    </Suspense>
  );
}
