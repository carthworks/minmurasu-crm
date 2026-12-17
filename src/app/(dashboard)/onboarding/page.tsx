import { Suspense } from 'react';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import {
  OnboardingManager,
  type OnboardingItemRow,
} from '@/components/ops/onboarding-manager';

async function OnboardingContent() {
  if (!isSupabaseConfigured()) {
    return <OnboardingManager clients={[]} items={[]} />;
  }

  const supabase = await createClient();
  const [{ data: clients }, { data: items }] = await Promise.all([
    supabase
      .from('clients')
      .select('id, name, status')
      .is('deleted_at', null)
      .order('name'),
    supabase
      .from('client_onboarding_items')
      .select('id, client_id, category, item_key, label, status, account_reference, notes')
      .order('category')
      .order('label'),
  ]);

  return (
    <OnboardingManager
      clients={(clients ?? []) as { id: string; name: string; status: string }[]}
      items={(items ?? []) as OnboardingItemRow[]}
    />
  );
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-brand-slate">Loading onboarding checklists...</div>}>
      <OnboardingContent />
    </Suspense>
  );
}
