import { describe, it, expect } from 'vitest';
import { annotationProblems, listRegisteredTools } from '@chrischall/mcp-utils/test';
import { registerTeamTools } from '../src/tools/teams.js';
import { registerScheduleTools } from '../src/tools/schedule.js';
import { registerContentTools } from '../src/tools/content.js';

const REGISTER = [registerTeamTools, registerScheduleTools, registerContentTools];

const EXPECTED = [
  'mpaz_get_roster',
  'mpaz_get_schedule',
  'mpaz_get_scores',
  'mpaz_get_team_schedule',
  'mpaz_healthcheck',
  'mpaz_list_news',
  'mpaz_list_photo_galleries',
  'mpaz_list_teams',
  'mpaz_list_videos',
  'mpaz_resolve_team',
];

describe('tool roster', () => {
  it('registers exactly the expected tools', async () => {
    const tools = await listRegisteredTools(REGISTER);
    expect(tools.map((t) => t.name).sort()).toEqual(EXPECTED);
  });

  it('annotates every tool per the fleet rules', async () => {
    expect(annotationProblems(await listRegisteredTools(REGISTER))).toEqual([]);
  });

  it('marks every tool read-only — this server performs no writes', async () => {
    for (const t of await listRegisteredTools(REGISTER)) {
      expect(t.annotations?.readOnlyHint, `${t.name} should be read-only`).toBe(true);
    }
  });

  it('warns in the scores description that a missing score is not zero', async () => {
    // Real data has half-entered games (3-null, null-4). A caller that reads a
    // null as 0 invents a scoreline, so the description must say so.
    const scores = (await listRegisteredTools(registerScheduleTools)).find((t) => t.name === 'mpaz_get_scores');
    expect(scores?.description).toMatch(/never zero|not zero/i);
    expect(scores?.description).not.toMatch(/unverified/i);
  });
});
