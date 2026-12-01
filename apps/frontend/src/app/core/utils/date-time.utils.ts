/**
 * date-time.utils.ts
 *
 * Utilities for converting UTC timestamps (as returned by the backend) to the
 * user's local timezone for display.
 *
 * The backend sends times like "2026-03-03T07:10:44.647466" — no trailing Z.
 * Without the Z, JavaScript's Date constructor may treat the string as LOCAL
 * time instead of UTC, so we always append 'Z' before parsing.
 */

/**
 * Parse a UTC date string (with or without trailing Z) into a local Date.
 * Returns null if the input is falsy or unparseable.
 */
export function parseUtcDate(utcString: string | undefined | null): Date | null {
  if (!utcString) return null;

  // Append 'Z' only if the string doesn't already end with Z, +HH:MM, or -HH:MM
  const normalized = /[Zz]$|[+-]\d{2}:\d{2}$/.test(utcString)
    ? utcString
    : utcString + 'Z';

  const date = new Date(normalized);
  return isNaN(date.getTime()) ? null : date;
}

/**
 * Format a UTC date string as a full local date-time string.
 * e.g. "Mar 3, 2026, 12:45 PM"
 *
 * @param utcString - The UTC timestamp from the backend.
 * @param options   - Optional Intl.DateTimeFormatOptions overrides.
 */
export function formatLocalDateTime(
  utcString: string | undefined | null,
  options?: Intl.DateTimeFormatOptions
): string {
  const date = parseUtcDate(utcString);
  if (!date) return 'N/A';

  const defaultOptions: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  };

  return date.toLocaleString('en-US', options ?? defaultOptions);
}

/**
 * Format a UTC date string as a local time-only string.
 * e.g. "12:45 PM"
 */
export function formatLocalTime(utcString: string | undefined | null): string {
  const date = parseUtcDate(utcString);
  if (!date) return 'N/A';

  return date.toLocaleString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Calculate the duration between a UTC start time and an optional UTC end time.
 * If endUtcString is omitted, "now" is used (i.e. elapsed time).
 * Returns a string like "3h 22m".
 */
export function calculateDuration(
  startUtcString: string | undefined | null,
  endUtcString?: string | undefined | null
): string {
  const start = parseUtcDate(startUtcString);
  if (!start) return 'N/A';

  const end = endUtcString ? parseUtcDate(endUtcString) : new Date();
  if (!end) return 'N/A';

  const diffMs = end.getTime() - start.getTime();
  if (diffMs < 0) return '0h 0m';

  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

  return `${hours}h ${minutes}m`;
}
