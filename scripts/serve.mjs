#!/usr/bin/env node
/**
 * Minimal static preview server for the EasyGame frontend.
 *
 *   node scripts/serve.mjs            # http://0.0.0.0:8080
 *   PORT=9000 node scripts/serve.mjs
 *
 * Serves the repository root the same way Cloudflare Pages does:
 *   - exact files are returned with the right content type,
 *   - any other path falls back to index.html (SPA routing, mirrors _redirects),
 *   - /api/* answers 501 with a clear message — the Pages Functions backend is
 *     NOT running here. Use `npm run dev` (wrangler pages dev) for the API.
 *
 * Nothing is mocked: the UI will show its honest "backend unavailable" states.
 */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || "0.0.0.0";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
  ".pdf": "application/pdf"
};

/** Paths that must never be served as static assets. */
const BLOCKED = new Set(["package.json", "package-lock.json", ".gitignore", ".dev.vars", ".dev.vars.example"]);

function safePath(urlPath) {
  const clean = decodeURIComponent(urlPath.split("?")[0]).replace(/\0/g, "");
  const target = normalize(join(ROOT, clean));
  if (target !== ROOT && !target.startsWith(ROOT + sep)) return null;
  const rel = target.slice(ROOT.length + 1).split(sep).join("/");
  if (BLOCKED.has(rel) || rel.startsWith(".git/") || rel.startsWith("node_modules/") || rel.startsWith("tests/") || rel.startsWith("scripts/") || rel.startsWith("docs/") || rel.startsWith("apps-script/")) return null;
  return target;
}

async function fileIfExists(path) {
  try {
    const info = await stat(path);
    return info.isFile() ? path : null;
  } catch {
    return null;
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const started = Date.now();

  const send = (status, body, headers = {}) => {
    res.writeHead(status, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers });
    res.end(body);
    console.log(`${status} ${req.method} ${url.pathname} ${Date.now() - started}ms`);
  };

  if (url.pathname.startsWith("/api/")) {
    send(501, JSON.stringify({
      ok: false,
      error: "The static preview does not include the Pages Functions backend. Run `npm run dev` (wrangler pages dev) to exercise /api/* locally.",
      code: "PREVIEW_WITHOUT_BACKEND"
    }), { "Content-Type": "application/json; charset=utf-8" });
    return;
  }

  const target = safePath(url.pathname);
  if (!target) { send(404, "Not found", { "Content-Type": "text/plain" }); return; }

  let file = await fileIfExists(target);
  if (!file && !extname(target)) file = await fileIfExists(join(target, "index.html"));
  // SPA fallback only for extension-less routes; a missing asset is a real 404.
  if (!file && extname(target)) { send(404, "Not found", { "Content-Type": "text/plain" }); return; }
  if (!file) file = await fileIfExists(join(ROOT, "index.html"));
  if (!file) { send(500, "index.html missing", { "Content-Type": "text/plain" }); return; }

  try {
    const body = await readFile(file);
    const type = TYPES[extname(file).toLowerCase()] || "application/octet-stream";
    send(200, body, { "Content-Type": type });
  } catch (error) {
    send(500, `Could not read file: ${error.message}`, { "Content-Type": "text/plain" });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`EasyGame static preview → http://${HOST}:${PORT}  (root: ${ROOT})`);
  console.log("API routes are not available here — use `npm run dev` for the Pages Functions backend.");
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => { server.close(() => process.exit(0)); });
}
