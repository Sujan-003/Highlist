import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HighlistProvider, useHighlist } from '@/context/HighlistContext';
import { AppShell } from '@/components/layout/AppShell';
import {
  clearDatabase,
  clearPendingMutations,
  DEMO_DB_NAME,
  loadDatabaseState,
  loadPendingMutations,
  PROD_DB_NAME,
  saveDatabaseState,
  saveSyncMetadata,
  DEFAULT_SYNC_META,
} from '@/lib/db/indexeddb';
import {
  createEmptyDatabaseState,
  importDailySnapshot,
  markStockAsRead,
  restoreArchivedCycle,
  correctDailySnapshot,
  applyBackupPayload,
  buildBackupPayload,
} from '@/lib/engine/trackingEngine';
import { parseChartinkTable } from '@/lib/parser/chartinkParser';
import { PROMPT_EXACT_SAMPLE } from '@/lib/fixtures/sampleData';
import type {
  CloudLoadResult,
  CloudRepository,
} from '@/lib/supabase/cloudRepository';
import type { AppSettings, DatabaseState, PendingMutation } from '@/types/highlist';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
}));

/**
 * In-memory multi-user mock CloudRepository enforcing user_id isolation (RLS simulation)
 * and atomic duplicate/conflict checks matching the PostgreSQL RPCs.
 */
class InMemoryCloudRepo implements CloudRepository {
  public dbByUser = new Map<string, DatabaseState>();
  public migrationCompletedByUser = new Map<string, string>();
  public failNextNetwork = false;
  public failMigrationOnce = false;
  public calls: Array<{ method: string; userId: string }> = [];

  private getOrCreate(userId: string): DatabaseState {
    let s = this.dbByUser.get(userId);
    if (!s) {
      s = createEmptyDatabaseState();
      this.dbByUser.set(userId, s);
    }
    return s;
  }

  async loadUserState(userId: string): Promise<CloudLoadResult> {
    this.calls.push({ method: 'loadUserState', userId });
    if (this.failNextNetwork) {
      this.failNextNetwork = false;
      throw new Error('Failed to fetch');
    }
    const state = structuredClone(this.getOrCreate(userId));
    const hasCloudData =
      state.snapshots.length > 0 ||
      state.cycles.length > 0 ||
      state.stocks.length > 0;
    return {
      state,
      migrationCompletedAt: this.migrationCompletedByUser.get(userId) ?? null,
      hasCloudData,
    };
  }

  async applyMutation(userId: string, mutation: PendingMutation): Promise<void> {
    this.calls.push({ method: mutation.type, userId });
    if (this.failNextNetwork) {
      this.failNextNetwork = false;
      throw new Error('Failed to fetch');
    }

    const current = structuredClone(this.getOrCreate(userId));
    switch (mutation.type) {
      case 'IMPORT_SNAPSHOT': {
        const dup = current.snapshots.find(
          (s) => s.tradingDate === mutation.payload.snapshot.tradingDate
        );
        if (dup) {
          if (dup.id === mutation.payload.snapshot.id) return; // Idempotent retry
          throw new Error(
            `DUPLICATE_TRADING_DATE: Snapshot already exists for ${mutation.payload.snapshot.tradingDate}`
          );
        }
        const parsed = parseChartinkTable(mutation.payload.snapshot.rawInput);
        const next = importDailySnapshot(current, {
          tradingDate: mutation.payload.snapshot.tradingDate,
          validRows: parsed.validRows,
          duplicateCount: mutation.payload.snapshot.duplicateCount,
          rawInput: mutation.payload.snapshot.rawInput,
        }).nextState;
        this.dbByUser.set(userId, next);
        return;
      }

      case 'CORRECT_SNAPSHOT': {
        const snap = current.snapshots.find(
          (s) => s.tradingDate === mutation.payload.snapshot.tradingDate
        );
        if (!snap) throw new Error('SNAPSHOT_NOT_FOUND');
        const parsed = parseChartinkTable(mutation.payload.snapshot.rawInput);
        const next = correctDailySnapshot(current, snap.id, {
          validRows: parsed.validRows,
          duplicateCount: mutation.payload.snapshot.duplicateCount,
          rawInput: mutation.payload.snapshot.rawInput,
        }).nextState;
        this.dbByUser.set(userId, next);
        return;
      }

      case 'MARK_READ': {
        const next = markStockAsRead(
          current,
          mutation.payload.symbol,
          mutation.payload.archivedAt
        );
        this.dbByUser.set(userId, next);
        return;
      }

      case 'RESTORE_CYCLE': {
        const target = current.cycles.find(
          (c) =>
            c.symbol === mutation.payload.symbol &&
            c.cycleNumber === mutation.payload.cycleNumber
        );
        if (!target) throw new Error('CYCLE_NOT_FOUND');
        const next = restoreArchivedCycle(current, target.id);
        this.dbByUser.set(userId, next);
        return;
      }

      case 'UPDATE_SETTINGS': {
        current.settings = mutation.payload.settings;
        this.dbByUser.set(userId, current);
        return;
      }

      case 'REPLACE_ALL': {
        this.dbByUser.set(userId, structuredClone(mutation.payload.state));
        return;
      }
    }
  }

  async migrateInitialState(
    userId: string,
    state: DatabaseState
  ): Promise<{ migrationCompletedAt: string }> {
    this.calls.push({ method: 'migrateInitialState', userId });
    if (this.failMigrationOnce) {
      this.failMigrationOnce = false;
      throw new Error('Failed to fetch during migration');
    }
    const existing = this.getOrCreate(userId);
    if (existing.snapshots.length > 0) {
      throw new Error('CLOUD_NOT_EMPTY');
    }
    this.dbByUser.set(userId, structuredClone(state));
    const ts = new Date().toISOString();
    this.migrationCompletedByUser.set(userId, ts);
    return { migrationCompletedAt: ts };
  }

  async saveSettings(userId: string, settings: AppSettings): Promise<void> {
    const current = structuredClone(this.getOrCreate(userId));
    current.settings = settings;
    this.dbByUser.set(userId, current);
  }
}

function Harness() {
  const ctx = useHighlist();
  const parsed = parseChartinkTable(PROMPT_EXACT_SAMPLE);

  return (
    <div>
      <div data-testid="sync-status">{ctx.syncStatus}</div>
      <div data-testid="pending-count">{ctx.pendingCount}</div>
      <div data-testid="snapshot-count">{ctx.state.snapshots.length}</div>
      <div data-testid="watchlist-count">{ctx.activeWatchlistCycles.length}</div>
      <div data-testid="tracking-count">{ctx.trackingCycles.length}</div>
      <div data-testid="archive-count">{ctx.archivedCycles.length}</div>
      <div data-testid="demo-flag">{ctx.isDemoMode ? 'demo' : 'prod'}</div>
      {ctx.syncError && <div data-testid="sync-error">{ctx.syncError}</div>}

      <button
        type="button"
        onClick={() => {
          void ctx
            .importSnapshot({
              tradingDate: '2026-12-08',
              validRows: parsed.validRows,
              duplicateCount: 0,
              rawInput: PROMPT_EXACT_SAMPLE,
            })
            .catch(() => {});
        }}
      >
        Import Dec 08
      </button>
      <button type="button" onClick={() => void ctx.syncNow()}>
        Sync Now
      </button>
      <button type="button" onClick={() => void ctx.markAsRead('BBOX')}>
        Mark BBOX Read
      </button>
      <button type="button" onClick={() => void ctx.enterDemoMode()}>
        Enter Demo
      </button>
      <button type="button" onClick={() => void ctx.exitDemoMode()}>
        Exit Demo
      </button>
      <button type="button" onClick={() => void ctx.signOut()}>
        Sign Out
      </button>
    </div>
  );
}

describe('Highlist V2 Cloud Sync, Auth, Migration, Offline & Isolation Tests', () => {
  let repo: InMemoryCloudRepo;

  beforeEach(async () => {
    repo = new InMemoryCloudRepo();
    window.localStorage.clear();
    await clearDatabase(PROD_DB_NAME);
    await clearDatabase(DEMO_DB_NAME);
    await clearPendingMutations(PROD_DB_NAME);
    await saveSyncMetadata(DEFAULT_SYNC_META, PROD_DB_NAME);
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  it('1. protects application routes with LoginView when unauthenticated', async () => {
    render(
      <HighlistProvider
        cloudConfiguredOverride={true}
        cloudRepositoryOverride={repo}
        authUserOverride={null}
      >
        <AppShell>
          <div>Protected Workspace</div>
        </AppShell>
      </HighlistProvider>
    );

    expect(
      await screen.findByRole('heading', { name: /Sign in to Highlist/i })
    ).toBeInTheDocument();
    expect(screen.queryByText('Protected Workspace')).not.toBeInTheDocument();
  });

  it('2 & 3. enforces user isolation (RLS simulation) and full cloud CRUD across devices', async () => {
    // Seed User A with 6 days of data in cloud
    let userAState = createEmptyDatabaseState();
    const parsed = parseChartinkTable(PROMPT_EXACT_SAMPLE);
    for (let d = 1; d <= 6; d++) {
      userAState = importDailySnapshot(userAState, {
        tradingDate: `2026-12-0${d}`,
        validRows: parsed.validRows,
        duplicateCount: 0,
        rawInput: PROMPT_EXACT_SAMPLE,
      }).nextState;
    }
    repo.dbByUser.set('user-a', userAState);
    repo.migrationCompletedByUser.set('user-a', '2026-12-06T12:00:00Z');

    // User B sees 0 records (isolated from User A)
    const userBLoad = await repo.loadUserState('user-b');
    expect(userBLoad.hasCloudData).toBe(false);
    expect(userBLoad.state.snapshots).toHaveLength(0);

    // Mount User A (MacBook) -> loads 6 days -> Tracking = 2
    const { unmount } = render(
      <HighlistProvider
        cloudConfiguredOverride={true}
        cloudRepositoryOverride={repo}
        authUserOverride={{ id: 'user-a', email: 'owner@example.com' }}
      >
        <Harness />
      </HighlistProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('sync-status')).toHaveTextContent('synced');
    });
    expect(screen.getByTestId('snapshot-count')).toHaveTextContent('6');
    expect(screen.getByTestId('tracking-count')).toHaveTextContent('2');

    // Day 7 import qualifies BBOX & ATHERENERG in cloud
    fireEvent.click(screen.getByRole('button', { name: 'Import Dec 08' }));
    await waitFor(() => {
      expect(screen.getByTestId('watchlist-count')).toHaveTextContent('2');
    });

    // Mark BBOX Read -> moves to Archive in cloud
    fireEvent.click(screen.getByRole('button', { name: 'Mark BBOX Read' }));
    await waitFor(() => {
      expect(screen.getByTestId('archive-count')).toHaveTextContent('1');
      expect(screen.getByTestId('watchlist-count')).toHaveTextContent('1');
    });
    unmount();

    // Simulate Device B (Phone) logging into the same user-a account with empty local cache
    await clearDatabase(PROD_DB_NAME);
    render(
      <HighlistProvider
        cloudConfiguredOverride={true}
        cloudRepositoryOverride={repo}
        authUserOverride={{ id: 'user-a', email: 'owner@example.com' }}
      >
        <Harness />
      </HighlistProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('sync-status')).toHaveTextContent('synced');
    });
    expect(screen.getByTestId('snapshot-count')).toHaveTextContent('7');
    expect(screen.getByTestId('watchlist-count')).toHaveTextContent('1');
    expect(screen.getByTestId('archive-count')).toHaveTextContent('1');
  });

  it('4 & 5. migrates existing IndexedDB data to empty cloud and retries safely if interrupted midway', async () => {
    // Seed existing local IndexedDB on MacBook
    let local = createEmptyDatabaseState();
    const parsed = parseChartinkTable(PROMPT_EXACT_SAMPLE);
    local = importDailySnapshot(local, {
      tradingDate: '2026-12-01',
      validRows: parsed.validRows,
      duplicateCount: 0,
      rawInput: PROMPT_EXACT_SAMPLE,
    }).nextState;
    await saveDatabaseState(local, PROD_DB_NAME);

    // Interrupt first migration attempt
    repo.failMigrationOnce = true;

    render(
      <HighlistProvider
        cloudConfiguredOverride={true}
        cloudRepositoryOverride={repo}
        authUserOverride={{ id: 'user-a', email: 'owner@example.com' }}
      >
        <AppShell>
          <Harness />
        </AppShell>
      </HighlistProvider>
    );

    expect(
      await screen.findByRole('heading', {
        name: /Migrate Local IndexedDB Data to Cloud/i,
      })
    ).toBeInTheDocument();

    // First attempt fails midway -> error shown, original IndexedDB untouched
    fireEvent.click(
      screen.getByRole('button', { name: /Migrate existing data to Cloud/i })
    );
    expect(
      await screen.findByText(/Failed to fetch during migration/i)
    ).toBeInTheDocument();

    const localStillIntact = await loadDatabaseState(PROD_DB_NAME);
    expect(localStillIntact.snapshots).toHaveLength(1);

    // Retry succeeds and enters synced workspace
    fireEvent.click(
      screen.getByRole('button', { name: /Migrate existing data to Cloud/i })
    );
    await waitFor(() => {
      expect(screen.getByTestId('sync-status')).toHaveTextContent('synced');
    });
    expect(screen.getByTestId('snapshot-count')).toHaveTextContent('1');
  });

  it('6. stops automatic migration when both local and cloud have data and supports reconciliation', async () => {
    const parsed = parseChartinkTable(PROMPT_EXACT_SAMPLE);
    let local = createEmptyDatabaseState();
    local = importDailySnapshot(local, {
      tradingDate: '2026-12-01',
      validRows: parsed.validRows,
      duplicateCount: 0,
      rawInput: PROMPT_EXACT_SAMPLE,
    }).nextState;
    local = importDailySnapshot(local, {
      tradingDate: '2026-12-02',
      validRows: parsed.validRows,
      duplicateCount: 0,
      rawInput: PROMPT_EXACT_SAMPLE,
    }).nextState;
    await saveDatabaseState(local, PROD_DB_NAME);

    let cloud = createEmptyDatabaseState();
    cloud = importDailySnapshot(cloud, {
      tradingDate: '2026-12-01',
      validRows: parsed.validRows,
      duplicateCount: 0,
      rawInput: PROMPT_EXACT_SAMPLE,
    }).nextState;
    repo.dbByUser.set('user-a', cloud);

    render(
      <HighlistProvider
        cloudConfiguredOverride={true}
        cloudRepositoryOverride={repo}
        authUserOverride={{ id: 'user-a', email: 'owner@example.com' }}
      >
        <AppShell>
          <Harness />
        </AppShell>
      </HighlistProvider>
    );

    expect(
      await screen.findByRole('heading', {
        name: /Reconcile Local & Cloud Databases/i,
      })
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Merge Local-Only Dates into Cloud/i })
    );

    await waitFor(() => {
      expect(screen.getByTestId('sync-status')).toHaveTextContent('synced');
    });
    expect(screen.getByTestId('snapshot-count')).toHaveTextContent('2');
  });

  it('7. rejects duplicate import when another device already imported that date', async () => {
    const parsed = parseChartinkTable(PROMPT_EXACT_SAMPLE);
    const cloud = importDailySnapshot(createEmptyDatabaseState(), {
      tradingDate: '2026-12-08',
      validRows: parsed.validRows,
      duplicateCount: 0,
      rawInput: PROMPT_EXACT_SAMPLE,
    }).nextState;
    repo.dbByUser.set('user-a', cloud);
    repo.migrationCompletedByUser.set('user-a', '2026-12-08T10:00:00Z');

    // Mount with stale empty cache or force conflict in cloud
    render(
      <HighlistProvider
        cloudConfiguredOverride={true}
        cloudRepositoryOverride={repo}
        authUserOverride={{ id: 'user-a', email: 'owner@example.com' }}
      >
        <Harness />
      </HighlistProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('sync-status')).toHaveTextContent('synced');
    });

    // Simulate another device importing 2026-12-08 directly to cloud? Already in cloud -> local state rejects it!
    fireEvent.click(screen.getByRole('button', { name: 'Import Dec 08' }));
    expect(screen.getByTestId('snapshot-count')).toHaveTextContent('1');

    // Also verify repository throws DUPLICATE_TRADING_DATE if another device bypasses local check
    await expect(
      repo.applyMutation('user-a', {
        id: 'other-device-import',
        queuedAt: new Date().toISOString(),
        type: 'IMPORT_SNAPSHOT',
        payload: {
          snapshot: {
            ...cloud.snapshots[0],
            id: 'different-client-id',
          },
          dailyStocks: [],
          cycles: [],
          stocks: [],
          auditLogs: [],
        },
      })
    ).rejects.toThrow(/DUPLICATE_TRADING_DATE/);
  });

  it('11. queues offline mutations and syncs them when connectivity returns', async () => {
    repo.migrationCompletedByUser.set('user-a', '2026-12-01T10:00:00Z');
    repo.dbByUser.set('user-a', createEmptyDatabaseState());

    render(
      <HighlistProvider
        cloudConfiguredOverride={true}
        cloudRepositoryOverride={repo}
        authUserOverride={{ id: 'user-a', email: 'owner@example.com' }}
      >
        <Harness />
      </HighlistProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('sync-status')).toHaveTextContent('synced');
    });

    // Go offline
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: false,
    });
    fireEvent(window, new Event('offline'));

    fireEvent.click(screen.getByRole('button', { name: 'Import Dec 08' }));

    await waitFor(() => {
      expect(screen.getByTestId('sync-status')).toHaveTextContent('pending');
      expect(screen.getByTestId('pending-count')).toHaveTextContent('1');
    });
    expect(screen.getByTestId('snapshot-count')).toHaveTextContent('1');
    expect((await loadPendingMutations(PROD_DB_NAME)).length).toBe(1);
    expect(repo.dbByUser.get('user-a')?.snapshots).toHaveLength(0);

    // Come back online and sync
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: true,
    });
    fireEvent(window, new Event('online'));

    await waitFor(() => {
      expect(screen.getByTestId('sync-status')).toHaveTextContent('synced');
      expect(screen.getByTestId('pending-count')).toHaveTextContent('0');
    });
    expect(repo.dbByUser.get('user-a')?.snapshots).toHaveLength(1);
  });

  it('13 & 14. isolates Demo Mode from Supabase and preserves backup/restore compatibility', async () => {
    repo.migrationCompletedByUser.set('user-a', '2026-12-01T10:00:00Z');
    repo.dbByUser.set('user-a', createEmptyDatabaseState());

    render(
      <HighlistProvider
        cloudConfiguredOverride={true}
        cloudRepositoryOverride={repo}
        authUserOverride={{ id: 'user-a', email: 'owner@example.com' }}
      >
        <Harness />
      </HighlistProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('sync-status')).toHaveTextContent('synced');
    });
    const callCountBeforeDemo = repo.calls.length;

    // Enter Demo Mode -> loads demo dataset locally without touching cloudRepo
    fireEvent.click(screen.getByRole('button', { name: 'Enter Demo' }));
    await waitFor(() => {
      expect(screen.getByTestId('demo-flag')).toHaveTextContent('demo');
      expect(screen.getByTestId('snapshot-count')).toHaveTextContent('8');
    });
    expect(repo.calls.length).toBe(callCountBeforeDemo);
    expect(repo.dbByUser.get('user-a')?.snapshots).toHaveLength(0);

    // Exit Demo Mode -> returns cleanly to empty cloud workspace
    fireEvent.click(screen.getByRole('button', { name: 'Exit Demo' }));
    await waitFor(() => {
      expect(screen.getByTestId('demo-flag')).toHaveTextContent('prod');
      expect(screen.getByTestId('snapshot-count')).toHaveTextContent('0');
    });

    // Verify backup payload export + replace restore helper
    const parsed = parseChartinkTable(PROMPT_EXACT_SAMPLE);
    const seeded = importDailySnapshot(createEmptyDatabaseState(), {
      tradingDate: '2026-12-08',
      validRows: parsed.validRows,
      duplicateCount: 0,
      rawInput: PROMPT_EXACT_SAMPLE,
    }).nextState;
    const backup = buildBackupPayload(seeded);
    const restored = applyBackupPayload(createEmptyDatabaseState(), backup, 'replace');
    expect(restored.snapshots).toHaveLength(1);
  });
});
