import { expect, test } from '@playwright/test';
import {
  PROMPT_EXACT_SAMPLE,
  SAMPLE_25_ROW_CHARTINK_TSV,
} from '../../src/lib/fixtures/sampleData';

test.describe('Highlist End-to-End Workflows', () => {
  test.beforeEach(async ({ page }) => {
    // Ensure a clean browser database on every E2E test
    await page.goto('/');
    await page.evaluate(async () => {
      window.localStorage.clear();
      await new Promise<void>((resolve) => {
        const req = indexedDB.deleteDatabase('highlist_db');
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      });
    });
    await page.reload();
  });

  test('starts with an empty database, supports 25-row paste preview & import, and persists across refresh', async ({
    page,
  }) => {
    await expect(
      page.getByRole('heading', { name: 'Overview' })
    ).toBeVisible();
    await expect(page.getByText('No imports yet')).toBeVisible();

    // Navigate to Daily Import
    await page.getByRole('link', { name: /IMPORT TODAY'S STOCKS/i }).click();
    await expect(
      page.getByRole('heading', { name: 'Daily Import' })
    ).toBeVisible();

    const dateInput = page.getByLabel(/Trading Date/i);
    await dateInput.fill('2026-12-01');

    const textarea = page.getByLabel(/Chartink Table Data/i);
    await textarea.fill(SAMPLE_25_ROW_CHARTINK_TSV);

    // Must not auto-import
    await expect(
      page.getByRole('button', { name: /Import Snapshot/i })
    ).toBeDisabled();

    // Preview
    await page.getByRole('button', { name: /Preview/i }).click();
    await expect(page.getByText('Parsed: 25')).toBeVisible();
    await expect(page.getByText('Valid: 25')).toBeVisible();
    await expect(page.getByText('Invalid: 0')).toBeVisible();

    // Import
    await page.getByRole('button', { name: /Import Snapshot/i }).click();
    await expect(
      page.getByText(/Snapshot imported for 01 Dec 2026 \(25 unique stocks\)/i)
    ).toBeVisible();

    // Duplicate date import check
    await dateInput.fill('2026-12-01');
    await expect(
      page.getByText(/A snapshot for 01 Dec 2026 already exists/i)
    ).toBeVisible();

    // Navigate to Tracking and verify persistence across reload
    await page.getByRole('link', { name: /View Tracking/i }).click();
    await expect(
      page.getByRole('heading', { name: 'Tracking' }).filter({ visible: true })
    ).toBeVisible();
    await expect(
      page.getByRole('cell', { name: 'BBOX', exact: true }).filter({ visible: true })
    ).toBeVisible();
    await expect(
      page.getByRole('cell', { name: 'DIXON', exact: true }).filter({ visible: true })
    ).toBeVisible();

    await page.reload();
    await expect(
      page.getByRole('cell', { name: 'BBOX', exact: true }).filter({ visible: true })
    ).toBeVisible();
    await expect(page.getByText('1/7').first()).toBeVisible();
  });

  test('completes 7-day qualification, Watchlist Read -> Archive -> Restore, Snapshot Correction, and Settings Backup', async ({
    page,
  }) => {
    await page.goto('/import');

    const dates = [
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
    ];

    for (const d of dates) {
      await page.getByLabel(/Trading Date/i).fill(d);
      await page.getByLabel(/Chartink Table Data/i).fill(PROMPT_EXACT_SAMPLE);
      await page.getByRole('button', { name: /Preview/i }).click();
      await page.getByRole('button', { name: /Import Snapshot/i }).click();
      await expect(page.getByText(/Snapshot imported for/i)).toBeVisible();
    }

    // Both BBOX and ATHERENERG should now be in Active Watchlist
    await page.getByRole('link', { name: /Open Watchlist/i }).click();
    await expect(
      page.getByRole('heading', { name: 'Active Watchlist' }).filter({ visible: true })
    ).toBeVisible();
    await expect(
      page.getByRole('cell', { name: 'BBOX', exact: true }).filter({ visible: true })
    ).toBeVisible();
    await expect(
      page.getByRole('cell', { name: 'ATHERENERG', exact: true }).filter({ visible: true })
    ).toBeVisible();

    // Mark BBOX as READ
    await page.getByRole('button', { name: 'Mark BBOX as Read' }).click();
    await page.getByRole('button', { name: /Mark Read & Archive/i }).click();
    await expect(page.getByText(/Archived BBOX to Read Archive/i)).toBeVisible();

    // Verify in Read Archive & persist across refresh
    await page.getByRole('link', { name: /View Read Archive/i }).click();
    await expect(
      page.getByRole('heading', { name: 'Read Archive' }).filter({ visible: true })
    ).toBeVisible();
    await expect(
      page.getByRole('cell', { name: 'BBOX', exact: true }).filter({ visible: true })
    ).toBeVisible();

    await page.reload();
    await expect(
      page.getByRole('cell', { name: 'BBOX', exact: true }).filter({ visible: true })
    ).toBeVisible();

    // Restore BBOX back to Active Watchlist
    await page.getByRole('button', { name: /Restore BBOX Cycle 1/i }).click();
    await page.getByRole('button', { name: /Restore to Watchlist/i }).click();
    await expect(
      page.getByText(/No stocks have been archived yet/i)
    ).toBeVisible();

    // Go to History / Settings -> Snapshot Correction, Reminder Settings & Backup Export
    await page.getByRole('link', { name: /History \/ Settings/i }).click();
    await expect(
      page.getByRole('heading', { name: 'History / Settings' }).filter({ visible: true })
    ).toBeVisible();

    // Correct 2026-12-07 snapshot to remove BBOX (keep only ATHERENERG)
    const correctButtons = page.getByRole('button', { name: /Correct/i });
    await correctButtons.first().click();
    const onlyAther = [
      'Sr.\tStock Name\tSymbol\tclose\t%_change\tValue\tsector\tindustry\tAdd Column',
      '1\tAther Energy Ltd\tATHERENERG\t2,032.9\t4.97%\t591.05\tauto\tautomobiles - scooters and 3 - wheeler\t',
    ].join('\n');
    await page
      .getByLabel(/Corrected snapshot Chartink input/i)
      .fill(onlyAther);
    await page.getByRole('button', { name: /Save Corrected Snapshot/i }).click();
    await expect(page.getByText('CORRECTED').first()).toBeVisible();

    // Verify BBOX reverted to 6/7 Tracking after correction
    await page.getByRole('link', { name: /Tracking/i }).first().click();
    await expect(
      page.getByRole('cell', { name: 'BBOX', exact: true }).filter({ visible: true })
    ).toBeVisible();
    await expect(
      page.getByText('6/7', { exact: true }).filter({ visible: true })
    ).toBeVisible();

    // Verify Reminder time persists & JSON Backup export triggers a valid download
    await page.getByRole('link', { name: /History \/ Settings/i }).click();
    await page.getByLabel(/Reminder Time \(IST\)/i).fill('20:30');
    await expect(page.getByText(/Configured: 8:30 PM IST/i)).toBeVisible();
    await page.reload();
    await expect(page.getByText(/Configured: 8:30 PM IST/i)).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Export JSON Backup/i }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^highlist-backup-\d{4}-\d{2}-\d{2}\.json$/);
  });

  test('responsive mobile drawer navigation works cleanly', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    await page.getByRole('button', { name: /Open navigation/i }).click();
    await expect(
      page.getByRole('link', { name: /Active Watchlist/i }).first()
    ).toBeVisible();
    await page.getByRole('link', { name: /Daily Import/i }).first().click();
    await expect(
      page.getByRole('heading', { name: 'Daily Import' })
    ).toBeVisible();
  });

  test('displays Cloud Sync status section and keeps Demo Mode isolated from production DB', async ({
    page,
  }) => {
    await page.goto('/settings');
    await expect(
      page.getByRole('heading', { name: /Cloud Synchronisation & Account/i })
    ).toBeVisible();
    await expect(
      page.getByText(/Running in Local-Only mode/i)
    ).toBeVisible();

    // Enter isolated Demo Mode
    await page.getByRole('button', { name: /Open Isolated Demo Mode/i }).click();
    await expect(page.getByText(/Demo Mode \(Isolated\)/i)).toBeVisible();

    await page.getByRole('link', { name: /Overview/i }).first().click();
    await expect(
      page.getByRole('heading', { name: 'Overview' }).filter({ visible: true })
    ).toBeVisible();

    // Exit Demo Mode -> returns cleanly to empty production DB
    await page.getByRole('button', { name: 'Exit' }).click();
    await expect(page.getByText('No imports yet').filter({ visible: true })).toBeVisible();
  });
});
