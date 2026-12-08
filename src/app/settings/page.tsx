'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Cloud,
  Database,
  Download,
  Edit3,
  Eye,
  FlaskConical,
  History,
  Info,
  LogOut,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useHighlist } from '@/context/HighlistContext';
import {
  formatDisplayDate,
  formatReminderTimeIST,
  formatTimestampIST,
  getTodayIST,
} from '@/lib/date/ist';
import {
  buildBackupPayload,
  inspectBackupJson,
} from '@/lib/engine/trackingEngine';
import {
  SnapshotCorrectModal,
  SnapshotInspectModal,
} from '@/components/settings/SnapshotModals';
import { ConfirmDialog } from '@/components/ui/Formatters';
import type { BackupPreview, DailySnapshot } from '@/types/highlist';

export default function HistorySettingsPage() {
  const {
    state,
    isDemoMode,
    isCloudConfigured,
    user,
    syncStatus,
    syncError,
    lastSyncedAt,
    pendingCount,
    signOut,
    syncNow,
    reminderStatus,
    correctSnapshot,
    updateSettings,
    requestNotificationPermission,
    sendTestNotification,
    importBackup,
    clearAllData,
    enterDemoMode,
    exitDemoMode,
    resetDemoData,
    pushToast,
  } = useHighlist();

  const [inspectingSnapshot, setInspectingSnapshot] =
    useState<DailySnapshot | null>(null);
  const [correctingSnapshot, setCorrectingSnapshot] =
    useState<DailySnapshot | null>(null);

  // Backup import state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupPreview, setBackupPreview] = useState<BackupPreview | null>(null);
  const [confirmReplaceBackup, setConfirmReplaceBackup] = useState(false);

  // Clear DB state
  const [showClearModal, setShowClearModal] = useState(false);
  const [clearConfirmText, setClearConfirmText] = useState('');

  const inspectedStocks = useMemo(() => {
    if (!inspectingSnapshot) return [];
    return state.dailyStocks.filter(
      (ds) => ds.snapshotId === inspectingSnapshot.id
    );
  }, [inspectingSnapshot, state.dailyStocks]);

  const handleExportBackup = () => {
    const payload = buildBackupPayload(state);
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `highlist-backup-${getTodayIST()}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    pushToast('success', 'JSON backup downloaded.');
  };

  const handleBackupFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const preview = inspectBackupJson(text, state);
    setBackupPreview(preview);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleApplyBackup = async (mode: 'merge' | 'replace') => {
    if (!backupPreview?.valid || !backupPreview.payload) return;
    await importBackup(backupPreview.payload, mode);
    setBackupPreview(null);
    setConfirmReplaceBackup(false);
    pushToast(
      'success',
      mode === 'replace'
        ? 'Backup restored (replaced local database).'
        : 'Backup merged (new snapshots added, duplicates skipped).'
    );
  };

  const handleClearDatabase = async () => {
    if (clearConfirmText.trim().toUpperCase() !== 'CLEAR') return;
    await clearAllData();
    setShowClearModal(false);
    setClearConfirmText('');
    pushToast('info', 'Local database cleared.');
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-normal tracking-tight text-[#202124]">
          History / Settings
        </h1>
        <p className="mt-1 text-sm text-[#5F6368]">
          Manage cloud sync, inspect or correct daily snapshots, configure daily
          reminders, and back up your database.
        </p>
      </div>

      {/* 0. Cloud Sync & Account */}
      <section
        id="cloud"
        className="rounded-lg border border-[#DADCE0] bg-white p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Cloud className="h-4 w-4 text-[#1A73E8]" />
            <div>
              <h2 className="text-base font-medium text-[#202124]">
                Cloud Synchronisation & Account
              </h2>
              <p className="text-xs text-[#5F6368]">
                {isCloudConfigured
                  ? 'Supabase PostgreSQL is authoritative; IndexedDB caches data for fast startup and offline queuing.'
                  : 'Running in Local-Only mode (Supabase environment variables not configured).'}
              </p>
            </div>
          </div>

          {isCloudConfigured && user && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void syncNow()}
                disabled={syncStatus === 'syncing' || isDemoMode}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8F9FA] disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-[#202124] cursor-pointer"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncStatus === 'syncing' ? 'animate-spin text-[#1A73E8]' : 'text-[#5F6368]'}`}
                />
                <span>{syncStatus === 'syncing' ? 'Syncing…' : 'Sync Now'}</span>
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#DADCE0] bg-white hover:bg-[#FCE8E6] hover:text-[#D93025] px-3 py-1.5 text-xs font-medium text-[#202124] cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="rounded-md border border-[#E8EAED] bg-[#F8F9FA] p-3">
            <div className="text-[#5F6368]">Account</div>
            <div className="mt-1 font-medium text-[#202124] truncate">
              {isCloudConfigured
                ? user?.email ?? 'Not signed in'
                : 'Local Browser Profile'}
            </div>
          </div>
          <div className="rounded-md border border-[#E8EAED] bg-[#F8F9FA] p-3">
            <div className="text-[#5F6368]">Last Successful Sync</div>
            <div className="mt-1 font-medium text-[#202124]">
              {isCloudConfigured
                ? lastSyncedAt
                  ? formatTimestampIST(lastSyncedAt)
                  : 'Not synced yet'
                : 'N/A (Local-Only)'}
            </div>
          </div>
          <div className="rounded-md border border-[#E8EAED] bg-[#F8F9FA] p-3">
            <div className="text-[#5F6368]">Offline Queue</div>
            <div className="mt-1 font-medium text-[#202124] tabular-nums">
              {pendingCount} pending change(s)
            </div>
          </div>
        </div>

        {syncError && (
          <div className="rounded-md border border-[#D93025]/30 bg-[#FCE8E6] px-3.5 py-2.5 text-xs text-[#D93025]">
            {syncError}
          </div>
        )}
      </section>

      {/* 1. Import History & Controlled Correction */}
      <section
        id="history"
        className="rounded-lg border border-[#DADCE0] bg-white overflow-hidden"
      >
        <div className="border-b border-[#E8EAED] px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <History className="h-4 w-4 text-[#5F6368]" />
            <div>
              <h2 className="text-base font-medium text-[#202124]">
                Import History ({state.snapshots.length})
              </h2>
              <p className="text-xs text-[#5F6368]">
                Inspect saved daily snapshots or run a controlled correction to
                recalculate appearance counts without creating duplicates.
              </p>
            </div>
          </div>
        </div>

        {state.snapshots.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#5F6368]">
            No daily snapshots recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E8EAED] bg-[#F8F9FA] text-xs font-medium text-[#5F6368]">
                <tr>
                  <th className="px-4 py-2.5">Trading Date</th>
                  <th className="px-4 py-2.5 text-right">Stocks Imported</th>
                  <th className="px-4 py-2.5">Import Timestamp</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Snapshot ID</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8EAED]">
                {state.snapshots.map((snap) => (
                  <tr key={snap.id} className="hover:bg-[#F8F9FA]">
                    <td className="px-4 py-2.5 font-medium tabular-nums text-[#202124]">
                      {formatDisplayDate(snap.tradingDate)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#202124]">
                      {snap.stockCount}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[#5F6368]">
                      {formatTimestampIST(snap.importedAt)}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${
                          snap.status === 'CORRECTED'
                            ? 'bg-[#FEF7E0] text-[#E37400]'
                            : 'bg-[#E6F4EA] text-[#188038]'
                        }`}
                      >
                        {snap.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-[#5F6368]">
                      {snap.id}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setInspectingSnapshot(snap)}
                          className="inline-flex items-center gap-1 rounded border border-[#DADCE0] bg-white hover:bg-[#F8F9FA] px-2.5 py-1 text-xs font-medium text-[#202124] cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5 text-[#5F6368]" />
                          <span>Inspect</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setCorrectingSnapshot(snap)}
                          className="inline-flex items-center gap-1 rounded border border-[#DADCE0] bg-white hover:border-[#1A73E8] hover:bg-[#E8F0FE] hover:text-[#1A73E8] px-2.5 py-1 text-xs font-medium text-[#202124] cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Correct</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 2. Daily Reminder Settings */}
      <section
        id="reminder"
        className="rounded-lg border border-[#DADCE0] bg-white p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Bell className="h-4 w-4 text-[#1A73E8]" />
            <div>
              <h2 className="text-base font-medium text-[#202124]">
                Daily Reminder (Asia/Kolkata)
              </h2>
              <p className="text-xs text-[#5F6368]">
                Remind yourself to paste Chartink 52-week high results after market
                close. Default: 7:15 PM IST.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-sm font-medium text-[#202124] cursor-pointer">
            <input
              type="checkbox"
              checked={state.settings.reminderEnabled}
              onChange={(e) =>
                void updateSettings({ reminderEnabled: e.target.checked })
              }
              className="h-4 w-4 rounded border-[#DADCE0] text-[#1A73E8] focus:ring-[#1A73E8]"
            />
            <span>Enabled</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
          <div>
            <label
              htmlFor="reminder-time"
              className="block text-xs font-medium text-[#5F6368] mb-1.5"
            >
              Reminder Time (IST)
            </label>
            <input
              id="reminder-time"
              type="time"
              value={state.settings.reminderTime}
              onChange={(e) =>
                void updateSettings({ reminderTime: e.target.value })
              }
              className="w-full rounded-md border border-[#DADCE0] bg-white px-3 py-2 text-sm text-[#202124] focus:border-[#1A73E8] focus:outline-none focus:ring-1 focus:ring-[#1A73E8]"
            />
            <p className="mt-1 text-xs text-[#5F6368]">
              Configured: {formatReminderTimeIST(state.settings.reminderTime)}
            </p>
          </div>

          <div>
            <div className="text-xs font-medium text-[#5F6368] mb-1.5">
              Current Status
            </div>
            <div className="rounded-md border border-[#E8EAED] bg-[#F8F9FA] px-3 py-2 text-sm text-[#202124]">
              {reminderStatus.hasImportedToday
                ? 'Today’s snapshot imported'
                : reminderStatus.nextReminderLabel}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-[#5F6368] mb-1.5">
              Browser Notification Permission
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-[#F1F3F4] px-2.5 py-1.5 text-xs font-medium text-[#202124]">
                {state.settings.notificationPermission}
              </span>
              <button
                type="button"
                onClick={() => void requestNotificationPermission()}
                className="rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8F9FA] px-3 py-1.5 text-xs font-medium text-[#1A73E8] cursor-pointer"
              >
                Request Permission
              </button>
              {state.settings.notificationPermission === 'granted' && (
                <button
                  type="button"
                  onClick={() => void sendTestNotification()}
                  className="rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8F9FA] px-3 py-1.5 text-xs font-medium text-[#202124] cursor-pointer"
                >
                  Test
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="rounded-md border border-[#E8EAED] bg-[#F8F9FA] p-3 text-xs text-[#5F6368] flex items-start gap-2">
          <Info className="h-4 w-4 text-[#5F6368] shrink-0 mt-0.5" />
          <span>
            <strong>Technical limitation:</strong> Because Highlist is a local-first
            browser/PWA application with no push-notification backend, scheduled
            browser notifications and in-app reminder banners fire reliably while
            the application tab or installed PWA window is open. A browser cannot
            guarantee background scheduled push alerts when completely closed
            without a separate server push service.
          </span>
        </div>
      </section>

      {/* 3. Data Backup & Local Storage Notice */}
      <section
        id="backup"
        className="rounded-lg border border-[#DADCE0] bg-white p-5 space-y-4"
      >
        <div className="flex items-center gap-2.5">
          <Database className="h-4 w-4 text-[#1A73E8]" />
          <div>
            <h2 className="text-base font-medium text-[#202124]">
              Data Backup & Restore (JSON)
            </h2>
            <p className="text-xs text-[#5F6368]">
              Export or restore your entire Highlist database as a portable JSON
              file.
            </p>
          </div>
        </div>

        <div className="rounded-md border border-[#F9AB00]/30 bg-[#FEF7E0] p-3.5 text-xs text-[#202124] flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 text-[#E37400] shrink-0 mt-0.5" />
          <div>
            <strong>Backup & storage notice:</strong>{' '}
            {isCloudConfigured
              ? 'Your authoritative records are synced to your private Supabase database, with IndexedDB acting as a fast local cache and offline queue. Export JSON backups regularly as an independent portable archive.'
              : 'All snapshots, cycles, watchlist items, and archives are stored locally in this browser’s IndexedDB database. Local-only storage is browser- and device-specific; clearing browser site data can erase unexported records. Configure Supabase (see CLOUD_SETUP.md) for cross-device cloud sync.'}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center gap-2 rounded-md bg-[#1A73E8] hover:bg-[#1557B0] px-4 py-2 text-sm font-medium text-white transition-colors cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>Export JSON Backup</span>
          </button>

          <label className="inline-flex items-center gap-2 rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8F9FA] px-4 py-2 text-sm font-medium text-[#202124] transition-colors cursor-pointer">
            <Upload className="h-4 w-4 text-[#5F6368]" />
            <span>Import JSON Backup</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleBackupFileSelected(e)}
              className="sr-only"
            />
          </label>
        </div>

        {backupPreview && (
          <div className="rounded-md border border-[#DADCE0] bg-[#F8F9FA] p-4 space-y-3">
            {!backupPreview.valid ? (
              <div className="text-sm text-[#D93025] space-y-1">
                <p className="font-medium">Invalid backup file:</p>
                {backupPreview.errors.map((err, idx) => (
                  <p key={idx} className="text-xs">
                    • {err}
                  </p>
                ))}
              </div>
            ) : (
              <>
                <div className="text-sm text-[#202124] space-y-1">
                  <p className="font-medium">Backup Ready to Restore</p>
                  <p className="text-xs text-[#5F6368]">
                    Created: {formatTimestampIST(backupPreview.exportedAt)} ·{' '}
                    {backupPreview.snapshotCount} snapshot(s) ·{' '}
                    {backupPreview.stockCount} stocks · {backupPreview.cycleCount}{' '}
                    cycles
                  </p>
                  {backupPreview.duplicateSnapshotDates.length > 0 && (
                    <p className="text-xs text-[#E37400]">
                      Duplicate dates detected vs local DB:{' '}
                      {backupPreview.duplicateSnapshotDates.join(', ')}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleApplyBackup('merge')}
                    className="rounded-md bg-[#1A73E8] hover:bg-[#1557B0] px-3.5 py-1.5 text-xs font-medium text-white cursor-pointer"
                  >
                    Merge New Snapshots Only (Skip Duplicates)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (backupPreview.existingSnapshotCount > 0) {
                        setConfirmReplaceBackup(true);
                      } else {
                        void handleApplyBackup('replace');
                      }
                    }}
                    className="rounded-md border border-[#D93025] bg-white hover:bg-[#FCE8E6] px-3.5 py-1.5 text-xs font-medium text-[#D93025] cursor-pointer"
                  >
                    Replace Existing Database
                  </button>
                  <button
                    type="button"
                    onClick={() => setBackupPreview(null)}
                    className="rounded-md border border-[#DADCE0] bg-white px-3 py-1.5 text-xs font-medium text-[#5F6368] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </section>

      {/* 4. Audit Trail */}
      <section className="rounded-lg border border-[#DADCE0] bg-white overflow-hidden">
        <div className="border-b border-[#E8EAED] px-5 py-3.5">
          <h2 className="text-base font-medium text-[#202124]">
            Audit Trail ({state.auditLogs.length})
          </h2>
          <p className="text-xs text-[#5F6368]">
            Chronological log of imports, corrections, qualifications, archives,
            and restorations.
          </p>
        </div>

        {state.auditLogs.length === 0 ? (
          <div className="p-6 text-center text-sm text-[#5F6368]">
            No audit events recorded yet.
          </div>
        ) : (
          <div className="max-h-72 overflow-auto divide-y divide-[#E8EAED]">
            {state.auditLogs.slice(0, 50).map((entry) => (
              <div
                key={entry.id}
                className="px-5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="rounded bg-[#F1F3F4] px-2 py-0.5 font-mono text-[11px] font-medium text-[#202124] shrink-0">
                    {entry.action}
                  </span>
                  <span className="text-[#202124] truncate">{entry.details}</span>
                </div>
                <span className="text-[#5F6368] shrink-0">
                  {formatTimestampIST(entry.timestamp)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 5. Demo Mode & Database Maintenance */}
      <section className="rounded-lg border border-[#DADCE0] bg-white p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <FlaskConical className="h-4 w-4 text-[#5F6368]" />
          <div>
            <h2 className="text-base font-medium text-[#202124]">
              Demo Workspace & Database Maintenance
            </h2>
            <p className="text-xs text-[#5F6368]">
              Explore an isolated 8-day demo dataset without touching your real
              local database, or clear the active database.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isDemoMode ? (
            <>
              <button
                type="button"
                onClick={() => void exitDemoMode()}
                className="rounded-md bg-[#1A73E8] hover:bg-[#1557B0] px-3.5 py-2 text-sm font-medium text-white cursor-pointer"
              >
                Exit Demo Mode (Return to Real Data)
              </button>
              <button
                type="button"
                onClick={() => void resetDemoData()}
                className="rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8F9FA] px-3.5 py-2 text-sm font-medium text-[#202124] cursor-pointer"
              >
                Reset Demo Dataset
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void enterDemoMode()}
              className="rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8F9FA] px-3.5 py-2 text-sm font-medium text-[#202124] cursor-pointer"
            >
              Open Isolated Demo Mode
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowClearModal(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#D93025]/40 bg-white hover:bg-[#FCE8E6] px-3.5 py-2 text-sm font-medium text-[#D93025] cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
            <span>Clear {isDemoMode ? 'Demo' : 'Local'} Database</span>
          </button>
        </div>
      </section>

      {/* Inspect Modal */}
      {inspectingSnapshot && (
        <SnapshotInspectModal
          snapshot={inspectingSnapshot}
          stocks={inspectedStocks}
          onClose={() => setInspectingSnapshot(null)}
        />
      )}

      {/* Correct Modal */}
      {correctingSnapshot && (
        <SnapshotCorrectModal
          snapshot={correctingSnapshot}
          onSave={async (params) => {
            await correctSnapshot(correctingSnapshot.id, params);
            pushToast(
              'success',
              `Corrected snapshot for ${formatDisplayDate(correctingSnapshot.tradingDate)} and recalculated counts.`
            );
          }}
          onClose={() => setCorrectingSnapshot(null)}
        />
      )}

      {/* Confirm Replace Backup */}
      <ConfirmDialog
        open={confirmReplaceBackup}
        title="Replace existing local database?"
        description={`You currently have ${state.snapshots.length} snapshot(s) in your local database. Replacing will overwrite all existing local records with the backup created on ${formatTimestampIST(backupPreview?.exportedAt)}.`}
        confirmLabel="Yes, Replace Database"
        tone="danger"
        onConfirm={() => void handleApplyBackup('replace')}
        onCancel={() => setConfirmReplaceBackup(false)}
      />

      {/* Confirm Clear Database */}
      {showClearModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-lg border border-[#DADCE0] bg-white p-6 shadow-lg space-y-4">
            <h2 className="text-base font-medium text-[#D93025]">
              Clear all local Highlist records?
            </h2>
            <p className="text-sm text-[#5F6368]">
              This permanently erases all snapshots, tracking cycles, watchlist
              items, and archives in the current{' '}
              {isDemoMode ? 'Demo' : 'Production'} IndexedDB database. Type{' '}
              <span className="font-mono font-semibold text-[#202124]">
                CLEAR
              </span>{' '}
              to confirm.
            </p>
            <input
              type="text"
              value={clearConfirmText}
              onChange={(e) => setClearConfirmText(e.target.value)}
              placeholder="Type CLEAR"
              className="w-full rounded-md border border-[#DADCE0] px-3 py-2 text-sm focus:border-[#D93025] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowClearModal(false);
                  setClearConfirmText('');
                }}
                className="rounded-md border border-[#DADCE0] bg-white px-4 py-2 text-sm font-medium text-[#202124] hover:bg-[#F8F9FA] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearConfirmText.trim().toUpperCase() !== 'CLEAR'}
                onClick={() => void handleClearDatabase()}
                className="rounded-md bg-[#D93025] hover:bg-[#B3261E] disabled:bg-[#DADCE0] disabled:text-[#5F6368] px-4 py-2 text-sm font-medium text-white cursor-pointer"
              >
                Erase Database
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
