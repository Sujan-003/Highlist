'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import {
  Activity,
  Archive,
  ArrowRight,
  Bell,
  BookmarkCheck,
  CheckCircle2,
  ClipboardPaste,
  History,
} from 'lucide-react';
import { useHighlist } from '@/context/HighlistContext';
import { formatDisplayDate, formatTimestampIST } from '@/lib/date/ist';
import {
  CycleProgressBar,
  PercentChangeText,
  formatPrice,
} from '@/components/ui/Formatters';

export default function OverviewPage() {
  const {
    state,
    reminderStatus,
    activeWatchlistCycles,
    trackingCycles,
    archivedCycles,
  } = useHighlist();

  const latestSnapshot = state.snapshots[0] ?? null;

  const approachingCycles = useMemo(
    () => trackingCycles.filter((c) => c.appearanceDates.length >= 5).slice(0, 6),
    [trackingCycles]
  );

  const recentSnapshots = useMemo(
    () => state.snapshots.slice(0, 5),
    [state.snapshots]
  );

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-normal tracking-tight text-[#202124]">
            Overview
          </h1>
          <p className="mt-1 text-sm text-[#5F6368]">
            Daily 52-week high screening status and qualification queue.
          </p>
        </div>

        <Link
          href="/import"
          className="inline-flex items-center justify-center gap-2 rounded-md bg-[#1A73E8] hover:bg-[#1557B0] px-4 py-2.5 text-sm font-medium text-white transition-colors shrink-0"
        >
          <ClipboardPaste className="h-4 w-4" />
          <span>IMPORT TODAY&apos;S STOCKS</span>
        </Link>
      </div>

      {/* Primary Attention Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <Link
          href="/watchlist"
          className="group rounded-lg border border-[#DADCE0] bg-white p-4 hover:border-[#1A73E8] transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wide text-[#5F6368]">
              Active Watchlist
            </span>
            <BookmarkCheck className="h-4 w-4 text-[#188038]" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-medium tabular-nums text-[#202124]">
              {activeWatchlistCycles.length}
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1A73E8] group-hover:underline">
              Open watchlist <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-1 text-xs text-[#5F6368]">
            Qualified stocks (7+ appearances) awaiting review
          </p>
        </Link>

        <Link
          href="/tracking"
          className="group rounded-lg border border-[#DADCE0] bg-white p-4 hover:border-[#1A73E8] transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wide text-[#5F6368]">
              Currently Tracking
            </span>
            <Activity className="h-4 w-4 text-[#1A73E8]" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-medium tabular-nums text-[#202124]">
              {trackingCycles.length}
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1A73E8] group-hover:underline">
              View progress <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-1 text-xs text-[#5F6368]">
            Building toward 7 distinct trading-day appearances
          </p>
        </Link>

        <Link
          href="/archive"
          className="group rounded-lg border border-[#DADCE0] bg-white p-4 hover:border-[#1A73E8] transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wide text-[#5F6368]">
              Archived Cycles
            </span>
            <Archive className="h-4 w-4 text-[#5F6368]" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-medium tabular-nums text-[#202124]">
              {archivedCycles.length}
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1A73E8] group-hover:underline">
              Open archive <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-1 text-xs text-[#5F6368]">
            Reviewed cycles retained for audit and re-entry
          </p>
        </Link>
      </div>

      {/* Import & Reminder Status Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-lg border border-[#DADCE0] bg-white p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-[#5F6368]">
            Last Successful Import
          </div>
          <div className="mt-1.5 text-base font-medium text-[#202124] tabular-nums">
            {latestSnapshot ? formatDisplayDate(latestSnapshot.tradingDate) : 'No imports yet'}
          </div>
          <div className="mt-1 text-xs text-[#5F6368]">
            {latestSnapshot
              ? `${latestSnapshot.stockCount} stocks imported · ${formatTimestampIST(latestSnapshot.importedAt)}`
              : 'Paste your first Chartink screener table to begin tracking.'}
          </div>
        </div>

        <div className="rounded-lg border border-[#DADCE0] bg-white p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-[#5F6368]">
            Latest Import Status
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            {reminderStatus.hasImportedToday ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-[#188038]" />
                <span className="text-base font-medium text-[#188038]">
                  Today&apos;s snapshot complete
                </span>
              </>
            ) : (
              <>
                <ClipboardPaste className="h-4 w-4 text-[#E37400]" />
                <span className="text-base font-medium text-[#202124]">
                  Today&apos;s import pending
                </span>
              </>
            )}
          </div>
          <div className="mt-1 text-xs text-[#5F6368]">
            Trading date: {formatDisplayDate(reminderStatus.todayIST)} (IST)
          </div>
        </div>

        <div className="rounded-lg border border-[#DADCE0] bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wide text-[#5F6368]">
              Next Reminder
            </span>
            <Bell className="h-4 w-4 text-[#5F6368]" />
          </div>
          <div className="mt-1.5 text-base font-medium text-[#202124]">
            {reminderStatus.nextReminderLabel}
          </div>
          <div className="mt-1 text-xs text-[#5F6368]">
            <Link href="/settings#reminder" className="text-[#1A73E8] hover:underline">
              Configure reminder settings
            </Link>
          </div>
        </div>
      </div>

      {/* Two-Column Detail Area: Approaching Qualification + Recent Import History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Approaching Qualification */}
        <section className="rounded-lg border border-[#DADCE0] bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#E8EAED] px-4 py-3">
            <div>
              <h2 className="text-sm font-medium text-[#202124]">
                Approaching Qualification (5–6 / 7)
              </h2>
              <p className="text-xs text-[#5F6368]">
                Stocks closest to entering the Active Watchlist
              </p>
            </div>
            <Link
              href="/tracking"
              className="text-xs font-medium text-[#1A73E8] hover:underline"
            >
              All tracking
            </Link>
          </div>

          {approachingCycles.length === 0 ? (
            <div className="p-6 text-center text-sm text-[#5F6368]">
              No stocks are currently at 5 or 6 appearances.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E8EAED] bg-[#F8F9FA] text-xs font-medium text-[#5F6368]">
                  <tr>
                    <th className="px-4 py-2">Symbol</th>
                    <th className="px-4 py-2">Progress</th>
                    <th className="px-4 py-2 text-right">Close</th>
                    <th className="px-4 py-2 text-right">% Chg</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8EAED]">
                  {approachingCycles.map((cycle) => (
                    <tr key={cycle.id} className="hover:bg-[#F8F9FA]">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-[#202124]">
                          {cycle.symbol}
                        </div>
                        <div className="text-xs text-[#5F6368] truncate max-w-[180px]">
                          {cycle.stockName}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <CycleProgressBar
                          appearances={cycle.appearanceDates.length}
                        />
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#202124]">
                        {formatPrice(cycle.latestClose)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <PercentChangeText value={cycle.latestPercentChange} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Recent Import History */}
        <section className="rounded-lg border border-[#DADCE0] bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#E8EAED] px-4 py-3">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#5F6368]" />
              <div>
                <h2 className="text-sm font-medium text-[#202124]">
                  Recent Import History
                </h2>
                <p className="text-xs text-[#5F6368]">
                  Latest daily snapshots saved locally
                </p>
              </div>
            </div>
            <Link
              href="/settings"
              className="text-xs font-medium text-[#1A73E8] hover:underline"
            >
              Manage all
            </Link>
          </div>

          {recentSnapshots.length === 0 ? (
            <div className="p-6 text-center text-sm text-[#5F6368]">
              No daily snapshots imported yet.{' '}
              <Link href="/import" className="text-[#1A73E8] hover:underline">
                Import your first snapshot
              </Link>
              .
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E8EAED] bg-[#F8F9FA] text-xs font-medium text-[#5F6368]">
                  <tr>
                    <th className="px-4 py-2">Trading Date</th>
                    <th className="px-4 py-2 text-right">Stocks</th>
                    <th className="px-4 py-2">Status</th>
                    <th className="px-4 py-2">Imported At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8EAED]">
                  {recentSnapshots.map((snap) => (
                    <tr key={snap.id} className="hover:bg-[#F8F9FA]">
                      <td className="px-4 py-2.5 font-medium tabular-nums text-[#202124]">
                        {formatDisplayDate(snap.tradingDate)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#202124]">
                        {snap.stockCount}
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
                      <td className="px-4 py-2.5 text-xs text-[#5F6368]">
                        {formatTimestampIST(snap.importedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
