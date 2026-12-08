import { isValidISODate } from '@/lib/date/ist';
import { recalculateDerivedState } from '@/lib/engine/trackingEngine';
import type { CloudLoadResult } from '@/lib/supabase/cloudRepository';
import type {
  AuditLogEntry,
  DatabaseState,
  MigrationScenario,
  MigrationValidationReport,
  SyncMetadata,
} from '@/types/highlist';

/**
 * Checks if a DatabaseState contains any user-created stock/snapshot/cycle data.
 */
export function hasDomainRecords(state: DatabaseState): boolean {
  return (
    state.snapshots.length > 0 ||
    state.cycles.length > 0 ||
    state.stocks.length > 0
  );
}

/**
 * Validates local IndexedDB records before cloud migration:
 * - Duplicate snapshot IDs or duplicate trading dates
 * - Referential integrity between dailyStocks and snapshots
 * - Qualification cycle consistency and archived history preservation
 */
export function validateLocalMigrationData(
  state: DatabaseState
): MigrationValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  const snapshotIds = new Set<string>();
  const tradingDates = new Set<string>();

  for (const snap of state.snapshots) {
    if (!snap.id) {
      errors.push('Found a snapshot with a missing ID.');
      continue;
    }
    if (snapshotIds.has(snap.id)) {
      errors.push(`Duplicate snapshot ID detected: ${snap.id}`);
    }
    snapshotIds.add(snap.id);

    if (!isValidISODate(snap.tradingDate)) {
      errors.push(
        `Invalid snapshot tradingDate "${snap.tradingDate}" on ${snap.id}.`
      );
    } else if (tradingDates.has(snap.tradingDate)) {
      errors.push(`Duplicate snapshot tradingDate detected: ${snap.tradingDate}`);
    }
    tradingDates.add(snap.tradingDate);
  }

  // Referential integrity: dailyStocks -> snapshots + no duplicate symbol per snapshot
  const snapshotSymbols = new Set<string>();
  for (const row of state.dailyStocks) {
    if (!snapshotIds.has(row.snapshotId)) {
      errors.push(
        `Orphan daily stock row (${row.symbol}) references missing snapshot "${row.snapshotId}".`
      );
    }
    const key = `${row.snapshotId}::${row.symbol}`;
    if (snapshotSymbols.has(key)) {
      errors.push(
        `Duplicate stock "${row.symbol}" in snapshot "${row.snapshotId}".`
      );
    }
    snapshotSymbols.add(key);
  }

  // Cycle history integrity
  const cycleKeys = new Set<string>();
  let archivedCount = 0;
  for (const cycle of state.cycles) {
    const key = `${cycle.symbol}::${cycle.cycleNumber}`;
    if (cycleKeys.has(key)) {
      errors.push(
        `Duplicate qualification cycle #${cycle.cycleNumber} for ${cycle.symbol}.`
      );
    }
    cycleKeys.add(key);

    if (cycle.status === 'ARCHIVED') {
      archivedCount += 1;
      if (!cycle.archivedAt) {
        warnings.push(
          `Archived cycle #${cycle.cycleNumber} for ${cycle.symbol} is missing archivedAt timestamp.`
        );
      }
    }
    if (cycle.appearanceDates.length === 0) {
      warnings.push(
        `Cycle #${cycle.cycleNumber} for ${cycle.symbol} has zero appearance dates.`
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    snapshotCount: state.snapshots.length,
    dailyStockCount: state.dailyStocks.length,
    stockCount: state.stocks.length,
    cycleCount: state.cycles.length,
    archivedCount,
  };
}

/**
 * Determines whether the authenticated user needs first-time migration or conflict reconciliation.
 */
export function determineMigrationScenario(
  localState: DatabaseState,
  cloudResult: CloudLoadResult,
  syncMeta: SyncMetadata,
  userId: string
): MigrationScenario {
  const localHasData = hasDomainRecords(localState);
  const cloudHasData = cloudResult.hasCloudData;

  const alreadyMigratedForUser =
    Boolean(cloudResult.migrationCompletedAt) ||
    (Boolean(syncMeta.migrationCompletedAt) && syncMeta.migratedUserId === userId);

  if (!localHasData) {
    return 'none';
  }

  if (!cloudHasData && !alreadyMigratedForUser) {
    return 'migrate-local-to-empty-cloud';
  }

  if (cloudHasData && !alreadyMigratedForUser) {
    // Check if local and cloud already match in snapshot dates & cycle counts;
    // if local contains dates missing from cloud or differs, require explicit reconciliation
    const cloudDates = new Set(cloudResult.state.snapshots.map((s) => s.tradingDate));
    const localHasExtraDates = localState.snapshots.some(
      (s) => !cloudDates.has(s.tradingDate)
    );
    const localHasExtraArchives =
      localState.cycles.filter((c) => c.status === 'ARCHIVED').length >
      cloudResult.state.cycles.filter((c) => c.status === 'ARCHIVED').length;

    if (localHasExtraDates || localHasExtraArchives) {
      return 'reconcile-both-non-empty';
    }
  }

  return 'none';
}

/**
 * Safely merges local-only snapshots and archived cycles into an existing cloud database
 * without overwriting cloud snapshots or existing archive records.
 */
export function mergeLocalIntoCloudState(
  localState: DatabaseState,
  cloudState: DatabaseState
): DatabaseState {
  const cloudDates = new Set(cloudState.snapshots.map((s) => s.tradingDate));
  const localOnlySnapshots = localState.snapshots.filter(
    (s) => !cloudDates.has(s.tradingDate)
  );
  const localOnlySnapshotIds = new Set(localOnlySnapshots.map((s) => s.id));
  const localOnlyDailyStocks = localState.dailyStocks.filter((ds) =>
    localOnlySnapshotIds.has(ds.snapshotId)
  );

  const cloudArchivedKeys = new Set(
    cloudState.cycles
      .filter((c) => c.status === 'ARCHIVED')
      .map((c) => `${c.symbol}::${c.cycleNumber}`)
  );
  const localOnlyArchivedCycles = localState.cycles.filter(
    (c) =>
      c.status === 'ARCHIVED' &&
      !cloudArchivedKeys.has(`${c.symbol}::${c.cycleNumber}`)
  );

  // Preserve all cloud archived cycles + local-only archived cycles; open cycles will be recalculated cleanly
  const preservedArchived = [
    ...cloudState.cycles.filter((c) => c.status === 'ARCHIVED'),
    ...localOnlyArchivedCycles,
  ];

  const mergedSnapshots = [...cloudState.snapshots, ...localOnlySnapshots].sort(
    (a, b) => b.tradingDate.localeCompare(a.tradingDate)
  );
  const mergedDailyStocks = [...cloudState.dailyStocks, ...localOnlyDailyStocks];
  const mergedCyclesInput = [
    ...preservedArchived,
    ...cloudState.cycles.filter((c) => c.status !== 'ARCHIVED'),
  ];

  const recalculated = recalculateDerivedState(
    mergedSnapshots,
    mergedDailyStocks,
    mergedCyclesInput
  );

  const nowIso = new Date().toISOString();
  const auditEntry: AuditLogEntry = {
    id: `audit-reconcile-${Date.now()}`,
    timestamp: nowIso,
    action: 'CLOUD_MIGRATED',
    details: `Reconciled local and cloud data: merged ${localOnlySnapshots.length} local-only snapshot(s) into cloud.`,
  };

  return {
    snapshots: mergedSnapshots,
    dailyStocks: mergedDailyStocks,
    cycles: recalculated.cycles,
    stocks: recalculated.stocks,
    auditLogs: [auditEntry, ...cloudState.auditLogs],
    settings: cloudState.settings,
  };
}
