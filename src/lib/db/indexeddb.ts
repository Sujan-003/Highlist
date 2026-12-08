import {
  createEmptyDatabaseState,
  DEFAULT_SETTINGS,
} from '@/lib/engine/trackingEngine';
import type {
  AppSettings,
  AuditLogEntry,
  DailySnapshot,
  DailyStock,
  DatabaseState,
  QualificationCycle,
  StockMaster,
} from '@/types/highlist';

export const PROD_DB_NAME = 'highlist_db';
export const DEMO_DB_NAME = 'highlist_demo_db';
export const DB_VERSION = 1;

const STORE_SNAPSHOTS = 'snapshots';
const STORE_DAILY_STOCKS = 'dailyStocks';
const STORE_CYCLES = 'cycles';
const STORE_STOCKS = 'stocks';
const STORE_AUDIT_LOGS = 'auditLogs';
const STORE_SETTINGS = 'settings';

const ALL_STORES = [
  STORE_SNAPSHOTS,
  STORE_DAILY_STOCKS,
  STORE_CYCLES,
  STORE_STOCKS,
  STORE_AUDIT_LOGS,
  STORE_SETTINGS,
] as const;

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request error'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export function openHighlistDB(dbName: string = PROD_DB_NAME): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is not available in this environment.'));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        const snapStore = db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
        snapStore.createIndex('by_tradingDate', 'tradingDate', { unique: true });
      }

      if (!db.objectStoreNames.contains(STORE_DAILY_STOCKS)) {
        const dailyStore = db.createObjectStore(STORE_DAILY_STOCKS, { keyPath: 'id' });
        dailyStore.createIndex('by_snapshotId', 'snapshotId', { unique: false });
        dailyStore.createIndex('by_symbol', 'symbol', { unique: false });
        dailyStore.createIndex('by_tradingDate', 'tradingDate', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_CYCLES)) {
        const cycleStore = db.createObjectStore(STORE_CYCLES, { keyPath: 'id' });
        cycleStore.createIndex('by_symbol', 'symbol', { unique: false });
        cycleStore.createIndex('by_status', 'status', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_STOCKS)) {
        const stockStore = db.createObjectStore(STORE_STOCKS, { keyPath: 'symbol' });
        stockStore.createIndex('by_status', 'currentStatus', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_AUDIT_LOGS)) {
        const auditStore = db.createObjectStore(STORE_AUDIT_LOGS, { keyPath: 'id' });
        auditStore.createIndex('by_timestamp', 'timestamp', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Failed to open IndexedDB database'));
  });
}

/**
 * Loads the complete local database state inside a single read-only IndexedDB transaction.
 */
export async function loadDatabaseState(
  dbName: string = PROD_DB_NAME
): Promise<DatabaseState> {
  const db = await openHighlistDB(dbName);
  try {
    const tx = db.transaction([...ALL_STORES], 'readonly');

    const [snapshots, dailyStocks, cycles, stocks, auditLogs, settingsList] =
      await Promise.all([
        requestToPromise<DailySnapshot[]>(tx.objectStore(STORE_SNAPSHOTS).getAll()),
        requestToPromise<DailyStock[]>(tx.objectStore(STORE_DAILY_STOCKS).getAll()),
        requestToPromise<QualificationCycle[]>(tx.objectStore(STORE_CYCLES).getAll()),
        requestToPromise<StockMaster[]>(tx.objectStore(STORE_STOCKS).getAll()),
        requestToPromise<AuditLogEntry[]>(tx.objectStore(STORE_AUDIT_LOGS).getAll()),
        requestToPromise<AppSettings[]>(tx.objectStore(STORE_SETTINGS).getAll()),
      ]);

    await transactionDone(tx);

    const settings: AppSettings = settingsList[0]
      ? { ...DEFAULT_SETTINGS, ...settingsList[0] }
      : { ...DEFAULT_SETTINGS };

    return {
      snapshots: [...snapshots].sort((a, b) =>
        b.tradingDate.localeCompare(a.tradingDate)
      ),
      dailyStocks,
      cycles,
      stocks,
      auditLogs: [...auditLogs].sort((a, b) =>
        b.timestamp.localeCompare(a.timestamp)
      ),
      settings,
    };
  } finally {
    db.close();
  }
}

/**
 * Atomically persists the full DatabaseState inside a single readwrite IndexedDB transaction.
 */
export async function saveDatabaseState(
  state: DatabaseState,
  dbName: string = PROD_DB_NAME
): Promise<void> {
  const db = await openHighlistDB(dbName);
  try {
    const tx = db.transaction([...ALL_STORES], 'readwrite');

    for (const storeName of ALL_STORES) {
      tx.objectStore(storeName).clear();
    }

    const snapStore = tx.objectStore(STORE_SNAPSHOTS);
    for (const item of state.snapshots) snapStore.put(item);

    const dailyStore = tx.objectStore(STORE_DAILY_STOCKS);
    for (const item of state.dailyStocks) dailyStore.put(item);

    const cycleStore = tx.objectStore(STORE_CYCLES);
    for (const item of state.cycles) cycleStore.put(item);

    const stockStore = tx.objectStore(STORE_STOCKS);
    for (const item of state.stocks) stockStore.put(item);

    const auditStore = tx.objectStore(STORE_AUDIT_LOGS);
    for (const item of state.auditLogs) auditStore.put(item);

    const settingsStore = tx.objectStore(STORE_SETTINGS);
    settingsStore.put({ ...state.settings, id: 'app-settings' });

    await transactionDone(tx);
  } finally {
    db.close();
  }
}

/**
 * Updates only AppSettings inside a lightweight transaction.
 */
export async function saveSettingsOnly(
  settings: AppSettings,
  dbName: string = PROD_DB_NAME
): Promise<void> {
  const db = await openHighlistDB(dbName);
  try {
    const tx = db.transaction([STORE_SETTINGS], 'readwrite');
    tx.objectStore(STORE_SETTINGS).put({ ...settings, id: 'app-settings' });
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

/**
 * Clears all records in the specified database cleanly.
 */
export async function clearDatabase(
  dbName: string = PROD_DB_NAME
): Promise<DatabaseState> {
  const empty = createEmptyDatabaseState();
  await saveDatabaseState(empty, dbName);
  return empty;
}
