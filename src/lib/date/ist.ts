export const IST_TIMEZONE = 'Asia/Kolkata';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates that a string is a real calendar date in YYYY-MM-DD format.
 */
export function isValidISODate(dateStr: string): boolean {
  if (!ISO_DATE_RE.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Returns today's date (YYYY-MM-DD) in Asia/Kolkata.
 */
export function getTodayIST(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Returns current time ("HH:mm") in Asia/Kolkata.
 */
export function getCurrentTimeIST(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour}:${minute}`;
}

/**
 * Converts "HH:mm" into total minutes since midnight.
 */
export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 19 * 60 + 15;
  return h * 60 + m;
}

/**
 * Formats "HH:mm" (24h) into readable 12h time with IST label, e.g. "7:15 PM IST".
 */
export function formatReminderTimeIST(hhmm: string): string {
  const [hRaw, mRaw] = hhmm.split(':').map(Number);
  if (!Number.isFinite(hRaw) || !Number.isFinite(mRaw)) return '7:15 PM IST';
  const period = hRaw >= 12 ? 'PM' : 'AM';
  const hour12 = hRaw % 12 === 0 ? 12 : hRaw % 12;
  const minStr = String(mRaw).padStart(2, '0');
  return `${hour12}:${minStr} ${period} IST`;
}

/**
 * Formats YYYY-MM-DD as concise human-readable date, e.g. "08 Dec 2026".
 */
export function formatDisplayDate(dateStr: string | null | undefined): string {
  if (!dateStr || !isValidISODate(dateStr)) return '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}

/**
 * Formats an ISO timestamp in Asia/Kolkata, e.g. "08 Dec 2026, 7:18 PM IST".
 */
export function formatTimestampIST(isoString: string | null | undefined): string {
  if (!isoString) return '—';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return '—';
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: IST_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(dt) + ' IST'
  );
}

export interface ReminderStatusInfo {
  todayIST: string;
  currentTimeIST: string;
  hasImportedToday: boolean;
  isPastReminderTime: boolean;
  shouldRemindNow: boolean;
  nextReminderLabel: string;
}

/**
 * Evaluates current reminder state in Asia/Kolkata.
 */
export function evaluateReminderStatus(
  reminderEnabled: boolean,
  reminderTime: string,
  importedDates: ReadonlySet<string>,
  now: Date = new Date()
): ReminderStatusInfo {
  const todayIST = getTodayIST(now);
  const currentTimeIST = getCurrentTimeIST(now);
  const hasImportedToday = importedDates.has(todayIST);
  const isPastReminderTime =
    timeToMinutes(currentTimeIST) >= timeToMinutes(reminderTime);
  const shouldRemindNow =
    reminderEnabled && !hasImportedToday && isPastReminderTime;

  let nextReminderLabel = 'Disabled';
  if (reminderEnabled) {
    const formatted = formatReminderTimeIST(reminderTime);
    if (hasImportedToday) {
      nextReminderLabel = `Tomorrow, ${formatted}`;
    } else if (isPastReminderTime) {
      nextReminderLabel = `Due now (${formatted})`;
    } else {
      nextReminderLabel = `Today, ${formatted}`;
    }
  }

  return {
    todayIST,
    currentTimeIST,
    hasImportedToday,
    isPastReminderTime,
    shouldRemindNow,
    nextReminderLabel,
  };
}
