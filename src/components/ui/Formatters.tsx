'use client';

import React from 'react';
import { QUALIFICATION_THRESHOLD } from '@/lib/engine/trackingEngine';
import type { StockStatus } from '@/types/highlist';

const numberFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const rawNumberFormatter = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 2,
});

export function formatPrice(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return numberFormatter.format(val);
}

export function formatOptionalValue(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return rawNumberFormatter.format(val);
}

export function PercentChangeText({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span className="text-[#5F6368] tabular-nums">—</span>;
  }
  const positive = value > 0;
  const negative = value < 0;
  const colorClass = positive
    ? 'text-[#188038]'
    : negative
      ? 'text-[#D93025]'
      : 'text-[#5F6368]';

  const prefix = positive ? '+' : '';
  return (
    <span className={`font-medium tabular-nums ${colorClass}`}>
      {prefix}
      {value.toFixed(2)}%
    </span>
  );
}

export function CycleProgressBar({
  appearances,
  threshold = QUALIFICATION_THRESHOLD,
}: {
  appearances: number;
  threshold?: number;
}) {
  const clamped = Math.min(appearances, threshold);
  const pct = Math.round((clamped / threshold) * 100);

  // Colour rules: Green = qualified (7+), Orange = approaching (5-6), Blue = tracking (1-4)
  let fillClass = 'bg-[#1A73E8]';
  let textClass = 'text-[#202124]';
  if (appearances >= threshold) {
    fillClass = 'bg-[#188038]';
    textClass = 'text-[#188038]';
  } else if (appearances >= 5) {
    fillClass = 'bg-[#E37400]';
    textClass = 'text-[#E37400]';
  }

  return (
    <div className="flex items-center gap-2.5 min-w-[110px]">
      <div className="h-1.5 w-16 rounded-full bg-[#E8EAED] overflow-hidden shrink-0">
        <div
          className={`h-full rounded-full transition-all duration-200 ${fillClass}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className={`text-xs font-medium tabular-nums ${textClass}`}>
        {appearances}/{threshold}
      </span>
    </div>
  );
}

export function StatusBadge({ status }: { status: StockStatus }) {
  const styles: Record<StockStatus, string> = {
    UNSEEN: 'bg-[#F1F3F4] text-[#5F6368]',
    TRACKING: 'bg-[#E8F0FE] text-[#1A73E8]',
    QUALIFIED: 'bg-[#E6F4EA] text-[#188038]',
    ACTIVE: 'bg-[#E6F4EA] text-[#188038]',
    ARCHIVED: 'bg-[#F1F3F4] text-[#5F6368]',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${styles[status]}`}
    >
      {status}
    </span>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'primary',
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;

  const confirmBtnClass =
    tone === 'danger'
      ? 'bg-[#D93025] hover:bg-[#B3261E] text-white'
      : 'bg-[#1A73E8] hover:bg-[#1557B0] text-white';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-lg border border-[#DADCE0] bg-white p-6 shadow-lg">
        <h2
          id="confirm-dialog-title"
          className="text-base font-medium text-[#202124]"
        >
          {title}
        </h2>
        <p className="mt-2 text-sm text-[#5F6368] leading-relaxed">
          {description}
        </p>
        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-[#DADCE0] bg-white px-4 py-2 text-sm font-medium text-[#202124] hover:bg-[#F8F9FA] transition-colors cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded-md px-4 py-2 text-sm font-medium transition-colors cursor-pointer ${confirmBtnClass}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
