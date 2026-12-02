/**
 * Route smoke tests — invoke every Pages Function the way Cloudflare does
 * (a single context object { request, env, params }) and verify the plumbing:
 * handlers exist, unauthenticated calls are rejected with 401 JSON, public
 * routes answer without touching secrets, and wrong methods return 405.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../functions/api/", import.meta.url));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (name.endsWith(".js")) out.push(full);
  }
  return out;
}

function routePath(file) {
  const rel = relative(ROOT, file).replace(/\\/g, "/").replace(/\.js$/, "");
  const parts = rel.split("/").filter(p => p !== "index");
  return "/api/" + parts.join("/");
}

function paramsFor(file) {
  const rel = relative(ROOT, file).replace(/\\/g, "/").replace(/\.js$/, "");
  const params = {};
  for (const part of rel.split("/")) {
    const m = /^\[(.+)\]$/.exec(part);
    if (m) params[m[1]] = "test_" + m[1];
  }
  return params;
}

/** Build a Cloudflare-style context. */
function context(path, { method = "GET", params = {}, body, token } = {}) {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const request = new Request(`http://localhost${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { request, env: {}, params, waitUntil: () => {}, next: () => {} };
}

const PUBLIC_ROUTES = new Set(["/api/health", "/api/public/settings"]);
const files = walk(ROOT);

test("route modules load and expose handlers (Pages context signature)", async () => {
  for (const file of files) {
    const mod = await import(pathToFileURL(file).href);
    const handlers = Object.keys(mod).filter(k => k.startsWith("onRequest"));
    assert.ok(handlers.length, `${routePath(file)} exports no onRequest* handler`);
  }
});

test("unauthenticated calls to protected routes are rejected with 401 JSON", async () => {
  for (const file of files) {
    const path = routePath(file);
    if (PUBLIC_ROUTES.has(path)) continue;
    const mod = await import(pathToFileURL(file).href);
    const handler = mod.onRequestGet || mod.onRequestPost || mod.onRequestPut || mod.onRequestDelete || mod.onRequest;
    assert.ok(handler, `${path} has no handler to call`);
    const method = mod.onRequestGet ? "GET" : "POST";
    const response = await handler(context(path, { method, params: paramsFor(file), body: method === "GET" ? undefined : {} }));
    const payload = await response.json();
    assert.equal(response.status, 401, `${path} should require sign-in, got ${response.status}: ${payload.error}`);
    assert.equal(payload.ok, false);
    assert.equal(payload.code, "AUTH_REQUIRED");
  }
});

test("a forged bearer token is rejected (no client-trusted identity)", async () => {
  const { onRequestGet } = await import(pathToFileURL(join(ROOT, "session.js")).href);
  // identitytoolkit will reject the garbage token; network is not required to prove we never trust it blindly
  const response = await onRequestGet(context("/api/session", { token: "not-a-real-id-token" }));
  assert.ok([401, 502, 500].includes(response.status), `unexpected status ${response.status}`);
  const payload = await response.json();
  assert.equal(payload.ok, false);
});

test("public routes answer without secrets and never leak configuration", async () => {
  const health = await import(pathToFileURL(join(ROOT, "health.js")).href);
  const res = await health.onRequestGet(context("/api/health"));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.configuration.sheetsSecretConfigured, false);
  assert.equal(body.configuration.youtubeApiConfigured, false);
  assert.equal(JSON.stringify(body).includes("private_key"), false);

  const settings = await import(pathToFileURL(join(ROOT, "public/settings.js")).href);
  const res2 = await settings.onRequestGet(context("/api/public/settings"));
  assert.equal(res2.status, 200);
  const body2 = await res2.json();
  assert.equal(body2.configured, false);
  assert.ok(Array.isArray(body2.banners) && Array.isArray(body2.batches));
});

test("wrong HTTP method returns 405 with an allow header", async () => {
  const { onRequestGet } = await import(pathToFileURL(join(ROOT, "leaderboard.js")).href);
  const res = await onRequestGet(context("/api/leaderboard", { method: "DELETE" }));
  assert.equal(res.status, 405);
  assert.equal(res.headers.get("allow"), "GET");
});

test("dynamic content routes receive params through the Pages context", async () => {
  const mod = await import(pathToFileURL(join(ROOT, "content/[resource]/[id].js")).href);
  const res = await mod.onRequestGet(context("/api/content/batches/bat_1", { params: { resource: "batches", id: "bat_1" } }));
  assert.equal(res.status, 401, "ownership/auth is enforced before any lookup");
  const res2 = await mod.onRequestPut(context("/api/content/attempts/a1", { method: "PUT", params: { resource: "attempts", id: "a1" }, body: { score: 100 } }));
  assert.equal(res2.status, 401, "unauthenticated attempt edits are rejected before the attempts guard");
});
