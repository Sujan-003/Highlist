'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowUpDown, Check, Search } from 'lucide-react';
import { useHighlist } from '@/context/HighlistContext';
import { formatDisplayDate } from '@/lib/date/ist';
import {
  ConfirmDialog,
  PercentChangeText,
  formatPrice,
} from '@/components/ui/Formatters';
import type { QualificationCycle } from '@/types/highlist';

type SortKey =
  | 'appearances'
  | 'lifetime'
  | 'lastSeen'
  | 'close'
  | 'percentChange'
  | 'symbol'
  | 'stockName';

export default function ActiveWatchlistPage() {
  const { state, activeWatchlistCycles, markAsRead, restoreCycle, pushToast } =
    useHighlist();

  const [query, setQuery] = useState('');
  const [sectorFilter, setSectorFilter] = useState('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('appearances');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [pendingArchiveCycle, setPendingArchiveCycle] =
    useState<QualificationCycle | null>(null);
  const [lastArchivedBanner, setLastArchivedBanner] = useState<{
    symbol: string;
    cycleId: string;
  } | null>(null);

  const lifetimeBySymbol = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of state.stocks) {
      map.set(s.symbol, s.lifetimeAppearances);
    }
    return map;
  }, [state.stocks]);

  const sectors = useMemo(() => {
    const unique = new Set(
      activeWatchlistCycles.map((c) => c.sector).filter((s) => s.trim().length > 0)
    );
    return Array.from(unique).sort();
  }, [activeWatchlistCycles]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'symbol' || key === 'stockName' ? 'asc' : 'desc');
    }
  };

  const filteredAndSorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = activeWatchlistCycles.filter((c) => {
      if (q) {
        const matchSymbol = c.symbol.toLowerCase().includes(q);
        const matchName = c.stockName.toLowerCase().includes(q);
        const matchIndustry = c.industry.toLowerCase().includes(q);
        if (!matchSymbol && !matchName && !matchIndustry) return false;
      }
      if (sectorFilter !== 'ALL' && c.sector !== sectorFilter) return false;
      return true;
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'appearances':
          cmp = a.appearanceDates.length - b.appearanceDates.length;
          break;
        case 'lifetime':
          cmp =
            (lifetimeBySymbol.get(a.symbol) ?? a.appearanceDates.length) -
            (lifetimeBySymbol.get(b.symbol) ?? b.appearanceDates.length);
          break;
        case 'lastSeen':
          cmp = a.lastSeenDate.localeCompare(b.lastSeenDate);
          break;
        case 'close':
          cmp = a.latestClose - b.latestClose;
          break;
        case 'percentChange':
          cmp = a.latestPercentChange - b.latestPercentChange;
          break;
        case 'symbol':
          cmp = a.symbol.localeCompare(b.symbol);
          break;
        case 'stockName':
          cmp = a.stockName.localeCompare(b.stockName);
          break;
      }
      if (cmp === 0) cmp = a.symbol.localeCompare(b.symbol);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [
    activeWatchlistCycles,
    query,
    sectorFilter,
    sortKey,
    sortDir,
    lifetimeBySymbol,
  ]);

  const confirmMarkRead = async () => {
    if (!pendingArchiveCycle) return;
    const cycle = pendingArchiveCycle;
    setPendingArchiveCycle(null);
    await markAsRead(cycle.symbol);
    setLastArchivedBanner({ symbol: cycle.symbol, cycleId: cycle.id });
    pushToast(
      'success',
      `${cycle.symbol} marked READ and moved to Read Archive.`
    );
  };

  const handleUndoArchive = async () => {
    if (!lastArchivedBanner) return;
    const { symbol, cycleId } = lastArchivedBanner;
    setLastArchivedBanner(null);
    await restoreCycle(cycleId);
    pushToast('info', `Restored ${symbol} back to Active Watchlist.`);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-normal tracking-tight text-[#202124]">
            Active Watchlist
          </h1>
          <p className="mt-1 text-sm text-[#5F6368]">
            Stocks with 7+ distinct appearances in their current cycle (
            {activeWatchlistCycles.length} active). They stay here until you mark
            them READ.
          </p>
        </div>
        <Link
          href="/archive"
          className="inline-flex items-center justify-center rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8F9FA] px-3.5 py-2 text-sm font-medium text-[#202124] transition-colors shrink-0"
        >
          View Read Archive
        </Link>
      </div>

      {/* Quick Undo Banner after marking READ */}
      {lastArchivedBanner && (
        <div className="rounded-lg border border-[#DADCE0] bg-white px-4 py-3 flex items-center justify-between gap-3 text-sm">
          <span>
            Archived <strong>{lastArchivedBanner.symbol}</strong> to Read Archive.
            Future appearances will start a new 7-day cycle.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleUndoArchive()}
              className="rounded-md border border-[#1A73E8] px-3 py-1 text-xs font-medium text-[#1A73E8] hover:bg-[#E8F0FE] transition-colors cursor-pointer"
            >
              Undo / Restore
            </button>
            <button
              type="button"
              onClick={() => setLastArchivedBanner(null)}
              className="text-xs text-[#5F6368] hover:text-[#202124] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Search & Sector Filter */}
      <div className="rounded-lg border border-[#DADCE0] bg-white p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5F6368]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search symbol, name, or industry…"
            aria-label="Search active watchlist"
            className="w-full rounded-md border border-[#DADCE0] bg-white pl-9 pr-3 py-1.5 text-sm text-[#202124] placeholder:text-[#5F6368] focus:border-[#1A73E8] focus:outline-none focus:ring-1 focus:ring-[#1A73E8]"
          />
        </div>

        <select
          value={sectorFilter}
          onChange={(e) => setSectorFilter(e.target.value)}
          aria-label="Filter watchlist by sector"
          className="rounded-md border border-[#DADCE0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#202124] focus:border-[#1A73E8] focus:outline-none"
        >
          <option value="ALL">All Sectors</option>
          {sectors.map((sec) => (
            <option key={sec} value={sec}>
              {sec}
            </option>
          ))}
        </select>
      </div>

      {/* Watchlist Table */}
      <section className="rounded-lg border border-[#DADCE0] bg-white overflow-hidden">
        {filteredAndSorted.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#5F6368]">
            {activeWatchlistCycles.length === 0 ? (
              <>
                Your Active Watchlist is empty. Stocks automatically qualify here
                after 7 distinct trading-day appearances.
              </>
            ) : (
              'No watchlist stocks match your current search or filter.'
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E8EAED] bg-[#F8F9FA] text-xs font-medium text-[#5F6368]">
                <tr>
                  <th className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort('stockName')}
                      className="inline-flex items-center gap-1 hover:text-[#202124] cursor-pointer"
                    >
                      <span>Stock Name</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort('symbol')}
                      className="inline-flex items-center gap-1 hover:text-[#202124] cursor-pointer"
                    >
                      <span>Symbol</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-2.5">Sector</th>
                  <th className="px-4 py-2.5">Industry</th>
                  <th className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('appearances')}
                      className="inline-flex items-center gap-1 hover:text-[#202124] cursor-pointer"
                    >
                      <span>Cycle Count</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('lifetime')}
                      className="inline-flex items-center gap-1 hover:text-[#202124] cursor-pointer"
                    >
                      <span>Lifetime</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort('lastSeen')}
                      className="inline-flex items-center gap-1 hover:text-[#202124] cursor-pointer"
                    >
                      <span>Last Seen</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('close')}
                      className="inline-flex items-center gap-1 hover:text-[#202124] cursor-pointer"
                    >
                      <span>Latest Close</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('percentChange')}
                      className="inline-flex items-center gap-1 hover:text-[#202124] cursor-pointer"
                    >
                      <span>Latest % Chg</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8EAED]">
                {filteredAndSorted.map((cycle) => {
                  const lifetime =
                    lifetimeBySymbol.get(cycle.symbol) ??
                    cycle.appearanceDates.length;

                  return (
                    <tr key={cycle.id} className="hover:bg-[#F8F9FA]">
                      <td className="px-4 py-2.5 text-[#202124]">
                        <div className="font-medium">{cycle.stockName}</div>
                        <div className="text-[11px] text-[#5F6368]">
                          Cycle #{cycle.cycleNumber} · Qualified{' '}
                          {formatDisplayDate(cycle.qualifiedDate)}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-medium text-[#202124]">
                        {cycle.symbol}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#5F6368]">
                        {cycle.sector || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#5F6368] max-w-[180px] truncate">
                        {cycle.industry || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <span className="inline-flex items-center rounded-full bg-[#E6F4EA] px-2.5 py-0.5 text-xs font-medium text-[#188038] tabular-nums">
                          {cycle.appearanceDates.length}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#5F6368]">
                        {lifetime}
                      </td>
                      <td className="px-4 py-2.5 text-xs tabular-nums text-[#5F6368]">
                        {formatDisplayDate(cycle.lastSeenDate)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#202124]">
                        {formatPrice(cycle.latestClose)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <PercentChangeText value={cycle.latestPercentChange} />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setPendingArchiveCycle(cycle)}
                          aria-label={`Mark ${cycle.symbol} as Read`}
                          className="inline-flex items-center gap-1.5 rounded-md border border-[#DADCE0] bg-white hover:border-[#188038] hover:bg-[#E6F4EA] hover:text-[#188038] px-2.5 py-1 text-xs font-medium text-[#202124] transition-colors cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Read</span>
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
        open={Boolean(pendingArchiveCycle)}
        title={
          pendingArchiveCycle
            ? `Mark ${pendingArchiveCycle.symbol} as Read?`
            : ''
        }
        description={
          pendingArchiveCycle
            ? `This moves ${pendingArchiveCycle.stockName} (${pendingArchiveCycle.symbol}, Cycle #${pendingArchiveCycle.cycleNumber} with ${pendingArchiveCycle.appearanceDates.length} appearances) to Read Archive. Full appearance history is preserved, and future re-entry will require 7 new distinct trading-day appearances.`
            : ''
        }
        confirmLabel="Mark Read & Archive"
        onConfirm={() => void confirmMarkRead()}
        onCancel={() => setPendingArchiveCycle(null)}
      />
    </div>
  );
}
