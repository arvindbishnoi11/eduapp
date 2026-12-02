/**
 * Parse every source file with Node's ESM parser. Catches syntax errors in the
 * frontend modules (which have no build step) and in the Pages Functions.
 */
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const ROOTS = ["src", "functions", "tests", "scripts"];

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith(".js") || full.endsWith(".mjs")) out.push(full);
  }
  return out;
}

const files = ROOTS.flatMap(root => {
  try { return walk(root); } catch { return []; }
});

let failed = 0;
for (const file of files) {
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
  } catch (error) {
    failed++;
    console.error(`✗ ${file}`);
    console.error(String(error.stderr || error.message).split("\n").slice(0, 6).join("\n"));
  }
}

console.log(`${files.length - failed}/${files.length} files parsed cleanly.`);
process.exit(failed ? 1 : 0);
