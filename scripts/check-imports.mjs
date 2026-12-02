#!/usr/bin/env node
/**
 * Static import check: verifies that every named import in src/ and functions/
 * resolves to an export of the target module, and that every imported path
 * exists. Catches "does not provide an export named X" failures that would
 * otherwise take the whole single-page app down at load time.
 */
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCAN = ["src", "functions"];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) continue;
    if (statSync(full).isDirectory()) walk(full, out);
    else if (name.endsWith(".js") || name.endsWith(".mjs")) out.push(full);
  }
  return out;
}

const EXPORT_RE = [
  /export\s+(?:async\s+)?function\s+\*?\s*([A-Za-z_$][\w$]*)/g,
  /export\s+(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/g,
  /export\s*\{([^}]*)\}/g,
  /export\s+default\b/g
];

function exportsOf(source) {
  const names = new Set();
  for (const re of EXPORT_RE) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(source))) {
      if (m[0].startsWith("export default")) { names.add("default"); continue; }
      if (m[0].startsWith("export {")) {
        for (const part of m[1].split(",")) {
          const piece = part.trim();
          if (!piece) continue;
          const as = piece.split(/\s+as\s+/);
          names.add((as[1] || as[0]).trim());
        }
        continue;
      }
      names.add(m[1]);
    }
  }
  return names;
}

const IMPORT_RE = /import\s+(?:([\w$]+)\s*,\s*)?(?:\{([^}]*)\})?\s*from\s*["']([^"']+)["']|import\s*["']([^"']+)["']/g;
const DYNAMIC_RE = /import\(\s*["']([^"']+)["']\s*\)/g;

let problems = 0;
const exportCache = new Map();
const DECL_RE = /(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g;

/** `export { a, b as c }` must reference an import or a local declaration. */
function checkReexports(file, source, specifiers) {
  const imported = new Set();
  for (const spec of specifiers) {
    for (const part of spec.named.split(",")) {
      const name = part.trim();
      if (!name) continue;
      imported.add(name.split(/\s+as\s+/).pop().trim());
    }
    if (spec.defaultImport) imported.add(spec.defaultImport);
  }
  const declared = new Set([...source.matchAll(DECL_RE)].map(m => m[1]));
  const reExport = /export\s*\{([^}]*)\}(?!\s*from)/g;
  let m;
  while ((m = reExport.exec(source))) {
    for (const part of m[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/)[0].trim();
      if (!name) continue;
      if (!imported.has(name) && !declared.has(name)) {
        console.error(`✗ ${file}: re-exports "${name}" which is neither imported nor declared (line ${source.slice(0, m.index).split("\n").length})`);
        problems++;
      }
    }
  }
}

for (const root of SCAN) {
  const dir = join(ROOT, root);
  if (!existsSync(dir)) continue;
  for (const file of walk(dir)) {
    const source = readFileSync(file, "utf8");
    const specifiers = [];
    let m;
    IMPORT_RE.lastIndex = 0;
    while ((m = IMPORT_RE.exec(source))) specifiers.push({ named: m[2] || "", path: m[3] || m[4], defaultImport: m[1] || "", line: source.slice(0, m.index).split("\n").length });
    DYNAMIC_RE.lastIndex = 0;
    while ((m = DYNAMIC_RE.exec(source))) specifiers.push({ named: "", path: m[1], line: source.slice(0, m.index).split("\n").length });

    checkReexports(file, source, specifiers);
    for (const spec of specifiers) {
      if (!spec.path.startsWith(".")) continue; // bare specifiers are CDN URLs (Firebase SDK)
      const target = resolve(dirname(file), spec.path);
      if (!existsSync(target)) {
        console.error(`✗ ${file}: import of missing file "${spec.path}" (line ${spec.line})`);
        problems++;
        continue;
      }
      if (!spec.named.trim()) continue;
      if (!exportCache.has(target)) exportCache.set(target, exportsOf(readFileSync(target, "utf8")));
      const available = exportCache.get(target);
      for (const part of spec.named.split(",")) {
        const name = part.trim();
        if (!name) continue;
        const local = name.split(/\s+as\s+/)[0].trim();
        if (!available.has(local)) {
          console.error(`✗ ${file}: "${local}" is not exported by ${spec.path} (line ${spec.line})`);
          problems++;
        }
      }
    }
  }
}

if (problems) {
  console.error(`\n${problems} import problem(s) found.`);
  process.exit(1);
}
console.log("All relative imports resolve to existing exports.");
