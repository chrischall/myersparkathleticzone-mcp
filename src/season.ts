import { createHelpfulError } from '@chrischall/mcp-utils';
import { DEFAULT_TIME_ZONE } from './time.js';

/**
 * The site labels seasons by school year ("2026-2027"). Fall sports start in
 * mid-August and the site's own upcoming-events window opens on 1 August, so
 * that is the rollover point used here — 1 August at the SCHOOL, not in UTC:
 * reading the UTC calendar flips the season from 8pm ET on 31 July.
 */
export function currentSchoolYear(now: Date = new Date(), timeZone: string = DEFAULT_TIME_ZONE): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric' }).formatToParts(now);
  const y = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value); // 1-12
  const startYear = month >= 8 ? y : y - 1;
  return `${startYear}-${startYear + 1}`;
}

/** The school year a calendar day (`YYYY-MM-DD`) falls in. */
const schoolYearOf = (day: string): string => currentSchoolYear(new Date(`${day}T12:00:00Z`), 'UTC');

/**
 * The school years to read for a range of inclusive days, oldest first. The
 * schedule page serves one year at a time, so a range crossing 1 August needs
 * two. An open side is read from (or to) the current school year.
 */
export function schoolYearsFor(range: { start?: string; end?: string }, now: Date = new Date()): string[] {
  const current = currentSchoolYear(now);
  const start = range.start && schoolYearOf(range.start);
  const end = range.end && schoolYearOf(range.end);
  const first = start ?? (end && end < current ? end : current);
  const last = end ?? (start && start > current ? start : current);
  if (first === last) return [first];
  if (Number(last.slice(0, 4)) - Number(first.slice(0, 4)) > 1) {
    throw createHelpfulError('That date range covers more than two school years.', {
      hint: 'Ask for a shorter range; the site only lists upcoming events.',
    });
  }
  return [first, last];
}

const RANGE_RE = /^(\d{4})\s*[-/]\s*(\d{4})$/;
const SINGLE_RE = /^(\d{4})$/;

/**
 * Accept the forms a caller plausibly supplies and return the canonical
 * "YYYY-YYYY" the site expects. Rejects anything ambiguous: querying the wrong
 * season silently returns an empty page, which reads as "no games".
 */
export function normalizeYear(input: string): string {
  const value = input.trim();

  const single = SINGLE_RE.exec(value);
  if (single) {
    const y = Number(single[1]);
    return `${y}-${y + 1}`;
  }

  const range = RANGE_RE.exec(value);
  if (range) {
    const [a, b] = [Number(range[1]), Number(range[2])];
    if (b !== a + 1) {
      throw createHelpfulError(`"${input}" is not a school year — the two years must be consecutive.`, {
        hint: 'Use "2026-2027" (or just "2026").',
      });
    }
    return `${a}-${b}`;
  }

  throw createHelpfulError(`Could not read "${input}" as a school year.`, {
    hint: 'Use "2026-2027", "2026/2027" or "2026".',
  });
}
