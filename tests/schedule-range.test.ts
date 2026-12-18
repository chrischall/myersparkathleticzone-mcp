import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { createTestHarness } from '@chrischall/mcp-utils/test';
import { registerScheduleTools } from '../src/tools/schedule.js';
import { schoolYearsFor } from '../src/season.js';
import { client } from '../src/client.js';

/** A home game on the schedule page; `start` is local wall time with a false `Z`, as the site sends it. */
const game = (id: string, start: string | null, opponent: string) => ({
  id,
  eventType: 'game',
  start,
  game: {
    homeTeam: { displayName: 'Varsity Curling', schools: [{ id: '10150', unidatTimeZone: 'America/New_York' }] },
    awayTeam: { displayName: 'Varsity Curling', schools: [{ id: '999', name: opponent }] },
  },
});

const PAGE = [
  game('1', '2026-09-03T18:00:00.000Z', 'Before High'),
  game('2', '2026-09-04T08:00:00.000Z', 'First High'),
  // 8:30pm at the school is already 6 September in UTC.
  game('3', '2026-09-05T20:30:00.000Z', 'Last High'),
  game('4', '2026-09-06T12:00:00.000Z', 'After High'),
  game('5', null, 'Undated High'),
];

async function call(args: Record<string, unknown>) {
  const h = await createTestHarness((server) => registerScheduleTools(server));
  const res = await h.callTool('mpaz_get_schedule', args);
  await h.close();
  return { isError: res.isError === true, text: (res.content[0] as { text: string }).text };
}
const brief = async (args: Record<string, unknown>): Promise<string[]> =>
  JSON.parse((await call({ ...args, view: 'brief' })).text).data;
const items = (lines: string[]) => lines.filter((l) => !l.startsWith('-- '));
const notes = (lines: string[]) => lines.filter((l) => l.startsWith('-- '));
const page = (events: unknown[]) => vi.spyOn(client, 'entities').mockResolvedValue(events as never);

beforeEach(() => {
  vi.stubEnv('MCP_USER_TZ', 'America/New_York');
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-09-02T16:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('mpaz_get_schedule date range', () => {
  it('keeps both inclusive ends, by the day the line prints, and drops the rest', async () => {
    page(PAGE);
    const lines = await brief({ start: '2026-09-04', end: '2026-09-05' });
    expect(items(lines)).toEqual([
      'Varsity Curling vs First High — 2026-09-04 — home',
      'Varsity Curling vs Last High — 2026-09-05 — home',
    ]);
    expect(notes(lines)).toEqual(['-- 1 event with no date not shown']);
  });

  it('a single end leaves the other side open', async () => {
    page(PAGE);
    expect(items(await brief({ start: '2026-09-05' })).join()).toMatch(/Last High.*After High/);
    expect(items(await brief({ end: '2026-09-04' })).join()).toMatch(/Before High.*First High/);
  });

  it('a range with no game on it is "-- none"', async () => {
    page([PAGE[0], PAGE[3]]);
    expect(await brief({ start: '2026-09-04', end: '2026-09-04' })).toEqual(['-- none']);
  });

  it.each([['2026-09-06'], ['2026-09-20'], [undefined]])(
    'says the listing may be incomplete when the range reaches its last day (end %s)',
    async (end) => {
      page(PAGE.slice(0, 4));
      const lines = await brief({ start: '2026-09-04', ...(end ? { end } : {}) });
      expect(notes(lines)).toEqual([
        '-- the site lists events only up to 2026-09-06; later ones may be missing',
      ]);
    },
  );

  it('says past games may be missing when the range starts before today and before the listing', async () => {
    page(PAGE.slice(0, 4));
    expect(notes(await brief({ start: '2026-08-30', end: '2026-09-04' }))).toEqual([
      '-- the site lists upcoming events; ones before 2026-09-02 may be missing',
    ]);
  });

  it('the full view is filtered too, and carries the notes', async () => {
    page(PAGE);
    const body = JSON.parse((await call({ start: '2026-09-04', end: '2026-09-05' })).text);
    expect(body).toMatchObject({ year: '2026-2027', start: '2026-09-04', end: '2026-09-05', count: 2 });
    expect(body.events.map((e: { id: string }) => e.id)).toEqual(['2', '3']);
    expect(body.notes).toEqual(['1 event with no date not shown']);
  });

  it('without dates nothing changes: every event, the same keys, one request', async () => {
    const spy = page(PAGE);
    const lines = await brief({});
    expect(lines).toHaveLength(5);
    expect(notes(lines)).toEqual([]);
    expect(spy).toHaveBeenCalledExactlyOnceWith('/schedule', 'events', { year: '2026-2027' });
    const body = JSON.parse((await call({})).text);
    expect(Object.keys(body)).toEqual(['year', 'count', 'window', 'events']);
    expect(body.count).toBe(5);
  });

  it('reads the school year the range falls in, and both when it crosses 1 August', async () => {
    vi.setSystemTime(new Date('2027-07-30T16:00:00Z'));
    const spy = vi.spyOn(client, 'entities').mockImplementation((async (_p: string, _k: string, q: { year: string }) =>
      q.year === '2026-2027'
        ? [game('a', '2027-07-31T10:00:00.000Z', 'July High')]
        : [
            game('a', '2027-07-31T10:00:00.000Z', 'July High'),
            game('b', '2027-08-01T10:00:00.000Z', 'August High'),
            game('c', '2027-08-09T10:00:00.000Z', 'Later High'),
          ]) as never);
    const lines = await brief({ start: '2027-07-31', end: '2027-08-01' });
    expect(spy.mock.calls.map((c) => (c[2] as { year: string }).year)).toEqual(['2026-2027', '2027-2028']);
    expect(items(lines)).toHaveLength(2);

    spy.mockClear();
    await brief({ start: '2027-08-01', end: '2027-08-01' });
    expect(spy.mock.calls.map((c) => (c[2] as { year: string }).year)).toEqual(['2027-2028']);
  });

  it('an explicit year wins over the range', async () => {
    const spy = page([]);
    await brief({ year: '2025', start: '2026-09-04', end: '2026-09-05' });
    expect(spy).toHaveBeenCalledExactlyOnceWith('/schedule', 'events', { year: '2025-2026' });
  });

  it('refuses a reversed range and a malformed day', async () => {
    const spy = page(PAGE);
    expect(await call({ start: '2026-09-05', end: '2026-09-04' })).toMatchObject({ isError: true });
    expect(await call({ start: '09/05/2026' })).toMatchObject({ isError: true });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('schoolYearsFor', () => {
  const now = new Date('2026-09-02T16:00:00Z');
  it('reads an open side from the current school year', () => {
    expect(schoolYearsFor({}, now)).toEqual(['2026-2027']);
    expect(schoolYearsFor({ end: '2027-08-02' }, now)).toEqual(['2026-2027', '2027-2028']);
    expect(schoolYearsFor({ start: '2026-07-31' }, now)).toEqual(['2025-2026', '2026-2027']);
    expect(schoolYearsFor({ end: '2026-07-31' }, now)).toEqual(['2025-2026']);
    expect(schoolYearsFor({ start: '2027-08-01' }, now)).toEqual(['2027-2028']);
  });
  it('refuses a range over more than two school years', () => {
    expect(() => schoolYearsFor({ start: '2020-01-01', end: '2026-09-04' }, now)).toThrow(/two school years/);
  });
});
