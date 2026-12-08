import { describe, expect, it } from 'vitest';
import {
  applyBackupPayload,
  buildBackupPayload,
  computeNextStockState,
  correctDailySnapshot,
  createEmptyDatabaseState,
  importDailySnapshot,
  inspectBackupJson,
  markStockAsRead,
  restoreArchivedCycle,
} from '@/lib/engine/trackingEngine';
import { evaluateReminderStatus } from '@/lib/date/ist';
import { parseChartinkTable } from '@/lib/parser/chartinkParser';
import type { DatabaseState } from '@/types/highlist';

function makeDayTsv(
  rows: Array<{
    symbol: string;
    name?: string;
    close?: string;
    pct?: string;
    sector?: string;
  }>
): string {
  const header =
    'Sr.\tStock Name\tSymbol\tclose\t%_change\tValue\tsector\tindustry\tAdd Column';
  const body = rows.map(
    (r, idx) =>
      `${idx + 1}\t${r.name ?? `${r.symbol} Ltd`}\t${r.symbol}\t${r.close ?? '1,000.0'}\t${r.pct ?? '2.00%'}\t500.0\t${r.sector ?? 'tech'}\tsoftware\t`
  );
  return [header, ...body].join('\n');
}

function importDay(
  state: DatabaseState,
  tradingDate: string,
  symbols: string[],
  close = '1,000.0'
) {
  const raw = makeDayTsv(symbols.map((symbol) => ({ symbol, close })));
  const parsed = parseChartinkTable(raw);
  return importDailySnapshot(state, {
    tradingDate,
    validRows: parsed.validRows,
    duplicateCount: parsed.duplicateRows.length,
    rawInput: raw,
    nowIso: `${tradingDate}T14:00:00.000Z`,
  });
}

describe('Tracking Engine & Qualification Rules', () => {
  it('covers all explicit state transitions including UNSEEN -> TRACKING -> QUALIFIED -> ACTIVE -> ARCHIVED', () => {
    expect(computeNextStockState('UNSEEN', 'APPEARED', 1)).toBe('TRACKING');
    expect(computeNextStockState('TRACKING', 'APPEARED', 6)).toBe('TRACKING');
    expect(computeNextStockState('TRACKING', 'APPEARED', 7)).toBe('QUALIFIED');
    expect(computeNextStockState('ACTIVE', 'MARKED_READ', 7)).toBe('ARCHIVED');
    expect(computeNextStockState('ARCHIVED', 'APPEARED', 1)).toBe('TRACKING');
    expect(computeNextStockState('ARCHIVED', 'RESTORED', 7)).toBe('ACTIVE');
  });

  it('B. qualifies a stock on its 7th distinct appearance and adds to Active Watchlist', () => {
    let state = createEmptyDatabaseState();
    const dates = [
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ];

    for (let i = 0; i < dates.length; i++) {
      const outcome = importDay(state, dates[i], ['BBOX']);
      state = outcome.nextState;
      expect(outcome.newlyQualifiedSymbols).toEqual([]);
      const stock = state.stocks.find((s) => s.symbol === 'BBOX')!;
      expect(stock.currentCycleAppearances).toBe(i + 1);
      expect(stock.currentStatus).toBe('TRACKING');
      expect(state.cycles.filter((c) => c.status === 'ACTIVE')).toHaveLength(0);
    }

    // Day 7
    const day7 = importDay(state, '2026-12-07', ['BBOX'], '1,073.8');
    state = day7.nextState;
    expect(day7.newlyQualifiedSymbols).toEqual(['BBOX']);

    const bbox = state.stocks.find((s) => s.symbol === 'BBOX')!;
    expect(bbox.currentCycleAppearances).toBe(7);
    expect(bbox.currentStatus).toBe('ACTIVE');

    const activeCycles = state.cycles.filter((c) => c.status === 'ACTIVE');
    expect(activeCycles).toHaveLength(1);
    expect(activeCycles[0].qualifiedDate).toBe('2026-12-07');
  });

  it('C. handles non-consecutive appearances without resetting or incrementing on missing dates', () => {
    let state = createEmptyDatabaseState();
    // Day 1 & 2 appear
    state = importDay(state, '2026-12-01', ['ATHERENERG']).nextState;
    state = importDay(state, '2026-12-02', ['ATHERENERG']).nextState;
    // Day 3 missing ATHERENERG
    state = importDay(state, '2026-12-03', ['OTHER']).nextState;
    // Day 4 appears
    state = importDay(state, '2026-12-04', ['ATHERENERG']).nextState;
    // Day 5 missing ATHERENERG
    state = importDay(state, '2026-12-05', ['OTHER']).nextState;
    // Day 6 appears
    state = importDay(state, '2026-12-06', ['ATHERENERG']).nextState;

    const stock = state.stocks.find((s) => s.symbol === 'ATHERENERG')!;
    expect(stock.currentCycleAppearances).toBe(4);
    expect(stock.currentStatus).toBe('TRACKING');
  });

  it('D. rejects duplicate trading-date imports and avoids duplicate stock/appearance records', () => {
    let state = createEmptyDatabaseState();
    state = importDay(state, '2026-12-01', ['BBOX']).nextState;

    expect(() => importDay(state, '2026-12-01', ['BBOX'])).toThrow(
      /already exists/
    );
    expect(state.snapshots).toHaveLength(1);
    expect(state.dailyStocks).toHaveLength(1);
    expect(state.stocks[0].currentCycleAppearances).toBe(1);
  });

  it('E. keeps qualified stocks on Active Watchlist even if omitted from future imports', () => {
    let state = createEmptyDatabaseState();
    for (let d = 1; d <= 7; d++) {
      state = importDay(state, `2026-12-0${d}`, ['BBOX']).nextState;
    }

    // Days 8-10 do not include BBOX
    state = importDay(state, '2026-12-08', ['DIXON']).nextState;
    state = importDay(state, '2026-12-09', ['DIXON']).nextState;
    state = importDay(state, '2026-12-10', ['DIXON']).nextState;

    const bbox = state.stocks.find((s) => s.symbol === 'BBOX')!;
    expect(bbox.currentStatus).toBe('ACTIVE');
    expect(bbox.currentCycleAppearances).toBe(7);
  });

  it('F. archives cycle on READ and requires 7 brand-new appearances for re-entry; supports restore without duplicate cycles', () => {
    let state = createEmptyDatabaseState();
    for (let d = 1; d <= 7; d++) {
      state = importDay(state, `2026-12-0${d}`, ['BBOX']).nextState;
    }

    // Mark READ
    state = markStockAsRead(state, 'BBOX', '2026-12-07T16:00:00.000Z');
    expect(state.cycles.filter((c) => c.status === 'ACTIVE')).toHaveLength(0);
    const archived = state.cycles.filter((c) => c.status === 'ARCHIVED');
    expect(archived).toHaveLength(1);
    expect(archived[0].cycleNumber).toBe(1);

    // Day 8: reappears -> Cycle #2 starts at 1/7
    state = importDay(state, '2026-12-08', ['BBOX']).nextState;
    let bbox = state.stocks.find((s) => s.symbol === 'BBOX')!;
    expect(bbox.currentCycleNumber).toBe(2);
    expect(bbox.currentCycleAppearances).toBe(1);
    expect(bbox.currentStatus).toBe('TRACKING');

    // 5 more days -> 6/7 total in Cycle #2 -> still TRACKING (old 7 do NOT count!)
    for (let d = 9; d <= 13; d++) {
      const dayStr = String(d).padStart(2, '0');
      state = importDay(state, `2026-12-${dayStr}`, ['BBOX']).nextState;
    }
    bbox = state.stocks.find((s) => s.symbol === 'BBOX')!;
    expect(bbox.currentCycleAppearances).toBe(6);
    expect(bbox.currentStatus).toBe('TRACKING');
    expect(bbox.lifetimeAppearances).toBe(13);

    // 7th new appearance (Day 14) qualifies Cycle #2
    const day14 = importDay(state, '2026-12-14', ['BBOX']);
    state = day14.nextState;
    expect(day14.newlyQualifiedSymbols).toEqual(['BBOX']);
    bbox = state.stocks.find((s) => s.symbol === 'BBOX')!;
    expect(bbox.currentCycleAppearances).toBe(7);
    expect(bbox.currentStatus).toBe('ACTIVE');

    // Archive Cycle #2 as well -> both archived cycles are preserved independently!
    state = markStockAsRead(state, 'BBOX', '2026-12-14T16:00:00.000Z');
    expect(state.cycles.filter((c) => c.status === 'ARCHIVED')).toHaveLength(2);

    // Restore Cycle #2 -> returns to ACTIVE and keeps audit history
    const cycle2 = state.cycles.find((c) => c.cycleNumber === 2)!;
    state = restoreArchivedCycle(state, cycle2.id);
    expect(state.cycles.filter((c) => c.status === 'ACTIVE')).toHaveLength(1);
    expect(state.cycles.filter((c) => c.status === 'ARCHIVED')).toHaveLength(1);
    expect(state.auditLogs.some((a) => a.action === 'CYCLE_RESTORED')).toBe(true);
  });

  it('G. corrects a historical snapshot, recalculating counts & states while preserving archive history', () => {
    let state = createEmptyDatabaseState();
    // Import Days 1..7 for BBOX (7 days) and ATHERENERG (6 days), plus ARCHIVED BEL (Days 1..7)
    for (let d = 1; d <= 7; d++) {
      const symbols = d === 7 ? ['BBOX', 'BEL'] : ['BBOX', 'ATHERENERG', 'BEL'];
      state = importDay(state, `2026-12-0${d}`, symbols).nextState;
    }

    // Archive BEL
    state = markStockAsRead(state, 'BEL', '2026-12-07T15:00:00.000Z');

    // Oops! Day 7 should have had ATHERENERG instead of BBOX!
    const snap7 = state.snapshots.find((s) => s.tradingDate === '2026-12-07')!;
    const correctedRaw = makeDayTsv([{ symbol: 'ATHERENERG', close: '2,100.0' }, { symbol: 'BEL' }]);
    const correctedParsed = parseChartinkTable(correctedRaw);

    state = correctDailySnapshot(state, snap7.id, {
      validRows: correctedParsed.validRows,
      duplicateCount: 0,
      rawInput: correctedRaw,
    }).nextState;

    // BBOX drops from 7 -> 6 (TRACKING)
    const bbox = state.stocks.find((s) => s.symbol === 'BBOX')!;
    expect(bbox.currentCycleAppearances).toBe(6);
    expect(bbox.currentStatus).toBe('TRACKING');

    // ATHERENERG jumps from 6 -> 7 (ACTIVE)
    const ather = state.stocks.find((s) => s.symbol === 'ATHERENERG')!;
    expect(ather.currentCycleAppearances).toBe(7);
    expect(ather.currentStatus).toBe('ACTIVE');

    // BEL archived cycle stays intact!
    const belArchived = state.cycles.filter(
      (c) => c.symbol === 'BEL' && c.status === 'ARCHIVED'
    );
    expect(belArchived).toHaveLength(1);
    expect(state.auditLogs[0].action).toBe('SNAPSHOT_CORRECTED');
  });

  it('validates JSON backup payload, detects duplicate dates, and supports merge vs replace', () => {
    let stateA = createEmptyDatabaseState();
    stateA = importDay(stateA, '2026-12-01', ['BBOX']).nextState;
    stateA = importDay(stateA, '2026-12-02', ['BBOX']).nextState;

    const json = JSON.stringify(buildBackupPayload(stateA));

    let stateB = createEmptyDatabaseState();
    stateB = importDay(stateB, '2026-12-01', ['BBOX']).nextState;

    const preview = inspectBackupJson(json, stateB);
    expect(preview.valid).toBe(true);
    expect(preview.duplicateSnapshotDates).toEqual(['2026-12-01']);

    const merged = applyBackupPayload(stateB, preview.payload!, 'merge');
    expect(merged.snapshots).toHaveLength(2);
    expect(merged.stocks[0].currentCycleAppearances).toBe(2);

    const badPreview = inspectBackupJson('{"not":"highlist"}', stateB);
    expect(badPreview.valid).toBe(false);
  });

  it('evaluates Asia/Kolkata reminder status accurately', () => {
    const imported = new Set(['2026-12-08']);
    // 2026-12-08T14:00:00Z is 19:30 IST
    const statusImported = evaluateReminderStatus(
      true,
      '19:15',
      imported,
      new Date('2026-12-08T14:00:00Z')
    );
    expect(statusImported.todayIST).toBe('2026-12-08');
    expect(statusImported.hasImportedToday).toBe(true);
    expect(statusImported.shouldRemindNow).toBe(false);

    const statusDue = evaluateReminderStatus(
      true,
      '19:15',
      new Set(),
      new Date('2026-12-08T14:00:00Z')
    );
    expect(statusDue.isPastReminderTime).toBe(true);
    expect(statusDue.shouldRemindNow).toBe(true);
  });
});
