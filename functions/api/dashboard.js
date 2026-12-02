import { withApi } from "../_lib/context.js";
import { buildAccess, handleList } from "../_lib/resources.js";

/**
 * GET /api/dashboard
 * Returns the six student dashboard sections in one authenticated request.
 * Shared access checks and Sheets reads avoid repeating work across six
 * independently cold-started Pages Function requests.
 */
const SECTIONS = [
  ["batches", "batches", {}],
  ["lectures", "lectures", { continue: "1", limit: "4" }],
  ["tests", "tests", {}],
  ["attempts", "attempts", {}],
  ["notifications", "notifications", {}],
  ["series", "series", {}]
];

export const onRequestGet = context => withApi(
  context,
  { methods: ["GET"], limit: { limit: 60, window: 60_000 } },
  async ctx => {
    const access = await buildAccess(ctx.repo, ctx.principal);
    const sections = await Promise.all(SECTIONS.map(async ([key, resource, params]) => {
      try {
        const query = new URLSearchParams(params);
        const data = await handleList({ ...ctx, access, query }, resource);
        return [key, { ok: true, data }];
      } catch (error) {
        return [key, { ok: false, error: error?.message || "This section could not be loaded." }];
      }
    }));
    return Object.fromEntries(sections);
  }
);
