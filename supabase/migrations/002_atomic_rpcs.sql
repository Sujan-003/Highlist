-- Highlist V2: Transactional RPCs (SECURITY INVOKER, strictly RLS-scoped)
-- Ensures multi-table imports, corrections, cycle transitions, and migrations
-- execute atomically in PostgreSQL.

-- Helper: sync derived cycles, appearance dates, stock_master, and audit logs
CREATE OR REPLACE FUNCTION public.highlist_upsert_derived(
  p_user_id UUID,
  p_cycles JSONB,
  p_stocks JSONB,
  p_audit_logs JSONB,
  p_prune_open_cycles BOOLEAN DEFAULT false
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_cycle JSONB;
  v_cycle_uuid UUID;
  v_date TEXT;
  v_stock JSONB;
  v_audit JSONB;
  v_snap_uuid UUID;
  v_incoming_open_keys TEXT[] := ARRAY[]::TEXT[];
  v_incoming_symbols TEXT[] := ARRAY[]::TEXT[];
BEGIN
  -- Upsert cycles and their appearance dates
  FOR v_cycle IN SELECT * FROM jsonb_array_elements(COALESCE(p_cycles, '[]'::JSONB))
  LOOP
    IF v_cycle->>'status' <> 'ARCHIVED' THEN
      v_incoming_open_keys := array_append(
        v_incoming_open_keys,
        (v_cycle->>'symbol') || '::' || (v_cycle->>'cycleNumber')
      );
    END IF;

    INSERT INTO public.qualification_cycles (
      user_id,
      client_id,
      symbol,
      stock_name,
      sector,
      industry,
      cycle_number,
      started_at,
      qualified_date,
      qualified_at,
      archived_at,
      status,
      latest_close,
      latest_percent_change,
      latest_value,
      last_seen_date,
      latest_close_at_archive,
      latest_percent_change_at_archive,
      updated_at
    )
    VALUES (
      p_user_id,
      v_cycle->>'id',
      v_cycle->>'symbol',
      v_cycle->>'stockName',
      COALESCE(v_cycle->>'sector', ''),
      COALESCE(v_cycle->>'industry', ''),
      (v_cycle->>'cycleNumber')::INTEGER,
      (v_cycle->>'startedAt')::DATE,
      NULLIF(v_cycle->>'qualifiedDate', '')::DATE,
      NULLIF(v_cycle->>'qualifiedAt', '')::TIMESTAMPTZ,
      NULLIF(v_cycle->>'archivedAt', '')::TIMESTAMPTZ,
      v_cycle->>'status',
      (v_cycle->>'latestClose')::NUMERIC,
      (v_cycle->>'latestPercentChange')::NUMERIC,
      NULLIF(v_cycle->>'latestValue', '')::NUMERIC,
      (v_cycle->>'lastSeenDate')::DATE,
      NULLIF(v_cycle->>'latestCloseAtArchive', '')::NUMERIC,
      NULLIF(v_cycle->>'latestPercentChangeAtArchive', '')::NUMERIC,
      now()
    )
    ON CONFLICT (user_id, symbol, cycle_number) DO UPDATE
    SET
      stock_name = EXCLUDED.stock_name,
      sector = EXCLUDED.sector,
      industry = EXCLUDED.industry,
      started_at = EXCLUDED.started_at,
      qualified_date = EXCLUDED.qualified_date,
      qualified_at = EXCLUDED.qualified_at,
      archived_at = EXCLUDED.archived_at,
      status = EXCLUDED.status,
      latest_close = EXCLUDED.latest_close,
      latest_percent_change = EXCLUDED.latest_percent_change,
      latest_value = EXCLUDED.latest_value,
      last_seen_date = EXCLUDED.last_seen_date,
      latest_close_at_archive = EXCLUDED.latest_close_at_archive,
      latest_percent_change_at_archive = EXCLUDED.latest_percent_change_at_archive,
      updated_at = now()
    RETURNING id INTO v_cycle_uuid;

    -- Synchronize appearance dates for this cycle
    DELETE FROM public.cycle_appearance_dates
    WHERE user_id = p_user_id AND cycle_id = v_cycle_uuid;

    FOR v_date IN SELECT jsonb_array_elements_text(COALESCE(v_cycle->'appearanceDates', '[]'::JSONB))
    LOOP
      INSERT INTO public.cycle_appearance_dates (
        user_id,
        cycle_id,
        symbol,
        appearance_date
      )
      VALUES (
        p_user_id,
        v_cycle_uuid,
        v_cycle->>'symbol',
        v_date::DATE
      )
      ON CONFLICT (cycle_id, appearance_date) DO NOTHING;
    END LOOP;
  END LOOP;

  -- Optionally prune open cycles that disappeared during snapshot correction or cycle restore merge
  IF p_prune_open_cycles THEN
    DELETE FROM public.qualification_cycles
    WHERE user_id = p_user_id
      AND status <> 'ARCHIVED'
      AND NOT ((symbol || '::' || cycle_number::TEXT) = ANY(v_incoming_open_keys));
  END IF;

  -- Upsert stock_master
  FOR v_stock IN SELECT * FROM jsonb_array_elements(COALESCE(p_stocks, '[]'::JSONB))
  LOOP
    v_incoming_symbols := array_append(v_incoming_symbols, v_stock->>'symbol');

    INSERT INTO public.stock_master (
      user_id,
      symbol,
      stock_name,
      sector,
      industry,
      first_seen,
      last_seen,
      lifetime_appearances,
      current_cycle_number,
      current_cycle_appearances,
      current_status,
      latest_close,
      latest_percent_change,
      latest_value,
      updated_at
    )
    VALUES (
      p_user_id,
      v_stock->>'symbol',
      v_stock->>'stockName',
      COALESCE(v_stock->>'sector', ''),
      COALESCE(v_stock->>'industry', ''),
      (v_stock->>'firstSeen')::DATE,
      (v_stock->>'lastSeen')::DATE,
      (v_stock->>'lifetimeAppearances')::INTEGER,
      (v_stock->>'currentCycleNumber')::INTEGER,
      (v_stock->>'currentCycleAppearances')::INTEGER,
      v_stock->>'currentStatus',
      (v_stock->>'latestClose')::NUMERIC,
      (v_stock->>'latestPercentChange')::NUMERIC,
      NULLIF(v_stock->>'latestValue', '')::NUMERIC,
      now()
    )
    ON CONFLICT (user_id, symbol) DO UPDATE
    SET
      stock_name = EXCLUDED.stock_name,
      sector = EXCLUDED.sector,
      industry = EXCLUDED.industry,
      first_seen = EXCLUDED.first_seen,
      last_seen = EXCLUDED.last_seen,
      lifetime_appearances = EXCLUDED.lifetime_appearances,
      current_cycle_number = EXCLUDED.current_cycle_number,
      current_cycle_appearances = EXCLUDED.current_cycle_appearances,
      current_status = EXCLUDED.current_status,
      latest_close = EXCLUDED.latest_close,
      latest_percent_change = EXCLUDED.latest_percent_change,
      latest_value = EXCLUDED.latest_value,
      updated_at = now();
  END LOOP;

  IF p_prune_open_cycles THEN
    DELETE FROM public.stock_master
    WHERE user_id = p_user_id
      AND NOT (symbol = ANY(v_incoming_symbols));
  END IF;

  -- Idempotent audit log insert
  FOR v_audit IN SELECT * FROM jsonb_array_elements(COALESCE(p_audit_logs, '[]'::JSONB))
  LOOP
    v_snap_uuid := NULL;
    IF NULLIF(v_audit->>'snapshotId', '') IS NOT NULL THEN
      SELECT id INTO v_snap_uuid
      FROM public.daily_snapshots
      WHERE user_id = p_user_id AND client_id = v_audit->>'snapshotId'
      LIMIT 1;
    END IF;

    INSERT INTO public.audit_logs (
      user_id,
      client_event_id,
      timestamp,
      action,
      symbol,
      trading_date,
      snapshot_id,
      details
    )
    VALUES (
      p_user_id,
      v_audit->>'id',
      (v_audit->>'timestamp')::TIMESTAMPTZ,
      v_audit->>'action',
      NULLIF(v_audit->>'symbol', ''),
      NULLIF(v_audit->>'tradingDate', '')::DATE,
      v_snap_uuid,
      v_audit->>'details'
    )
    ON CONFLICT (user_id, client_event_id) DO NOTHING;
  END LOOP;
END;
$$;

-- 1. Atomic Daily Snapshot Import (idempotent on same client_id, rejects duplicate trading_date)
CREATE OR REPLACE FUNCTION public.highlist_import_snapshot(
  p_snapshot JSONB,
  p_daily_stocks JSONB,
  p_cycles JSONB,
  p_stocks JSONB,
  p_audit_logs JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_existing_id UUID;
  v_existing_client_id TEXT;
  v_snapshot_uuid UUID;
  v_row JSONB;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT id, client_id INTO v_existing_id, v_existing_client_id
  FROM public.daily_snapshots
  WHERE user_id = v_user_id
    AND trading_date = (p_snapshot->>'tradingDate')::DATE
  FOR UPDATE;

  IF v_existing_id IS NOT NULL THEN
    IF v_existing_client_id = p_snapshot->>'id' THEN
      RETURN jsonb_build_object('status', 'already_applied', 'snapshot_id', v_existing_id);
    END IF;
    RAISE EXCEPTION 'DUPLICATE_TRADING_DATE: Snapshot already exists for %', p_snapshot->>'tradingDate';
  END IF;

  INSERT INTO public.daily_snapshots (
    user_id,
    client_id,
    trading_date,
    imported_at,
    updated_at,
    stock_count,
    duplicate_count,
    raw_input,
    status
  )
  VALUES (
    v_user_id,
    p_snapshot->>'id',
    (p_snapshot->>'tradingDate')::DATE,
    (p_snapshot->>'importedAt')::TIMESTAMPTZ,
    (p_snapshot->>'updatedAt')::TIMESTAMPTZ,
    (p_snapshot->>'stockCount')::INTEGER,
    COALESCE((p_snapshot->>'duplicateCount')::INTEGER, 0),
    p_snapshot->>'rawInput',
    p_snapshot->>'status'
  )
  RETURNING id INTO v_snapshot_uuid;

  FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_daily_stocks, '[]'::JSONB))
  LOOP
    INSERT INTO public.daily_stocks (
      user_id,
      snapshot_id,
      trading_date,
      symbol,
      stock_name,
      close,
      percent_change,
      value,
      sector,
      industry,
      raw_close,
      raw_percent_change,
      raw_value
    )
    VALUES (
      v_user_id,
      v_snapshot_uuid,
      (v_row->>'tradingDate')::DATE,
      v_row->>'symbol',
      v_row->>'stockName',
      (v_row->>'close')::NUMERIC,
      (v_row->>'percentChange')::NUMERIC,
      NULLIF(v_row->>'value', '')::NUMERIC,
      COALESCE(v_row->>'sector', ''),
      COALESCE(v_row->>'industry', ''),
      COALESCE(v_row->>'rawClose', ''),
      COALESCE(v_row->>'rawPercentChange', ''),
      COALESCE(v_row->>'rawValue', '')
    )
    ON CONFLICT (snapshot_id, symbol) DO NOTHING;
  END LOOP;

  PERFORM public.highlist_upsert_derived(v_user_id, p_cycles, p_stocks, p_audit_logs, false);

  RETURN jsonb_build_object('status', 'imported', 'snapshot_id', v_snapshot_uuid);
END;
$$;

-- 2. Atomic Snapshot Correction
CREATE OR REPLACE FUNCTION public.highlist_correct_snapshot(
  p_snapshot JSONB,
  p_daily_stocks JSONB,
  p_cycles JSONB,
  p_stocks JSONB,
  p_audit_logs JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_snapshot_uuid UUID;
  v_row JSONB;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT id INTO v_snapshot_uuid
  FROM public.daily_snapshots
  WHERE user_id = v_user_id
    AND (client_id = p_snapshot->>'id' OR trading_date = (p_snapshot->>'tradingDate')::DATE)
  FOR UPDATE;

  IF v_snapshot_uuid IS NULL THEN
    RAISE EXCEPTION 'SNAPSHOT_NOT_FOUND: Snapshot for % not found', p_snapshot->>'tradingDate';
  END IF;

  UPDATE public.daily_snapshots
  SET
    updated_at = (p_snapshot->>'updatedAt')::TIMESTAMPTZ,
    stock_count = (p_snapshot->>'stockCount')::INTEGER,
    duplicate_count = COALESCE((p_snapshot->>'duplicateCount')::INTEGER, 0),
    raw_input = p_snapshot->>'rawInput',
    status = 'CORRECTED'
  WHERE id = v_snapshot_uuid AND user_id = v_user_id;

  DELETE FROM public.daily_stocks
  WHERE snapshot_id = v_snapshot_uuid AND user_id = v_user_id;

  FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_daily_stocks, '[]'::JSONB))
  LOOP
    INSERT INTO public.daily_stocks (
      user_id,
      snapshot_id,
      trading_date,
      symbol,
      stock_name,
      close,
      percent_change,
      value,
      sector,
      industry,
      raw_close,
      raw_percent_change,
      raw_value
    )
    VALUES (
      v_user_id,
      v_snapshot_uuid,
      (v_row->>'tradingDate')::DATE,
      v_row->>'symbol',
      v_row->>'stockName',
      (v_row->>'close')::NUMERIC,
      (v_row->>'percentChange')::NUMERIC,
      NULLIF(v_row->>'value', '')::NUMERIC,
      COALESCE(v_row->>'sector', ''),
      COALESCE(v_row->>'industry', ''),
      COALESCE(v_row->>'rawClose', ''),
      COALESCE(v_row->>'rawPercentChange', ''),
      COALESCE(v_row->>'rawValue', '')
    )
    ON CONFLICT (snapshot_id, symbol) DO NOTHING;
  END LOOP;

  PERFORM public.highlist_upsert_derived(v_user_id, p_cycles, p_stocks, p_audit_logs, true);

  RETURN jsonb_build_object('status', 'corrected', 'snapshot_id', v_snapshot_uuid);
END;
$$;

-- 3. Atomic Cycle Archive (prevents blind overwrite if cycle was already archived)
CREATE OR REPLACE FUNCTION public.highlist_archive_cycle(
  p_symbol TEXT,
  p_cycle_number INTEGER,
  p_archived_at TIMESTAMPTZ,
  p_close_at_archive NUMERIC,
  p_pct_at_archive NUMERIC,
  p_audit_log JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_cycle_status TEXT;
  v_cycle_uuid UUID;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT id, status INTO v_cycle_uuid, v_cycle_status
  FROM public.qualification_cycles
  WHERE user_id = v_user_id
    AND symbol = p_symbol
    AND cycle_number = p_cycle_number
  FOR UPDATE;

  IF v_cycle_uuid IS NULL THEN
    RAISE EXCEPTION 'CYCLE_NOT_FOUND: Cycle #% for % not found', p_cycle_number, p_symbol;
  END IF;

  IF v_cycle_status = 'ARCHIVED' THEN
    RETURN jsonb_build_object('status', 'already_archived', 'cycle_id', v_cycle_uuid);
  END IF;

  IF v_cycle_status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'CONFLICT: Only ACTIVE cycles can be archived (found %)', v_cycle_status;
  END IF;

  UPDATE public.qualification_cycles
  SET
    status = 'ARCHIVED',
    archived_at = p_archived_at,
    latest_close_at_archive = p_close_at_archive,
    latest_percent_change_at_archive = p_pct_at_archive,
    updated_at = now()
  WHERE id = v_cycle_uuid AND user_id = v_user_id;

  UPDATE public.stock_master
  SET
    current_status = 'ARCHIVED',
    current_cycle_appearances = 0,
    updated_at = now()
  WHERE user_id = v_user_id AND symbol = p_symbol;

  INSERT INTO public.audit_logs (
    user_id,
    client_event_id,
    timestamp,
    action,
    symbol,
    details
  )
  VALUES (
    v_user_id,
    p_audit_log->>'id',
    (p_audit_log->>'timestamp')::TIMESTAMPTZ,
    p_audit_log->>'action',
    p_symbol,
    p_audit_log->>'details'
  )
  ON CONFLICT (user_id, client_event_id) DO NOTHING;

  RETURN jsonb_build_object('status', 'archived', 'cycle_id', v_cycle_uuid);
END;
$$;

-- 4. Atomic Cycle Restore (prevents duplicate active cycles)
CREATE OR REPLACE FUNCTION public.highlist_restore_cycle(
  p_symbol TEXT,
  p_cycle_number INTEGER,
  p_cycles JSONB,
  p_stocks JSONB,
  p_audit_logs JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_target_status TEXT;
  v_other_active INTEGER;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT status INTO v_target_status
  FROM public.qualification_cycles
  WHERE user_id = v_user_id
    AND symbol = p_symbol
    AND cycle_number = p_cycle_number
  FOR UPDATE;

  IF v_target_status IS NULL THEN
    RAISE EXCEPTION 'CYCLE_NOT_FOUND: Cycle #% for % not found', p_cycle_number, p_symbol;
  END IF;

  IF v_target_status = 'ACTIVE' THEN
    RETURN jsonb_build_object('status', 'already_active');
  END IF;

  SELECT COUNT(*) INTO v_other_active
  FROM public.qualification_cycles
  WHERE user_id = v_user_id
    AND symbol = p_symbol
    AND status = 'ACTIVE'
    AND cycle_number <> p_cycle_number;

  IF v_other_active > 0 THEN
    RAISE EXCEPTION 'CONFLICT: % already has an active cycle on the watchlist', p_symbol;
  END IF;

  PERFORM public.highlist_upsert_derived(v_user_id, p_cycles, p_stocks, p_audit_logs, true);

  RETURN jsonb_build_object('status', 'restored');
END;
$$;

-- 5. Atomic Full State Migration / Backup Replace
CREATE OR REPLACE FUNCTION public.highlist_write_full_state(
  p_mode TEXT, -- 'migrate_initial' | 'replace_all'
  p_snapshots JSONB,
  p_daily_stocks JSONB,
  p_cycles JSONB,
  p_stocks JSONB,
  p_audit_logs JSONB,
  p_settings JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_existing_count INTEGER;
  v_snap JSONB;
  v_snap_uuid UUID;
  v_row JSONB;
  v_snap_map JSONB := '{}'::JSONB;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_mode = 'migrate_initial' THEN
    SELECT COUNT(*) INTO v_existing_count
    FROM public.daily_snapshots
    WHERE user_id = v_user_id;

    IF v_existing_count > 0 THEN
      RAISE EXCEPTION 'CLOUD_NOT_EMPTY: Cloud database already contains % snapshot(s). Use reconciliation instead.', v_existing_count;
    END IF;
  ELSIF p_mode = 'replace_all' THEN
    DELETE FROM public.daily_stocks WHERE user_id = v_user_id;
    DELETE FROM public.cycle_appearance_dates WHERE user_id = v_user_id;
    DELETE FROM public.qualification_cycles WHERE user_id = v_user_id;
    DELETE FROM public.stock_master WHERE user_id = v_user_id;
    DELETE FROM public.audit_logs WHERE user_id = v_user_id;
    DELETE FROM public.daily_snapshots WHERE user_id = v_user_id;
  ELSE
    RAISE EXCEPTION 'Invalid mode %', p_mode;
  END IF;

  -- Upsert settings first
  IF p_settings IS NOT NULL THEN
    INSERT INTO public.user_settings (
      user_id,
      reminder_enabled,
      reminder_time,
      notification_permission,
      last_notified_date,
      theme,
      migration_completed_at,
      updated_at
    )
    VALUES (
      v_user_id,
      COALESCE((p_settings->>'reminderEnabled')::BOOLEAN, true),
      COALESCE(p_settings->>'reminderTime', '19:15'),
      COALESCE(p_settings->>'notificationPermission', 'default'),
      NULLIF(p_settings->>'lastNotifiedDate', '')::DATE,
      COALESCE(p_settings->>'theme', 'light'),
      CASE WHEN p_mode = 'migrate_initial' THEN now() ELSE NULLIF(p_settings->>'migrationCompletedAt', '')::TIMESTAMPTZ END,
      now()
    )
    ON CONFLICT (user_id) DO UPDATE
    SET
      reminder_enabled = EXCLUDED.reminder_enabled,
      reminder_time = EXCLUDED.reminder_time,
      notification_permission = EXCLUDED.notification_permission,
      last_notified_date = EXCLUDED.last_notified_date,
      theme = EXCLUDED.theme,
      migration_completed_at = COALESCE(EXCLUDED.migration_completed_at, public.user_settings.migration_completed_at),
      updated_at = now();
  END IF;

  -- Insert snapshots in dependency order
  FOR v_snap IN SELECT * FROM jsonb_array_elements(COALESCE(p_snapshots, '[]'::JSONB))
  LOOP
    INSERT INTO public.daily_snapshots (
      user_id,
      client_id,
      trading_date,
      imported_at,
      updated_at,
      stock_count,
      duplicate_count,
      raw_input,
      status
    )
    VALUES (
      v_user_id,
      v_snap->>'id',
      (v_snap->>'tradingDate')::DATE,
      (v_snap->>'importedAt')::TIMESTAMPTZ,
      (v_snap->>'updatedAt')::TIMESTAMPTZ,
      (v_snap->>'stockCount')::INTEGER,
      COALESCE((v_snap->>'duplicateCount')::INTEGER, 0),
      v_snap->>'rawInput',
      v_snap->>'status'
    )
    ON CONFLICT (user_id, trading_date) DO UPDATE
    SET updated_at = EXCLUDED.updated_at
    RETURNING id INTO v_snap_uuid;

    v_snap_map := jsonb_set(v_snap_map, ARRAY[v_snap->>'id'], to_jsonb(v_snap_uuid::TEXT));
  END LOOP;

  -- Insert daily stocks
  FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_daily_stocks, '[]'::JSONB))
  LOOP
    v_snap_uuid := (v_snap_map->>(v_row->>'snapshotId'))::UUID;
    IF v_snap_uuid IS NOT NULL THEN
      INSERT INTO public.daily_stocks (
        user_id,
        snapshot_id,
        trading_date,
        symbol,
        stock_name,
        close,
        percent_change,
        value,
        sector,
        industry,
        raw_close,
        raw_percent_change,
        raw_value
      )
      VALUES (
        v_user_id,
        v_snap_uuid,
        (v_row->>'tradingDate')::DATE,
        v_row->>'symbol',
        v_row->>'stockName',
        (v_row->>'close')::NUMERIC,
        (v_row->>'percentChange')::NUMERIC,
        NULLIF(v_row->>'value', '')::NUMERIC,
        COALESCE(v_row->>'sector', ''),
        COALESCE(v_row->>'industry', ''),
        COALESCE(v_row->>'rawClose', ''),
        COALESCE(v_row->>'rawPercentChange', ''),
        COALESCE(v_row->>'rawValue', '')
      )
      ON CONFLICT (snapshot_id, symbol) DO NOTHING;
    END IF;
  END LOOP;

  PERFORM public.highlist_upsert_derived(v_user_id, p_cycles, p_stocks, p_audit_logs, true);

  RETURN jsonb_build_object(
    'status', 'completed',
    'snapshot_count', jsonb_array_length(COALESCE(p_snapshots, '[]'::JSONB))
  );
END;
$$;
