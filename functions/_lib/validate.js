/**
 * Input validation + sanitisation. Pure functions — no runtime APIs.
 * Every value that reaches the database passes through here.
 */
import { badRequest } from "./http.js";

// eslint-disable-next-line no-control-regex -- intentional: strips C0/DEL control characters from user input
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Trim, strip control characters, collapse whitespace, cap length. */
export function cleanText(value, { max = 2000, fallback = "" } = {}) {
  if (value === null || value === undefined) return fallback;
  const text = String(value).replace(CONTROL_CHARS, "").replace(/[ \t]+/g, " ").trim();
  return text.length > max ? text.slice(0, max) : text;
}

/** Required non-empty string. */
export function requireText(value, field, { min = 1, max = 500 } = {}) {
  const text = cleanText(value, { max });
  if (text.length < min) throw badRequest(`${field} must be at least ${min} characters.`, "VALIDATION");
  return text;
}

export function optionalText(value, field, { max = 500, fallback = "" } = {}) {
  if (value === undefined || value === null || String(value).trim() === "") return fallback;
  return requireText(value, field, { min: 1, max });
}

/** Multiline text (descriptions, instructions, notes). Newlines preserved. */
export function cleanMultiline(value, { max = 8000, fallback = "" } = {}) {
  if (value === null || value === undefined) return fallback;
  const text = String(value)
    .replace(CONTROL_CHARS, "")
    .replace(/\r\n?/g, "\n")
    .split("\n").map(l => l.replace(/[ \t]+/g, " ").trimEnd()).join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text.length > max ? text.slice(0, max) : text;
}

export function oneOf(value, allowed, field, { fallback, required = true } = {}) {
  const raw = String(value ?? "").trim();
  if (!raw) {
    if (fallback !== undefined) return fallback;
    if (required) throw badRequest(`${field} is required.`, "VALIDATION");
    return "";
  }
  const match = allowed.find(a => String(a).toLowerCase() === raw.toLowerCase());
  if (!match) throw badRequest(`${field} must be one of: ${allowed.join(", ")}.`, "VALIDATION");
  return match;
}

export function toNumber(value, field, { min = -Infinity, max = Infinity, integer = false, fallback, required = true } = {}) {
  if (value === undefined || value === null || String(value).trim() === "") {
    if (fallback !== undefined) return fallback;
    if (required) throw badRequest(`${field} is required.`, "VALIDATION");
    return null;
  }
  const n = Number(value);
  if (!Number.isFinite(n)) throw badRequest(`${field} must be a number.`, "VALIDATION");
  if (integer && !Number.isInteger(n)) throw badRequest(`${field} must be a whole number.`, "VALIDATION");
  if (n < min || n > max) throw badRequest(`${field} must be between ${min} and ${max}.`, "VALIDATION");
  return n;
}

export function toBool(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "boolean") return value;
  const raw = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "y", "on"].includes(raw)) return true;
  if (["0", "false", "no", "n", "off"].includes(raw)) return false;
  return fallback;
}

export function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || "").trim());
}

export function requireEmail(value, field = "Email") {
  const email = cleanText(value, { max: 254 }).toLowerCase();
  if (!isEmail(email)) throw badRequest(`${field} must be a valid email address.`, "VALIDATION");
  return email;
}

/** Accepts https/http absolute URLs or safe same-origin relative paths. Rejects javascript:/data:. */
export function safeUrl(value, field = "URL", { required = false, allowRelative = true } = {}) {
  const raw = cleanText(value, { max: 2000 });
  if (!raw) {
    if (required) throw badRequest(`${field} is required.`, "VALIDATION");
    return "";
  }
  if (allowRelative && /^\/(?!\/)[\w\-./?%&=#:@+~]*$/.test(raw)) return raw;
  if (raw.startsWith("//") || /^\s*javascript:/i.test(raw) || /^\s*data:/i.test(raw)) {
    throw badRequest(`${field} is not an allowed link.`, "VALIDATION");
  }
  let parsed;
  try { parsed = new URL(raw); } catch { throw badRequest(`${field} must be a valid URL.`, "VALIDATION"); }
  if (!["http:", "https:"].includes(parsed.protocol)) throw badRequest(`${field} must use http or https.`, "VALIDATION");
  return parsed.toString();
}

/** Internal deep link: `/dashboard`, `/batches/abc`, … Never allows external hosts or scripts. */
export function deepLink(value, field = "Link") {
  const raw = cleanText(value, { max: 400 });
  if (!raw) return "";
  if (!raw.startsWith("/") || raw.startsWith("//")) throw badRequest(`${field} must be an internal path like /dashboard.`, "VALIDATION");
  if (/[\s"'`<>\\]/.test(raw)) throw badRequest(`${field} contains invalid characters.`, "VALIDATION");
  return safeUrl(raw, field, { allowRelative: true });
}

/** Stable identifier: alphanumeric, dash, underscore, 1..64 chars. */
export function safeId(value, field = "ID") {
  const raw = cleanText(value, { max: 64 });
  if (!raw || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(raw)) throw badRequest(`${field} is invalid.`, "VALIDATION");
  return raw;
}

export function optionalId(value, field = "ID") {
  const raw = cleanText(value, { max: 64 });
  return raw ? safeId(raw, field) : "";
}

/** Accepts ISO dates, `YYYY-MM-DD`, `DD/MM/YYYY` and JS-parseable strings. Returns ISO string or "". */
export function cleanDate(value, field = "Date", { required = false } = {}) {
  const raw = cleanText(value, { max: 40 });
  if (!raw) {
    if (required) throw badRequest(`${field} is required.`, "VALIDATION");
    return "";
  }
  let d;
  const isoDay = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (isoDay) d = new Date(`${raw}T00:00:00.000Z`);
  else {
    const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[ ,T]+(\d{1,2}):(\d{2}))?$/.exec(raw);
    if (dmy) {
      const [, dd, mm, yy, hh, mi] = dmy;
      d = new Date(Date.UTC(+yy, +mm - 1, +dd, hh ? +hh : 0, mi ? +mi : 0));
      // Reject impossible calendar dates (e.g. 32/13/2026) instead of rolling over.
      if (d.getUTCDate() !== +dd || d.getUTCMonth() !== +mm - 1 || d.getUTCFullYear() !== +yy) {
        throw badRequest(`${field} must be a valid date (use DD/MM/YYYY or YYYY-MM-DD).`, "VALIDATION");
      }
    } else d = new Date(raw);
  }
  if (Number.isNaN(d.getTime())) throw badRequest(`${field} must be a valid date.`, "VALIDATION");
  return d.toISOString();
}

/** Plain-text HTML escaper for any value rendered into markup. */
export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

const YT_HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtu.be"];

/** Extract a YouTube video id from a URL or bare id. Returns "" when not a video. */
export function youtubeIdFromUrl(input) {
  const raw = cleanText(input, { max: 500 });
  if (!raw) return "";
  if (/^[\w-]{11}$/.test(raw)) return raw;
  let url;
  try { url = new URL(raw.startsWith("http") ? raw : `https://${raw}`); } catch { return ""; }
  if (!YT_HOSTS.includes(url.hostname.toLowerCase())) return "";
  const v = url.searchParams.get("v");
  if (v && /^[\w-]{11}$/.test(v)) return v;
  const parts = url.pathname.split("/").filter(Boolean);
  if (url.hostname.toLowerCase().endsWith("youtu.be") && parts[0] && /^[\w-]{11}$/.test(parts[0])) return parts[0];
  for (const prefix of ["shorts", "embed", "live", "v"]) {
    const i = parts.indexOf(prefix);
    if (i >= 0 && parts[i + 1] && /^[\w-]{11}$/.test(parts[i + 1])) return parts[i + 1];
  }
  return "";
}

/** Extract a YouTube playlist id (PL…, UU…, OL…, FL…, RD…). */
export function youtubePlaylistIdFromUrl(input) {
  const raw = cleanText(input, { max: 500 });
  if (!raw) return "";
  if (/^(PL|UU|OL|FL|RD|LL|EL)[\w-]{10,}$/.test(raw)) return raw;
  let url;
  try { url = new URL(raw.startsWith("http") ? raw : `https://${raw}`); } catch { return ""; }
  if (!YT_HOSTS.includes(url.hostname.toLowerCase())) return "";
  const list = url.searchParams.get("list");
  return list && /^(PL|UU|OL|FL|RD|LL|EL)[\w-]{6,}$/.test(list) ? list : "";
}

/** Extract a YouTube channel id (@handle → "", UC… → id, /channel/UC… → id). */
export function youtubeChannelIdFromUrl(input) {
  const raw = cleanText(input, { max: 500 });
  if (!raw) return "";
  if (/^UC[\w-]{20,}$/.test(raw)) return raw;
  let url;
  try { url = new URL(raw.startsWith("http") ? raw : `https://${raw}`); } catch { return ""; }
  if (!YT_HOSTS.includes(url.hostname.toLowerCase())) return "";
  const parts = url.pathname.split("/").filter(Boolean);
  const i = parts.indexOf("channel");
  if (i >= 0 && /^UC[\w-]{20,}$/.test(parts[i + 1] || "")) return parts[i + 1];
  return "";
}

/** Human readable YouTube duration (PT1H2M3S) → seconds. */
export function isoDurationToSeconds(iso) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(iso || ""));
  if (!m) return 0;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}

/** Generate a stable unique id (prefixed ULID-ish using crypto.randomUUID). */
export function newId(prefix = "") {
  const uuid = (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID().replace(/-/g, "") : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return prefix ? `${prefix}_${uuid.slice(0, 20)}` : uuid;
}

/** Generate a redeemable access code: unambiguous uppercase alphabet. */
export function generateAccessCode(length = 8) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(length);
  (globalThis.crypto || {}).getRandomValues ? crypto.getRandomValues(bytes) : bytes.forEach((_, i) => { bytes[i] = Math.floor(Math.random() * 256); });
  let out = "";
  for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}
