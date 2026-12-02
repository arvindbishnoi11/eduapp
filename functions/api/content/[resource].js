import { withApi } from "../../_lib/context.js";
import { resourceFor, handleList, handleCreate } from "../../_lib/resources.js";
import { notFound } from "../../_lib/http.js";

/**
 * /api/content/:resource
 *   GET  → student-safe or admin list
 *   POST → create (admin; students may only POST to `feedback`)
 * Pages Functions pass a single context object: { request, env, params }.
 */
export const onRequestGet = (context) =>
  withApi(context, { methods: ["GET"] }, (c) => {
    if (!resourceFor(c.params.resource)) throw notFound("Unknown resource.");
    return handleList(c, c.params.resource);
  });

export const onRequestPost = (context) =>
  withApi(context, { methods: ["POST"] }, (c) => {
    if (!resourceFor(c.params.resource)) throw notFound("Unknown resource.");
    return handleCreate(c, c.params.resource);
  });
