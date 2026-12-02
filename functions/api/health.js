import { ok } from "../_lib/http.js";
import { getConfig, configurationStatus } from "../_lib/env.js";

/**
 * Public liveness + configuration probe. Safe to expose: it reports booleans
 * only, never secret material. Used by the admin diagnostics page and by
 * uptime checks.
 */
export async function onRequestGet({ request, env }) {
  const cfg = getConfig(env);
  const status = configurationStatus(cfg);
  return ok({
    service: "easygame-api",
    time: new Date().toISOString(),
    region: request.cf?.colo || "",
    configuration: {
      sheetsSecretConfigured: status.sheetsSecret,
      youtubeApiConfigured: status.youtubeApi,
      firebaseConfigured: status.firebaseApiKey,
      superAdminConfigured: status.superAdminConfigured
    }
  });
}
