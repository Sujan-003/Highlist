'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowUpDown, Search } from 'lucide-react';
import { useHighlist } from '@/context/HighlistContext';
import { formatDisplayDate } from '@/lib/date/ist';
import { QUALIFICATION_THRESHOLD } from '@/lib/engine/trackingEngine';
import {
  CycleProgressBar,
  PercentChangeText,
  formatPrice,
} from '@/components/ui/Formatters';

type SortKey =
  | 'appearances'
  | 'remaining'
  | 'lastSeen'
  | 'close'
  | 'percentChange'
  | 'symbol'
  | 'stockName';

export default function TrackingPage() {
  const { trackingCycles } = useHighlist();

  const [query, setQuery] = useState('');
  const [sectorFilter, setSectorFilter] = useState('ALL');
  const [progressFilter, setProgressFilter] = useState<'ALL' | 'NEAR' | 'EARLY'>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('appearances');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const sectors = useMemo(() => {
    const unique = new Set(
      trackingCycles.map((c) => c.sector).filter((s) => s.trim().length > 0)
    );
    return Array.from(unique).sort();
  }, [trackingCycles]);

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
    const filtered = trackingCycles.filter((c) => {
      if (q) {
        const matchSymbol = c.symbol.toLowerCase().includes(q);
        const matchName = c.stockName.toLowerCase().includes(q);
        const matchIndustry = c.industry.toLowerCase().includes(q);
        if (!matchSymbol && !matchName && !matchIndustry) return false;
      }
      if (sectorFilter !== 'ALL' && c.sector !== sectorFilter) return false;
      if (progressFilter === 'NEAR' && c.appearanceDates.length < 5) return false;
      if (progressFilter === 'EARLY' && c.appearanceDates.length >= 5) return false;
      return true;
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'appearances':
          cmp = a.appearanceDates.length - b.appearanceDates.length;
          break;
        case 'remaining':
          cmp =
            QUALIFICATION_THRESHOLD -
            a.appearanceDates.length -
            (QUALIFICATION_THRESHOLD - b.appearanceDates.length);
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
  }, [trackingCycles, query, sectorFilter, progressFilter, sortKey, sortDir]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-normal tracking-tight text-[#202124]">
            Tracking
          </h1>
          <p className="mt-1 text-sm text-[#5F6368]">
            Stocks building toward 7 distinct trading-day appearances ({trackingCycles.length}{' '}
            tracking).
          </p>
        </div>
        <Link
          href="/import"
          className="inline-flex items-center justify-center rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8F9FA] px-3.5 py-2 text-sm font-medium text-[#1A73E8] transition-colors shrink-0"
        >
          Import Daily Snapshot
        </Link>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-lg border border-[#DADCE0] bg-white p-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5F6368]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search symbol, name, or industry…"
            aria-label="Search tracking stocks"
            className="w-full rounded-md border border-[#DADCE0] bg-white pl-9 pr-3 py-1.5 text-sm text-[#202124] placeholder:text-[#5F6368] focus:border-[#1A73E8] focus:outline-none focus:ring-1 focus:ring-[#1A73E8]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-[#DADCE0] bg-[#F8F9FA] p-0.5 text-xs">
            {(
              [
                ['ALL', 'All'],
                ['NEAR', 'Approaching (5–6/7)'],
                ['EARLY', 'Early (1–4/7)'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setProgressFilter(val)}
                className={`rounded px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                  progressFilter === val
                    ? 'bg-white text-[#1A73E8] shadow-xs'
                    : 'text-[#5F6368] hover:text-[#202124]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            aria-label="Filter by sector"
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
      </div>

      {/* Table */}
      <section className="rounded-lg border border-[#DADCE0] bg-white overflow-hidden">
        {filteredAndSorted.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#5F6368]">
            {trackingCycles.length === 0 ? (
              <>
                No stocks are currently in tracking.{' '}
                <Link href="/import" className="text-[#1A73E8] hover:underline">
                  Import a daily snapshot
                </Link>{' '}
                to begin.
              </>
            ) : (
              'No tracking stocks match your current search or filter.'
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
                  <th className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort('appearances')}
                      className="inline-flex items-center gap-1 hover:text-[#202124] cursor-pointer"
                    >
                      <span>Current Cycle</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('remaining')}
                      className="inline-flex items-center gap-1 hover:text-[#202124] cursor-pointer"
                    >
                      <span>Remaining</span>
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
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8EAED]">
                {filteredAndSorted.map((cycle) => {
                  const count = cycle.appearanceDates.length;
                  const remaining = Math.max(0, QUALIFICATION_THRESHOLD - count);
                  return (
                    <tr key={cycle.id} className="hover:bg-[#F8F9FA]">
                      <td className="px-4 py-2.5 text-[#202124]">
                        <div className="font-medium">{cycle.stockName}</div>
                        {cycle.cycleNumber > 1 && (
                          <span className="text-[11px] text-[#1A73E8]">
                            Re-entry Cycle #{cycle.cycleNumber}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-[#202124]">
                        {cycle.symbol}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#5F6368]">
                        {cycle.sector || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#5F6368] max-w-[200px] truncate">
                        {cycle.industry || '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <CycleProgressBar appearances={count} />
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#5F6368]">
                        {remaining}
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
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
