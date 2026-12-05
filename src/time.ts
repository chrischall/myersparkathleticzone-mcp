// Event times. The site's `start` is the school's LOCAL wall-clock time
// serialised with a false `.000Z` suffix — scores rows prove it, since their
// `startUtc` (the real instant) is always 4h (EDT) or 5h (EST) later. Treating
// `start` as UTC reports every kickoff 4-5 hours early, so it is re-read here as
// wall time in the school's zone and converted to a genuine UTC instant.
import { isValidTimeZone, zonedWallTimeToInstant } from '@chrischall/mcp-utils';

/** Every tenant observed so far (Myers Park, Ballantyne Ridge) is in Charlotte, NC. */
export const DEFAULT_TIME_ZONE = 'America/New_York';

const WALL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/;

/** `true` for an IANA zone name this runtime knows. */
export function isTimeZone(tz: unknown): tz is string {
  return typeof tz === 'string' && isValidTimeZone(tz);
}

export interface EventTime {
  /** The real UTC instant, ISO-8601 with `Z`. */
  start: string | null;
  /** The school's local wall-clock time, no offset: "2026-08-14T18:30:00". */
  startLocal: string | null;
}

/**
 * Resolve an event's time. `startUtc` (scores rows only) is authoritative when
 * present; otherwise `start` is read as wall time in `timeZone` and converted.
 * An impossible wall date (Feb 30) is unknown, never rolled over into a
 * confident wrong instant.
 */
export function eventTime(rawStart: unknown, rawStartUtc: unknown, timeZone: string): EventTime {
  const m = typeof rawStart === 'string' ? WALL.exec(rawStart) : null;
  const startLocal = m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? '00'}` : null;

  const fromPayload = typeof rawStartUtc === 'string' ? Date.parse(rawStartUtc) : NaN;
  if (Number.isFinite(fromPayload)) return { start: new Date(fromPayload).toISOString(), startLocal };
  if (!startLocal) return { start: null, startLocal: null };

  try {
    return { start: zonedWallTimeToInstant(startLocal, timeZone).toISOString(), startLocal };
  } catch (err) {
    if (err instanceof RangeError) return { start: null, startLocal: null };
    throw err;
  }
}
