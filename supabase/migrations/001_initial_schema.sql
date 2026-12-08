-- Highlist V2: Initial PostgreSQL Schema with Row Level Security (RLS)
-- Apply this migration in Supabase SQL Editor or via Supabase CLI.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Daily Snapshots
CREATE TABLE IF NOT EXISTS public.daily_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  trading_date DATE NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  stock_count INTEGER NOT NULL CHECK (stock_count >= 0),
  duplicate_count INTEGER NOT NULL DEFAULT 0 CHECK (duplicate_count >= 0),
  raw_input TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'CORRECTED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_daily_snapshots_user_date UNIQUE (user_id, trading_date),
  CONSTRAINT uq_daily_snapshots_user_client_id UNIQUE (user_id, client_id)
);

CREATE INDEX IF NOT EXISTS idx_daily_snapshots_user_date
  ON public.daily_snapshots (user_id, trading_date DESC);

-- 2. Daily Stock Records (snapshot line items)
CREATE TABLE IF NOT EXISTS public.daily_stocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  snapshot_id UUID NOT NULL REFERENCES public.daily_snapshots(id) ON DELETE CASCADE,
  trading_date DATE NOT NULL,
  symbol TEXT NOT NULL,
  stock_name TEXT NOT NULL,
  close NUMERIC(14, 4) NOT NULL,
  percent_change NUMERIC(10, 4) NOT NULL,
  value NUMERIC(18, 4),
  sector TEXT NOT NULL DEFAULT '',
  industry TEXT NOT NULL DEFAULT '',
  raw_close TEXT NOT NULL DEFAULT '',
  raw_percent_change TEXT NOT NULL DEFAULT '',
  raw_value TEXT NOT NULL DEFAULT '',
  CONSTRAINT uq_daily_stocks_snapshot_symbol UNIQUE (snapshot_id, symbol)
);

CREATE INDEX IF NOT EXISTS idx_daily_stocks_user_symbol
  ON public.daily_stocks (user_id, symbol);
CREATE INDEX IF NOT EXISTS idx_daily_stocks_snapshot
  ON public.daily_stocks (snapshot_id);

-- 3. Stock Master (current summary per symbol per owner)
CREATE TABLE IF NOT EXISTS public.stock_master (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  stock_name TEXT NOT NULL,
  sector TEXT NOT NULL DEFAULT '',
  industry TEXT NOT NULL DEFAULT '',
  first_seen DATE NOT NULL,
  last_seen DATE NOT NULL,
  lifetime_appearances INTEGER NOT NULL CHECK (lifetime_appearances >= 0),
  current_cycle_number INTEGER NOT NULL CHECK (current_cycle_number >= 1),
  current_cycle_appearances INTEGER NOT NULL CHECK (current_cycle_appearances >= 0),
  current_status TEXT NOT NULL CHECK (current_status IN ('UNSEEN', 'TRACKING', 'QUALIFIED', 'ACTIVE', 'ARCHIVED')),
  latest_close NUMERIC(14, 4) NOT NULL,
  latest_percent_change NUMERIC(10, 4) NOT NULL,
  latest_value NUMERIC(18, 4),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_stock_master_user_symbol UNIQUE (user_id, symbol)
);

CREATE INDEX IF NOT EXISTS idx_stock_master_user_status
  ON public.stock_master (user_id, current_status);

-- 4. Qualification Cycles (preserved independently across archive & re-entry)
CREATE TABLE IF NOT EXISTS public.qualification_cycles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  stock_name TEXT NOT NULL,
  sector TEXT NOT NULL DEFAULT '',
  industry TEXT NOT NULL DEFAULT '',
  cycle_number INTEGER NOT NULL CHECK (cycle_number >= 1),
  started_at DATE NOT NULL,
  qualified_date DATE,
  qualified_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  status TEXT NOT NULL CHECK (status IN ('TRACKING', 'ACTIVE', 'ARCHIVED')),
  latest_close NUMERIC(14, 4) NOT NULL,
  latest_percent_change NUMERIC(10, 4) NOT NULL,
  latest_value NUMERIC(18, 4),
  last_seen_date DATE NOT NULL,
  latest_close_at_archive NUMERIC(14, 4),
  latest_percent_change_at_archive NUMERIC(10, 4),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_qualification_cycles_user_symbol_cycle UNIQUE (user_id, symbol, cycle_number),
  CONSTRAINT uq_qualification_cycles_user_client_id UNIQUE (user_id, client_id)
);

CREATE INDEX IF NOT EXISTS idx_qualification_cycles_user_status
  ON public.qualification_cycles (user_id, status);

-- 5. Cycle Appearance Dates (normalized distinct dates per cycle)
CREATE TABLE IF NOT EXISTS public.cycle_appearance_dates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cycle_id UUID NOT NULL REFERENCES public.qualification_cycles(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  appearance_date DATE NOT NULL,
  CONSTRAINT uq_cycle_appearance_dates_cycle_date UNIQUE (cycle_id, appearance_date)
);

CREATE INDEX IF NOT EXISTS idx_cycle_appearance_dates_cycle
  ON public.cycle_appearance_dates (cycle_id);
CREATE INDEX IF NOT EXISTS idx_cycle_appearance_dates_user_symbol
  ON public.cycle_appearance_dates (user_id, symbol);

-- 6. Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_event_id TEXT NOT NULL,
  timestamp TIMESTAMPTZ NOT NULL,
  action TEXT NOT NULL CHECK (
    action IN (
      'SNAPSHOT_IMPORTED',
      'SNAPSHOT_CORRECTED',
      'STOCK_QUALIFIED',
      'STOCK_ARCHIVED',
      'CYCLE_RESTORED',
      'BACKUP_IMPORTED',
      'CLOUD_MIGRATED'
    )
  ),
  symbol TEXT,
  trading_date DATE,
  snapshot_id UUID REFERENCES public.daily_snapshots(id) ON DELETE SET NULL,
  details TEXT NOT NULL,
  CONSTRAINT uq_audit_logs_user_client_event UNIQUE (user_id, client_event_id)
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_timestamp
  ON public.audit_logs (user_id, timestamp DESC);

-- 7. User Settings
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  reminder_enabled BOOLEAN NOT NULL DEFAULT true,
  reminder_time TEXT NOT NULL DEFAULT '19:15',
  notification_permission TEXT NOT NULL DEFAULT 'default',
  last_notified_date DATE,
  theme TEXT NOT NULL DEFAULT 'light',
  migration_completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enable Row Level Security (RLS) on ALL user-owned tables
ALTER TABLE public.daily_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_stocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_master ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qualification_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cycle_appearance_dates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;

-- Strict owner-only policies
CREATE POLICY "Owner access daily_snapshots"
  ON public.daily_snapshots FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Owner access daily_stocks"
  ON public.daily_stocks FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Owner access stock_master"
  ON public.stock_master FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Owner access qualification_cycles"
  ON public.qualification_cycles FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Owner access cycle_appearance_dates"
  ON public.cycle_appearance_dates FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Owner access audit_logs"
  ON public.audit_logs FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Owner access user_settings"
  ON public.user_settings FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
