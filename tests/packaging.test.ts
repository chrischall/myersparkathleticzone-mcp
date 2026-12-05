// Packaging invariants (manifest schema, plugin.json `mcpServers`, .mcp.json
// launching the published package, server.json schema) and the release files,
// from the mcp-utils /test kit.
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import {
  checkManifestRoster,
  checkPackaging,
  checkReleaseFiles,
  listRegisteredTools,
} from '@chrischall/mcp-utils/test';
import { registerTeamTools } from '../src/tools/teams.js';
import { registerScheduleTools } from '../src/tools/schedule.js';
import { registerContentTools } from '../src/tools/content.js';

const root = join(import.meta.dirname, '..');

describe('packaging', () => {
  it('manifest, plugin, .mcp.json and server.json meet the fleet checks', () => {
    expect(checkPackaging({ root })).toEqual([]);
  });

  it('manifest.json lists exactly the served tools', async () => {
    const registered = await listRegisteredTools([registerTeamTools, registerScheduleTools, registerContentTools]);
    expect(checkManifestRoster({ root, registered, prefix: 'mpaz' })).toEqual([]);
  });

  it('release-please bumps every version-bearing file', () => {
    expect(checkReleaseFiles({ root, versionFiles: ['src/version.ts'] })).toEqual([]);
  });
});
