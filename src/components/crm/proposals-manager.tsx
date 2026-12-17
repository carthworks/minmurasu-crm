'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  FileSignature,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  createProposalAction,
  deleteProposalAction,
  updateProposalStatusAction,
} from '@/lib/actions/b2b';
import type { RenewalAlert } from '@/lib/b2b/renewals';
import { useToast } from '@/components/ui/toast-provider';
import { formatINR } from '@/lib/utils';

export interface ProposalRow {
  id: string;
  proposal_number: string;
  title: string;
  proposal_type: 'proposal' | 'quote' | 'sow' | 'renewal';
  status: 'draft' | 'sent' | 'viewed' | 'accepted' | 'declined' | 'expired';
  monthly_retainer_inr: number;
  one_time_fee_inr: number;
  billing_cycle: string;
  scope_summary: string | null;
  deliverables_text: string | null;
  valid_until: string | null;
  client_id: string | null;
  lead_id: string | null;
  clients?: { name: string } | null;
  leads?: { name: string } | null;
}

interface Props {
  proposals: ProposalRow[];
  renewalAlerts: RenewalAlert[];
  clients: { id: string; name: string; monthly_retainer_inr: number }[];
  leads: { id: string; name: string; company: string | null }[];
}

const STATUS_BADGE: Record<ProposalRow['status'], string> = {
  draft: 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300',
  sent: 'bg-brand-blue/12 text-brand-blue',
  viewed: 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-300',
  accepted: 'bg-emerald-500/12 text-emerald-700 dark:text-brand-whatsapp',
  declined: 'bg-rose-500/12 text-rose-600 dark:text-rose-400',
  expired: 'bg-amber-500/12 text-amber-700 dark:text-amber-300',
};

const TYPE_LABEL: Record<ProposalRow['proposal_type'], string> = {
  proposal: 'Proposal',
  quote: 'Quote',
  sow: 'SOW',
  renewal: 'Renewal',
};

export function ProposalsManager({ proposals, renewalAlerts, clients, leads }: Props) {
  const toast = useToast();
  const [isPending, startTransition] = useTransition();
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [prefill, setPrefill] = useState<{
    clientId?: string;
    title?: string;
    type?: 'proposal' | 'quote' | 'sow' | 'renewal';
    retainer?: number;
  }>({});

  const filtered = proposals.filter((p) => statusFilter === 'all' || p.status === statusFilter);

  const openValue = proposals
    .filter((p) => p.status === 'draft' || p.status === 'sent' || p.status === 'viewed')
    .reduce((sum, p) => sum + Number(p.monthly_retainer_inr || 0) + Number(p.one_time_fee_inr || 0), 0);

  const acceptedMrr = proposals
    .filter((p) => p.status === 'accepted')
    .reduce((sum, p) => sum + Number(p.monthly_retainer_inr || 0), 0);

  function openNewModal(initial?: typeof prefill) {
    setPrefill(initial ?? {});
    setModalOpen(true);
  }

  function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(async () => {
      const res = await createProposalAction(formData);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(`Created ${res.proposalNumber ?? 'proposal'}`);
      setModalOpen(false);
      setPrefill({});
    });
  }

  function handleStatus(
    id: string,
    nextStatus: ProposalRow['status'],
    extendMonths?: number
  ) {
    startTransition(async () => {
      const res = await updateProposalStatusAction(id, nextStatus, extendMonths);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(
        extendMonths
          ? `Proposal accepted & client contract extended by ${extendMonths} months`
          : `Proposal marked as ${nextStatus}`
      );
    });
  }

  function handleDelete(id: string) {
    startTransition(async () => {
      const res = await deleteProposalAction(id);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success('Proposal removed');
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-brand-navy dark:text-white">
            Proposals, Quotes &amp; Retainer Renewals
          </h1>
          <p className="text-sm text-brand-slate dark:text-slate-300 mt-0.5">
            Create B2B scopes of work, track proposal sign-off, and act on upcoming contract renewals.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openNewModal()}
          className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs self-start cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          New Proposal / SOW
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-brand-navy rounded-2xl border border-slate-200/80 dark:border-white/10 p-4 card-shadow">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Open Pipeline Value
          </p>
          <p className="font-display text-xl font-extrabold mt-1 text-brand-navy dark:text-white">
            {formatINR(openValue)}
          </p>
        </div>
        <div className="bg-white dark:bg-brand-navy rounded-2xl border border-slate-200/80 dark:border-white/10 p-4 card-shadow">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Accepted Retainer MRR
          </p>
          <p className="font-display text-xl font-extrabold mt-1 text-emerald-600 dark:text-brand-whatsapp">
            {formatINR(acceptedMrr)}
          </p>
        </div>
        <div className="bg-white dark:bg-brand-navy rounded-2xl border border-slate-200/80 dark:border-white/10 p-4 card-shadow">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Awaiting Client Decision
          </p>
          <p className="font-display text-xl font-extrabold mt-1 text-brand-blue">
            {proposals.filter((p) => p.status === 'sent' || p.status === 'viewed').length}
          </p>
        </div>
        <div className="bg-white dark:bg-brand-navy rounded-2xl border border-slate-200/80 dark:border-white/10 p-4 card-shadow">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Contracts Expiring (≤60d)
          </p>
          <p className="font-display text-xl font-extrabold mt-1 text-brand-orange">
            {renewalAlerts.length}
          </p>
        </div>
      </div>

      {/* Retainer Renewal Alerts */}
      {renewalAlerts.length > 0 && (
        <section className="rounded-2xl border border-amber-500/35 bg-amber-500/8 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <h2 className="font-display text-sm font-bold text-brand-navy dark:text-white">
              Retainer Renewal Alerts ({renewalAlerts.length})
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {renewalAlerts.map((alert) => (
              <div
                key={alert.clientId}
                className="rounded-xl bg-white dark:bg-brand-navy border border-slate-200/80 dark:border-white/10 p-3.5 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      href={`/clients/${alert.clientId}`}
                      className="font-semibold text-sm text-brand-navy dark:text-white hover:text-brand-blue truncate"
                    >
                      {alert.clientName}
                    </Link>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase shrink-0 ${
                        alert.urgency === 'expired' || alert.urgency === 'critical'
                          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {alert.daysRemaining < 0
                        ? `Expired ${Math.abs(alert.daysRemaining)}d ago`
                        : `${alert.daysRemaining}d left`}
                    </span>
                  </div>
                  <p className="text-xs text-brand-slate dark:text-slate-300">
                    Ends {alert.contractEnd} · Retainer {formatINR(alert.monthlyRetainerInr)}/mo
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    openNewModal({
                      clientId: alert.clientId,
                      title: `${alert.clientName} — Retainer Renewal SOW`,
                      type: 'renewal',
                      retainer: alert.monthlyRetainerInr,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-brand-orange/40 bg-brand-orange/10 hover:bg-brand-orange/20 px-3 py-1.5 text-xs font-semibold text-brand-orange transition cursor-pointer"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Draft Renewal Proposal
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Proposals Table */}
      <section className="bg-white dark:bg-brand-navy rounded-2xl border border-slate-200/80 dark:border-white/10 card-shadow overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileSignature className="h-4 w-4 text-brand-blue" />
            <h2 className="font-display text-sm font-bold text-brand-navy dark:text-white">
              Proposals, Quotes &amp; SOWs ({filtered.length})
            </h2>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(['all', 'draft', 'sent', 'viewed', 'accepted', 'declined', 'expired'] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold capitalize transition cursor-pointer ${
                    statusFilter === st
                      ? 'bg-brand-navy text-white dark:bg-brand-orange'
                      : 'bg-slate-100 dark:bg-white/10 text-brand-slate dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/15'
                  }`}
                >
                  {st}
                </button>
              )
            )}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            No proposals match this filter. Click &ldquo;New Proposal / SOW&rdquo; to draft one.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-brand-navy-dark/60 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">Ref &amp; Title</th>
                  <th className="px-4 py-3">Account</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Retainer / One-Time</th>
                  <th className="px-4 py-3">Valid Until</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                {filtered.map((p) => {
                  const accountName = p.clients?.name ?? p.leads?.name ?? 'Unassigned';
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-white/5">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-brand-navy dark:text-white">{p.title}</p>
                        <p className="text-[11px] text-slate-400">{p.proposal_number}</p>
                        {p.scope_summary && (
                          <p className="text-[11px] text-brand-slate dark:text-slate-300 mt-0.5 line-clamp-1 max-w-md">
                            {p.scope_summary}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-medium">
                        {p.client_id ? (
                          <Link href={`/clients/${p.client_id}`} className="text-brand-blue hover:underline">
                            {accountName}
                          </Link>
                        ) : (
                          <span>{accountName}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-md bg-slate-100 dark:bg-white/10 px-2 py-0.5 text-[11px] font-medium">
                          {TYPE_LABEL[p.proposal_type]}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold">{formatINR(Number(p.monthly_retainer_inr || 0))}/mo</p>
                        {Number(p.one_time_fee_inr || 0) > 0 && (
                          <p className="text-[11px] text-slate-400">
                            +{formatINR(Number(p.one_time_fee_inr))} setup
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-brand-slate dark:text-slate-300">
                        {p.valid_until || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${STATUS_BADGE[p.status]}`}
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {p.status === 'draft' && (
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => handleStatus(p.id, 'sent')}
                              className="inline-flex items-center gap-1 rounded-lg bg-brand-blue/10 hover:bg-brand-blue/20 text-brand-blue px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                            >
                              <Send className="h-3 w-3" />
                              Send
                            </button>
                          )}
                          {(p.status === 'sent' || p.status === 'viewed') && (
                            <>
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() =>
                                  handleStatus(
                                    p.id,
                                    'accepted',
                                    p.client_id && (p.proposal_type === 'renewal' || p.proposal_type === 'sow')
                                      ? 6
                                      : undefined
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-brand-whatsapp px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Accept
                              </button>
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => handleStatus(p.id, 'declined')}
                                className="rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 px-2 py-1 text-[11px] font-semibold cursor-pointer"
                              >
                                Decline
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleDelete(p.id)}
                            aria-label="Delete proposal"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* New Proposal Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-brand-navy rounded-2xl border border-slate-200 dark:border-white/15 shadow-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-brand-navy dark:text-white">
                Create B2B Proposal / SOW
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold mb-1">Title *</label>
                <input
                  name="title"
                  required
                  defaultValue={prefill.title ?? ''}
                  placeholder="e.g., Full-Funnel B2B Demand Gen & SEO Retainer"
                  className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark px-3 py-2"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Document Type</label>
                  <select
                    name="proposal_type"
                    defaultValue={prefill.type ?? 'proposal'}
                    className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark px-3 py-2"
                  >
                    <option value="proposal">Proposal</option>
                    <option value="quote">Quote</option>
                    <option value="sow">Statement of Work (SOW)</option>
                    <option value="renewal">Retainer Renewal</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Initial Status</label>
                  <select
                    name="status"
                    defaultValue="draft"
                    className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark px-3 py-2"
                  >
                    <option value="draft">Draft</option>
                    <option value="sent">Sent to Client</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Client (Existing)</label>
                  <select
                    name="client_id"
                    defaultValue={prefill.clientId ?? ''}
                    className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark px-3 py-2"
                  >
                    <option value="">— Select Client —</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Or Link to Lead</label>
                  <select
                    name="lead_id"
                    defaultValue=""
                    className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark px-3 py-2"
                  >
                    <option value="">— Select Lead —</option>
                    {leads.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                        {l.company ? ` (${l.company})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Monthly Retainer (₹)</label>
                  <input
                    name="monthly_retainer_inr"
                    type="number"
                    min="0"
                    defaultValue={prefill.retainer ?? 0}
                    className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Setup / One-Time (₹)</label>
                  <input
                    name="one_time_fee_inr"
                    type="number"
                    min="0"
                    defaultValue={0}
                    className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Valid Until</label>
                  <input
                    name="valid_until"
                    type="date"
                    className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">Scope Summary</label>
                <textarea
                  name="scope_summary"
                  rows={2}
                  placeholder="Channels, campaign goals, and KPI targets..."
                  className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Monthly Deliverables</label>
                <textarea
                  name="deliverables_text"
                  rows={2}
                  placeholder="e.g., 12 creatives/mo, LinkedIn ABM setup, bi-weekly reporting..."
                  className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-brand-navy-dark px-3 py-2"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 dark:border-white/15 px-4 py-2 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="btn-brand-primary rounded-xl px-4 py-2 font-semibold disabled:opacity-60 cursor-pointer"
                >
                  {isPending ? 'Saving...' : 'Save Proposal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
