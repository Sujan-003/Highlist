import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HighlistProvider } from '@/context/HighlistContext';
import { clearDatabase, PROD_DB_NAME, saveDatabaseState } from '@/lib/db/indexeddb';
import {
  createEmptyDatabaseState,
  importDailySnapshot,
} from '@/lib/engine/trackingEngine';
import { parseChartinkTable } from '@/lib/parser/chartinkParser';
import { PROMPT_EXACT_SAMPLE } from '@/lib/fixtures/sampleData';
import DailyImportPage from '@/app/import/page';
import TrackingPage from '@/app/tracking/page';
import ActiveWatchlistPage from '@/app/watchlist/page';
import ReadArchivePage from '@/app/archive/page';
import HistorySettingsPage from '@/app/settings/page';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
}));

function renderWithProvider(ui: React.ReactElement) {
  return render(<HighlistProvider>{ui}</HighlistProvider>);
}

async function seedQualifiedBbox() {
  let state = createEmptyDatabaseState();
  const parsed = parseChartinkTable(PROMPT_EXACT_SAMPLE);
  for (let d = 1; d <= 7; d++) {
    const rows = d === 7 ? parsed.validRows.slice(0, 1) : parsed.validRows;
    state = importDailySnapshot(state, {
      tradingDate: `2026-12-0${d}`,
      validRows: rows,
      duplicateCount: 0,
      rawInput: PROMPT_EXACT_SAMPLE,
    }).nextState;
  }
  await saveDatabaseState(state, PROD_DB_NAME);
}

describe('Highlist UI Integration Tests', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await clearDatabase(PROD_DB_NAME);
  });

  it('Daily Import: paste -> preview -> confirm saves snapshot without auto-importing', async () => {
    renderWithProvider(<DailyImportPage />);

    const textarea = await screen.findByLabelText(/Chartink Table Data/i);
    fireEvent.change(textarea, { target: { value: PROMPT_EXACT_SAMPLE } });

    // Must not auto-import; Import button disabled until previewed
    const importBtn = screen.getByRole('button', { name: /Import Snapshot/i });
    expect(importBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));

    expect(await screen.findByText(/Valid: 2/i)).toBeInTheDocument();
    expect(screen.getByText('BBOX')).toBeInTheDocument();
    expect(screen.getByText('ATHERENERG')).toBeInTheDocument();
    expect(importBtn).toBeEnabled();

    fireEvent.click(importBtn);

    expect(
      await screen.findByText(/Snapshot imported for/i)
    ).toBeInTheDocument();
  });

  it('Tracking: filters and searches tracking stocks', async () => {
    await seedQualifiedBbox();
    renderWithProvider(<TrackingPage />);

    // ATHERENERG has 6/7 -> appears on Tracking; BBOX has 7/7 -> on Watchlist, not Tracking
    expect(await screen.findByText('ATHERENERG')).toBeInTheDocument();
    expect(screen.queryByText('BBOX')).not.toBeInTheDocument();

    const searchInput = screen.getByLabelText(/Search tracking stocks/i);
    fireEvent.change(searchInput, { target: { value: 'NONEXISTENT' } });
    expect(
      screen.getByText(/No tracking stocks match your current search or filter/i)
    ).toBeInTheDocument();
  });

  it('Watchlist & Archive: marks stock READ and restores it from Archive', async () => {
    await seedQualifiedBbox();
    const { unmount } = renderWithProvider(<ActiveWatchlistPage />);

    expect(await screen.findByText('BBOX')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Mark BBOX as Read/i }));

    // Confirm dialog appears
    const confirmBtn = await screen.findByRole('button', {
      name: /Mark Read & Archive/i,
    });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Mark BBOX as Read/i })).not.toBeInTheDocument();
    });

    unmount();

    // Render Archive page and restore BBOX
    renderWithProvider(<ReadArchivePage />);
    expect(await screen.findByText('BBOX')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Restore BBOX Cycle 1/i })
    );
    fireEvent.click(
      await screen.findByRole('button', { name: /Restore to Watchlist/i })
    );

    await waitFor(() => {
      expect(screen.queryByText('BBOX')).not.toBeInTheDocument();
    });
  });

  it('Settings: updates daily reminder time and displays local-first storage warning', async () => {
    renderWithProvider(<HistorySettingsPage />);

    expect(
      await screen.findByText(/Local-first storage notice/i)
    ).toBeInTheDocument();

    const timeInput = screen.getByLabelText(/Reminder Time \(IST\)/i);
    fireEvent.change(timeInput, { target: { value: '20:00' } });

    await waitFor(() => {
      expect(screen.getByText(/Configured: 8:00 PM IST/i)).toBeInTheDocument();
    });
  });
});
