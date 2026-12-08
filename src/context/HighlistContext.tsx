'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  clearDatabase,
  DEMO_DB_NAME,
  loadDatabaseState,
  PROD_DB_NAME,
  saveDatabaseState,
  saveSettingsOnly,
} from '@/lib/db/indexeddb';
import {
  evaluateReminderStatus,
  getTodayIST,
  type ReminderStatusInfo,
} from '@/lib/date/ist';
import {
  applyBackupPayload,
  correctDailySnapshot,
  createEmptyDatabaseState,
  importDailySnapshot,
  markStockAsRead,
  restoreArchivedCycle,
} from '@/lib/engine/trackingEngine';
import { buildDemoDatabaseState } from '@/lib/fixtures/sampleData';
import type {
  AppSettings,
  BackupPayload,
  DailySnapshot,
  DatabaseState,
  ParsedStockRow,
  QualificationCycle,
} from '@/types/highlist';

const DEMO_MODE_STORAGE_KEY = 'highlist_demo_mode';

export interface ToastMessage {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  text: string;
}

interface HighlistContextValue {
  state: DatabaseState;
  isLoading: boolean;
  dbError: string | null;
  isDemoMode: boolean;
  reminderStatus: ReminderStatusInfo;
  activeWatchlistCycles: QualificationCycle[];
  trackingCycles: QualificationCycle[];
  archivedCycles: QualificationCycle[];
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  pushToast: (tone: ToastMessage['tone'], text: string) => void;
  importSnapshot: (params: {
    tradingDate: string;
    validRows: ParsedStockRow[];
    duplicateCount: number;
    rawInput: string;
  }) => Promise<{ snapshot: DailySnapshot; newlyQualifiedSymbols: string[] }>;
  correctSnapshot: (
    snapshotId: string,
    params: {
      validRows: ParsedStockRow[];
      duplicateCount: number;
      rawInput: string;
    }
  ) => Promise<{ snapshot: DailySnapshot; newlyQualifiedSymbols: string[] }>;
  markAsRead: (symbol: string) => Promise<void>;
  restoreCycle: (cycleId: string) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  requestNotificationPermission: () => Promise<NotificationPermission | 'unsupported'>;
  sendTestNotification: () => Promise<void>;
  importBackup: (payload: BackupPayload, mode: 'replace' | 'merge') => Promise<void>;
  clearAllData: () => Promise<void>;
  enterDemoMode: () => Promise<void>;
  exitDemoMode: () => Promise<void>;
  resetDemoData: () => Promise<void>;
}

const HighlistContext = createContext<HighlistContextValue | null>(null);

export function HighlistProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<DatabaseState>(() =>
    createEmptyDatabaseState()
  );
  const [isLoading, setIsLoading] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [clockTick, setClockTick] = useState<number | null>(null);

  const stateRef = useRef(state);
  const isDemoRef = useRef(isDemoMode);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    isDemoRef.current = isDemoMode;
  }, [isDemoMode]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (tone: ToastMessage['tone'], text: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, tone, text }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5000);
    },
    []
  );

  const activeDbName = isDemoMode ? DEMO_DB_NAME : PROD_DB_NAME;

  const loadFromDb = useCallback(async (demoMode: boolean) => {
    setIsLoading(true);
    setDbError(null);
    try {
      const dbName = demoMode ? DEMO_DB_NAME : PROD_DB_NAME;
      let loaded = await loadDatabaseState(dbName);

      // Sync browser Notification.permission into settings if available
      if (typeof window !== 'undefined' && 'Notification' in window) {
        const perm = Notification.permission;
        if (loaded.settings.notificationPermission !== perm) {
          loaded = {
            ...loaded,
            settings: { ...loaded.settings, notificationPermission: perm },
          };
        }
      } else if (loaded.settings.notificationPermission !== 'unsupported') {
        loaded = {
          ...loaded,
          settings: {
            ...loaded.settings,
            notificationPermission: 'unsupported',
          },
        };
      }

      // If entering empty demo DB, populate demo dataset cleanly
      if (demoMode && loaded.snapshots.length === 0) {
        const demoState = buildDemoDatabaseState();
        demoState.settings = loaded.settings;
        await saveDatabaseState(demoState, DEMO_DB_NAME);
        loaded = demoState;
      }

      setState(loaded);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to access IndexedDB.';
      setDbError(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const savedDemoFlag =
      typeof window !== 'undefined' &&
      window.localStorage.getItem(DEMO_MODE_STORAGE_KEY) === 'true';
    isDemoRef.current = savedDemoFlag;
    void (async () => {
      await loadFromDb(savedDemoFlag);
      setIsDemoMode(savedDemoFlag);
    })();
  }, [loadFromDb]);

  // Register lightweight service worker for PWA support
  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      process.env.NODE_ENV === 'production'
    ) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
        // Non-fatal if SW registration fails in restricted browser contexts
      });
    }
  }, []);

  // Periodic IST reminder ticker (initializes on mount + ticks every 30s)
  useEffect(() => {
    const initialTimer = setTimeout(() => {
      setClockTick(Date.now());
    }, 0);
    const interval = setInterval(() => {
      setClockTick(Date.now());
    }, 30_000);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, []);

  const importedDatesSet = useMemo(
    () => new Set(state.snapshots.map((s) => s.tradingDate)),
    [state.snapshots]
  );

  const reminderStatus = useMemo(() => {
    if (clockTick === null) {
      return {
        todayIST: '',
        currentTimeIST: '--:--',
        hasImportedToday: false,
        isPastReminderTime: false,
        shouldRemindNow: false,
        nextReminderLabel: state.settings.reminderEnabled
          ? `${state.settings.reminderTime} IST`
          : 'Disabled',
      };
    }
    return evaluateReminderStatus(
      state.settings.reminderEnabled,
      state.settings.reminderTime,
      importedDatesSet,
      new Date(clockTick)
    );
  }, [
    state.settings.reminderEnabled,
    state.settings.reminderTime,
    importedDatesSet,
    clockTick,
  ]);

  const fireBrowserNotification = useCallback(
    async (title: string, body: string) => {
      if (typeof window === 'undefined' || !('Notification' in window)) return;
      if (Notification.permission !== 'granted') return;

      try {
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg && 'showNotification' in reg) {
            await reg.showNotification(title, {
              body,
              icon: '/icon-192.png',
              tag: 'highlist-daily-reminder',
            });
            return;
          }
        }
        new Notification(title, {
          body,
          icon: '/icon-192.png',
          tag: 'highlist-daily-reminder',
        });
      } catch {
        // Ignore notification delivery errors in restricted browser modes
      }
    },
    []
  );

  // Fire once per IST day when open past reminder time and today's import is missing
  useEffect(() => {
    if (isLoading || clockTick === null) return;
    if (!reminderStatus.shouldRemindNow) return;
    const todayIST = getTodayIST(new Date(clockTick));
    if (state.settings.lastNotifiedDate === todayIST) return;
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      Notification.permission !== 'granted'
    ) {
      return;
    }

    const updatedSettings: AppSettings = {
      ...state.settings,
      lastNotifiedDate: todayIST,
    };
    void (async () => {
      await saveSettingsOnly(updatedSettings, activeDbName);
      setState((prev) => ({ ...prev, settings: updatedSettings }));
      await fireBrowserNotification(
        'Highlist Daily Import Reminder',
        `No Chartink snapshot imported yet for ${todayIST}. Paste today's 52-week high results.`
      );
    })();
  }, [
    isLoading,
    reminderStatus.shouldRemindNow,
    clockTick,
    state.settings,
    activeDbName,
    fireBrowserNotification,
  ]);

  const commitState = useCallback(
    async (nextState: DatabaseState) => {
      const dbName = isDemoRef.current ? DEMO_DB_NAME : PROD_DB_NAME;
      await saveDatabaseState(nextState, dbName);
      stateRef.current = nextState;
      setState(nextState);
    },
    []
  );

  const importSnapshot = useCallback(
    async (params: {
      tradingDate: string;
      validRows: ParsedStockRow[];
      duplicateCount: number;
      rawInput: string;
    }) => {
      const outcome = importDailySnapshot(stateRef.current, params);
      await commitState(outcome.nextState);
      return {
        snapshot: outcome.snapshot,
        newlyQualifiedSymbols: outcome.newlyQualifiedSymbols,
      };
    },
    [commitState]
  );

  const correctSnapshot = useCallback(
    async (
      snapshotId: string,
      params: {
        validRows: ParsedStockRow[];
        duplicateCount: number;
        rawInput: string;
      }
    ) => {
      const outcome = correctDailySnapshot(stateRef.current, snapshotId, params);
      await commitState(outcome.nextState);
      return {
        snapshot: outcome.snapshot,
        newlyQualifiedSymbols: outcome.newlyQualifiedSymbols,
      };
    },
    [commitState]
  );

  const markAsRead = useCallback(
    async (symbol: string) => {
      const next = markStockAsRead(stateRef.current, symbol);
      await commitState(next);
    },
    [commitState]
  );

  const restoreCycle = useCallback(
    async (cycleId: string) => {
      const next = restoreArchivedCycle(stateRef.current, cycleId);
      await commitState(next);
    },
    [commitState]
  );

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    const dbName = isDemoRef.current ? DEMO_DB_NAME : PROD_DB_NAME;
    const nextSettings: AppSettings = {
      ...stateRef.current.settings,
      ...patch,
      id: 'app-settings',
    };
    await saveSettingsOnly(nextSettings, dbName);
    stateRef.current = { ...stateRef.current, settings: nextSettings };
    setState((prev) => ({ ...prev, settings: nextSettings }));
  }, []);

  const requestNotificationPermission = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      await updateSettings({ notificationPermission: 'unsupported' });
      return 'unsupported';
    }
    const perm = await Notification.requestPermission();
    await updateSettings({ notificationPermission: perm });
    return perm;
  }, [updateSettings]);

  const sendTestNotification = useCallback(async () => {
    await fireBrowserNotification(
      'Highlist Reminder Test',
      `Daily Chartink reminder is configured for ${stateRef.current.settings.reminderTime} IST.`
    );
  }, [fireBrowserNotification]);

  const importBackup = useCallback(
    async (payload: BackupPayload, mode: 'replace' | 'merge') => {
      const next = applyBackupPayload(stateRef.current, payload, mode);
      await commitState(next);
    },
    [commitState]
  );

  const clearAllData = useCallback(async () => {
    const dbName = isDemoRef.current ? DEMO_DB_NAME : PROD_DB_NAME;
    const empty = await clearDatabase(dbName);
    stateRef.current = empty;
    setState(empty);
  }, []);

  const enterDemoMode = useCallback(async () => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(DEMO_MODE_STORAGE_KEY, 'true');
    }
    setIsDemoMode(true);
    await loadFromDb(true);
    pushToast('info', 'Switched to isolated Demo Mode (production data untouched).');
  }, [loadFromDb, pushToast]);

  const exitDemoMode = useCallback(async () => {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(DEMO_MODE_STORAGE_KEY);
    }
    setIsDemoMode(false);
    await loadFromDb(false);
    pushToast('info', 'Returned to your local production Highlist database.');
  }, [loadFromDb, pushToast]);

  const resetDemoData = useCallback(async () => {
    const demoState = buildDemoDatabaseState();
    await saveDatabaseState(demoState, DEMO_DB_NAME);
    if (isDemoRef.current) {
      setState(demoState);
    }
    pushToast('success', 'Demo dataset reset.');
  }, [pushToast]);

  const activeWatchlistCycles = useMemo(
    () =>
      state.cycles
        .filter((c) => c.status === 'ACTIVE')
        .sort((a, b) => {
          const diff = b.appearanceDates.length - a.appearanceDates.length;
          if (diff !== 0) return diff;
          return b.lastSeenDate.localeCompare(a.lastSeenDate);
        }),
    [state.cycles]
  );

  const trackingCycles = useMemo(
    () =>
      state.cycles
        .filter((c) => c.status === 'TRACKING')
        .sort((a, b) => {
          const diff = b.appearanceDates.length - a.appearanceDates.length;
          if (diff !== 0) return diff;
          return b.lastSeenDate.localeCompare(a.lastSeenDate);
        }),
    [state.cycles]
  );

  const archivedCycles = useMemo(
    () =>
      state.cycles
        .filter((c) => c.status === 'ARCHIVED')
        .sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? '')),
    [state.cycles]
  );

  const value: HighlistContextValue = {
    state,
    isLoading,
    dbError,
    isDemoMode,
    reminderStatus,
    activeWatchlistCycles,
    trackingCycles,
    archivedCycles,
    toasts,
    dismissToast,
    pushToast,
    importSnapshot,
    correctSnapshot,
    markAsRead,
    restoreCycle,
    updateSettings,
    requestNotificationPermission,
    sendTestNotification,
    importBackup,
    clearAllData,
    enterDemoMode,
    exitDemoMode,
    resetDemoData,
  };

  return (
    <HighlistContext.Provider value={value}>{children}</HighlistContext.Provider>
  );
}

export function useHighlist(): HighlistContextValue {
  const ctx = useContext(HighlistContext);
  if (!ctx) {
    throw new Error('useHighlist must be used within a HighlistProvider');
  }
  return ctx;
}
