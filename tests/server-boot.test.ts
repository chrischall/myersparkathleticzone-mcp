// End-to-end boot guard: spawns the REAL built artifacts (the bundle from a
// directory with no node_modules, and the npm bin) and confirms they answer
// tools/list, exactly what an MCP host does at install time.
import { join } from 'node:path';
import { defineServerBootSuite } from '@chrischall/mcp-utils/test';

defineServerBootSuite({
  root: join(import.meta.dirname, '..'),
  // A floor, not the exact count: the PR is CI-tested merged with main.
  minTools: 10,
  mustInclude: ['mpaz_healthcheck'],
  // This server needs no credentials, so it must boot with its config blank.
  blankEnv: ['MPAZ_SITE_URL', 'MPAZ_SCHOOL_ID'],
});
