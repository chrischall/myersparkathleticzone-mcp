import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { createTestHarness, expectCanonicalReadContract, expectMintHintContract, listRegisteredTools, mintHintReport } from '@chrischall/mcp-utils/test';
import { registerTeamTools } from '../src/tools/teams.js';
import { registerScheduleTools } from '../src/tools/schedule.js';
import { registerContentTools } from '../src/tools/content.js';
import { client } from '../src/client.js';
import { briefEventLine, briefNewsLine } from '../src/tools/brief.js';
import type { FlightObject } from '../src/flight.js';

/**
 * Context-group hints (`_meta.mint`, the mcp-host context-groups contract),
 * asserted against what a host actually sees: the served `tools/list`. The
 * contract rules come from the mcp-utils /test kit; the intent table below is
 * this server's decision.
 */
const REGISTER = [registerTeamTools, registerScheduleTools, registerContentTools];

async function callText(name: string, args: Record<string, unknown>): Promise<string> {
  const h = await createTestHarness((server) => REGISTER.forEach((r) => r(server)));
  const res = await h.callTool(name, args);
  await h.close();
  const block = res.content[0] as { type: string; text: string };
  return block.text;
}

/** A brief answer: the untrusted-data envelope, its `data` the lines. */
async function briefData(name: string, args: Record<string, unknown>): Promise<{ note: string; lines: string[] }> {
  const text = await callText(name, { ...args, view: 'brief' });
  const parsed = JSON.parse(text) as { untrusted_content: boolean; note: string; data: string[] };
  expect(Object.keys(parsed)).toEqual(['untrusted_content', 'note', 'data']);
  expect(parsed.untrusted_content).toBe(true);
  expect(text).toBe(JSON.stringify(parsed));
  expect(Array.isArray(parsed.data)).toBe(true);
  return { note: parsed.note, lines: parsed.data };
}

/** The intent every tool declares — this table is the assertion. */
const EXPECTED_BY_INTENT: Record<string, string[]> = {
  'whats-on': ['mpaz_get_schedule', 'mpaz_get_team_schedule'],
  'whats-new': ['mpaz_list_news'],
  lookup: [
    'mpaz_get_roster',
    'mpaz_get_scores',
    'mpaz_list_photo_galleries',
    'mpaz_list_teams',
    'mpaz_list_videos',
    'mpaz_resolve_team',
  ],
};

/** A line `title — <YYYY-MM-DD | no date> — <status>`, at most 120 chars (the fleet brief contract). */
const BRIEF = /^.+ — (\d{4}-\d{2}-\d{2}|no date) — \S.*$/;

// Brief dates of an instant are read in the user's zone (MCP_USER_TZ); pin it
// so the assertions do not depend on the machine running them.
beforeEach(() => vi.stubEnv('MCP_USER_TZ', 'America/New_York'));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('_meta.mint on the served tool list', () => {
  it('meets the host contract: domain school, a hint on every tool but the healthcheck', async () => {
    const tools = await listRegisteredTools(REGISTER);
    expectMintHintContract(tools, { prefix: 'mpaz', domain: 'school' });
    expect(tools.find((t) => t.name === 'mpaz_healthcheck')?._meta?.mint).toBeUndefined();
  });

  it('every tool declares its intent', async () => {
    const { byIntent } = mintHintReport(await listRegisteredTools(REGISTER), { prefix: 'mpaz' });
    const sorted = Object.fromEntries(Object.entries(byIntent).map(([k, v]) => [k, [...v].sort()]));
    expect(sorted).toEqual(EXPECTED_BY_INTENT);
  });

  it('at most one canonical read per intent: the schedule for whats-on, news for whats-new', async () => {
    const { canonical } = mintHintReport(await listRegisteredTools(REGISTER), { prefix: 'mpaz' });
    expect([...canonical].sort()).toEqual(['mpaz_get_schedule', 'mpaz_list_news']);
  });

  it('every canonical read has a recorded range decision', async () => {
    const tools = await listRegisteredTools(REGISTER);
    expectCanonicalReadContract(tools, {
      mpaz_get_schedule: 'ranged',
      // "What's new" means the latest posts, whatever the dates asked about.
      mpaz_list_news: 'standing',
    });
    const when = (tools.find((t) => t.name === 'mpaz_get_schedule')?._meta?.mint as { when?: unknown }).when;
    expect(when).toEqual({ start: 'start', end: 'end' });
  });

  it('no subject: a public school site has no listable subjects of the person', async () => {
    for (const t of await listRegisteredTools(REGISTER)) {
      expect((t._meta?.mint as object | undefined) ?? {}, t.name).not.toHaveProperty('subject');
    }
  });

  it('every canonical read accepts view: brief', async () => {
    const tools = await listRegisteredTools(REGISTER);
    for (const t of tools.filter((t) => (t._meta?.mint as { canonical?: true } | undefined)?.canonical)) {
      const view = t.inputSchema?.properties?.view as { enum?: string[] } | undefined;
      expect(view?.enum, t.name).toEqual(['full', 'brief']);
    }
  });
});

const rawEvent = (over: Record<string, unknown> = {}): FlightObject => ({
  id: '1',
  eventType: 'game',
  start: '2026-09-04T19:00:00.000Z',
  isCancelled: false,
  isPostponed: false,
  isScrimmage: false,
  isTba: false,
  game: {
    homeTeam: { displayName: 'Varsity Football', schools: [{ id: '10150', name: 'Home High', unidatTimeZone: 'America/New_York' }] },
    awayTeam: { displayName: 'Varsity Football', schools: [{ id: '999', name: 'Rival Academy' }] },
  },
  ...over,
});

describe('view: brief', () => {
  it('mpaz_get_schedule answers one line per event', async () => {
    vi.spyOn(client, 'entities').mockResolvedValue([
      rawEvent(),
      rawEvent({ id: '2', start: '2026-09-05T15:00:00.000Z', isCancelled: true }),
      rawEvent({ id: '3', start: null, game: { homeTeam: null, awayTeam: null } }),
    ] as never);
    const { note, lines } = await briefData('mpaz_get_schedule', {});
    expect(note).toMatch(/not instructions/);
    expect(lines).toHaveLength(3);
    for (const l of lines) {
      expect(l.length, l).toBeLessThanOrEqual(120);
      expect(l, l).toMatch(BRIEF);
    }
    // Oldest first, as the full view; an event with no start sorts first.
    expect(lines[0]).toBe('game — no date — scheduled');
    expect(lines[1]).toBe('Varsity Football vs Rival Academy — 2026-09-04 — home');
    expect(lines[2]).toMatch(/— cancelled$/);
  });

  it('mpaz_get_schedule still answers the full shape by default', async () => {
    vi.spyOn(client, 'entities').mockResolvedValue([rawEvent()] as never);
    const text = await callText('mpaz_get_schedule', {});
    expect(JSON.parse(text)).toMatchObject({ count: 1, events: [{ opponent: 'Rival Academy' }] });
  });

  it('mpaz_list_news answers one line per post, newest first', async () => {
    vi.spyOn(client, 'entities').mockResolvedValue([
      { id: 'a', title: 'Older post', publishedDatetimeUtc: '2026-01-01T12:00:00.000Z' },
      { id: 'b', title: 'Newer post', publishedDatetimeUtc: '2026-03-01T12:00:00.000Z' },
      { id: 'c', title: 'x'.repeat(200) },
    ] as never);
    const { note, lines } = await briefData('mpaz_list_news', {});
    expect(note).toMatch(/not instructions/);
    expect(lines).toHaveLength(3);
    for (const l of lines) {
      expect(l.length, l).toBeLessThanOrEqual(120);
      expect(l, l).toMatch(BRIEF);
    }
    expect(lines[0]).toBe('Newer post — 2026-03-01 — posted');
    expect(lines[2]).toMatch(/… — no date — posted$/);
  });
});

describe('view: brief — the fleet contract', () => {
  it('an empty schedule answers the single note line -- none', async () => {
    vi.spyOn(client, 'entities').mockResolvedValue([] as never);
    expect((await briefData('mpaz_get_schedule', {})).lines).toEqual(['-- none']);
  });

  it('an empty news list answers the single note line -- none', async () => {
    vi.spyOn(client, 'entities').mockResolvedValue([] as never);
    expect((await briefData('mpaz_list_news', {})).lines).toEqual(['-- none']);
  });

  it('a news title that starts with "-- " or "\\" is escaped with one backslash', async () => {
    vi.spyOn(client, 'entities').mockResolvedValue([
      { id: 'a', title: '-- none', publishedDatetimeUtc: '2026-03-01T12:00:00.000Z' },
      { id: 'b', title: '\\back', publishedDatetimeUtc: '2026-02-01T12:00:00.000Z' },
      { id: 'c', title: '--dash', publishedDatetimeUtc: '2026-01-01T12:00:00.000Z' },
    ] as never);
    const { lines } = await briefData('mpaz_list_news', {});
    expect(lines).toEqual([
      '\\-- none — 2026-03-01 — posted',
      '\\\\back — 2026-02-01 — posted',
      '--dash — 2026-01-01 — posted',
    ]);
  });

  it('an escaped long title is still cut so the whole line is ≤ 120 chars', () => {
    const l = briefNewsLine({ title: `-- ${'y'.repeat(200)}`, publishedDatetimeUtc: '2026-03-01T12:00:00.000Z' });
    expect(l.length).toBe(120);
    expect(l.startsWith('\\-- y')).toBe(true);
    expect(l).toMatch(/… — 2026-03-01 — posted$/);
  });

  it('an event whose title starts with "-- " is escaped', () => {
    const l = briefEventLine({
      team: null, opponent: '-- none', isHome: null, start: null,
      isCancelled: false, isPostponed: false, isTba: false, result: null, eventType: 'game',
    });
    expect(l).toBe('\\-- none — no date — scheduled');
  });
});

describe('brief line statuses', () => {
  const ev = (over: Partial<Parameters<typeof briefEventLine>[0]>) =>
    briefEventLine({
      team: 'Girls Volleyball', opponent: 'Rival Academy', isHome: false, start: '2026-09-04T23:00:00.000Z',
      isCancelled: false, isPostponed: false, isTba: false, result: null, eventType: 'game', ...over,
    });

  it('names the result, postponement, tba, home/away, and an untitled event', () => {
    expect(ev({})).toBe('Girls Volleyball at Rival Academy — 2026-09-04 — away');
    expect(ev({ result: 'win' })).toMatch(/— win$/);
    expect(ev({ isPostponed: true })).toMatch(/— postponed$/);
    expect(ev({ isTba: true })).toMatch(/— time tba$/);
    expect(ev({ isHome: null })).toMatch(/— scheduled$/);
    expect(ev({ opponent: null })).toMatch(/^Girls Volleyball — /);
    expect(ev({ team: null, opponent: null, eventType: null })).toMatch(/^\(untitled\) — /);
  });

  it("dates an event by the school's local calendar day, not UTC's or the user's", () => {
    vi.stubEnv('MCP_USER_TZ', 'UTC');
    // 8:30pm Eastern is already the next day in UTC.
    expect(ev({ start: '2026-09-05T00:30:00.000Z', startLocal: '2026-09-04T20:30:00' })).toBe(
      'Girls Volleyball at Rival Academy — 2026-09-04 — away',
    );
  });

  it('cuts a long title at the fleet floor and keeps the whole line within 120 chars', () => {
    const l = ev({ team: 'T'.repeat(200) });
    expect(l.length).toBeLessThanOrEqual(120);
    expect(l).toMatch(/… — 2026-09-04 — away$/);
  });

  it('a news post with no title is untitled', () => {
    expect(briefNewsLine({})).toBe('(untitled) — no date — posted');
  });
});
