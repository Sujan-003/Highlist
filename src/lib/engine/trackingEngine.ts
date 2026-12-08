import { isValidISODate } from '@/lib/date/ist';
import type {
  AppSettings,
  AuditLogEntry,
  BackupPayload,
  BackupPreview,
  DailySnapshot,
  DailyStock,
  DatabaseState,
  ParsedStockRow,
  QualificationCycle,
  StockMaster,
  StockStatus,
} from '@/types/highlist';

export const QUALIFICATION_THRESHOLD = 7;

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'app-settings',
  reminderEnabled: true,
  reminderTime: '19:15',
  notificationPermission: 'default',
  lastNotifiedDate: null,
  theme: 'light',
};

export function createEmptyDatabaseState(): DatabaseState {
  return {
    snapshots: [],
    dailyStocks: [],
    cycles: [],
    stocks: [],
    auditLogs: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Pure state-transition helper documenting all five domain states.
 */
export function computeNextStockState(
  currentState: StockStatus,
  event: 'APPEARED' | 'MARKED_READ' | 'RESTORED',
  currentCycleAppearances: number
): StockStatus {
  if (event === 'MARKED_READ') {
    if (currentState === 'ACTIVE' || currentState === 'QUALIFIED') {
      return 'ARCHIVED';
    }
    return currentState;
  }

  if (event === 'RESTORED') {
    return currentState === 'ARCHIVED' ? 'ACTIVE' : currentState;
  }

  // event === 'APPEARED'
  if (currentState === 'UNSEEN' || currentState === 'ARCHIVED') {
    return currentCycleAppearances >= QUALIFICATION_THRESHOLD
      ? 'QUALIFIED'
      : 'TRACKING';
  }
  if (currentState === 'TRACKING') {
    return currentCycleAppearances >= QUALIFICATION_THRESHOLD
      ? 'QUALIFIED'
      : 'TRACKING';
  }
  return currentState;
}

/**
 * Deterministically recalculates all open cycles and StockMaster records
 * from stored snapshots, dailyStocks, and preserved archived cycles.
 */
export function recalculateDerivedState(
  snapshots: DailySnapshot[],
  dailyStocks: DailyStock[],
  existingCycles: QualificationCycle[]
): {
  cycles: QualificationCycle[];
  stocks: StockMaster[];
  newlyQualifiedSymbols: string[];
} {
  const nowIso = new Date().toISOString();

  // Map existing open cycles to preserve qualifiedAt timestamps when still active
  const prevOpenCycleBySymbol = new Map<string, QualificationCycle>();
  const archivedCyclesBySymbol = new Map<string, QualificationCycle[]>();

  for (const cycle of existingCycles) {
    if (cycle.status === 'ARCHIVED') {
      const list = archivedCyclesBySymbol.get(cycle.symbol) ?? [];
      list.push({ ...cycle, appearanceDates: [...cycle.appearanceDates].sort() });
      archivedCyclesBySymbol.set(cycle.symbol, list);
    } else {
      prevOpenCycleBySymbol.set(cycle.symbol, cycle);
    }
  }

  // Group DailyStock rows by symbol, deduplicating per tradingDate
  const snapshotDateById = new Map<string, string>();
  for (const snap of snapshots) {
    snapshotDateById.set(snap.id, snap.tradingDate);
  }

  const rowsBySymbolAndDate = new Map<string, Map<string, DailyStock>>();
  for (const row of dailyStocks) {
    const tradingDate = snapshotDateById.get(row.snapshotId) ?? row.tradingDate;
    if (!tradingDate) continue;
    let dateMap = rowsBySymbolAndDate.get(row.symbol);
    if (!dateMap) {
      dateMap = new Map<string, DailyStock>();
      rowsBySymbolAndDate.set(row.symbol, dateMap);
    }
    if (!dateMap.has(tradingDate)) {
      dateMap.set(tradingDate, { ...row, tradingDate });
    }
  }

  const allSymbols = new Set<string>([
    ...rowsBySymbolAndDate.keys(),
    ...archivedCyclesBySymbol.keys(),
  ]);

  const nextCycles: QualificationCycle[] = [];
  const nextStocks: StockMaster[] = [];
  const newlyQualifiedSymbols: string[] = [];

  for (const symbol of Array.from(allSymbols).sort()) {
    const archivedList = (archivedCyclesBySymbol.get(symbol) ?? []).sort(
      (a, b) => a.cycleNumber - b.cycleNumber
    );
    for (const arch of archivedList) {
      nextCycles.push(arch);
    }

    const dateMap = rowsBySymbolAndDate.get(symbol);
    const allDates = dateMap ? Array.from(dateMap.keys()).sort() : [];

    // Find max date locked inside archived cycles for this symbol
    let maxArchivedDate: string | null = null;
    let maxCycleNum = 0;
    for (const arch of archivedList) {
      if (arch.cycleNumber > maxCycleNum) maxCycleNum = arch.cycleNumber;
      for (const d of arch.appearanceDates) {
        if (!maxArchivedDate || d > maxArchivedDate) {
          maxArchivedDate = d;
        }
      }
      if (arch.lastSeenDate && (!maxArchivedDate || arch.lastSeenDate > maxArchivedDate)) {
        maxArchivedDate = arch.lastSeenDate;
      }
    }

    const openDates = maxArchivedDate
      ? allDates.filter((d) => d > maxArchivedDate)
      : allDates;

    const latestDateOverall =
      allDates.length > 0 ? allDates[allDates.length - 1] : null;
    const latestRowOverall =
      latestDateOverall && dateMap ? dateMap.get(latestDateOverall) : undefined;

    if (openDates.length > 0 && dateMap) {
      const cycleNumber = maxCycleNum + 1;
      const latestOpenDate = openDates[openDates.length - 1];
      const latestOpenRow = dateMap.get(latestOpenDate)!;
      const prevOpen = prevOpenCycleBySymbol.get(symbol);
      const isQualified = openDates.length >= QUALIFICATION_THRESHOLD;
      const cycleStatus: QualificationCycle['status'] = isQualified
        ? 'ACTIVE'
        : 'TRACKING';

      const qualifiedDate = isQualified ? openDates[QUALIFICATION_THRESHOLD - 1] : null;
      const wasAlreadyActive =
        prevOpen?.cycleNumber === cycleNumber && prevOpen.status === 'ACTIVE';

      if (isQualified && !wasAlreadyActive) {
        newlyQualifiedSymbols.push(symbol);
      }

      const openCycle: QualificationCycle = {
        id: `${symbol}::cycle-${cycleNumber}`,
        symbol,
        stockName: latestOpenRow.stockName,
        sector: latestOpenRow.sector,
        industry: latestOpenRow.industry,
        cycleNumber,
        startedAt: openDates[0],
        qualifiedDate,
        qualifiedAt: isQualified ? prevOpen?.qualifiedAt ?? nowIso : null,
        archivedAt: null,
        appearanceDates: openDates,
        status: cycleStatus,
        latestClose: latestOpenRow.close,
        latestPercentChange: latestOpenRow.percentChange,
        latestValue: latestOpenRow.value,
        lastSeenDate: latestOpenDate,
        latestCloseAtArchive: null,
        latestPercentChangeAtArchive: null,
      };
      nextCycles.push(openCycle);

      nextStocks.push({
        symbol,
        stockName: latestRowOverall?.stockName ?? latestOpenRow.stockName,
        sector: latestRowOverall?.sector ?? latestOpenRow.sector,
        industry: latestRowOverall?.industry ?? latestOpenRow.industry,
        firstSeen: allDates[0],
        lastSeen: latestDateOverall ?? latestOpenDate,
        lifetimeAppearances: allDates.length,
        currentCycleNumber: cycleNumber,
        currentCycleAppearances: openDates.length,
        currentStatus: cycleStatus,
        latestClose: latestRowOverall?.close ?? latestOpenRow.close,
        latestPercentChange:
          latestRowOverall?.percentChange ?? latestOpenRow.percentChange,
        latestValue: latestRowOverall?.value ?? latestOpenRow.value,
      });
    } else if (archivedList.length > 0) {
      const lastArchived = archivedList[archivedList.length - 1];
      nextStocks.push({
        symbol,
        stockName: latestRowOverall?.stockName ?? lastArchived.stockName,
        sector: latestRowOverall?.sector ?? lastArchived.sector,
        industry: latestRowOverall?.industry ?? lastArchived.industry,
        firstSeen: allDates[0] ?? lastArchived.startedAt,
        lastSeen: latestDateOverall ?? lastArchived.lastSeenDate,
        lifetimeAppearances:
          allDates.length > 0
            ? allDates.length
            : archivedList.reduce((acc, c) => acc + c.appearanceDates.length, 0),
        currentCycleNumber: lastArchived.cycleNumber,
        currentCycleAppearances: 0,
        currentStatus: 'ARCHIVED',
        latestClose:
          latestRowOverall?.close ??
          lastArchived.latestCloseAtArchive ??
          lastArchived.latestClose,
        latestPercentChange:
          latestRowOverall?.percentChange ??
          lastArchived.latestPercentChangeAtArchive ??
          lastArchived.latestPercentChange,
        latestValue: latestRowOverall?.value ?? lastArchived.latestValue,
      });
    }
  }

  return {
    cycles: nextCycles,
    stocks: nextStocks,
    newlyQualifiedSymbols,
  };
}

export interface ImportSnapshotParams {
  tradingDate: string;
  validRows: ParsedStockRow[];
  duplicateCount: number;
  rawInput: string;
  nowIso?: string;
}

export interface ImportSnapshotOutcome {
  nextState: DatabaseState;
  snapshot: DailySnapshot;
  newlyQualifiedSymbols: string[];
}

/**
 * Validates and imports a new daily snapshot for a trading date.
 * Rejects duplicate trading dates.
 */
export function importDailySnapshot(
  state: DatabaseState,
  params: ImportSnapshotParams
): ImportSnapshotOutcome {
  const { tradingDate, validRows, duplicateCount, rawInput } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();

  if (!isValidISODate(tradingDate)) {
    throw new Error(`Invalid trading date "${tradingDate}". Use YYYY-MM-DD.`);
  }
  if (validRows.length === 0) {
    throw new Error('Cannot import a snapshot with zero valid stock symbols.');
  }
  const existing = state.snapshots.find((s) => s.tradingDate === tradingDate);
  if (existing) {
    throw new Error(
      `A snapshot for ${tradingDate} already exists (${existing.id}). Use the snapshot correction workflow in History & Settings to replace it.`
    );
  }

  const snapshotId = makeId(`snap-${tradingDate}`);
  const snapshot: DailySnapshot = {
    id: snapshotId,
    tradingDate,
    importedAt: nowIso,
    updatedAt: nowIso,
    stockCount: validRows.length,
    duplicateCount,
    rawInput,
    status: 'ACTIVE',
  };

  // Deduplicate by symbol defensively
  const uniqueBySymbol = new Map<string, ParsedStockRow>();
  for (const row of validRows) {
    if (!uniqueBySymbol.has(row.symbol)) {
      uniqueBySymbol.set(row.symbol, row);
    }
  }

  const newDailyStocks: DailyStock[] = Array.from(uniqueBySymbol.values()).map(
    (row) => ({
      id: `${snapshotId}::${row.symbol}`,
      snapshotId,
      tradingDate,
      symbol: row.symbol,
      stockName: row.stockName,
      close: row.close ?? 0,
      percentChange: row.percentChange ?? 0,
      value: row.value,
      sector: row.sector,
      industry: row.industry,
      rawClose: row.rawClose,
      rawPercentChange: row.rawPercentChange,
      rawValue: row.rawValue,
    })
  );

  const nextSnapshots = [...state.snapshots, snapshot].sort((a, b) =>
    b.tradingDate.localeCompare(a.tradingDate)
  );
  const nextDailyStocks = [...state.dailyStocks, ...newDailyStocks];

  const recalculated = recalculateDerivedState(
    nextSnapshots,
    nextDailyStocks,
    state.cycles
  );

  const nextAuditLogs: AuditLogEntry[] = [
    {
      id: makeId('audit'),
      timestamp: nowIso,
      action: 'SNAPSHOT_IMPORTED',
      tradingDate,
      snapshotId,
      details: `Imported ${newDailyStocks.length} unique stocks for ${tradingDate}${
        duplicateCount > 0 ? ` (${duplicateCount} duplicate rows ignored)` : ''
      }.`,
    },
    ...recalculated.newlyQualifiedSymbols.map((symbol) => ({
      id: makeId('audit'),
      timestamp: nowIso,
      action: 'STOCK_QUALIFIED' as const,
      symbol,
      tradingDate,
      snapshotId,
      details: `${symbol} reached ${QUALIFICATION_THRESHOLD} distinct appearances (TRACKING -> QUALIFIED -> ACTIVE).`,
    })),
    ...state.auditLogs,
  ];

  return {
    nextState: {
      ...state,
      snapshots: nextSnapshots,
      dailyStocks: nextDailyStocks,
      cycles: recalculated.cycles,
      stocks: recalculated.stocks,
      auditLogs: nextAuditLogs,
    },
    snapshot,
    newlyQualifiedSymbols: recalculated.newlyQualifiedSymbols,
  };
}

/**
 * Controlled replacement of an existing historical snapshot.
 * Recalculates all open appearance counts & qualification states while keeping archived cycles intact.
 */
export function correctDailySnapshot(
  state: DatabaseState,
  snapshotId: string,
  params: {
    validRows: ParsedStockRow[];
    duplicateCount: number;
    rawInput: string;
    nowIso?: string;
  }
): ImportSnapshotOutcome {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const target = state.snapshots.find((s) => s.id === snapshotId);
  if (!target) {
    throw new Error(`Snapshot "${snapshotId}" not found.`);
  }
  if (params.validRows.length === 0) {
    throw new Error('Corrected snapshot must contain at least one valid stock.');
  }

  const uniqueBySymbol = new Map<string, ParsedStockRow>();
  for (const row of params.validRows) {
    if (!uniqueBySymbol.has(row.symbol)) {
      uniqueBySymbol.set(row.symbol, row);
    }
  }

  const updatedSnapshot: DailySnapshot = {
    ...target,
    updatedAt: nowIso,
    stockCount: uniqueBySymbol.size,
    duplicateCount: params.duplicateCount,
    rawInput: params.rawInput,
    status: 'CORRECTED',
  };

  const prevSymbols = new Set(
    state.dailyStocks
      .filter((ds) => ds.snapshotId === snapshotId)
      .map((ds) => ds.symbol)
  );
  const nextSymbols = new Set(uniqueBySymbol.keys());
  const addedCount = Array.from(nextSymbols).filter((s) => !prevSymbols.has(s)).length;
  const removedCount = Array.from(prevSymbols).filter((s) => !nextSymbols.has(s)).length;

  const replacementStocks: DailyStock[] = Array.from(uniqueBySymbol.values()).map(
    (row) => ({
      id: `${snapshotId}::${row.symbol}`,
      snapshotId,
      tradingDate: target.tradingDate,
      symbol: row.symbol,
      stockName: row.stockName,
      close: row.close ?? 0,
      percentChange: row.percentChange ?? 0,
      value: row.value,
      sector: row.sector,
      industry: row.industry,
      rawClose: row.rawClose,
      rawPercentChange: row.rawPercentChange,
      rawValue: row.rawValue,
    })
  );

  const nextSnapshots = state.snapshots.map((s) =>
    s.id === snapshotId ? updatedSnapshot : s
  );
  const nextDailyStocks = [
    ...state.dailyStocks.filter((ds) => ds.snapshotId !== snapshotId),
    ...replacementStocks,
  ];

  const recalculated = recalculateDerivedState(
    nextSnapshots,
    nextDailyStocks,
    state.cycles
  );

  const nextAuditLogs: AuditLogEntry[] = [
    {
      id: makeId('audit'),
      timestamp: nowIso,
      action: 'SNAPSHOT_CORRECTED',
      tradingDate: target.tradingDate,
      snapshotId,
      details: `Corrected snapshot for ${target.tradingDate}: ${uniqueBySymbol.size} stocks (${addedCount} added, ${removedCount} removed). Appearance counts recalculated.`,
    },
    ...recalculated.newlyQualifiedSymbols.map((symbol) => ({
      id: makeId('audit'),
      timestamp: nowIso,
      action: 'STOCK_QUALIFIED' as const,
      symbol,
      tradingDate: target.tradingDate,
      snapshotId,
      details: `${symbol} qualified after snapshot correction (TRACKING -> QUALIFIED -> ACTIVE).`,
    })),
    ...state.auditLogs,
  ];

  return {
    nextState: {
      ...state,
      snapshots: nextSnapshots,
      dailyStocks: nextDailyStocks,
      cycles: recalculated.cycles,
      stocks: recalculated.stocks,
      auditLogs: nextAuditLogs,
    },
    snapshot: updatedSnapshot,
    newlyQualifiedSymbols: recalculated.newlyQualifiedSymbols,
  };
}

/**
 * Marks an active watchlist stock as READ, closing its current cycle into Read Archive.
 * Future appearances will start a brand-new cycle requiring 7 new distinct appearances.
 */
export function markStockAsRead(
  state: DatabaseState,
  symbol: string,
  nowIso: string = new Date().toISOString()
): DatabaseState {
  const normalizedSymbol = symbol.trim().toUpperCase();
  const activeCycle = state.cycles.find(
    (c) => c.symbol === normalizedSymbol && c.status === 'ACTIVE'
  );
  if (!activeCycle) {
    throw new Error(`No active watchlist cycle found for ${normalizedSymbol}.`);
  }

  const archivedCycle: QualificationCycle = {
    ...activeCycle,
    status: 'ARCHIVED',
    archivedAt: nowIso,
    latestCloseAtArchive: activeCycle.latestClose,
    latestPercentChangeAtArchive: activeCycle.latestPercentChange,
  };

  const nextCycles = state.cycles.map((c) =>
    c.id === activeCycle.id ? archivedCycle : c
  );

  const nextStocks = state.stocks.map((s) =>
    s.symbol === normalizedSymbol
      ? {
          ...s,
          currentStatus: 'ARCHIVED' as const,
          currentCycleAppearances: 0,
        }
      : s
  );

  const auditEntry: AuditLogEntry = {
    id: makeId('audit'),
    timestamp: nowIso,
    action: 'STOCK_ARCHIVED',
    symbol: normalizedSymbol,
    details: `Marked ${normalizedSymbol} READ (Cycle #${activeCycle.cycleNumber} archived with ${activeCycle.appearanceDates.length} appearances).`,
  };

  return {
    ...state,
    cycles: nextCycles,
    stocks: nextStocks,
    auditLogs: [auditEntry, ...state.auditLogs],
  };
}

/**
 * Restores an archived cycle back to the Active Watchlist, preserving audit history
 * and preventing duplicate open/active cycles for the same symbol.
 */
export function restoreArchivedCycle(
  state: DatabaseState,
  cycleId: string,
  nowIso: string = new Date().toISOString()
): DatabaseState {
  const target = state.cycles.find((c) => c.id === cycleId);
  if (!target || target.status !== 'ARCHIVED') {
    throw new Error('Archived cycle not found.');
  }

  const existingActive = state.cycles.find(
    (c) => c.symbol === target.symbol && c.status === 'ACTIVE' && c.id !== cycleId
  );
  if (existingActive) {
    throw new Error(
      `${target.symbol} already has an active cycle (#${existingActive.cycleNumber}) on the Active Watchlist. Archive it before restoring an earlier cycle.`
    );
  }

  // If a newer incomplete TRACKING cycle started after this archive, absorb its post-archive dates
  // so there is never more than one open cycle for a symbol.
  const newerTracking = state.cycles.find(
    (c) =>
      c.symbol === target.symbol &&
      c.status === 'TRACKING' &&
      c.cycleNumber > target.cycleNumber
  );

  const mergedDates = newerTracking
    ? Array.from(
        new Set([...target.appearanceDates, ...newerTracking.appearanceDates])
      ).sort()
    : [...target.appearanceDates].sort();

  const restoredCycle: QualificationCycle = {
    ...target,
    status: 'ACTIVE',
    archivedAt: null,
    appearanceDates: mergedDates,
    lastSeenDate: newerTracking ? newerTracking.lastSeenDate : target.lastSeenDate,
    latestClose: newerTracking ? newerTracking.latestClose : target.latestClose,
    latestPercentChange: newerTracking
      ? newerTracking.latestPercentChange
      : target.latestPercentChange,
    latestValue: newerTracking ? newerTracking.latestValue : target.latestValue,
    latestCloseAtArchive: null,
    latestPercentChangeAtArchive: null,
  };

  const nextCycles = state.cycles
    .filter((c) => c.id !== newerTracking?.id)
    .map((c) => (c.id === cycleId ? restoredCycle : c));

  const nextStocks = state.stocks.map((s) =>
    s.symbol === target.symbol
      ? {
          ...s,
          currentStatus: 'ACTIVE' as const,
          currentCycleNumber: restoredCycle.cycleNumber,
          currentCycleAppearances: restoredCycle.appearanceDates.length,
          latestClose: restoredCycle.latestClose,
          latestPercentChange: restoredCycle.latestPercentChange,
          latestValue: restoredCycle.latestValue,
        }
      : s
  );

  const auditEntry: AuditLogEntry = {
    id: makeId('audit'),
    timestamp: nowIso,
    action: 'CYCLE_RESTORED',
    symbol: target.symbol,
    details: `Restored ${target.symbol} Cycle #${target.cycleNumber} from Read Archive back to Active Watchlist${
      newerTracking
        ? ` (merged ${newerTracking.appearanceDates.length} post-archive tracking appearance(s))`
        : ''
    }.`,
  };

  return {
    ...state,
    cycles: nextCycles,
    stocks: nextStocks,
    auditLogs: [auditEntry, ...state.auditLogs],
  };
}

/**
 * Builds a structured JSON backup payload from current database state.
 */
export function buildBackupPayload(
  state: DatabaseState,
  exportedAt: string = new Date().toISOString()
): BackupPayload {
  return {
    app: 'highlist',
    schemaVersion: 1,
    exportedAt,
    data: {
      snapshots: state.snapshots,
      dailyStocks: state.dailyStocks,
      cycles: state.cycles,
      stocks: state.stocks,
      auditLogs: state.auditLogs,
      settings: state.settings,
    },
  };
}

/**
 * Validates raw JSON backup text and detects duplicate/conflicting records
 * against the user's existing local database.
 */
export function inspectBackupJson(
  rawJson: string,
  currentState: DatabaseState
): BackupPreview {
  const emptyError = (errors: string[]): BackupPreview => ({
    valid: false,
    errors,
    exportedAt: null,
    schemaVersion: null,
    snapshotCount: 0,
    dailyStockCount: 0,
    cycleCount: 0,
    stockCount: 0,
    duplicateSnapshotDates: [],
    existingSnapshotCount: currentState.snapshots.length,
    payload: null,
  });

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return emptyError(['Invalid JSON file. Could not parse backup contents.']);
  }

  if (!parsed || typeof parsed !== 'object') {
    return emptyError(['Backup root must be a JSON object.']);
  }

  const obj = parsed as Record<string, unknown>;
  const errors: string[] = [];

  if (obj.app !== 'highlist') {
    errors.push('Not a recognized Highlist backup file (missing app: "highlist").');
  }
  if (obj.schemaVersion !== 1) {
    errors.push(
      `Unsupported backup schema version (${String(obj.schemaVersion)}). Expected 1.`
    );
  }
  if (typeof obj.exportedAt !== 'string' || Number.isNaN(Date.parse(obj.exportedAt))) {
    errors.push('Missing or invalid exportedAt timestamp.');
  }

  const data = obj.data as Record<string, unknown> | undefined;
  if (!data || typeof data !== 'object') {
    return emptyError([...errors, 'Backup is missing "data" section.']);
  }

  const arrayKeys = ['snapshots', 'dailyStocks', 'cycles', 'stocks', 'auditLogs'] as const;
  for (const key of arrayKeys) {
    if (!Array.isArray(data[key])) {
      errors.push(`Backup data.${key} must be an array.`);
    }
  }

  if (errors.length > 0) {
    return emptyError(errors);
  }

  const payload = parsed as BackupPayload;
  for (const snap of payload.data.snapshots) {
    if (!snap.id || !isValidISODate(snap.tradingDate)) {
      errors.push(`Invalid snapshot record detected (${snap.id ?? 'unknown'}).`);
      break;
    }
  }

  if (errors.length > 0) {
    return emptyError(errors);
  }

  const existingDates = new Set(currentState.snapshots.map((s) => s.tradingDate));
  const duplicateSnapshotDates = payload.data.snapshots
    .map((s) => s.tradingDate)
    .filter((d) => existingDates.has(d))
    .sort();

  return {
    valid: true,
    errors: [],
    exportedAt: payload.exportedAt,
    schemaVersion: payload.schemaVersion,
    snapshotCount: payload.data.snapshots.length,
    dailyStockCount: payload.data.dailyStocks.length,
    cycleCount: payload.data.cycles.length,
    stockCount: payload.data.stocks.length,
    duplicateSnapshotDates,
    existingSnapshotCount: currentState.snapshots.length,
    payload,
  };
}

/**
 * Applies a validated backup payload using either 'replace' or 'merge' (skip duplicate dates).
 */
export function applyBackupPayload(
  currentState: DatabaseState,
  payload: BackupPayload,
  mode: 'replace' | 'merge',
  nowIso: string = new Date().toISOString()
): DatabaseState {
  const auditEntry: AuditLogEntry = {
    id: makeId('audit'),
    timestamp: nowIso,
    action: 'BACKUP_IMPORTED',
    details: `Imported JSON backup (${mode} mode) created at ${payload.exportedAt} with ${payload.data.snapshots.length} snapshot(s).`,
  };

  if (mode === 'replace') {
    const restoredSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...(payload.data.settings ?? {}),
      id: 'app-settings',
    };
    const recalculated = recalculateDerivedState(
      payload.data.snapshots,
      payload.data.dailyStocks,
      payload.data.cycles
    );
    return {
      snapshots: [...payload.data.snapshots].sort((a, b) =>
        b.tradingDate.localeCompare(a.tradingDate)
      ),
      dailyStocks: payload.data.dailyStocks,
      cycles: recalculated.cycles,
      stocks: recalculated.stocks,
      auditLogs: [auditEntry, ...(payload.data.auditLogs ?? [])],
      settings: restoredSettings,
    };
  }

  // Merge mode: preserve existing snapshots, add only non-duplicate trading dates
  const existingDates = new Set(currentState.snapshots.map((s) => s.tradingDate));
  const newSnapshots = payload.data.snapshots.filter(
    (s) => !existingDates.has(s.tradingDate)
  );
  const newSnapshotIds = new Set(newSnapshots.map((s) => s.id));
  const newDailyStocks = payload.data.dailyStocks.filter((ds) =>
    newSnapshotIds.has(ds.snapshotId)
  );

  // Merge archived cycles that don't duplicate existing cycle IDs
  const existingCycleIds = new Set(currentState.cycles.map((c) => c.id));
  const additionalArchivedCycles = payload.data.cycles.filter(
    (c) => c.status === 'ARCHIVED' && !existingCycleIds.has(c.id)
  );

  const mergedSnapshots = [...currentState.snapshots, ...newSnapshots].sort((a, b) =>
    b.tradingDate.localeCompare(a.tradingDate)
  );
  const mergedDailyStocks = [...currentState.dailyStocks, ...newDailyStocks];
  const mergedCyclesInput = [...currentState.cycles, ...additionalArchivedCycles];

  const recalculated = recalculateDerivedState(
    mergedSnapshots,
    mergedDailyStocks,
    mergedCyclesInput
  );

  return {
    snapshots: mergedSnapshots,
    dailyStocks: mergedDailyStocks,
    cycles: recalculated.cycles,
    stocks: recalculated.stocks,
    auditLogs: [auditEntry, ...currentState.auditLogs],
    settings: currentState.settings,
  };
}
