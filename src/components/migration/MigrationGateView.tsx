'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Database,
  Download,
  GitMerge,
  RefreshCw,
} from 'lucide-react';
import { getTodayIST } from '@/lib/date/ist';
import { validateLocalMigrationData } from '@/lib/engine/migration';
import { buildBackupPayload } from '@/lib/engine/trackingEngine';
import type { DatabaseState, MigrationScenario } from '@/types/highlist';

export function MigrationGateView({
  scenario,
  userEmail,
  localState,
  cloudState,
  onMigrateLocalToCloud,
  onReconcileMerge,
  onReconcileUseCloud,
  onSignOut,
}: {
  scenario: Exclude<MigrationScenario, 'none'>;
  userEmail: string;
  localState: DatabaseState;
  cloudState: DatabaseState | null;
  onMigrateLocalToCloud: () => Promise<void>;
  onReconcileMerge: () => Promise<void>;
  onReconcileUseCloud: () => Promise<void>;
  onSignOut: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [backupDownloaded, setBackupDownloaded] = useState(false);

  const validation = useMemo(
    () => validateLocalMigrationData(localState),
    [localState]
  );

  const cloudArchivedCount = useMemo(
    () =>
      cloudState
        ? cloudState.cycles.filter((c) => c.status === 'ARCHIVED').length
        : 0,
    [cloudState]
  );

  const handleDownloadBackup = () => {
    const payload = buildBackupPayload(localState);
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `highlist-pre-migration-backup-${getTodayIST()}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setBackupDownloaded(true);
  };

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Migration failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-lg border border-[#DADCE0] bg-white p-6 sm:p-8 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#1A73E8] text-white">
              <CloudUpload className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-normal text-[#202124]">
                {scenario === 'migrate-local-to-empty-cloud'
                  ? 'Migrate Local IndexedDB Data to Cloud'
                  : 'Reconcile Local & Cloud Databases'}
              </h1>
              <p className="text-xs text-[#5F6368]">
                Signed in as <strong>{userEmail}</strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void onSignOut()}
            className="text-xs font-medium text-[#5F6368] hover:text-[#202124] cursor-pointer"
          >
            Sign Out
          </button>
        </div>

        {/* Summary Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-md border border-[#E8EAED] bg-[#F8F9FA] p-3">
            <div className="text-[11px] font-medium uppercase text-[#5F6368]">
              Local Snapshots
            </div>
            <div className="mt-1 text-lg font-medium tabular-nums text-[#202124]">
              {validation.snapshotCount}
            </div>
          </div>
          <div className="rounded-md border border-[#E8EAED] bg-[#F8F9FA] p-3">
            <div className="text-[11px] font-medium uppercase text-[#5F6368]">
              Local Stocks
            </div>
            <div className="mt-1 text-lg font-medium tabular-nums text-[#202124]">
              {validation.stockCount}
            </div>
          </div>
          <div className="rounded-md border border-[#E8EAED] bg-[#F8F9FA] p-3">
            <div className="text-[11px] font-medium uppercase text-[#5F6368]">
              Qual. Cycles
            </div>
            <div className="mt-1 text-lg font-medium tabular-nums text-[#202124]">
              {validation.cycleCount}
            </div>
          </div>
          <div className="rounded-md border border-[#E8EAED] bg-[#F8F9FA] p-3">
            <div className="text-[11px] font-medium uppercase text-[#5F6368]">
              Archived Cycles
            </div>
            <div className="mt-1 text-lg font-medium tabular-nums text-[#202124]">
              {validation.archivedCount}
            </div>
          </div>
        </div>

        {/* Cloud Database Status */}
        <div className="rounded-md border border-[#E8EAED] bg-[#F8F9FA] p-4 flex items-start gap-3">
          <Database className="h-4 w-4 text-[#1A73E8] shrink-0 mt-0.5" />
          <div className="text-xs text-[#202124] space-y-1">
            <p className="font-medium">
              Cloud Database Status:{' '}
              {scenario === 'migrate-local-to-empty-cloud' ? (
                <span className="text-[#188038]">Empty — ready for migration</span>
              ) : (
                <span className="text-[#E37400]">
                  Contains existing cloud records ({cloudState?.snapshots.length ?? 0}{' '}
                  snapshots, {cloudState?.stocks.length ?? 0} stocks,{' '}
                  {cloudArchivedCount} archived cycles)
                </span>
              )}
            </p>
            <p className="text-[#5F6368]">
              Your original IndexedDB records on this device remain preserved until
              cloud migration and verification succeed.
            </p>
          </div>
        </div>

        {/* Validation Report */}
        <div
          className={`rounded-md border p-4 text-xs space-y-1.5 ${
            validation.valid
              ? 'border-[#188038]/30 bg-[#E6F4EA] text-[#188038]'
              : 'border-[#D93025]/30 bg-[#FCE8E6] text-[#D93025]'
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {validation.valid ? (
              <>
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  Pre-migration validation passed: no duplicate IDs, duplicate
                  dates, or orphan records found.
                </span>
              </>
            ) : (
              <>
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Local data validation detected issues:</span>
              </>
            )}
          </div>
          {validation.errors.map((err, i) => (
            <p key={i} className="pl-6">
              • {err}
            </p>
          ))}
          {validation.warnings.map((w, i) => (
            <p key={i} className="pl-6 text-[#E37400]">
              • Note: {w}
            </p>
          ))}
        </div>

        {error && (
          <div className="rounded-md border border-[#D93025]/30 bg-[#FCE8E6] px-4 py-3 text-xs text-[#D93025] flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Pre-migration Backup */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E8EAED] pt-4">
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="inline-flex items-center gap-2 rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8F9FA] px-3.5 py-2 text-xs font-medium text-[#202124] cursor-pointer"
          >
            <Download className="h-4 w-4 text-[#5F6368]" />
            <span>
              {backupDownloaded
                ? 'Backup Downloaded (Download Again)'
                : 'Download JSON Backup First'}
            </span>
          </button>

          {scenario === 'migrate-local-to-empty-cloud' ? (
            <button
              type="button"
              disabled={!validation.valid || busy}
              onClick={() => void runAction(onMigrateLocalToCloud)}
              className="inline-flex items-center gap-2 rounded-md bg-[#1A73E8] hover:bg-[#1557B0] disabled:bg-[#DADCE0] disabled:text-[#5F6368] px-4 py-2 text-sm font-medium text-white cursor-pointer"
            >
              <CloudUpload className="h-4 w-4" />
              <span>
                {busy
                  ? 'Migrating & Verifying…'
                  : 'Migrate existing data to Cloud'}
              </span>
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!validation.valid || busy}
                onClick={() => void runAction(onReconcileMerge)}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#1A73E8] hover:bg-[#1557B0] disabled:bg-[#DADCE0] disabled:text-[#5F6368] px-3.5 py-2 text-xs font-medium text-white cursor-pointer"
              >
                <GitMerge className="h-4 w-4" />
                <span>Merge Local-Only Dates into Cloud</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction(onReconcileUseCloud)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8F9FA] px-3.5 py-2 text-xs font-medium text-[#202124] cursor-pointer"
              >
                <RefreshCw className="h-4 w-4 text-[#5F6368]" />
                <span>Use Cloud Data (Overwrite Local Cache)</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
