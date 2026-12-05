import { mintMeta } from '@chrischall/mcp-utils/mint';

/**
 * Context-group hints, published on each tool as `_meta.mint` (the mcp-host
 * context-groups contract, held in `@chrischall/mcp-utils/mint`). Every tool
 * here is in the `school` domain.
 *
 * No tool here names a `subject`: the site is one public school's athletics
 * page, so there is no listable set of the person's own subjects (children,
 * accounts) to publish. Teams are the site's, not the person's.
 */
export const schoolMeta = mintMeta('school');
