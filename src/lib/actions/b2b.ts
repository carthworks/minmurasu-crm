'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUserContext } from '@/lib/auth/session';
import { canManageLeads, isAgencyStaffRole } from '@/lib/auth/rbac';
import { toUserError } from '@/lib/errors';
import { isUuid } from '@/lib/validation';
import { DEFAULT_ONBOARDING_ITEMS } from '@/lib/b2b/renewals';

const uuidField = (msg = 'Invalid ID') =>
  z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, msg);

const proposalSchema = z.object({
  title: z.string().trim().min(3, 'Proposal title is required').max(160),
  proposal_type: z.enum(['proposal', 'quote', 'sow', 'renewal']).default('proposal'),
  client_id: uuidField().optional().or(z.literal('')),
  lead_id: uuidField().optional().or(z.literal('')),
  monthly_retainer_inr: z.coerce.number().min(0).default(0),
  one_time_fee_inr: z.coerce.number().min(0).default(0),
  billing_cycle: z.enum(['monthly', 'quarterly', 'one_time']).default('monthly'),
  scope_summary: z.string().trim().max(2000).optional(),
  deliverables_text: z.string().trim().max(2000).optional(),
  valid_until: z.string().optional(),
  status: z.enum(['draft', 'sent', 'viewed', 'accepted', 'declined', 'expired']).default('draft'),
});

const onboardingUpdateSchema = z.object({
  id: uuidField('Invalid checklist item ID'),
  status: z.enum(['pending', 'requested', 'granted', 'not_applicable']),
  account_reference: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(500).optional(),
});

const customOnboardingSchema = z.object({
  client_id: uuidField('Select a valid client'),
  category: z.enum(['ads', 'analytics', 'social', 'web', 'brand', 'billing']).default('ads'),
  label: z.string().trim().min(3, 'Checklist item label is required').max(160),
  account_reference: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(500).optional(),
});

export async function createProposalAction(formData: FormData) {
  const ctx = await getCurrentUserContext();
  if (!ctx || !canManageLeads(ctx.role)) {
    return { error: 'Unauthorized: sales or admin access required to create proposals.' };
  }

  const parsed = proposalSchema.safeParse({
    title: formData.get('title'),
    proposal_type: formData.get('proposal_type') || 'proposal',
    client_id: formData.get('client_id') || '',
    lead_id: formData.get('lead_id') || '',
    monthly_retainer_inr: formData.get('monthly_retainer_inr') || 0,
    one_time_fee_inr: formData.get('one_time_fee_inr') || 0,
    billing_cycle: formData.get('billing_cycle') || 'monthly',
    scope_summary: formData.get('scope_summary') || undefined,
    deliverables_text: formData.get('deliverables_text') || undefined,
    valid_until: formData.get('valid_until') || undefined,
    status: formData.get('status') || 'draft',
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid proposal data.' };
  }

  if (!parsed.data.client_id && !parsed.data.lead_id) {
    return { error: 'Link the proposal to either an existing Client or a Lead.' };
  }

  const prefixMap = {
    proposal: 'PROP',
    quote: 'QUO',
    sow: 'SOW',
    renewal: 'REN',
  } as const;
  const year = new Date().getFullYear();
  const suffix = String(Math.floor(100 + Math.random() * 900));
  const proposalNumber = `${prefixMap[parsed.data.proposal_type]}-${year}-${suffix}`;
  const now = new Date().toISOString();

  const supabase = await createClient();
  const { error } = await supabase.from('proposals').insert({
    organization_id: ctx.organizationId,
    client_id: parsed.data.client_id || null,
    lead_id: parsed.data.lead_id || null,
    proposal_number: proposalNumber,
    title: parsed.data.title,
    proposal_type: parsed.data.proposal_type,
    status: parsed.data.status,
    monthly_retainer_inr: parsed.data.monthly_retainer_inr,
    one_time_fee_inr: parsed.data.one_time_fee_inr,
    billing_cycle: parsed.data.billing_cycle,
    scope_summary: parsed.data.scope_summary ?? null,
    deliverables_text: parsed.data.deliverables_text ?? null,
    valid_until: parsed.data.valid_until || null,
    sent_at: parsed.data.status === 'sent' ? now : null,
    accepted_at: parsed.data.status === 'accepted' ? now : null,
    created_by: ctx.userId,
  });

  if (error) return { error: toUserError(error, 'createProposal') };

  await supabase.from('audit_logs').insert({
    organization_id: ctx.organizationId,
    actor_id: ctx.userId,
    action: 'proposal.created',
    entity_type: 'proposal',
    entity_id: parsed.data.client_id || parsed.data.lead_id || ctx.organizationId,
    details: { proposal_number: proposalNumber, title: parsed.data.title },
  });

  revalidatePath('/proposals');
  if (parsed.data.client_id) revalidatePath(`/clients/${parsed.data.client_id}`);
  return { success: true, proposalNumber };
}

export async function updateProposalStatusAction(
  proposalId: string,
  status: 'draft' | 'sent' | 'viewed' | 'accepted' | 'declined' | 'expired',
  extendContractMonths?: number
) {
  const ctx = await getCurrentUserContext();
  if (!ctx || !canManageLeads(ctx.role)) {
    return { error: 'Unauthorized' };
  }

  if (!isUuid(proposalId)) return { error: 'Invalid proposal ID.' };

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from('proposals')
    .select('id, client_id, proposal_type, monthly_retainer_inr')
    .eq('id', proposalId)
    .maybeSingle();

  if (!existing) return { error: 'Proposal not found.' };

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status };
  if (status === 'sent') patch.sent_at = now;
  if (status === 'accepted') patch.accepted_at = now;

  const { error } = await supabase.from('proposals').update(patch).eq('id', proposalId);
  if (error) return { error: toUserError(error, 'updateProposalStatus') };

  // When a renewal/SOW for an existing client is accepted, extend their contract_end date
  if (status === 'accepted' && existing.client_id && extendContractMonths && extendContractMonths > 0) {
    const { data: client } = await supabase
      .from('clients')
      .select('contract_end')
      .eq('id', existing.client_id)
      .maybeSingle();

    const baseDate =
      client?.contract_end && new Date(client.contract_end) > new Date()
        ? new Date(client.contract_end)
        : new Date();
    baseDate.setMonth(baseDate.getMonth() + extendContractMonths);
    const nextEnd = baseDate.toISOString().slice(0, 10);

    const clientPatch: Record<string, unknown> = { contract_end: nextEnd, status: 'active' };
    if (Number(existing.monthly_retainer_inr || 0) > 0) {
      clientPatch.monthly_retainer_inr = Number(existing.monthly_retainer_inr);
    }

    await supabase.from('clients').update(clientPatch).eq('id', existing.client_id);
  }

  revalidatePath('/proposals');
  revalidatePath('/');
  if (existing.client_id) revalidatePath(`/clients/${existing.client_id}`);
  return { success: true };
}

export async function deleteProposalAction(proposalId: string) {
  const ctx = await getCurrentUserContext();
  if (!ctx || !canManageLeads(ctx.role)) {
    return { error: 'Unauthorized' };
  }
  if (!isUuid(proposalId)) return { error: 'Invalid proposal ID.' };

  const supabase = await createClient();
  const { error } = await supabase
    .from('proposals')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', proposalId);

  if (error) return { error: toUserError(error, 'deleteProposal') };

  revalidatePath('/proposals');
  return { success: true };
}

export async function initializeClientOnboardingAction(clientId: string) {
  const ctx = await getCurrentUserContext();
  if (!ctx || !isAgencyStaffRole(ctx.role)) {
    return { error: 'Unauthorized: agency staff access required.' };
  }
  if (!isUuid(clientId)) return { error: 'Invalid client ID.' };

  const supabase = await createClient();
  const rows = DEFAULT_ONBOARDING_ITEMS.map((item) => ({
    organization_id: ctx.organizationId,
    client_id: clientId,
    category: item.category,
    item_key: item.item_key,
    label: item.label,
    status: 'pending',
    updated_by: ctx.userId,
  }));

  const { error } = await supabase
    .from('client_onboarding_items')
    .upsert(rows, { onConflict: 'client_id,item_key' });

  if (error) return { error: toUserError(error, 'initializeOnboarding') };

  revalidatePath('/onboarding');
  revalidatePath(`/clients/${clientId}`);
  return { success: true };
}

export async function updateOnboardingItemAction(input: {
  id: string;
  status: 'pending' | 'requested' | 'granted' | 'not_applicable';
  account_reference?: string;
  notes?: string;
  clientId?: string;
}) {
  const ctx = await getCurrentUserContext();
  if (!ctx || !isAgencyStaffRole(ctx.role)) {
    return { error: 'Unauthorized: agency staff access required.' };
  }

  const parsed = onboardingUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid onboarding update.' };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('client_onboarding_items')
    .update({
      status: parsed.data.status,
      account_reference: parsed.data.account_reference ?? null,
      notes: parsed.data.notes ?? null,
      updated_by: ctx.userId,
    })
    .eq('id', parsed.data.id);

  if (error) return { error: toUserError(error, 'updateOnboardingItem') };

  revalidatePath('/onboarding');
  if (input.clientId && isUuid(input.clientId)) {
    revalidatePath(`/clients/${input.clientId}`);
  }
  return { success: true };
}

export async function addCustomOnboardingItemAction(formData: FormData) {
  const ctx = await getCurrentUserContext();
  if (!ctx || !isAgencyStaffRole(ctx.role)) {
    return { error: 'Unauthorized: agency staff access required.' };
  }

  const parsed = customOnboardingSchema.safeParse({
    client_id: formData.get('client_id'),
    category: formData.get('category') || 'ads',
    label: formData.get('label'),
    account_reference: formData.get('account_reference') || undefined,
    notes: formData.get('notes') || undefined,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid checklist item.' };
  }

  const slug = parsed.data.label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48);
  const itemKey = `custom_${slug}_${Date.now().toString(36)}`;

  const supabase = await createClient();
  const { error } = await supabase.from('client_onboarding_items').insert({
    organization_id: ctx.organizationId,
    client_id: parsed.data.client_id,
    category: parsed.data.category,
    item_key: itemKey,
    label: parsed.data.label,
    status: 'pending',
    account_reference: parsed.data.account_reference ?? null,
    notes: parsed.data.notes ?? null,
    updated_by: ctx.userId,
  });

  if (error) return { error: toUserError(error, 'addCustomOnboardingItem') };

  revalidatePath('/onboarding');
  revalidatePath(`/clients/${parsed.data.client_id}`);
  return { success: true };
}
