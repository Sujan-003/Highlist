export type StockStatus =
  | 'UNSEEN'
  | 'TRACKING'
  | 'QUALIFIED'
  | 'ACTIVE'
  | 'ARCHIVED';

export type CycleStatus = 'TRACKING' | 'ACTIVE' | 'ARCHIVED';

export type SnapshotStatus = 'ACTIVE' | 'CORRECTED';

export interface DailySnapshot {
  id: string;
  tradingDate: string; // YYYY-MM-DD (Asia/Kolkata)
  importedAt: string; // ISO timestamp
  updatedAt: string; // ISO timestamp
  stockCount: number; // Valid unique symbols imported
  duplicateCount: number;
  rawInput: string;
  status: SnapshotStatus;
}

export interface DailyStock {
  id: string; // `${snapshotId}::${symbol}`
  snapshotId: string;
  tradingDate: string; // YYYY-MM-DD
  symbol: string;
  stockName: string;
  close: number;
  percentChange: number;
  value: number | null;
  sector: string;
  industry: string;
  rawClose: string;
  rawPercentChange: string;
  rawValue: string;
}

export interface StockMaster {
  symbol: string;
  stockName: string;
  sector: string;
  industry: string;
  firstSeen: string; // YYYY-MM-DD
  lastSeen: string; // YYYY-MM-DD
  lifetimeAppearances: number;
  currentCycleNumber: number;
  currentCycleAppearances: number;
  currentStatus: StockStatus;
  latestClose: number;
  latestPercentChange: number;
  latestValue: number | null;
}

export interface QualificationCycle {
  id: string; // `${symbol}::cycle-${cycleNumber}`
  symbol: string;
  stockName: string;
  sector: string;
  industry: string;
  cycleNumber: number;
  startedAt: string; // YYYY-MM-DD (first appearance date in cycle)
  qualifiedDate: string | null; // YYYY-MM-DD (7th appearance date)
  qualifiedAt: string | null; // ISO timestamp
  archivedAt: string | null; // ISO timestamp
  appearanceDates: string[]; // Sorted distinct YYYY-MM-DD dates in this cycle
  status: CycleStatus;
  latestClose: number;
  latestPercentChange: number;
  latestValue: number | null;
  lastSeenDate: string; // YYYY-MM-DD
  latestCloseAtArchive: number | null;
  latestPercentChangeAtArchive: number | null;
}

export type AuditActionType =
  | 'SNAPSHOT_IMPORTED'
  | 'SNAPSHOT_CORRECTED'
  | 'STOCK_QUALIFIED'
  | 'STOCK_ARCHIVED'
  | 'CYCLE_RESTORED'
  | 'BACKUP_IMPORTED'
  | 'CLOUD_MIGRATED';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  action: AuditActionType;
  symbol?: string;
  tradingDate?: string;
  snapshotId?: string;
  details: string;
}

export interface AppSettings {
  id: 'app-settings';
  reminderEnabled: boolean;
  reminderTime: string; // HH:mm in Asia/Kolkata, default "19:15"
  notificationPermission: NotificationPermission | 'unsupported';
  lastNotifiedDate: string | null; // YYYY-MM-DD in Asia/Kolkata
  theme: 'light';
}

export type ParsedRowStatus = 'valid' | 'duplicate' | 'invalid';

export interface ParsedStockRow {
  rowNumber: number; // 1-based line number in original paste
  sr: string;
  stockName: string;
  symbol: string;
  close: number | null;
  percentChange: number | null;
  value: number | null;
  sector: string;
  industry: string;
  rawClose: string;
  rawPercentChange: string;
  rawValue: string;
  status: ParsedRowStatus;
  errors: string[];
  rawLine: string;
}

export interface ParseResult {
  rows: ParsedStockRow[];
  validRows: ParsedStockRow[];
  duplicateRows: ParsedStockRow[];
  invalidRows: ParsedStockRow[];
  totalNonEmptyRows: number;
  hasHeader: boolean;
  headerColumns: string[];
  canImport: boolean;
  blockingErrors: string[];
}

export interface BackupPayload {
  app: 'highlist';
  schemaVersion: 1;
  exportedAt: string;
  data: {
    snapshots: DailySnapshot[];
    dailyStocks: DailyStock[];
    cycles: QualificationCycle[];
    stocks: StockMaster[];
    auditLogs: AuditLogEntry[];
    settings: AppSettings;
  };
}

export interface BackupPreview {
  valid: boolean;
  errors: string[];
  exportedAt: string | null;
  schemaVersion: number | null;
  snapshotCount: number;
  dailyStockCount: number;
  cycleCount: number;
  stockCount: number;
  duplicateSnapshotDates: string[];
  existingSnapshotCount: number;
  payload: BackupPayload | null;
}

export interface DatabaseState {
  snapshots: DailySnapshot[];
  dailyStocks: DailyStock[];
  cycles: QualificationCycle[];
  stocks: StockMaster[];
  auditLogs: AuditLogEntry[];
  settings: AppSettings;
}

export type SyncStatus =
  | 'local-only'
  | 'synced'
  | 'syncing'
  | 'offline'
  | 'pending'
  | 'error';

export type PendingMutation =
  | {
      id: string;
      queuedAt: string;
      type: 'IMPORT_SNAPSHOT';
      payload: {
        snapshot: DailySnapshot;
        dailyStocks: DailyStock[];
        cycles: QualificationCycle[];
        stocks: StockMaster[];
        auditLogs: AuditLogEntry[];
      };
    }
  | {
      id: string;
      queuedAt: string;
      type: 'CORRECT_SNAPSHOT';
      payload: {
        snapshot: DailySnapshot;
        dailyStocks: DailyStock[];
        cycles: QualificationCycle[];
        stocks: StockMaster[];
        auditLogs: AuditLogEntry[];
      };
    }
  | {
      id: string;
      queuedAt: string;
      type: 'MARK_READ';
      payload: {
        symbol: string;
        cycleNumber: number;
        archivedAt: string;
        latestCloseAtArchive: number | null;
        latestPercentChangeAtArchive: number | null;
        auditLog: AuditLogEntry;
      };
    }
  | {
      id: string;
      queuedAt: string;
      type: 'RESTORE_CYCLE';
      payload: {
        symbol: string;
        cycleNumber: number;
        cycles: QualificationCycle[];
        stocks: StockMaster[];
        auditLogs: AuditLogEntry[];
      };
    }
  | {
      id: string;
      queuedAt: string;
      type: 'UPDATE_SETTINGS';
      payload: {
        settings: AppSettings;
      };
    }
  | {
      id: string;
      queuedAt: string;
      type: 'REPLACE_ALL';
      payload: {
        state: DatabaseState;
      };
    };

export interface SyncMetadata {
  id: 'sync-meta';
  lastSyncedAt: string | null;
  migrationCompletedAt: string | null;
  migratedUserId: string | null;
  lastError: string | null;
}

export interface MigrationValidationReport {
  valid: boolean;
  errors: string[];
  warnings: string[];
  snapshotCount: number;
  dailyStockCount: number;
  stockCount: number;
  cycleCount: number;
  archivedCount: number;
}

export type MigrationScenario =
  | 'none'
  | 'migrate-local-to-empty-cloud'
  | 'reconcile-both-non-empty';
