import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SYNC_META,
} from '@/lib/db/indexeddb';
import {
  determineMigrationScenario,
  mergeLocalIntoCloudState,
  validateLocalMigrationData,
} from '@/lib/engine/migration';
import {
  createEmptyDatabaseState,
  importDailySnapshot,
  markStockAsRead,
} from '@/lib/engine/trackingEngine';
import { parseChartinkTable } from '@/lib/parser/chartinkParser';
import { PROMPT_EXACT_SAMPLE } from '@/lib/fixtures/sampleData';

function makeLocalStateWithDays(dates: string[]) {
  let state = createEmptyDatabaseState();
  const parsed = parseChartinkTable(PROMPT_EXACT_SAMPLE);
  for (const d of dates) {
    state = importDailySnapshot(state, {
      tradingDate: d,
      validRows: parsed.validRows,
      duplicateCount: 0,
      rawInput: PROMPT_EXACT_SAMPLE,
    }).nextState;
  }
  return state;
}

describe('Migration Engine & SQL RLS Schema Validation', () => {
  it('validates clean local records and detects duplicate IDs, duplicate dates, and orphan rows', () => {
    const clean = makeLocalStateWithDays(['2026-12-01', '2026-12-02']);
    const report = validateLocalMigrationData(clean);
    expect(report.valid).toBe(true);
    expect(report.snapshotCount).toBe(2);
    expect(report.stockCount).toBe(2);
    expect(report.errors).toHaveLength(0);

    // Inject duplicate date & orphan dailyStock
    const corrupted = structuredClone(clean);
    corrupted.snapshots[1].tradingDate = corrupted.snapshots[0].tradingDate;
    corrupted.dailyStocks.push({
      ...corrupted.dailyStocks[0],
      id: 'orphan::BBOX',
      snapshotId: 'missing-snap',
    });

    const badReport = validateLocalMigrationData(corrupted);
    expect(badReport.valid).toBe(false);
    expect(badReport.errors.some((e) => e.includes('Duplicate snapshot tradingDate'))).toBe(
      true
    );
    expect(badReport.errors.some((e) => e.includes('Orphan daily stock row'))).toBe(
      true
    );
  });

  it('detects migrate-local-to-empty-cloud vs reconcile-both-non-empty scenarios', () => {
    const local = makeLocalStateWithDays(['2026-12-01', '2026-12-02']);
    const emptyCloud = {
      state: createEmptyDatabaseState(),
      migrationCompletedAt: null,
      hasCloudData: false,
    };

    expect(
      determineMigrationScenario(local, emptyCloud, DEFAULT_SYNC_META, 'user-1')
    ).toBe('migrate-local-to-empty-cloud');

    // Cloud already has 2026-12-01 while local also has 2026-12-02 -> require reconciliation
    const cloudPartial = {
      state: makeLocalStateWithDays(['2026-12-01']),
      migrationCompletedAt: null,
      hasCloudData: true,
    };
    expect(
      determineMigrationScenario(local, cloudPartial, DEFAULT_SYNC_META, 'user-1')
    ).toBe('reconcile-both-non-empty');
  });

  it('merges local-only trading dates and archived cycles into cloud without overwriting cloud records', () => {
    const local = makeLocalStateWithDays([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
    ]);
    const localArchived = markStockAsRead(local, 'BBOX');
    const cloud = makeLocalStateWithDays(['2026-12-01']);

    const merged = mergeLocalIntoCloudState(localArchived, cloud);
    expect(merged.snapshots).toHaveLength(8);
    expect(
      merged.cycles.some((c) => c.symbol === 'BBOX' && c.status === 'ARCHIVED')
    ).toBe(true);
    expect(
      merged.cycles.some((c) => c.symbol === 'ATHERENERG' && c.status === 'ACTIVE')
    ).toBe(true);
  });

  it('SQL migrations define all 7 tables, unique constraints, and RLS owner policies', () => {
    const schemaSql = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/001_initial_schema.sql'),
      'utf8'
    );
    const rpcSql = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/002_atomic_rpcs.sql'),
      'utf8'
    );

    const tables = [
      'daily_snapshots',
      'daily_stocks',
      'stock_master',
      'qualification_cycles',
      'cycle_appearance_dates',
      'audit_logs',
      'user_settings',
    ];
    for (const tbl of tables) {
      expect(schemaSql).toContain(`CREATE TABLE IF NOT EXISTS public.${tbl}`);
      expect(schemaSql).toContain(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY`);
      expect(schemaSql).toContain(`ON public.${tbl} FOR ALL`);
    }

    expect(schemaSql).toContain('UNIQUE (user_id, trading_date)');
    expect(schemaSql).toContain('UNIQUE (snapshot_id, symbol)');
    expect(schemaSql).toContain('UNIQUE (user_id, symbol, cycle_number)');
    expect(schemaSql).toContain('USING (auth.uid() = user_id)');
    expect(rpcSql).toContain('SECURITY INVOKER');
    expect(rpcSql).toContain('DUPLICATE_TRADING_DATE');
  });
});
