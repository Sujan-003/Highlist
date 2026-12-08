'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clipboard,
  Eye,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { useHighlist } from '@/context/HighlistContext';
import { formatDisplayDate, isValidISODate } from '@/lib/date/ist';
import { parseChartinkTable } from '@/lib/parser/chartinkParser';
import {
  PercentChangeText,
  formatOptionalValue,
  formatPrice,
} from '@/components/ui/Formatters';
import type { ParseResult } from '@/types/highlist';

export default function DailyImportPage() {
  const { state, reminderStatus, importSnapshot, pushToast } = useHighlist();

  const [customTradingDate, setCustomTradingDate] = useState<string | null>(null);
  const tradingDate = customTradingDate ?? reminderStatus.todayIST;
  const [rawInput, setRawInput] = useState<string>('');
  const [preview, setPreview] = useState<ParseResult | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastImportResult, setLastImportResult] = useState<{
    tradingDate: string;
    stockCount: number;
    newlyQualifiedSymbols: string[];
  } | null>(null);

  const existingSnapshotForDate = useMemo(
    () => state.snapshots.find((s) => s.tradingDate === tradingDate) ?? null,
    [state.snapshots, tradingDate]
  );

  const handlePasteFromClipboard = async () => {
    setSubmitError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard ||
      typeof navigator.clipboard.readText !== 'function'
    ) {
      setSubmitError(
        'Clipboard API is unavailable in this browser context. Paste manually using Ctrl+V / Cmd+V.'
      );
      return;
    }

    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setSubmitError('Clipboard is empty.');
        return;
      }
      setRawInput(text);
      setPreview(null);
      setLastImportResult(null);
      pushToast('info', 'Pasted clipboard text. Click Preview to inspect rows.');
    } catch {
      setSubmitError(
        'Clipboard permission was denied. Click inside the text area and paste with Ctrl+V / Cmd+V.'
      );
    }
  };

  const handlePreview = () => {
    setSubmitError(null);
    setLastImportResult(null);
    const result = parseChartinkTable(rawInput);
    setPreview(result);
  };

  const handleReset = () => {
    setRawInput('');
    setPreview(null);
    setSubmitError(null);
    setLastImportResult(null);
    setCustomTradingDate(null);
  };

  const canConfirmImport = Boolean(
    preview &&
      preview.canImport &&
      isValidISODate(tradingDate) &&
      !existingSnapshotForDate &&
      !isImporting
  );

  const handleImport = async () => {
    setSubmitError(null);

    if (!isValidISODate(tradingDate)) {
      setSubmitError('Please select a valid trading date (YYYY-MM-DD).');
      return;
    }
    if (existingSnapshotForDate) {
      setSubmitError(
        `A snapshot already exists for ${tradingDate}. Use Snapshot Correction in History / Settings to replace it.`
      );
      return;
    }

    const currentPreview = preview ?? parseChartinkTable(rawInput);
    setPreview(currentPreview);

    if (!currentPreview.canImport) {
      setSubmitError(
        currentPreview.blockingErrors[0] ??
          'Resolve highlighted rows before importing.'
      );
      return;
    }

    setIsImporting(true);
    try {
      const outcome = await importSnapshot({
        tradingDate,
        validRows: currentPreview.validRows,
        duplicateCount: currentPreview.duplicateRows.length,
        rawInput,
      });

      setLastImportResult({
        tradingDate: outcome.snapshot.tradingDate,
        stockCount: outcome.snapshot.stockCount,
        newlyQualifiedSymbols: outcome.newlyQualifiedSymbols,
      });
      setRawInput('');
      setPreview(null);
      pushToast(
        'success',
        `Imported ${outcome.snapshot.stockCount} stocks for ${formatDisplayDate(outcome.snapshot.tradingDate)}.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to import snapshot.';
      setSubmitError(msg);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div>
        <h1 className="text-2xl font-normal tracking-tight text-[#202124]">
          Daily Import
        </h1>
        <p className="mt-1 text-sm text-[#5F6368]">
          Copy your 52-week high screener table from Chartink and paste it below.
          Pasted data is never imported automatically until you preview and confirm.
        </p>
      </div>

      {/* Post-Import Confirmation Banner */}
      {lastImportResult && (
        <div className="rounded-lg border border-[#188038]/30 bg-[#E6F4EA] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="h-5 w-5 text-[#188038] shrink-0 mt-0.5" />
            <div className="text-sm text-[#202124]">
              <p className="font-medium">
                Snapshot imported for {formatDisplayDate(lastImportResult.tradingDate)} (
                {lastImportResult.stockCount} unique stocks)
              </p>
              {lastImportResult.newlyQualifiedSymbols.length > 0 ? (
                <p className="mt-1 text-xs text-[#188038] font-medium">
                  Newly qualified (7 appearances):{' '}
                  {lastImportResult.newlyQualifiedSymbols.join(', ')}
                </p>
              ) : (
                <p className="mt-1 text-xs text-[#5F6368]">
                  Appearance counts updated. No new stocks crossed 7 appearances today.
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/watchlist"
              className="rounded-md bg-[#188038] hover:bg-[#136B2D] px-3 py-1.5 text-xs font-medium text-white transition-colors"
            >
              Open Watchlist
            </Link>
            <Link
              href="/tracking"
              className="rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8F9FA] px-3 py-1.5 text-xs font-medium text-[#202124] transition-colors"
            >
              View Tracking
            </Link>
          </div>
        </div>
      )}

      {/* Input Card */}
      <section className="rounded-lg border border-[#DADCE0] bg-white p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="w-full sm:w-64">
            <label
              htmlFor="trading-date"
              className="block text-xs font-medium text-[#5F6368] mb-1.5"
            >
              Trading Date (Asia/Kolkata)
            </label>
            <input
              id="trading-date"
              type="date"
              value={tradingDate}
              onChange={(e) => {
                setCustomTradingDate(e.target.value);
                setSubmitError(null);
              }}
              className="w-full rounded-md border border-[#DADCE0] bg-white px-3 py-2 text-sm text-[#202124] focus:border-[#1A73E8] focus:outline-none focus:ring-1 focus:ring-[#1A73E8]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handlePasteFromClipboard()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8F9FA] px-3 py-2 text-sm font-medium text-[#202124] transition-colors cursor-pointer"
            >
              <Clipboard className="h-4 w-4 text-[#5F6368]" />
              <span>Paste</span>
            </button>

            <button
              type="button"
              onClick={handlePreview}
              disabled={!rawInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#1A73E8] bg-white hover:bg-[#E8F0FE] disabled:opacity-50 disabled:pointer-events-none px-3.5 py-2 text-sm font-medium text-[#1A73E8] transition-colors cursor-pointer"
            >
              <Eye className="h-4 w-4" />
              <span>Preview</span>
            </button>

            <button
              type="button"
              onClick={() => void handleImport()}
              disabled={!canConfirmImport}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#1A73E8] hover:bg-[#1557B0] disabled:bg-[#DADCE0] disabled:text-[#5F6368] disabled:pointer-events-none px-4 py-2 text-sm font-medium text-white transition-colors cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              <span>{isImporting ? 'Importing…' : 'Import Snapshot'}</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8F9FA] px-3 py-2 text-sm font-medium text-[#5F6368] hover:text-[#202124] transition-colors cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Duplicate date warning */}
        {existingSnapshotForDate && (
          <div className="rounded-md border border-[#D93025]/30 bg-[#FCE8E6] px-4 py-3 text-sm text-[#D93025] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                A snapshot for <strong>{formatDisplayDate(tradingDate)}</strong>{' '}
                already exists ({existingSnapshotForDate.stockCount} stocks). Duplicate
                imports are blocked to protect appearance counts.
              </span>
            </div>
            <Link
              href="/settings"
              className="text-xs font-medium underline shrink-0"
            >
              Correct in History / Settings
            </Link>
          </div>
        )}

        {/* Instructions */}
        <div className="rounded-md bg-[#F8F9FA] border border-[#E8EAED] px-3.5 py-2.5 text-xs text-[#5F6368]">
          Expected Chartink columns (tab-separated or copied directly from table):{' '}
          <span className="font-mono text-[#202124]">
            Sr. · Stock Name · Symbol · close · %_change · Value · sector · industry · Add Column
          </span>
        </div>

        {/* Paste Textarea */}
        <div>
          <label
            htmlFor="chartink-paste-area"
            className="block text-xs font-medium text-[#5F6368] mb-1.5"
          >
            Chartink Table Data
          </label>
          <textarea
            id="chartink-paste-area"
            rows={10}
            value={rawInput}
            onChange={(e) => {
              setRawInput(e.target.value);
              // Clear stale preview on edit so user always previews edited text before import
              if (preview) setPreview(null);
              setSubmitError(null);
            }}
            placeholder={
              'Sr.\tStock Name\tSymbol\tclose\t%_change\tValue\tsector\tindustry\n1\tBlack Box Ltd\tBBOX\t1,073.8\t2.59%\t845.56\ti.t\tcomputers - software - medium / small'
            }
            className="w-full rounded-md border border-[#DADCE0] bg-white p-3 font-mono text-xs text-[#202124] placeholder:text-[#5F6368]/60 focus:border-[#1A73E8] focus:outline-none focus:ring-1 focus:ring-[#1A73E8]"
          />
        </div>

        {submitError && (
          <div className="rounded-md border border-[#D93025]/30 bg-[#FCE8E6] px-4 py-2.5 text-sm text-[#D93025] flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{submitError}</span>
          </div>
        )}
      </section>

      {/* Preview Panel */}
      {preview && (
        <section className="rounded-lg border border-[#DADCE0] bg-white overflow-hidden">
          <div className="border-b border-[#E8EAED] px-5 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <h2 className="text-base font-medium text-[#202124]">
                Import Preview — {formatDisplayDate(tradingDate)}
              </h2>
              <p className="text-xs text-[#5F6368] mt-0.5">
                {preview.hasHeader
                  ? 'Header row detected automatically.'
                  : 'No header row detected — using standard Chartink column positions.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-md bg-[#F1F3F4] px-2.5 py-1 font-medium text-[#202124] tabular-nums">
                Parsed: {preview.totalNonEmptyRows}
              </span>
              <span className="rounded-md bg-[#E6F4EA] px-2.5 py-1 font-medium text-[#188038] tabular-nums">
                Valid: {preview.validRows.length}
              </span>
              <span className="rounded-md bg-[#FEF7E0] px-2.5 py-1 font-medium text-[#E37400] tabular-nums">
                Duplicates: {preview.duplicateRows.length}
              </span>
              <span
                className={`rounded-md px-2.5 py-1 font-medium tabular-nums ${
                  preview.invalidRows.length > 0
                    ? 'bg-[#FCE8E6] text-[#D93025]'
                    : 'bg-[#F1F3F4] text-[#5F6368]'
                }`}
              >
                Invalid: {preview.invalidRows.length}
              </span>
            </div>
          </div>

          {preview.blockingErrors.length > 0 && (
            <div className="border-b border-[#D93025]/20 bg-[#FCE8E6] px-5 py-3 text-sm text-[#D93025] space-y-1">
              {preview.blockingErrors.map((err, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{err}</span>
                </div>
              ))}
            </div>
          )}

          {preview.duplicateRows.length > 0 && (
            <div className="border-b border-[#F9AB00]/30 bg-[#FEF7E0] px-5 py-2.5 text-xs text-[#202124] flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-[#E37400] shrink-0" />
              <span>
                {preview.duplicateRows.length} duplicate symbol row(s) detected in
                this paste. Duplicate rows are ignored for appearance counting (max 1
                appearance per trading date).
              </span>
            </div>
          )}

          {preview.rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E8EAED] bg-[#F8F9FA] text-xs font-medium text-[#5F6368]">
                  <tr>
                    <th className="px-4 py-2.5">Line</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Symbol</th>
                    <th className="px-4 py-2.5">Stock Name</th>
                    <th className="px-4 py-2.5 text-right">Close</th>
                    <th className="px-4 py-2.5 text-right">% Chg</th>
                    <th className="px-4 py-2.5 text-right">Value</th>
                    <th className="px-4 py-2.5">Sector</th>
                    <th className="px-4 py-2.5">Industry</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8EAED]">
                  {preview.rows.map((row) => {
                    const rowBg =
                      row.status === 'invalid'
                        ? 'bg-[#FCE8E6]/60'
                        : row.status === 'duplicate'
                          ? 'bg-[#FEF7E0]/60'
                          : 'hover:bg-[#F8F9FA]';

                    return (
                      <tr key={row.rowNumber} className={rowBg}>
                        <td className="px-4 py-2 text-xs text-[#5F6368] tabular-nums">
                          #{row.rowNumber}
                        </td>
                        <td className="px-4 py-2">
                          {row.status === 'valid' && (
                            <span className="inline-flex rounded bg-[#E6F4EA] px-2 py-0.5 text-xs font-medium text-[#188038]">
                              Valid
                            </span>
                          )}
                          {row.status === 'duplicate' && (
                            <span className="inline-flex rounded bg-[#FEF7E0] px-2 py-0.5 text-xs font-medium text-[#E37400]">
                              Duplicate
                            </span>
                          )}
                          {row.status === 'invalid' && (
                            <span className="inline-flex rounded bg-[#FCE8E6] px-2 py-0.5 text-xs font-medium text-[#D93025]">
                              Invalid
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2 font-medium text-[#202124]">
                          {row.symbol || '—'}
                        </td>
                        <td className="px-4 py-2 text-[#202124]">
                          <div>{row.stockName || '—'}</div>
                          {row.errors.length > 0 && (
                            <div className="mt-0.5 text-xs text-[#D93025]">
                              {row.errors.join(' ')}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums text-[#202124]">
                          {formatPrice(row.close)}
                        </td>
                        <td className="px-4 py-2 text-right">
                          <PercentChangeText value={row.percentChange} />
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums text-[#5F6368]">
                          {formatOptionalValue(row.value)}
                        </td>
                        <td className="px-4 py-2 text-xs text-[#5F6368]">
                          {row.sector || '—'}
                        </td>
                        <td className="px-4 py-2 text-xs text-[#5F6368]">
                          {row.industry || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
