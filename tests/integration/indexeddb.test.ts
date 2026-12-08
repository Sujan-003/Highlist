import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearDatabase,
  loadDatabaseState,
  PROD_DB_NAME,
  saveDatabaseState,
} from '@/lib/db/indexeddb';
import {
  createEmptyDatabaseState,
  importDailySnapshot,
  markStockAsRead,
} from '@/lib/engine/trackingEngine';
import { parseChartinkTable } from '@/lib/parser/chartinkParser';

describe('IndexedDB Persistence Layer', () => {
  beforeEach(async () => {
    await clearDatabase(PROD_DB_NAME);
  });

  it('starts with an empty database and persists snapshots, cycles, and archives across reloads', async () => {
    const initial = await loadDatabaseState(PROD_DB_NAME);
    expect(initial.snapshots).toHaveLength(0);
    expect(initial.stocks).toHaveLength(0);
    expect(initial.cycles).toHaveLength(0);

    let state = createEmptyDatabaseState();
    const tsv =
      'Sr.\tStock Name\tSymbol\tclose\t%_change\tValue\tsector\tindustry\n1\tBlack Box Ltd\tBBOX\t1,073.8\t2.59%\t845.56\ti.t\tsoftware';
    const parsed = parseChartinkTable(tsv);

    for (let d = 1; d <= 7; d++) {
      state = importDailySnapshot(state, {
        tradingDate: `2026-12-0${d}`,
        validRows: parsed.validRows,
        duplicateCount: 0,
        rawInput: tsv,
      }).nextState;
    }

    state = markStockAsRead(state, 'BBOX');
    await saveDatabaseState(state, PROD_DB_NAME);

    // Simulate page refresh / browser reopen by reading fresh from IndexedDB
    const reloaded = await loadDatabaseState(PROD_DB_NAME);
    expect(reloaded.snapshots).toHaveLength(7);
    expect(reloaded.stocks).toHaveLength(1);
    expect(reloaded.stocks[0].currentStatus).toBe('ARCHIVED');
    expect(reloaded.cycles).toHaveLength(1);
    expect(reloaded.cycles[0].status).toBe('ARCHIVED');
    expect(reloaded.auditLogs.length).toBeGreaterThanOrEqual(8);
  });
});
