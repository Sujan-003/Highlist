'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { RotateCcw, Search } from 'lucide-react';
import { useHighlist } from '@/context/HighlistContext';
import { formatDisplayDate, formatTimestampIST } from '@/lib/date/ist';
import { ConfirmDialog, formatPrice } from '@/components/ui/Formatters';
import type { QualificationCycle } from '@/types/highlist';

export default function ReadArchivePage() {
  const { state, archivedCycles, restoreCycle, pushToast } = useHighlist();

  const [query, setQuery] = useState('');
  const [pendingRestoreCycle, setPendingRestoreCycle] =
    useState<QualificationCycle | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const lifetimeBySymbol = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of state.stocks) {
      map.set(s.symbol, s.lifetimeAppearances);
    }
    return map;
  }, [state.stocks]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return archivedCycles;
    return archivedCycles.filter(
      (c) =>
        c.symbol.toLowerCase().includes(q) ||
        c.stockName.toLowerCase().includes(q) ||
        c.sector.toLowerCase().includes(q)
    );
  }, [archivedCycles, query]);

  const confirmRestore = async () => {
    if (!pendingRestoreCycle) return;
    const cycle = pendingRestoreCycle;
    setPendingRestoreCycle(null);
    setRestoreError(null);

    try {
      await restoreCycle(cycle.id);
      pushToast(
        'success',
        `Restored ${cycle.symbol} (Cycle #${cycle.cycleNumber}) to Active Watchlist.`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to restore archived cycle.';
      setRestoreError(msg);
      pushToast('error', msg);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-normal tracking-tight text-[#202124]">
            Read Archive
          </h1>
          <p className="mt-1 text-sm text-[#5F6368]">
            Completed qualification cycles marked as reviewed ({archivedCycles.length}{' '}
            archived cycles). Multiple cycles for the same stock are preserved
            separately.
          </p>
        </div>
        <Link
          href="/watchlist"
          className="inline-flex items-center justify-center rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8F9FA] px-3.5 py-2 text-sm font-medium text-[#1A73E8] transition-colors shrink-0"
        >
          Back to Active Watchlist
        </Link>
      </div>

      {restoreError && (
        <div className="rounded-md border border-[#D93025]/30 bg-[#FCE8E6] px-4 py-3 text-sm text-[#D93025]">
          {restoreError}
        </div>
      )}

      {/* Search */}
      <div className="rounded-lg border border-[#DADCE0] bg-white p-3">
        <div className="relative max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5F6368]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search archived symbol or stock name…"
            aria-label="Search archived stocks"
            className="w-full rounded-md border border-[#DADCE0] bg-white pl-9 pr-3 py-1.5 text-sm text-[#202124] placeholder:text-[#5F6368] focus:border-[#1A73E8] focus:outline-none focus:ring-1 focus:ring-[#1A73E8]"
          />
        </div>
      </div>

      {/* Archive Table */}
      <section className="rounded-lg border border-[#DADCE0] bg-white overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#5F6368]">
            {archivedCycles.length === 0
              ? 'No stocks have been archived yet. Mark reviewed stocks as Read on the Active Watchlist.'
              : 'No archived cycles match your search.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E8EAED] bg-[#F8F9FA] text-xs font-medium text-[#5F6368]">
                <tr>
                  <th className="px-4 py-2.5">Stock Name</th>
                  <th className="px-4 py-2.5">Symbol</th>
                  <th className="px-4 py-2.5">Qualification Date</th>
                  <th className="px-4 py-2.5">Archive Date</th>
                  <th className="px-4 py-2.5">Qualification Cycle</th>
                  <th className="px-4 py-2.5 text-right">Appearances in Cycle</th>
                  <th className="px-4 py-2.5 text-right">Lifetime Appearances</th>
                  <th className="px-4 py-2.5 text-right">Close at Archive</th>
                  <th className="px-4 py-2.5 text-right">Restore</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8EAED]">
                {filtered.map((cycle) => {
                  const lifetime =
                    lifetimeBySymbol.get(cycle.symbol) ??
                    cycle.appearanceDates.length;

                  return (
                    <tr key={cycle.id} className="hover:bg-[#F8F9FA]">
                      <td className="px-4 py-2.5 font-medium text-[#202124]">
                        {cycle.stockName}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-[#202124]">
                        {cycle.symbol}
                      </td>
                      <td className="px-4 py-2.5 text-xs tabular-nums text-[#5F6368]">
                        {formatDisplayDate(cycle.qualifiedDate)}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#5F6368]">
                        {formatTimestampIST(cycle.archivedAt)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="inline-flex rounded bg-[#F1F3F4] px-2 py-0.5 text-xs font-medium text-[#202124] tabular-nums">
                          Cycle #{cycle.cycleNumber}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#202124]">
                        {cycle.appearanceDates.length}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#5F6368]">
                        {lifetime}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#202124]">
                        {formatPrice(
                          cycle.latestCloseAtArchive ?? cycle.latestClose
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setPendingRestoreCycle(cycle)}
                          aria-label={`Restore ${cycle.symbol} Cycle ${cycle.cycleNumber}`}
                          className="inline-flex items-center gap-1.5 rounded-md border border-[#DADCE0] bg-white hover:border-[#1A73E8] hover:bg-[#E8F0FE] hover:text-[#1A73E8] px-2.5 py-1 text-xs font-medium text-[#202124] transition-colors cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Restore</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(pendingRestoreCycle)}
        title={
          pendingRestoreCycle
            ? `Restore ${pendingRestoreCycle.symbol} (Cycle #${pendingRestoreCycle.cycleNumber})?`
            : ''
        }
        description={
          pendingRestoreCycle
            ? `This returns ${pendingRestoreCycle.stockName} (${pendingRestoreCycle.symbol}) back to your Active Watchlist while keeping full audit history intact.`
            : ''
        }
        confirmLabel="Restore to Watchlist"
        onConfirm={() => void confirmRestore()}
        onCancel={() => setPendingRestoreCycle(null)}
      />
    </div>
  );
}
