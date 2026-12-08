'use client';

import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, X } from 'lucide-react';
import { formatDisplayDate, formatTimestampIST } from '@/lib/date/ist';
import { parseChartinkTable } from '@/lib/parser/chartinkParser';
import {
  PercentChangeText,
  formatOptionalValue,
  formatPrice,
} from '@/components/ui/Formatters';
import type { DailySnapshot, DailyStock, ParseResult } from '@/types/highlist';

export function SnapshotInspectModal({
  snapshot,
  stocks,
  onClose,
}: {
  snapshot: DailySnapshot;
  stocks: DailyStock[];
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inspect-modal-title"
    >
      <div className="w-full max-w-4xl max-h-[85vh] flex flex-col rounded-lg border border-[#DADCE0] bg-white shadow-lg overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#E8EAED] px-5 py-3.5">
          <div>
            <h2
              id="inspect-modal-title"
              className="text-base font-medium text-[#202124]"
            >
              Snapshot — {formatDisplayDate(snapshot.tradingDate)}
            </h2>
            <p className="text-xs text-[#5F6368] mt-0.5">
              ID: <span className="font-mono">{snapshot.id}</span> ·{' '}
              {snapshot.stockCount} stocks · Imported{' '}
              {formatTimestampIST(snapshot.importedAt)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[#5F6368] hover:bg-[#F1F3F4] cursor-pointer"
            aria-label="Close snapshot modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 border-b border-[#E8EAED] bg-[#F8F9FA] text-xs font-medium text-[#5F6368]">
              <tr>
                <th className="px-4 py-2">Symbol</th>
                <th className="px-4 py-2">Stock Name</th>
                <th className="px-4 py-2 text-right">Close</th>
                <th className="px-4 py-2 text-right">% Chg</th>
                <th className="px-4 py-2 text-right">Value</th>
                <th className="px-4 py-2">Sector</th>
                <th className="px-4 py-2">Industry</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8EAED]">
              {stocks.map((s) => (
                <tr key={s.id} className="hover:bg-[#F8F9FA]">
                  <td className="px-4 py-2 font-medium text-[#202124]">
                    {s.symbol}
                  </td>
                  <td className="px-4 py-2 text-[#202124]">{s.stockName}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-[#202124]">
                    {formatPrice(s.close)}
                  </td>
                  <td className="px-4 py-2 text-right">
                    <PercentChangeText value={s.percentChange} />
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums text-[#5F6368]">
                    {formatOptionalValue(s.value)}
                  </td>
                  <td className="px-4 py-2 text-xs text-[#5F6368]">
                    {s.sector || '—'}
                  </td>
                  <td className="px-4 py-2 text-xs text-[#5F6368]">
                    {s.industry || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function SnapshotCorrectModal({
  snapshot,
  onSave,
  onClose,
}: {
  snapshot: DailySnapshot;
  onSave: (params: {
    validRows: ParseResult['validRows'];
    duplicateCount: number;
    rawInput: string;
  }) => Promise<void>;
  onClose: () => void;
}) {
  const [rawInput, setRawInput] = useState(snapshot.rawInput);
  const [preview, setPreview] = useState<ParseResult>(() =>
    parseChartinkTable(snapshot.rawInput)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePreview = () => {
    setError(null);
    setPreview(parseChartinkTable(rawInput));
  };

  const canSave = useMemo(
    () => preview.canImport && !isSaving,
    [preview.canImport, isSaving]
  );

  const handleConfirmSave = async () => {
    setError(null);
    const latestPreview = parseChartinkTable(rawInput);
    setPreview(latestPreview);
    if (!latestPreview.canImport) {
      setError(
        latestPreview.blockingErrors[0] ?? 'Fix malformed rows before saving.'
      );
      return;
    }

    setIsSaving(true);
    try {
      await onSave({
        validRows: latestPreview.validRows,
        duplicateCount: latestPreview.duplicateRows.length,
        rawInput,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save corrected snapshot.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="correct-modal-title"
    >
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-lg border border-[#DADCE0] bg-white shadow-lg overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#E8EAED] px-5 py-3.5">
          <div>
            <h2
              id="correct-modal-title"
              className="text-base font-medium text-[#202124]"
            >
              Correct Snapshot — {formatDisplayDate(snapshot.tradingDate)}
            </h2>
            <p className="text-xs text-[#5F6368] mt-0.5">
              Replacing this snapshot recalculates open appearance counts and
              qualification states while keeping archive history intact.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[#5F6368] hover:bg-[#F1F3F4] cursor-pointer"
            aria-label="Close correction modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-5 space-y-4">
          <textarea
            rows={9}
            value={rawInput}
            onChange={(e) => {
              setRawInput(e.target.value);
              setPreview(parseChartinkTable(e.target.value));
            }}
            aria-label="Corrected snapshot Chartink input"
            className="w-full rounded-md border border-[#DADCE0] bg-white p-3 font-mono text-xs text-[#202124] focus:border-[#1A73E8] focus:outline-none focus:ring-1 focus:ring-[#1A73E8]"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded bg-[#E6F4EA] px-2.5 py-1 font-medium text-[#188038] tabular-nums">
                Valid: {preview.validRows.length}
              </span>
              <span className="rounded bg-[#FEF7E0] px-2.5 py-1 font-medium text-[#E37400] tabular-nums">
                Duplicates: {preview.duplicateRows.length}
              </span>
              <span
                className={`rounded px-2.5 py-1 font-medium tabular-nums ${
                  preview.invalidRows.length > 0
                    ? 'bg-[#FCE8E6] text-[#D93025]'
                    : 'bg-[#F1F3F4] text-[#5F6368]'
                }`}
              >
                Invalid: {preview.invalidRows.length}
              </span>
            </div>

            <button
              type="button"
              onClick={handlePreview}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8F9FA] px-3 py-1.5 text-xs font-medium text-[#202124] cursor-pointer"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Re-check Rows</span>
            </button>
          </div>

          {preview.blockingErrors.length > 0 && (
            <div className="rounded-md border border-[#D93025]/30 bg-[#FCE8E6] px-4 py-2.5 text-xs text-[#D93025] space-y-1">
              {preview.blockingErrors.map((err, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{err}</span>
                </div>
              ))}
            </div>
          )}

          {error && (
            <div className="rounded-md border border-[#D93025]/30 bg-[#FCE8E6] px-4 py-2.5 text-xs text-[#D93025]">
              {error}
            </div>
          )}

          {preview.invalidRows.length > 0 && (
            <div className="rounded-md border border-[#D93025]/20 overflow-hidden">
              <div className="bg-[#FCE8E6] px-3 py-1.5 text-xs font-medium text-[#D93025]">
                Malformed Rows
              </div>
              <div className="divide-y divide-[#E8EAED] text-xs">
                {preview.invalidRows.map((row) => (
                  <div key={row.rowNumber} className="px-3 py-2">
                    <span className="font-medium">Line #{row.rowNumber}:</span>{' '}
                    {row.errors.join(' ')}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-[#E8EAED] px-5 py-3.5 flex items-center justify-end gap-2 bg-[#F8F9FA]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[#DADCE0] bg-white px-4 py-2 text-sm font-medium text-[#202124] hover:bg-[#F8F9FA] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSave}
            onClick={() => void handleConfirmSave()}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#1A73E8] hover:bg-[#1557B0] disabled:bg-[#DADCE0] disabled:text-[#5F6368] px-4 py-2 text-sm font-medium text-white cursor-pointer"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{isSaving ? 'Recalculating…' : 'Save Corrected Snapshot'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
