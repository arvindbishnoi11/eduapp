import { withApi } from "../../_lib/context.js";
import { cleanText } from "../../_lib/validate.js";
import { badRequest } from "../../_lib/http.js";

/**
 * POST /api/banners/track { id, event: "impression" | "click" }
 * Impression/click counters power real banner analytics in the admin dashboard.
 */
export const onRequestPost = (request, env) =>
  withApi(request, env, { methods: ["POST"], limit: { limit: 240, window: 60_000 } }, async ({ repo, body }) => {
    const id = cleanText(body.id, { max: 64 });
    const event = cleanText(body.event, { max: 20 }).toLowerCase();
    if (!id || !["impression", "click"].includes(event)) throw badRequest("Provide a banner id and an event of 'impression' or 'click'.", "VALIDATION");
    const banner = await repo.find("Banners", id);
    if (!banner) return { tracked: false };
    const field = event === "click" ? "Clicks" : "Impressions";
    await repo.put("Banners", { ...banner, [field]: String((Number(banner[field]) || 0) + 1) });
    return { tracked: true, event };
  });
