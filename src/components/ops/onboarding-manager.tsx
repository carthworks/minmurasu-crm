'use client';

import { useState, useTransition } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  KeyRound,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import {
  addCustomOnboardingItemAction,
  initializeClientOnboardingAction,
  updateOnboardingItemAction,
} from '@/lib/actions/b2b';
import { computeOnboardingProgress } from '@/lib/b2b/renewals';
import { useToast } from '@/components/ui/toast-provider';

export interface OnboardingItemRow {
  id: string;
  client_id: string;
  category: 'ads' | 'analytics' | 'social' | 'web' | 'brand' | 'billing';
  item_key: string;
  label: string;
  status: 'pending' | 'requested' | 'granted' | 'not_applicable';
  account_reference: string | null;
  notes: string | null;
}

interface Props {
  clients: { id: string; name: string; status: string }[];
  items: OnboardingItemRow[];
  /** When embedded inside /clients/[id], pin to a single client and hide the page header */
  fixedClientId?: string;
}

const CATEGORY_LABEL: Record<OnboardingItemRow['category'], string> = {
  ads: 'Paid Ads',
  analytics: 'Analytics & SEO',
  social: 'Social',
  web: 'Website & DNS',
  brand: 'Brand Kit',
  billing: 'Contracts & Billing',
};

const STATUS_STYLE: Record<OnboardingItemRow['status'], string> = {
  pending: 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300',
  requested: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  granted: 'bg-emerald-500/15 text-emerald-700 dark:text-brand-whatsapp',
  not_applicable: 'bg-slate-100 text-slate-400 dark:bg-white/5 dark:text-slate-500',
};

export function OnboardingManager({ clients, items, fixedClientId }: Props) {
  const toast = useToast();
  const [isPending, startTransition] = useTransition();
  const [selectedClientId, setSelectedClientId] = useState<string>(
    fixedClientId ?? clients[0]?.id ?? ''
  );
  const [addOpen, setAddOpen] = useState(false);
  const [draftEdits, setDraftEdits] = useState<
    Record<string, { account_reference: string; notes: string }>
  >({});

  const activeClientId = fixedClientId ?? selectedClientId;
  const clientItems = items.filter((i) => i.client_id === activeClientId);
  const progress = computeOnboardingProgress(clientItems);

  function handleInitialize() {
    if (!activeClientId) return;
    startTransition(async () => {
      const res = await initializeClientOnboardingAction(activeClientId);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success('Standard B2B agency access checklist initialized');
    });
  }

  function handleStatusChange(
    item: OnboardingItemRow,
    nextStatus: OnboardingItemRow['status']
  ) {
    const draft = draftEdits[item.id];
    startTransition(async () => {
      const res = await updateOnboardingItemAction({
        id: item.id,
        status: nextStatus,
        account_reference: draft?.account_reference ?? item.account_reference ?? '',
        notes: draft?.notes ?? item.notes ?? '',
        clientId: item.client_id,
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(`Updated "${item.label}" → ${nextStatus.replace('_', ' ')}`);
    });
  }

  function handleSaveDetails(item: OnboardingItemRow) {
    const draft = draftEdits[item.id];
    if (!draft) return;
    startTransition(async () => {
      const res = await updateOnboardingItemAction({
        id: item.id,
        status: item.status,
        account_reference: draft.account_reference,
        notes: draft.notes,
        clientId: item.client_id,
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success('Saved account reference & notes');
    });
  }

  function handleAddCustom(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    formData.set('client_id', activeClientId);
    startTransition(async () => {
      const res = await addCustomOnboardingItemAction(formData);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success('Added custom onboarding item');
      setAddOpen(false);
    });
  }

  return (
    <div className="space-y-5">
      {!fixedClientId && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-extrabold text-brand-navy dark:text-white">
              Client Onboarding &amp; Access Checklist
            </h1>
            <p className="text-sm text-brand-slate dark:text-slate-300 mt-0.5">
              Track Meta BM, Google Ads, GA4, GSC, LinkedIn, Website CMS, and Brand Kit access per B2B client.
            </p>
          </div>
        </div>
      )}

      {/* Client Picker + Progress Bar */}
      <div className="bg-white dark:bg-brand-navy rounded-2xl border border-slate-200/80 dark:border-white/10 p-5 card-shadow space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {!fixedClientId && (
              <select
                value={selectedClientId}
                onChange={(e) => setSelectedClientId(e.target.value)}
                aria-label="Select client"
                className="rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark px-3.5 py-2 text-xs font-semibold text-brand-navy dark:text-white"
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}

            <div className="inline-flex items-center gap-2 text-xs">
              <ClipboardCheck className="h-4 w-4 text-brand-blue" />
              <span className="font-semibold text-brand-navy dark:text-white">
                {progress.granted} / {progress.applicable} Access Items Granted ({progress.pct}%)
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!activeClientId || isPending}
              onClick={handleInitialize}
              className="inline-flex items-center gap-1.5 rounded-xl border border-brand-blue/35 bg-brand-blue/10 hover:bg-brand-blue/18 px-3 py-1.5 text-xs font-semibold text-brand-blue transition disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Load Standard B2B Checklist
            </button>
            <button
              type="button"
              disabled={!activeClientId}
              onClick={() => setAddOpen(true)}
              className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Custom Item
            </button>
          </div>
        </div>

        {/* Progress Track */}
        <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${progress.pct}%` }}
          />
        </div>
      </div>

      {/* Checklist Items */}
      {!activeClientId ? (
        <div className="bg-white dark:bg-brand-navy rounded-2xl border border-slate-200/80 dark:border-white/10 p-10 text-center text-xs text-slate-400">
          Add a client first to start tracking onboarding and platform access.
        </div>
      ) : clientItems.length === 0 ? (
        <div className="bg-white dark:bg-brand-navy rounded-2xl border border-slate-200/80 dark:border-white/10 p-10 text-center space-y-3">
          <KeyRound className="h-6 w-6 text-brand-blue mx-auto" />
          <p className="text-sm font-semibold text-brand-navy dark:text-white">
            No onboarding checklist initialized for this client yet
          </p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Click &ldquo;Load Standard B2B Checklist&rdquo; to instantly create tracking items for Meta BM, Google Ads, LinkedIn, GA4, GSC, GTM, CMS/DNS, Brand Kit, and SOW/GSTIN.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {clientItems.map((item) => {
            const draft = draftEdits[item.id] ?? {
              account_reference: item.account_reference ?? '',
              notes: item.notes ?? '',
            };
            const isDirty =
              draft.account_reference !== (item.account_reference ?? '') ||
              draft.notes !== (item.notes ?? '');

            return (
              <div
                key={item.id}
                className="bg-white dark:bg-brand-navy rounded-2xl border border-slate-200/80 dark:border-white/10 p-4 card-shadow flex flex-col lg:flex-row lg:items-center gap-3 justify-between"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.status === 'granted' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    ) : (
                      <Clock className="h-4 w-4 text-amber-500 shrink-0" />
                    )}
                    <span className="font-semibold text-xs sm:text-sm text-brand-navy dark:text-white">
                      {item.label}
                    </span>
                    <span className="rounded-md bg-slate-100 dark:bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-300">
                      {CATEGORY_LABEL[item.category]}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1.5">
                    <input
                      type="text"
                      value={draft.account_reference}
                      onChange={(e) =>
                        setDraftEdits((prev) => ({
                          ...prev,
                          [item.id]: { ...draft, account_reference: e.target.value },
                        }))
                      }
                      placeholder="Account / Property ID (e.g. BM-123, G-XXXX)"
                      className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-brand-navy-dark px-2.5 py-1.5 text-xs"
                    />
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={draft.notes}
                        onChange={(e) =>
                          setDraftEdits((prev) => ({
                            ...prev,
                            [item.id]: { ...draft, notes: e.target.value },
                          }))
                        }
                        placeholder="Access notes or owner email..."
                        className="flex-1 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-brand-navy-dark px-2.5 py-1.5 text-xs"
                      />
                      {isDirty && (
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => handleSaveDetails(item)}
                          className="rounded-lg bg-brand-blue text-white px-2.5 py-1.5 text-[11px] font-semibold shrink-0 cursor-pointer"
                        >
                          Save
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {(['pending', 'requested', 'granted', 'not_applicable'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={isPending}
                      onClick={() => handleStatusChange(item, st)}
                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold capitalize transition cursor-pointer ${
                        item.status === st
                          ? STATUS_STYLE[st] + ' ring-1 ring-current'
                          : 'bg-slate-50 dark:bg-white/5 text-slate-400 hover:text-brand-navy dark:hover:text-white'
                      }`}
                    >
                      {st === 'not_applicable' ? 'N/A' : st}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Custom Item Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-brand-navy rounded-2xl border border-slate-200 dark:border-white/15 shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-brand-navy dark:text-white">
                Add Custom Access / Onboarding Item
              </h3>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleAddCustom} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Item Label *</label>
                <input
                  name="label"
                  required
                  placeholder="e.g., HubSpot CRM Partner Seat / Shopify Staff Access"
                  className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Category</label>
                <select
                  name="category"
                  defaultValue="web"
                  className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark px-3 py-2"
                >
                  <option value="ads">Paid Ads</option>
                  <option value="analytics">Analytics &amp; SEO</option>
                  <option value="social">Social</option>
                  <option value="web">Website &amp; DNS</option>
                  <option value="brand">Brand Kit</option>
                  <option value="billing">Contracts &amp; Billing</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Account / Property ID</label>
                <input
                  name="account_reference"
                  placeholder="Optional reference ID"
                  className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Notes</label>
                <input
                  name="notes"
                  placeholder="Optional notes"
                  className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark px-3 py-2"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="rounded-xl border border-slate-200 dark:border-white/15 px-4 py-2 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="btn-brand-primary rounded-xl px-4 py-2 font-semibold cursor-pointer"
                >
                  {isPending ? 'Adding...' : 'Add Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
