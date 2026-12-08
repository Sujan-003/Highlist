import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createEmptyDatabaseState,
  DEFAULT_SETTINGS,
  recalculateDerivedState,
} from '@/lib/engine/trackingEngine';
import type {
  AppSettings,
  AuditActionType,
  AuditLogEntry,
  DailySnapshot,
  DailyStock,
  DatabaseState,
  PendingMutation,
  QualificationCycle,
  StockMaster,
  StockStatus,
} from '@/types/highlist';

export interface CloudLoadResult {
  state: DatabaseState;
  migrationCompletedAt: string | null;
  hasCloudData: boolean;
}

export interface CloudRepository {
  loadUserState(userId: string): Promise<CloudLoadResult>;
  applyMutation(userId: string, mutation: PendingMutation): Promise<void>;
  migrateInitialState(
    userId: string,
    state: DatabaseState
  ): Promise<{ migrationCompletedAt: string }>;
  saveSettings(userId: string, settings: AppSettings): Promise<void>;
}

interface DbSnapshotRow {
  id: string;
  client_id: string;
  trading_date: string;
  imported_at: string;
  updated_at: string;
  stock_count: number;
  duplicate_count: number;
  raw_input: string;
  status: 'ACTIVE' | 'CORRECTED';
}

interface DbDailyStockRow {
  id: string;
  snapshot_id: string;
  trading_date: string;
  symbol: string;
  stock_name: string;
  close: number | string;
  percent_change: number | string;
  value: number | string | null;
  sector: string;
  industry: string;
  raw_close: string;
  raw_percent_change: string;
  raw_value: string;
}

interface DbCycleRow {
  id: string;
  client_id: string;
  symbol: string;
  stock_name: string;
  sector: string;
  industry: string;
  cycle_number: number;
  started_at: string;
  qualified_date: string | null;
  qualified_at: string | null;
  archived_at: string | null;
  status: 'TRACKING' | 'ACTIVE' | 'ARCHIVED';
  latest_close: number | string;
  latest_percent_change: number | string;
  latest_value: number | string | null;
  last_seen_date: string;
  latest_close_at_archive: number | string | null;
  latest_percent_change_at_archive: number | string | null;
}

interface DbAppearanceDateRow {
  cycle_id: string;
  appearance_date: string;
}

interface DbStockMasterRow {
  symbol: string;
  stock_name: string;
  sector: string;
  industry: string;
  first_seen: string;
  last_seen: string;
  lifetime_appearances: number;
  current_cycle_number: number;
  current_cycle_appearances: number;
  current_status: StockStatus;
  latest_close: number | string;
  latest_percent_change: number | string;
  latest_value: number | string | null;
}

interface DbAuditLogRow {
  id: string;
  client_event_id: string;
  timestamp: string;
  action: AuditActionType;
  symbol: string | null;
  trading_date: string | null;
  snapshot_id: string | null;
  details: string;
}

interface DbSettingsRow {
  reminder_enabled: boolean;
  reminder_time: string;
  notification_permission: AppSettings['notificationPermission'];
  last_notified_date: string | null;
  theme: 'light';
  migration_completed_at: string | null;
}

function toNum(v: number | string): number {
  return typeof v === 'number' ? v : Number(v);
}

function toNullableNum(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function isNetworkOrOfflineError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('fetch') ||
    msg.includes('timeout') ||
    msg.includes('offline')
  );
}

export function createSupabaseCloudRepository(
  client: SupabaseClient
): CloudRepository {
  return {
    async loadUserState(userId: string): Promise<CloudLoadResult> {
      const [
        snapRes,
        dailyRes,
        cycleRes,
        datesRes,
        stockRes,
        auditRes,
        settingsRes,
      ] = await Promise.all([
        client
          .from('daily_snapshots')
          .select('*')
          .eq('user_id', userId)
          .order('trading_date', { ascending: false }),
        client.from('daily_stocks').select('*').eq('user_id', userId),
        client.from('qualification_cycles').select('*').eq('user_id', userId),
        client.from('cycle_appearance_dates').select('*').eq('user_id', userId),
        client.from('stock_master').select('*').eq('user_id', userId),
        client
          .from('audit_logs')
          .select('*')
          .eq('user_id', userId)
          .order('timestamp', { ascending: false })
          .limit(300),
        client
          .from('user_settings')
          .select('*')
          .eq('user_id', userId)
          .maybeSingle(),
      ]);

      for (const res of [
        snapRes,
        dailyRes,
        cycleRes,
        datesRes,
        stockRes,
        auditRes,
        settingsRes,
      ]) {
        if (res.error) {
          throw new Error(`Supabase load failed: ${res.error.message}`);
        }
      }

      const snapRows = (snapRes.data ?? []) as DbSnapshotRow[];
      const dailyRows = (dailyRes.data ?? []) as DbDailyStockRow[];
      const cycleRows = (cycleRes.data ?? []) as DbCycleRow[];
      const dateRows = (datesRes.data ?? []) as DbAppearanceDateRow[];
      const stockRows = (stockRes.data ?? []) as DbStockMasterRow[];
      const auditRows = (auditRes.data ?? []) as DbAuditLogRow[];
      const settingsRow = settingsRes.data as DbSettingsRow | null;

      // Map DB snapshot UUID -> client_id so domain state remains consistent with local cache
      const snapClientIdByUuid = new Map<string, string>();
      const snapshots: DailySnapshot[] = snapRows.map((row) => {
        const clientId = row.client_id || row.id;
        snapClientIdByUuid.set(row.id, clientId);
        return {
          id: clientId,
          tradingDate: row.trading_date,
          importedAt: row.imported_at,
          updatedAt: row.updated_at,
          stockCount: row.stock_count,
          duplicateCount: row.duplicate_count,
          rawInput: row.raw_input,
          status: row.status,
        };
      });

      const dailyStocks: DailyStock[] = dailyRows.map((row) => {
        const snapshotClientId =
          snapClientIdByUuid.get(row.snapshot_id) ?? row.snapshot_id;
        return {
          id: `${snapshotClientId}::${row.symbol}`,
          snapshotId: snapshotClientId,
          tradingDate: row.trading_date,
          symbol: row.symbol,
          stockName: row.stock_name,
          close: toNum(row.close),
          percentChange: toNum(row.percent_change),
          value: toNullableNum(row.value),
          sector: row.sector ?? '',
          industry: row.industry ?? '',
          rawClose: row.raw_close ?? String(row.close),
          rawPercentChange: row.raw_percent_change ?? String(row.percent_change),
          rawValue:
            row.raw_value ?? (row.value !== null ? String(row.value) : ''),
        };
      });

      const datesByCycleUuid = new Map<string, string[]>();
      for (const dr of dateRows) {
        const list = datesByCycleUuid.get(dr.cycle_id) ?? [];
        list.push(dr.appearance_date);
        datesByCycleUuid.set(dr.cycle_id, list);
      }

      const cycles: QualificationCycle[] = cycleRows.map((row) => ({
        id: row.client_id || `${row.symbol}::cycle-${row.cycle_number}`,
        symbol: row.symbol,
        stockName: row.stock_name,
        sector: row.sector ?? '',
        industry: row.industry ?? '',
        cycleNumber: row.cycle_number,
        startedAt: row.started_at,
        qualifiedDate: row.qualified_date,
        qualifiedAt: row.qualified_at,
        archivedAt: row.archived_at,
        appearanceDates: (datesByCycleUuid.get(row.id) ?? []).sort(),
        status: row.status,
        latestClose: toNum(row.latest_close),
        latestPercentChange: toNum(row.latest_percent_change),
        latestValue: toNullableNum(row.latest_value),
        lastSeenDate: row.last_seen_date,
        latestCloseAtArchive: toNullableNum(row.latest_close_at_archive),
        latestPercentChangeAtArchive: toNullableNum(
          row.latest_percent_change_at_archive
        ),
      }));

      const stocks: StockMaster[] = stockRows.map((row) => ({
        symbol: row.symbol,
        stockName: row.stock_name,
        sector: row.sector ?? '',
        industry: row.industry ?? '',
        firstSeen: row.first_seen,
        lastSeen: row.last_seen,
        lifetimeAppearances: row.lifetime_appearances,
        currentCycleNumber: row.current_cycle_number,
        currentCycleAppearances: row.current_cycle_appearances,
        currentStatus: row.current_status,
        latestClose: toNum(row.latest_close),
        latestPercentChange: toNum(row.latest_percent_change),
        latestValue: toNullableNum(row.latest_value),
      }));

      const auditLogs: AuditLogEntry[] = auditRows.map((row) => ({
        id: row.client_event_id || row.id,
        timestamp: row.timestamp,
        action: row.action,
        symbol: row.symbol ?? undefined,
        tradingDate: row.trading_date ?? undefined,
        snapshotId: row.snapshot_id
          ? snapClientIdByUuid.get(row.snapshot_id) ?? row.snapshot_id
          : undefined,
        details: row.details,
      }));

      const settings: AppSettings = settingsRow
        ? {
            id: 'app-settings',
            reminderEnabled: settingsRow.reminder_enabled,
            reminderTime: settingsRow.reminder_time,
            notificationPermission: settingsRow.notification_permission,
            lastNotifiedDate: settingsRow.last_notified_date,
            theme: settingsRow.theme ?? 'light',
          }
        : { ...DEFAULT_SETTINGS };

      // Ensure derived state is consistent if snapshots exist
      const hasCloudData =
        snapshots.length > 0 || cycles.length > 0 || stocks.length > 0;

      if (!hasCloudData) {
        const empty = createEmptyDatabaseState();
        empty.settings = settings;
        empty.auditLogs = auditLogs;
        return {
          state: empty,
          migrationCompletedAt: settingsRow?.migration_completed_at ?? null,
          hasCloudData: false,
        };
      }

      // Preserve exact archived & open cycles loaded from cloud
      const derived =
        cycles.length === 0 && snapshots.length > 0
          ? recalculateDerivedState(snapshots, dailyStocks, [])
          : { cycles, stocks };

      return {
        state: {
          snapshots,
          dailyStocks,
          cycles: derived.cycles,
          stocks: derived.stocks,
          auditLogs,
          settings,
        },
        migrationCompletedAt: settingsRow?.migration_completed_at ?? null,
        hasCloudData: true,
      };
    },

    async applyMutation(
      userId: string,
      mutation: PendingMutation
    ): Promise<void> {
      switch (mutation.type) {
        case 'IMPORT_SNAPSHOT': {
          const { snapshot, dailyStocks, cycles, stocks, auditLogs } =
            mutation.payload;
          const { error } = await client.rpc('highlist_import_snapshot', {
            p_snapshot: snapshot,
            p_daily_stocks: dailyStocks,
            p_cycles: cycles,
            p_stocks: stocks,
            p_audit_logs: auditLogs,
          });
          if (error) throw new Error(error.message);
          return;
        }

        case 'CORRECT_SNAPSHOT': {
          const { snapshot, dailyStocks, cycles, stocks, auditLogs } =
            mutation.payload;
          const { error } = await client.rpc('highlist_correct_snapshot', {
            p_snapshot: snapshot,
            p_daily_stocks: dailyStocks,
            p_cycles: cycles,
            p_stocks: stocks,
            p_audit_logs: auditLogs,
          });
          if (error) throw new Error(error.message);
          return;
        }

        case 'MARK_READ': {
          const {
            symbol,
            cycleNumber,
            archivedAt,
            latestCloseAtArchive,
            latestPercentChangeAtArchive,
            auditLog,
          } = mutation.payload;
          const { error } = await client.rpc('highlist_archive_cycle', {
            p_symbol: symbol,
            p_cycle_number: cycleNumber,
            p_archived_at: archivedAt,
            p_close_at_archive: latestCloseAtArchive,
            p_pct_at_archive: latestPercentChangeAtArchive,
            p_audit_log: auditLog,
          });
          if (error) throw new Error(error.message);
          return;
        }

        case 'RESTORE_CYCLE': {
          const { symbol, cycleNumber, cycles, stocks, auditLogs } =
            mutation.payload;
          const { error } = await client.rpc('highlist_restore_cycle', {
            p_symbol: symbol,
            p_cycle_number: cycleNumber,
            p_cycles: cycles,
            p_stocks: stocks,
            p_audit_logs: auditLogs,
          });
          if (error) throw new Error(error.message);
          return;
        }

        case 'UPDATE_SETTINGS': {
          await this.saveSettings(userId, mutation.payload.settings);
          return;
        }

        case 'REPLACE_ALL': {
          const s = mutation.payload.state;
          const { error } = await client.rpc('highlist_write_full_state', {
            p_mode: 'replace_all',
            p_snapshots: s.snapshots,
            p_daily_stocks: s.dailyStocks,
            p_cycles: s.cycles,
            p_stocks: s.stocks,
            p_audit_logs: s.auditLogs,
            p_settings: s.settings,
          });
          if (error) throw new Error(error.message);
          return;
        }
      }
    },

    async migrateInitialState(
      userId: string,
      state: DatabaseState
    ): Promise<{ migrationCompletedAt: string }> {
      const nowIso = new Date().toISOString();
      const migrationAudit: AuditLogEntry = {
        id: `audit-migration-${Date.now()}`,
        timestamp: nowIso,
        action: 'CLOUD_MIGRATED',
        details: `Migrated ${state.snapshots.length} snapshot(s), ${state.stocks.length} stock(s), and ${state.cycles.length} cycle(s) from IndexedDB to Supabase.`,
      };

      const { error } = await client.rpc('highlist_write_full_state', {
        p_mode: 'migrate_initial',
        p_snapshots: state.snapshots,
        p_daily_stocks: state.dailyStocks,
        p_cycles: state.cycles,
        p_stocks: state.stocks,
        p_audit_logs: [migrationAudit, ...state.auditLogs],
        p_settings: { ...state.settings, migrationCompletedAt: nowIso },
      });

      if (error) {
        throw new Error(`Cloud migration failed: ${error.message}`);
      }

      // Verify migrated counts in cloud before marking complete
      const verified = await this.loadUserState(userId);
      if (
        verified.state.snapshots.length !== state.snapshots.length ||
        verified.state.cycles.length !== state.cycles.length ||
        verified.state.stocks.length !== state.stocks.length
      ) {
        throw new Error(
          `Migration verification mismatch (expected ${state.snapshots.length} snapshots / ${state.cycles.length} cycles / ${state.stocks.length} stocks, got ${verified.state.snapshots.length} / ${verified.state.cycles.length} / ${verified.state.stocks.length}).`
        );
      }

      return {
        migrationCompletedAt: verified.migrationCompletedAt ?? nowIso,
      };
    },

    async saveSettings(userId: string, settings: AppSettings): Promise<void> {
      const { error } = await client.from('user_settings').upsert(
        {
          user_id: userId,
          reminder_enabled: settings.reminderEnabled,
          reminder_time: settings.reminderTime,
          notification_permission: settings.notificationPermission,
          last_notified_date: settings.lastNotifiedDate,
          theme: settings.theme,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );
      if (error) {
        throw new Error(`Failed to save settings to cloud: ${error.message}`);
      }
    },
  };
}
