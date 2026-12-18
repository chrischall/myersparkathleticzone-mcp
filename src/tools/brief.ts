import { asString, briefDate, briefLine } from '@chrischall/mcp-utils';
import type { NormalizedEvent } from '../normalize.js';

type BriefEvent = Pick<
  NormalizedEvent,
  'team' | 'opponent' | 'isHome' | 'start' | 'isCancelled' | 'isPostponed' | 'isTba' | 'result' | 'eventType'
> & { startLocal?: string | null };

/**
 * The day an event is on: the school's local calendar day (`startLocal`), so an
 * evening game is never filed under the next UTC day; without a local time it is
 * the UTC instant's date in the user's zone, and `NO_DATE` when it has neither.
 */
export const eventDay = (e: Pick<NormalizedEvent, 'start'> & { startLocal?: string | null }): string =>
  briefDate(e.startLocal ?? e.start);

/**
 * One event as one brief line: `<team> vs|at <opponent> — <date> — <status>`.
 * The date is its `eventDay`. The status is the most decisive fact: cancelled,
 * postponed, the result, a TBA time, else home/away (or "scheduled" when the
 * side is unknown).
 */
export function briefEventLine(e: BriefEvent): string {
  const title = e.team
    ? e.opponent
      ? `${e.team} ${e.isHome === false ? 'at' : 'vs'} ${e.opponent}`
      : e.team
    : e.opponent ?? e.eventType ?? '(untitled)';
  const status = e.isCancelled
    ? 'cancelled'
    : e.isPostponed
      ? 'postponed'
      : e.result
        ? e.result
        : e.isTba
          ? 'time tba'
          : e.isHome === true
            ? 'home'
            : e.isHome === false
              ? 'away'
              : 'scheduled';
  return briefLine({ title, date: eventDay(e), status });
}

/** One news post as one brief line: `<title> — <published date | no date> — posted`. */
export function briefNewsLine(post: Record<string, unknown>): string {
  return briefLine({
    title: asString(post.title, { trim: true }),
    date: briefDate(post.publishedDatetimeUtc),
    status: 'posted',
  });
}
