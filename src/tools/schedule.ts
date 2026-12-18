import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import {
  NO_DATE,
  briefResult,
  briefViewParam,
  briefWindowParams,
  createHelpfulError,
  inBriefWindow,
  isBriefView,
  minifiedResult,
  todayIso,
  toolAnnotations,
} from '@chrischall/mcp-utils';
import { client } from '../client.js';
import { normalizeEvent, normalizeCoach, normalizePlayer, type NormalizedEvent } from '../normalize.js';
import { currentSchoolYear, normalizeYear, schoolYearsFor } from '../season.js';
import { DEFAULT_TIME_ZONE } from '../time.js';
import { briefEventLine, eventDay } from './brief.js';
import { schoolMeta } from './hints.js';

const YearArg = z
  .string()
  .optional()
  .describe(
    'School year, e.g. "2026-2027". Defaults to the current one. Past seasons often work; resolve that year\'s ' +
    'team id with mpaz_list_teams first and read its `coverage` note.',
  );

const SportSlugArg = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)+$/, 'Expected a slug like "boys-football"')
  .describe('Sport slug, "<gender>-<sport>", e.g. boys-football, girls-volleyball. From mpaz_list_teams.');

const TeamIdArg = z
  .string()
  .regex(/^\d+$/, 'Team ids are numeric')
  .describe('Numeric team id from mpaz_list_teams / mpaz_resolve_team. Ids differ per school year.');

const TIME_NOTE =
  ' Each event\'s `startLocal` is the local time at the school (in `timeZone`, e.g. America/New_York) — quote it ' +
  'as-is; `start` is the same moment in true UTC.';

const byStart = (a: { start: string | null }, b: { start: string | null }) => (a.start ?? '').localeCompare(b.start ?? '');

/**
 * What a date range over the schedule page cannot promise. The page takes no
 * date or paging parameter and lists a handful of upcoming events, so a range
 * reaching its last listed day (which may itself be cut short), or back before
 * today, may be missing events; events with no date are in no range.
 */
function rangeNotes(events: NormalizedEvent[], start?: string, end?: string): string[] {
  const days = events.map(eventDay).filter((d) => d !== NO_DATE).sort();
  const [first, last] = [days[0], days.at(-1)];
  const undated = events.length - days.length;
  const today = todayIso({ timeZone: DEFAULT_TIME_ZONE });
  const from = start ?? end;
  const notes: string[] = [];
  if (from && from < today && (!first || from < first)) {
    notes.push(`the site lists upcoming events; ones before ${today} may be missing`);
  }
  if (last && (!end || end >= last)) {
    notes.push(`the site lists events only up to ${last}; later ones may be missing`);
  }
  if (undated > 0) notes.push(`${undated} event${undated === 1 ? '' : 's'} with no date not shown`);
  return notes;
}

/** The all-school schedule narrowed to a range of inclusive days. */
async function scheduleInRange(range: { start?: string; end?: string }, year: string | undefined) {
  const { start, end } = range;
  if (start && end && start > end) {
    throw createHelpfulError(`The range is reversed: start ${start} is after end ${end}.`, {
      hint: 'Pass the earlier day as start.',
    });
  }
  const years = year ? [normalizeYear(year)] : schoolYearsFor(range);
  const pages = await Promise.all(years.map((y) => client.entities('/schedule', 'events', { year: y })));
  const seen = new Set<string>();
  const all = pages
    .flat()
    .map((e) => normalizeEvent(e, client.schoolId))
    // Two years' pages may list the same event.
    .filter((e) => e.id === null || (!seen.has(e.id) && seen.add(e.id)))
    .sort(byStart);
  return {
    year: years.join(', '),
    events: all.filter((e) => inBriefWindow(eventDay(e), start, end)),
    notes: rangeNotes(all, start, end),
  };
}

const SCHEDULE_AUTHOR = 'Team and opponent names are published by the athletics site.';

export function registerScheduleTools(server: McpServer): void {
  server.registerTool(
    'mpaz_get_schedule',
    {
      title: 'Get the all-school schedule',
      description:
        'Upcoming events across every team, oldest first. Note this page returns a WINDOW of upcoming events ' +
        '(10 observed), not a whole season — for a team\'s full season use mpaz_get_team_schedule. ' +
        'Optional `start`/`end` keep only events on those days (inclusive, by the local day at the school); a note ' +
        'says when the window may not cover the whole range, or when events with no date were left out.' + TIME_NOTE + ' Read-only.',
      annotations: toolAnnotations({
        title: 'Get the all-school schedule',
        readOnly: true,
        idempotent: true,
        openWorld: true,
      }),
      _meta: schoolMeta('whats-on', {
        canonical: true,
        when: { start: 'start', end: 'end' },
        aliases: ['games', 'game', 'sports', 'athletics', 'match', 'meet', 'mustangs', 'playing'],
      }),
      inputSchema: z.object({ year: YearArg, ...briefWindowParams(), view: briefViewParam(['full']) }),
    },
    async ({ year, start, end, view }) => {
      if (start || end) {
        const ranged = await scheduleInRange({ start, end }, year);
        if (isBriefView(view)) {
          return briefResult(ranged.events.map(briefEventLine), { whoWrote: SCHEDULE_AUTHOR, header: ranged.notes });
        }
        return minifiedResult({
          year: ranged.year,
          start,
          end,
          count: ranged.events.length,
          window: 'upcoming events only — not the full season',
          ...(ranged.notes.length > 0 ? { notes: ranged.notes } : {}),
          events: ranged.events,
        });
      }
      const season = year ? normalizeYear(year) : currentSchoolYear();
      const raw = await client.entities('/schedule', 'events', { year: season });
      const events = raw.map((e) => normalizeEvent(e, client.schoolId)).sort(byStart);
      if (isBriefView(view)) {
        return briefResult(events.map(briefEventLine), { whoWrote: SCHEDULE_AUTHOR });
      }
      return minifiedResult({
        year: season,
        count: events.length,
        window: 'upcoming events only — not the full season',
        events,
      });
    },
  );

  server.registerTool(
    'mpaz_get_team_schedule',
    {
      title: 'Get one team\'s full schedule',
      description:
        'A single team\'s complete season, oldest first. Requires BOTH the sport slug and the team id — resolve them ' +
        'with mpaz_list_teams or mpaz_resolve_team first.' + TIME_NOTE + ' Read-only.',
      annotations: toolAnnotations({
        title: 'Get one team\'s full schedule',
        readOnly: true,
        idempotent: true,
        openWorld: true,
      }),
      _meta: schoolMeta('whats-on', { aliases: ['season', 'games', 'fixtures', 'when do they play'] }),
      inputSchema: z.object({ sportSlug: SportSlugArg, teamId: TeamIdArg, year: YearArg }),
    },
    async ({ sportSlug, teamId, year }) => {
      const season = year ? normalizeYear(year) : currentSchoolYear();
      const raw = await client.entities(`/sport/${sportSlug}/schedule`, 'events', { team: teamId, year: season });
      const events = raw.map((e) => normalizeEvent(e, client.schoolId)).sort(byStart);
      return minifiedResult({ year: season, sportSlug, teamId, count: events.length, events });
    },
  );

  server.registerTool(
    'mpaz_get_scores',
    {
      title: 'Get one team\'s results',
      description:
        'Completed games with results for a single team: `homeScore`/`awayScore` plus `teamScore`/`opponentScore`/' +
        '`result` from this school\'s point of view. Each side\'s score is stored independently upstream, so a ' +
        'half-entered game yields a null score and `result: null` — a missing score is unknown, never zero. ' +
        'Prefer mpaz_get_team_schedule for upcoming fixtures.' + TIME_NOTE + ' Read-only.',
      annotations: toolAnnotations({
        title: 'Get one team\'s results',
        readOnly: true,
        idempotent: true,
        openWorld: true,
      }),
      _meta: schoolMeta('lookup', { aliases: ['score', 'scores', 'results', 'who won', 'record'] }),
      inputSchema: z.object({ sportSlug: SportSlugArg, teamId: TeamIdArg, year: YearArg }),
    },
    async ({ sportSlug, teamId, year }) => {
      const season = year ? normalizeYear(year) : currentSchoolYear();
      const raw = await client.entities(`/sport/${sportSlug}/scores`, 'events', { team: teamId, year: season });
      const events = raw.map((e) => normalizeEvent(e, client.schoolId)).sort(byStart);
      return minifiedResult({
        year: season,
        sportSlug,
        teamId,
        count: events.length,
        // Deliberately NOT called `played`: these games were all played. This
        // counts the ones with a complete score, and naming it `played` would
        // invite exactly the "no score means it didn't happen" inference the
        // rest of this tool warns against.
        scored: events.filter((e) => e.result !== null).length,
        note:
          'A null score means the school never recorded it — not zero, and not that the game was unplayed. ' +
          '`scored` counts games with BOTH sides recorded, which is the only set `result` is derived for; ' +
          `the other ${events.filter((e) => e.result === null).length} were played but have no usable score.`,
        events,
      });
    },
  );

  server.registerTool(
    'mpaz_get_roster',
    {
      title: 'Get a team\'s roster and coaches',
      description:
        'Coaching staff and players for one team. Most teams on this site publish coaches but NOT players, so an ' +
        'empty players list is normal, not an error. Requires the sport slug and team id. Read-only.',
      annotations: toolAnnotations({
        title: 'Get a team\'s roster and coaches',
        readOnly: true,
        idempotent: true,
        openWorld: true,
      }),
      _meta: schoolMeta('lookup', { aliases: ['coach', 'coaches', 'roster', 'players'] }),
      inputSchema: z.object({ sportSlug: SportSlugArg, teamId: TeamIdArg, year: YearArg }),
    },
    async ({ sportSlug, teamId, year }) => {
      const season = year ? normalizeYear(year) : currentSchoolYear();
      const harvested = await client.entitiesMany(`/sport/${sportSlug}/roster`, ['coaches', 'players'] as const, {
        team: teamId,
        year: season,
      });
      return minifiedResult({
        year: season,
        sportSlug,
        teamId,
        coaches: harvested.coaches.map(normalizeCoach),
        players: harvested.players.map(normalizePlayer),
        playersNote:
          harvested.players.length === 0 ? 'This team publishes no player roster — coaches only.' : undefined,
      });
    },
  );
}
