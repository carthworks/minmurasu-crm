-- ============================================================================
-- 0011: B2B Agency Workflows
--   1. Proposals, Quotes & SOW / Retainer Renewals
--   2. Client Onboarding & Access Checklist
--   3. Inbound Lead Capture Webhook Events
-- ============================================================================

-- 1. Proposals, Quotes & SOWs
CREATE TABLE IF NOT EXISTS proposals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  client_id UUID REFERENCES clients(id) ON DELETE SET NULL,
  lead_id UUID REFERENCES leads(id) ON DELETE SET NULL,
  proposal_number TEXT NOT NULL,
  title TEXT NOT NULL,
  proposal_type TEXT NOT NULL DEFAULT 'proposal'
    CHECK (proposal_type IN ('proposal', 'quote', 'sow', 'renewal')),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'sent', 'viewed', 'accepted', 'declined', 'expired')),
  monthly_retainer_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  one_time_fee_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  billing_cycle TEXT NOT NULL DEFAULT 'monthly'
    CHECK (billing_cycle IN ('monthly', 'quarterly', 'one_time')),
  scope_summary TEXT,
  deliverables_text TEXT,
  valid_until DATE,
  sent_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, proposal_number)
);

CREATE INDEX IF NOT EXISTS idx_proposals_org_status ON proposals (organization_id, status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_proposals_client ON proposals (client_id) WHERE deleted_at IS NULL;

-- 2. Client Onboarding & Access Checklist
CREATE TABLE IF NOT EXISTS client_onboarding_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'ads'
    CHECK (category IN ('ads', 'analytics', 'social', 'web', 'brand', 'billing')),
  item_key TEXT NOT NULL,
  label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'requested', 'granted', 'not_applicable')),
  account_reference TEXT,
  notes TEXT,
  updated_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (client_id, item_key)
);

CREATE INDEX IF NOT EXISTS idx_onboarding_client ON client_onboarding_items (client_id);

-- 3. Inbound Lead Capture Webhook Events
CREATE TABLE IF NOT EXISTS lead_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'created'
    CHECK (status IN ('created', 'duplicate_logged', 'rejected')),
  lead_id UUID REFERENCES leads(id) ON DELETE SET NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lead_webhook_events_org ON lead_webhook_events (organization_id, received_at DESC);

-- Enable Row Level Security
ALTER TABLE proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE client_onboarding_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_webhook_events ENABLE ROW LEVEL SECURITY;

-- RLS: Proposals (agency staff full access; client users read own proposals)
CREATE POLICY "proposals_select" ON proposals FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM organization_members om
    WHERE om.organization_id = proposals.organization_id
      AND om.profile_id = auth.uid()
      AND om.is_active = TRUE
      AND (om.role <> 'client' OR om.client_id = proposals.client_id)
  )
);

CREATE POLICY "proposals_write_staff" ON proposals FOR ALL USING (
  EXISTS (
    SELECT 1 FROM organization_members om
    WHERE om.organization_id = proposals.organization_id
      AND om.profile_id = auth.uid()
      AND om.is_active = TRUE
      AND om.role IN ('super_admin', 'agency_admin', 'marketing_manager', 'sales_bd')
  )
);

-- RLS: Onboarding Checklist (agency staff manage; client users view their own)
CREATE POLICY "onboarding_select" ON client_onboarding_items FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM organization_members om
    WHERE om.organization_id = client_onboarding_items.organization_id
      AND om.profile_id = auth.uid()
      AND om.is_active = TRUE
      AND (om.role <> 'client' OR om.client_id = client_onboarding_items.client_id)
  )
);

CREATE POLICY "onboarding_write_staff" ON client_onboarding_items FOR ALL USING (
  EXISTS (
    SELECT 1 FROM organization_members om
    WHERE om.organization_id = client_onboarding_items.organization_id
      AND om.profile_id = auth.uid()
      AND om.is_active = TRUE
      AND om.role <> 'client'
  )
);

-- RLS: Lead Webhook Events (agency staff read)
CREATE POLICY "lead_webhook_events_select_staff" ON lead_webhook_events FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM organization_members om
    WHERE om.organization_id = lead_webhook_events.organization_id
      AND om.profile_id = auth.uid()
      AND om.is_active = TRUE
      AND om.role <> 'client'
  )
);
