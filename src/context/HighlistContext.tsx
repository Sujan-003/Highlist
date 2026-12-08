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
  clearPendingMutations,
  DEMO_DB_NAME,
  enqueuePendingMutation,
  loadDatabaseState,
  loadPendingMutations,
  loadSyncMetadata,
  PROD_DB_NAME,
  removePendingMutation,
  saveDatabaseState,
  saveSettingsOnly,
  saveSyncMetadata,
} from '@/lib/db/indexeddb';
import {
  evaluateReminderStatus,
  getTodayIST,
  type ReminderStatusInfo,
} from '@/lib/date/ist';
import {
  determineMigrationScenario,
  mergeLocalIntoCloudState,
} from '@/lib/engine/migration';
import {
  applyBackupPayload,
  correctDailySnapshot,
  createEmptyDatabaseState,
  importDailySnapshot,
  markStockAsRead,
  restoreArchivedCycle,
} from '@/lib/engine/trackingEngine';
import { buildDemoDatabaseState } from '@/lib/fixtures/sampleData';
import {
  getSupabaseBrowserClient,
  isOwnerEmailAllowed,
  isSupabaseConfigured,
} from '@/lib/supabase/client';
import {
  createSupabaseCloudRepository,
  isNetworkOrOfflineError,
  type CloudRepository,
} from '@/lib/supabase/cloudRepository';
import type {
  AppSettings,
  BackupPayload,
  DailySnapshot,
  DatabaseState,
  MigrationScenario,
  ParsedStockRow,
  PendingMutation,
  QualificationCycle,
  SyncStatus,
} from '@/types/highlist';

const DEMO_MODE_STORAGE_KEY = 'highlist_demo_mode';

export interface ToastMessage {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  text: string;
}

export interface AuthUser {
  id: string;
  email: string;
}

export type AuthStatus =
  | 'checking'
  | 'authenticated'
  | 'unauthenticated'
  | 'unconfigured';

export interface HighlistProviderProps {
  children: React.ReactNode;
  cloudConfiguredOverride?: boolean;
  cloudRepositoryOverride?: CloudRepository | null;
  authUserOverride?: AuthUser | null;
}

interface HighlistContextValue {
  state: DatabaseState;
  isLoading: boolean;
  dbError: string | null;
  isDemoMode: boolean;
  isCloudConfigured: boolean;
  authStatus: AuthStatus;
  user: AuthUser | null;
  syncStatus: SyncStatus;
  syncError: string | null;
  lastSyncedAt: string | null;
  pendingCount: number;
  migrationScenario: MigrationScenario;
  localMigrationState: DatabaseState | null;
  cloudMigrationState: DatabaseState | null;
  reminderStatus: ReminderStatusInfo;
  activeWatchlistCycles: QualificationCycle[];
  trackingCycles: QualificationCycle[];
  archivedCycles: QualificationCycle[];
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  pushToast: (tone: ToastMessage['tone'], text: string) => void;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signInWithMagicLink: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  syncNow: (options?: { silent?: boolean }) => Promise<void>;
  migrateLocalToCloud: () => Promise<void>;
  reconcileMerge: () => Promise<void>;
  reconcileUseCloud: () => Promise<void>;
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

function makeMutationId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function isOnlineBrowser(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine;
}

export function HighlistProvider({
  children,
  cloudConfiguredOverride,
  cloudRepositoryOverride,
  authUserOverride,
}: HighlistProviderProps) {
  const cloudConfigured =
    cloudConfiguredOverride !== undefined
      ? cloudConfiguredOverride
      : isSupabaseConfigured();

  const supabaseClient = useMemo(
    () => (cloudConfigured ? getSupabaseBrowserClient() : null),
    [cloudConfigured]
  );

  const cloudRepo = useMemo<CloudRepository | null>(() => {
    if (cloudRepositoryOverride !== undefined) return cloudRepositoryOverride;
    if (!supabaseClient) return null;
    return createSupabaseCloudRepository(supabaseClient);
  }, [cloudRepositoryOverride, supabaseClient]);

  const [state, setState] = useState<DatabaseState>(() =>
    createEmptyDatabaseState()
  );
  const [isLoading, setIsLoading] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(false);

  const [authStatus, setAuthStatus] = useState<AuthStatus>(() => {
    if (!cloudConfigured) return 'unconfigured';
    if (authUserOverride !== undefined) {
      return authUserOverride ? 'authenticated' : 'unauthenticated';
    }
    return 'checking';
  });
  const [user, setUser] = useState<AuthUser | null>(
    authUserOverride !== undefined ? authUserOverride : null
  );

  const [syncStatus, setSyncStatus] = useState<SyncStatus>(
    cloudConfigured ? 'syncing' : 'local-only'
  );
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState<number>(0);

  const [migrationScenario, setMigrationScenario] =
    useState<MigrationScenario>('none');
  const [localMigrationState, setLocalMigrationState] =
    useState<DatabaseState | null>(null);
  const [cloudMigrationState, setCloudMigrationState] =
    useState<DatabaseState | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [clockTick, setClockTick] = useState<number | null>(null);

  const stateRef = useRef(state);
  const isDemoRef = useRef(isDemoMode);
  const userRef = useRef(user);
  const isSyncingRef = useRef(false);
  const lastRefreshAtRef = useRef(0);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    isDemoRef.current = isDemoMode;
  }, [isDemoMode]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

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

  const syncNotificationPermissionIntoState = useCallback(
    (loaded: DatabaseState): DatabaseState => {
      if (typeof window !== 'undefined' && 'Notification' in window) {
        const perm = Notification.permission;
        if (loaded.settings.notificationPermission !== perm) {
          return {
            ...loaded,
            settings: { ...loaded.settings, notificationPermission: perm },
          };
        }
      } else if (loaded.settings.notificationPermission !== 'unsupported') {
        return {
          ...loaded,
          settings: {
            ...loaded.settings,
            notificationPermission: 'unsupported',
          },
        };
      }
      return loaded;
    },
    []
  );

  /**
   * Flushes any queued offline mutations sequentially against Supabase.
   */
  const flushSyncQueue = useCallback(
    async (userId: string): Promise<{ remaining: number; conflictError: string | null }> => {
      if (!cloudRepo) return { remaining: 0, conflictError: null };
      const queue = await loadPendingMutations(PROD_DB_NAME);
      setPendingCount(queue.length);
      if (queue.length === 0) return { remaining: 0, conflictError: null };
      if (!isOnlineBrowser()) return { remaining: queue.length, conflictError: null };

      let remaining = queue.length;
      for (const mutation of queue) {
        try {
          await cloudRepo.applyMutation(userId, mutation);
          await removePendingMutation(mutation.id, PROD_DB_NAME);
          remaining -= 1;
          setPendingCount(remaining);
        } catch (err) {
          if (isNetworkOrOfflineError(err)) {
            return { remaining, conflictError: null };
          }
          const msg = err instanceof Error ? err.message : 'Cloud sync conflict';
          // Discard rejected conflicting mutation so it does not block subsequent items forever
          await removePendingMutation(mutation.id, PROD_DB_NAME);
          remaining -= 1;
          setPendingCount(remaining);
          return { remaining, conflictError: msg };
        }
      }
      return { remaining, conflictError: null };
    },
    [cloudRepo]
  );

  /**
   * Synchronizes authenticated user's cloud state -> local IndexedDB cache.
   */
  const hydrateCloudAndCache = useCallback(
    async (
      currentUser: AuthUser,
      options: { checkMigration: boolean; silent?: boolean }
    ) => {
      if (!cloudRepo) return;
      if (isSyncingRef.current) return;
      isSyncingRef.current = true;
      setSyncError(null);

      try {
        const localLoaded = syncNotificationPermissionIntoState(
          await loadDatabaseState(PROD_DB_NAME)
        );
        const pendingQueue = await loadPendingMutations(PROD_DB_NAME);
        setPendingCount(pendingQueue.length);

        const syncMeta = await loadSyncMetadata(PROD_DB_NAME);
        if (syncMeta.lastSyncedAt) setLastSyncedAt(syncMeta.lastSyncedAt);

        if (!isOnlineBrowser()) {
          stateRef.current = localLoaded;
          setState(localLoaded);
          setSyncStatus(pendingQueue.length > 0 ? 'pending' : 'offline');
          return;
        }

        setSyncStatus('syncing');

        // 1. Flush any offline pending mutations first
        const flushResult = await flushSyncQueue(currentUser.id);
        if (flushResult.conflictError) {
          setSyncError(flushResult.conflictError);
          setSyncStatus('error');
          if (!options.silent) {
            pushToast('error', `Sync conflict: ${flushResult.conflictError}`);
          }
        }
        if (flushResult.remaining > 0) {
          stateRef.current = localLoaded;
          setState(localLoaded);
          setSyncStatus('pending');
          return;
        }

        // 2. Fetch authoritative cloud state
        const cloudResult = await cloudRepo.loadUserState(currentUser.id);

        // 3. Check first-time migration / conflict reconciliation
        if (options.checkMigration) {
          const scenario = determineMigrationScenario(
            localLoaded,
            cloudResult,
            syncMeta,
            currentUser.id
          );
          if (scenario !== 'none') {
            setMigrationScenario(scenario);
            setLocalMigrationState(localLoaded);
            setCloudMigrationState(cloudResult.state);
            stateRef.current = localLoaded;
            setState(localLoaded);
            setSyncStatus('pending');
            return;
          }
        }

        // 4. Hydrate local IndexedDB cache with authoritative cloud state
        const hydrated = syncNotificationPermissionIntoState(cloudResult.state);
        await saveDatabaseState(hydrated, PROD_DB_NAME);

        const nowIso = new Date().toISOString();
        await saveSyncMetadata(
          {
            lastSyncedAt: nowIso,
            migrationCompletedAt:
              cloudResult.migrationCompletedAt ??
              syncMeta.migrationCompletedAt ??
              nowIso,
            migratedUserId: currentUser.id,
            lastError: flushResult.conflictError,
          },
          PROD_DB_NAME
        );

        lastRefreshAtRef.current = Date.now();
        setLastSyncedAt(nowIso);
        setMigrationScenario('none');
        setLocalMigrationState(null);
        setCloudMigrationState(null);
        stateRef.current = hydrated;
        setState(hydrated);
        setSyncStatus(flushResult.conflictError ? 'error' : 'synced');
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Failed to synchronize with cloud.';
        const localFallback = syncNotificationPermissionIntoState(
          await loadDatabaseState(PROD_DB_NAME)
        );
        stateRef.current = localFallback;
        setState(localFallback);
        setSyncError(msg);
        setSyncStatus(isOnlineBrowser() ? 'error' : 'offline');
        if (!options.silent) {
          pushToast('error', `Cloud sync failed: ${msg}`);
        }
      } finally {
        isSyncingRef.current = false;
      }
    },
    [
      cloudRepo,
      flushSyncQueue,
      pushToast,
      syncNotificationPermissionIntoState,
    ]
  );

  const loadLocalOnlyOrDemo = useCallback(
    async (demoMode: boolean) => {
      setIsLoading(true);
      setDbError(null);
      try {
        const dbName = demoMode ? DEMO_DB_NAME : PROD_DB_NAME;
        let loaded = await loadDatabaseState(dbName);
        loaded = syncNotificationPermissionIntoState(loaded);

        if (demoMode && loaded.snapshots.length === 0) {
          const demoState = buildDemoDatabaseState();
          demoState.settings = loaded.settings;
          await saveDatabaseState(demoState, DEMO_DB_NAME);
          loaded = demoState;
        }

        stateRef.current = loaded;
        setState(loaded);
        setSyncStatus('local-only');
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Failed to access IndexedDB.';
        setDbError(msg);
      } finally {
        setIsLoading(false);
      }
    },
    [syncNotificationPermissionIntoState]
  );

  // Initial auth & data load
  useEffect(() => {
    const savedDemoFlag =
      typeof window !== 'undefined' &&
      window.localStorage.getItem(DEMO_MODE_STORAGE_KEY) === 'true';
    isDemoRef.current = savedDemoFlag;

    let cancelled = false;

    const init = async () => {
      setIsDemoMode(savedDemoFlag);

      if (!cloudConfigured) {
        setAuthStatus('unconfigured');
        await loadLocalOnlyOrDemo(savedDemoFlag);
        return;
      }

      if (authUserOverride !== undefined) {
        if (!authUserOverride) {
          setUser(null);
          setAuthStatus('unauthenticated');
          setIsLoading(false);
          return;
        }
        setUser(authUserOverride);
        userRef.current = authUserOverride;
        setAuthStatus('authenticated');
        if (savedDemoFlag) {
          await loadLocalOnlyOrDemo(true);
        } else {
          await hydrateCloudAndCache(authUserOverride, { checkMigration: true });
          if (!cancelled) setIsLoading(false);
        }
        return;
      }

      if (!supabaseClient) {
        setAuthStatus('unconfigured');
        await loadLocalOnlyOrDemo(savedDemoFlag);
        return;
      }

      const { data } = await supabaseClient.auth.getSession();
      if (cancelled) return;

      const sessionUser = data.session?.user;
      if (!sessionUser) {
        setUser(null);
        setAuthStatus('unauthenticated');
        setIsLoading(false);
        return;
      }

      const authUser: AuthUser = {
        id: sessionUser.id,
        email: sessionUser.email ?? '',
      };

      if (!isOwnerEmailAllowed(authUser.email)) {
        await supabaseClient.auth.signOut();
        setUser(null);
        setAuthStatus('unauthenticated');
        setIsLoading(false);
        return;
      }

      setUser(authUser);
      userRef.current = authUser;
      setAuthStatus('authenticated');

      if (savedDemoFlag) {
        await loadLocalOnlyOrDemo(true);
      } else {
        await hydrateCloudAndCache(authUser, { checkMigration: true });
        if (!cancelled) setIsLoading(false);
      }
    };

    void init();

    // Listen to Supabase auth changes (login, logout, magic link redirect, token refresh)
    const subscription =
      cloudConfigured && authUserOverride === undefined && supabaseClient
        ? supabaseClient.auth.onAuthStateChange((event, session) => {
            if (cancelled) return;
            if (event === 'SIGNED_OUT' || !session?.user) {
              setUser(null);
              userRef.current = null;
              setAuthStatus('unauthenticated');
              setMigrationScenario('none');
              setIsLoading(false);
              return;
            }
            if (event === 'SIGNED_IN') {
              const nextUser: AuthUser = {
                id: session.user.id,
                email: session.user.email ?? '',
              };
              if (!isOwnerEmailAllowed(nextUser.email)) {
                void supabaseClient.auth.signOut();
                return;
              }
              setUser(nextUser);
              userRef.current = nextUser;
              setAuthStatus('authenticated');
              if (isDemoRef.current) {
                void loadLocalOnlyOrDemo(true);
              } else {
                setIsLoading(true);
                void hydrateCloudAndCache(nextUser, {
                  checkMigration: true,
                }).finally(() => {
                  if (!cancelled) setIsLoading(false);
                });
              }
            }
          })
        : null;

    return () => {
      cancelled = true;
      subscription?.data.subscription.unsubscribe();
    };
  }, [
    authUserOverride,
    cloudConfigured,
    hydrateCloudAndCache,
    loadLocalOnlyOrDemo,
    supabaseClient,
  ]);

  // Register lightweight service worker for PWA support
  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      process.env.NODE_ENV === 'production'
    ) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
        // Non-fatal in restricted browser contexts
      });
    }
  }, []);

  // Online/offline + cross-device focus refresh listeners
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOnline = () => {
      const currentUser = userRef.current;
      if (cloudConfigured && currentUser && !isDemoRef.current) {
        void hydrateCloudAndCache(currentUser, {
          checkMigration: false,
          silent: true,
        });
      }
    };

    const handleOffline = () => {
      if (cloudConfigured && !isDemoRef.current) {
        setSyncStatus((prev) => (prev === 'pending' ? 'pending' : 'offline'));
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') return;
      const currentUser = userRef.current;
      if (!cloudConfigured || !currentUser || isDemoRef.current) return;
      if (!isOnlineBrowser()) return;
      if (Date.now() - lastRefreshAtRef.current < 15_000) return;
      void hydrateCloudAndCache(currentUser, {
        checkMigration: false,
        silent: true,
      });
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [cloudConfigured, hydrateCloudAndCache]);

  // Periodic IST reminder ticker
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
        // Ignore notification errors
      }
    },
    []
  );

  useEffect(() => {
    if (isLoading || clockTick === null) return;
    if (cloudConfigured && authStatus !== 'authenticated') return;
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
    const dbName = isDemoRef.current ? DEMO_DB_NAME : PROD_DB_NAME;
    void (async () => {
      await saveSettingsOnly(updatedSettings, dbName);
      setState((prev) => ({ ...prev, settings: updatedSettings }));
      await fireBrowserNotification(
        'Highlist Daily Import Reminder',
        `No Chartink snapshot imported yet for ${todayIST}. Paste today's 52-week high results.`
      );
    })();
  }, [
    isLoading,
    clockTick,
    cloudConfigured,
    authStatus,
    reminderStatus.shouldRemindNow,
    state.settings,
    fireBrowserNotification,
  ]);

  // Auth Actions
  const signInWithPassword = useCallback(
    async (email: string, password: string) => {
      if (!supabaseClient) {
        throw new Error('Supabase is not configured.');
      }
      if (!isOwnerEmailAllowed(email)) {
        throw new Error('This email address is not authorized for this Highlist instance.');
      }
      const { error } = await supabaseClient.auth.signInWithPassword({
        email,
        password,
      });
      if (error) throw new Error(error.message);
    },
    [supabaseClient]
  );

  const signInWithMagicLink = useCallback(
    async (email: string) => {
      if (!supabaseClient) {
        throw new Error('Supabase is not configured.');
      }
      if (!isOwnerEmailAllowed(email)) {
        throw new Error('This email address is not authorized for this Highlist instance.');
      }
      const redirectTo =
        typeof window !== 'undefined' ? window.location.origin : undefined;
      const { error } = await supabaseClient.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: redirectTo,
        },
      });
      if (error) throw new Error(error.message);
    },
    [supabaseClient]
  );

  const signOut = useCallback(async () => {
    if (supabaseClient) {
      await supabaseClient.auth.signOut();
    }
    setUser(null);
    userRef.current = null;
    setAuthStatus(cloudConfigured ? 'unauthenticated' : 'unconfigured');
    setMigrationScenario('none');
    setSyncError(null);
    setLastSyncedAt(null);
    const empty = createEmptyDatabaseState();
    stateRef.current = empty;
    setState(empty);
  }, [cloudConfigured, supabaseClient]);

  const syncNow = useCallback(
    async (options?: { silent?: boolean }) => {
      const currentUser = userRef.current;
      if (!cloudConfigured || !currentUser || isDemoRef.current) return;
      await hydrateCloudAndCache(currentUser, {
        checkMigration: false,
        silent: options?.silent,
      });
      if (!options?.silent) {
        pushToast('success', 'Cloud database synchronized.');
      }
    },
    [cloudConfigured, hydrateCloudAndCache, pushToast]
  );

  // Migration Actions
  const migrateLocalToCloud = useCallback(async () => {
    const currentUser = userRef.current;
    const localState = localMigrationState;
    if (!cloudRepo || !currentUser || !localState) return;

    setSyncStatus('syncing');
    const { migrationCompletedAt } = await cloudRepo.migrateInitialState(
      currentUser.id,
      localState
    );

    const cloudAfter = await cloudRepo.loadUserState(currentUser.id);
    await saveDatabaseState(cloudAfter.state, PROD_DB_NAME);
    const nowIso = new Date().toISOString();
    await saveSyncMetadata(
      {
        lastSyncedAt: nowIso,
        migrationCompletedAt,
        migratedUserId: currentUser.id,
        lastError: null,
      },
      PROD_DB_NAME
    );

    setLastSyncedAt(nowIso);
    setMigrationScenario('none');
    setLocalMigrationState(null);
    setCloudMigrationState(null);
    stateRef.current = cloudAfter.state;
    setState(cloudAfter.state);
    setSyncStatus('synced');
    pushToast('success', 'Local IndexedDB data migrated and verified in Supabase!');
  }, [cloudRepo, localMigrationState, pushToast]);

  const reconcileMerge = useCallback(async () => {
    const currentUser = userRef.current;
    if (!cloudRepo || !currentUser || !localMigrationState || !cloudMigrationState) {
      return;
    }

    setSyncStatus('syncing');
    const merged = mergeLocalIntoCloudState(
      localMigrationState,
      cloudMigrationState
    );
    await cloudRepo.applyMutation(currentUser.id, {
      id: makeMutationId('reconcile'),
      queuedAt: new Date().toISOString(),
      type: 'REPLACE_ALL',
      payload: { state: merged },
    });

    const cloudAfter = await cloudRepo.loadUserState(currentUser.id);
    await saveDatabaseState(cloudAfter.state, PROD_DB_NAME);
    const nowIso = new Date().toISOString();
    await saveSyncMetadata(
      {
        lastSyncedAt: nowIso,
        migrationCompletedAt: nowIso,
        migratedUserId: currentUser.id,
        lastError: null,
      },
      PROD_DB_NAME
    );

    setLastSyncedAt(nowIso);
    setMigrationScenario('none');
    setLocalMigrationState(null);
    setCloudMigrationState(null);
    stateRef.current = cloudAfter.state;
    setState(cloudAfter.state);
    setSyncStatus('synced');
    pushToast('success', 'Merged local-only trading dates into Supabase.');
  }, [cloudMigrationState, cloudRepo, localMigrationState, pushToast]);

  const reconcileUseCloud = useCallback(async () => {
    const currentUser = userRef.current;
    if (!currentUser || !cloudMigrationState) return;

    await saveDatabaseState(cloudMigrationState, PROD_DB_NAME);
    await clearPendingMutations(PROD_DB_NAME);
    const nowIso = new Date().toISOString();
    await saveSyncMetadata(
      {
        lastSyncedAt: nowIso,
        migrationCompletedAt: nowIso,
        migratedUserId: currentUser.id,
        lastError: null,
      },
      PROD_DB_NAME
    );

    setPendingCount(0);
    setLastSyncedAt(nowIso);
    setMigrationScenario('none');
    setLocalMigrationState(null);
    setCloudMigrationState(null);
    stateRef.current = cloudMigrationState;
    setState(cloudMigrationState);
    setSyncStatus('synced');
    pushToast('info', 'Loaded authoritative cloud data into local cache.');
  }, [cloudMigrationState, pushToast]);

  /**
   * Executes a validated state transition:
   * - Demo mode or local-only -> saves directly to IndexedDB
   * - Authenticated Cloud mode -> persists atomically to Supabase (or queues offline) + updates IndexedDB cache
   */
  const commitMutation = useCallback(
    async (nextState: DatabaseState, mutation: PendingMutation) => {
      if (isDemoRef.current) {
        await saveDatabaseState(nextState, DEMO_DB_NAME);
        stateRef.current = nextState;
        setState(nextState);
        return;
      }

      if (!cloudConfigured || !cloudRepo || !userRef.current) {
        await saveDatabaseState(nextState, PROD_DB_NAME);
        stateRef.current = nextState;
        setState(nextState);
        setSyncStatus('local-only');
        return;
      }

      const currentUser = userRef.current;

      if (!isOnlineBrowser()) {
        await enqueuePendingMutation(mutation, PROD_DB_NAME);
        await saveDatabaseState(nextState, PROD_DB_NAME);
        const q = await loadPendingMutations(PROD_DB_NAME);
        setPendingCount(q.length);
        setSyncStatus('pending');
        setSyncError('Offline — queued locally until connection returns.');
        stateRef.current = nextState;
        setState(nextState);
        pushToast(
          'warning',
          'You are offline. Change saved locally and queued for cloud sync.'
        );
        return;
      }

      setSyncStatus('syncing');
      setSyncError(null);

      try {
        await cloudRepo.applyMutation(currentUser.id, mutation);
        await saveDatabaseState(nextState, PROD_DB_NAME);
        const nowIso = new Date().toISOString();
        await saveSyncMetadata(
          { lastSyncedAt: nowIso, lastError: null },
          PROD_DB_NAME
        );
        setLastSyncedAt(nowIso);
        setSyncStatus('synced');
        stateRef.current = nextState;
        setState(nextState);
      } catch (err) {
        if (isNetworkOrOfflineError(err)) {
          await enqueuePendingMutation(mutation, PROD_DB_NAME);
          await saveDatabaseState(nextState, PROD_DB_NAME);
          const q = await loadPendingMutations(PROD_DB_NAME);
          setPendingCount(q.length);
          setSyncStatus('pending');
          setSyncError('Network error — queued locally for retry.');
          stateRef.current = nextState;
          setState(nextState);
          pushToast(
            'warning',
            'Cloud unreachable. Change saved locally and queued for retry.'
          );
          return;
        }

        const msg = err instanceof Error ? err.message : 'Cloud write rejected.';
        setSyncStatus('error');
        setSyncError(msg);
        await saveSyncMetadata({ lastError: msg }, PROD_DB_NAME);
        throw new Error(msg);
      }
    },
    [cloudConfigured, cloudRepo, pushToast]
  );

  const importSnapshot = useCallback(
    async (params: {
      tradingDate: string;
      validRows: ParsedStockRow[];
      duplicateCount: number;
      rawInput: string;
    }) => {
      const outcome = importDailySnapshot(stateRef.current, params);
      const snapshotDailyStocks = outcome.nextState.dailyStocks.filter(
        (ds) => ds.snapshotId === outcome.snapshot.id
      );
      const newAuditCount = 1 + outcome.newlyQualifiedSymbols.length;

      await commitMutation(outcome.nextState, {
        id: makeMutationId('import'),
        queuedAt: new Date().toISOString(),
        type: 'IMPORT_SNAPSHOT',
        payload: {
          snapshot: outcome.snapshot,
          dailyStocks: snapshotDailyStocks,
          cycles: outcome.nextState.cycles.filter((c) => c.status !== 'ARCHIVED'),
          stocks: outcome.nextState.stocks,
          auditLogs: outcome.nextState.auditLogs.slice(0, newAuditCount),
        },
      });

      return {
        snapshot: outcome.snapshot,
        newlyQualifiedSymbols: outcome.newlyQualifiedSymbols,
      };
    },
    [commitMutation]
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
      const snapshotDailyStocks = outcome.nextState.dailyStocks.filter(
        (ds) => ds.snapshotId === outcome.snapshot.id
      );
      const newAuditCount = 1 + outcome.newlyQualifiedSymbols.length;

      await commitMutation(outcome.nextState, {
        id: makeMutationId('correct'),
        queuedAt: new Date().toISOString(),
        type: 'CORRECT_SNAPSHOT',
        payload: {
          snapshot: outcome.snapshot,
          dailyStocks: snapshotDailyStocks,
          cycles: outcome.nextState.cycles,
          stocks: outcome.nextState.stocks,
          auditLogs: outcome.nextState.auditLogs.slice(0, newAuditCount),
        },
      });

      return {
        snapshot: outcome.snapshot,
        newlyQualifiedSymbols: outcome.newlyQualifiedSymbols,
      };
    },
    [commitMutation]
  );

  const markAsRead = useCallback(
    async (symbol: string) => {
      const nowIso = new Date().toISOString();
      const next = markStockAsRead(stateRef.current, symbol, nowIso);
      const normalized = symbol.trim().toUpperCase();
      const archivedCycle = next.cycles.find(
        (c) =>
          c.symbol === normalized &&
          c.status === 'ARCHIVED' &&
          c.archivedAt === nowIso
      );
      if (!archivedCycle) {
        throw new Error(`Archived cycle not found after marking ${normalized} read.`);
      }

      await commitMutation(next, {
        id: makeMutationId('archive'),
        queuedAt: nowIso,
        type: 'MARK_READ',
        payload: {
          symbol: normalized,
          cycleNumber: archivedCycle.cycleNumber,
          archivedAt: nowIso,
          latestCloseAtArchive: archivedCycle.latestCloseAtArchive,
          latestPercentChangeAtArchive: archivedCycle.latestPercentChangeAtArchive,
          auditLog: next.auditLogs[0],
        },
      });
    },
    [commitMutation]
  );

  const restoreCycle = useCallback(
    async (cycleId: string) => {
      const target = stateRef.current.cycles.find((c) => c.id === cycleId);
      if (!target) throw new Error('Archived cycle not found.');
      const next = restoreArchivedCycle(stateRef.current, cycleId);

      await commitMutation(next, {
        id: makeMutationId('restore'),
        queuedAt: new Date().toISOString(),
        type: 'RESTORE_CYCLE',
        payload: {
          symbol: target.symbol,
          cycleNumber: target.cycleNumber,
          cycles: next.cycles.filter((c) => c.symbol === target.symbol),
          stocks: next.stocks.filter((s) => s.symbol === target.symbol),
          auditLogs: next.auditLogs.slice(0, 1),
        },
      });
    },
    [commitMutation]
  );

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const nextSettings: AppSettings = {
        ...stateRef.current.settings,
        ...patch,
        id: 'app-settings',
      };
      const nextState: DatabaseState = {
        ...stateRef.current,
        settings: nextSettings,
      };

      await commitMutation(nextState, {
        id: makeMutationId('settings'),
        queuedAt: new Date().toISOString(),
        type: 'UPDATE_SETTINGS',
        payload: { settings: nextSettings },
      });
    },
    [commitMutation]
  );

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
      await commitMutation(next, {
        id: makeMutationId('backup'),
        queuedAt: new Date().toISOString(),
        type: 'REPLACE_ALL',
        payload: { state: next },
      });
    },
    [commitMutation]
  );

  const clearAllData = useCallback(async () => {
    const empty = createEmptyDatabaseState();
    if (isDemoRef.current) {
      await clearDatabase(DEMO_DB_NAME);
      stateRef.current = empty;
      setState(empty);
      return;
    }

    await commitMutation(empty, {
      id: makeMutationId('clear'),
      queuedAt: new Date().toISOString(),
      type: 'REPLACE_ALL',
      payload: { state: empty },
    });
    await clearPendingMutations(PROD_DB_NAME);
    setPendingCount(0);
  }, [commitMutation]);

  const enterDemoMode = useCallback(async () => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(DEMO_MODE_STORAGE_KEY, 'true');
    }
    isDemoRef.current = true;
    setIsDemoMode(true);
    await loadLocalOnlyOrDemo(true);
    pushToast(
      'info',
      'Switched to isolated Demo Mode (cloud and production data untouched).'
    );
  }, [loadLocalOnlyOrDemo, pushToast]);

  const exitDemoMode = useCallback(async () => {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(DEMO_MODE_STORAGE_KEY);
    }
    isDemoRef.current = false;
    setIsDemoMode(false);
    if (cloudConfigured && userRef.current) {
      setIsLoading(true);
      await hydrateCloudAndCache(userRef.current, { checkMigration: true });
      setIsLoading(false);
    } else {
      await loadLocalOnlyOrDemo(false);
    }
    pushToast('info', 'Returned to your production Highlist workspace.');
  }, [cloudConfigured, hydrateCloudAndCache, loadLocalOnlyOrDemo, pushToast]);

  const resetDemoData = useCallback(async () => {
    const demoState = buildDemoDatabaseState();
    await saveDatabaseState(demoState, DEMO_DB_NAME);
    if (isDemoRef.current) {
      stateRef.current = demoState;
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
    isCloudConfigured: cloudConfigured,
    authStatus,
    user,
    syncStatus,
    syncError,
    lastSyncedAt,
    pendingCount,
    migrationScenario,
    localMigrationState,
    cloudMigrationState,
    reminderStatus,
    activeWatchlistCycles,
    trackingCycles,
    archivedCycles,
    toasts,
    dismissToast,
    pushToast,
    signInWithPassword,
    signInWithMagicLink,
    signOut,
    syncNow,
    migrateLocalToCloud,
    reconcileMerge,
    reconcileUseCloud,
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
