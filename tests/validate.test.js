import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanText, cleanMultiline, requireText, oneOf, toNumber, toBool, safeUrl, deepLink,
  isEmail, safeId, youtubeIdFromUrl, youtubePlaylistIdFromUrl, youtubeChannelIdFromUrl,
  isoDurationToSeconds, newId, generateAccessCode, cleanDate, escapeHtml
} from "../functions/_lib/validate.js";
import { HttpError } from "../functions/_lib/http.js";

const throws = (fn, code) => assert.throws(fn, e => e instanceof HttpError && (!code || e.code === code));

test("text cleaning strips control characters and caps length", () => {
  assert.equal(cleanText("  hello\u0000\u0007 world  "), "hello world");
  assert.equal(cleanText("a".repeat(50), { max: 10 }), "a".repeat(10));
  assert.equal(cleanText(null), "");
  assert.equal(cleanMultiline("line1\r\nline2\t\t\n\nline3"), "line1\nline2\n\nline3", "paragraph breaks are preserved");
  assert.equal(cleanMultiline("a\n\n\n\n\nb"), "a\n\nb", "runs of blank lines collapse to one paragraph break");
  assert.equal(requireText("ok", "Name").length, 2);
  throws(() => requireText("", "Name"), "VALIDATION");
  throws(() => requireText("x", "Name", { min: 2 }), "VALIDATION");
});

test("enums, numbers and booleans are strictly validated", () => {
  assert.equal(oneOf("jee", ["JEE", "NEET"], "Exam"), "JEE");
  throws(() => oneOf("GATE", ["JEE", "NEET"], "Exam"), "VALIDATION");
  assert.equal(oneOf("", ["JEE"], "Exam", { fallback: "NEET" }), "NEET");
  assert.equal(toNumber("42", "N", { integer: true }), 42);
  throws(() => toNumber("4.2", "N", { integer: true }), "VALIDATION");
  throws(() => toNumber("999", "N", { min: 0, max: 10 }), "VALIDATION");
  assert.equal(toNumber("", "N", { fallback: 7 }), 7);
  assert.equal(toBool("yes"), true);
  assert.equal(toBool("0"), false);
  assert.equal(toBool(undefined, true), true);
});

test("unsafe URLs are rejected", () => {
  assert.equal(safeUrl("https://img.example.com/a.png"), "https://img.example.com/a.png");
  assert.equal(safeUrl("/dashboard"), "/dashboard");
  throws(() => safeUrl("javascript:alert(1)"), "VALIDATION");
  throws(() => safeUrl("data:text/html,<script>"), "VALIDATION");
  throws(() => safeUrl("//evil.com", "Image"), "VALIDATION");
  throws(() => safeUrl("ftp://x", "Image"), "VALIDATION");
  throws(() => safeUrl("not a url", "Image"), "VALIDATION");
});

test("deep links must be internal paths", () => {
  assert.equal(deepLink("/batches/abc_123"), "/batches/abc_123");
  assert.equal(deepLink(""), "");
  throws(() => deepLink("https://evil.com"), "VALIDATION");
  throws(() => deepLink("//evil.com"), "VALIDATION");
  throws(() => deepLink("/dashboard\" onload=\"x"), "VALIDATION");
});

test("emails and ids are validated", () => {
  assert.equal(isEmail("student@example.com"), true);
  assert.equal(isEmail("nope"), false);
  assert.equal(safeId("bat_abc123"), "bat_abc123");
  throws(() => safeId("../etc/passwd"), "VALIDATION");
  throws(() => safeId(""), "VALIDATION");
});

test("YouTube ids are extracted from every URL shape", () => {
  assert.equal(youtubeIdFromUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(youtubeIdFromUrl("https://youtu.be/dQw4w9WgXcQ?t=42"), "dQw4w9WgXcQ");
  assert.equal(youtubeIdFromUrl("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(youtubeIdFromUrl("https://www.youtube.com/embed/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(youtubeIdFromUrl("https://m.youtube.com/live/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(youtubeIdFromUrl("dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(youtubeIdFromUrl("https://vimeo.com/12345"), "");
  assert.equal(youtubeIdFromUrl("https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf"), "");
});

test("playlist and channel ids are detected", () => {
  assert.equal(youtubePlaylistIdFromUrl("https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf"), "PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf");
  assert.equal(youtubePlaylistIdFromUrl("https://www.youtube.com/watch?v=x&list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf"), "PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf");
  assert.equal(youtubePlaylistIdFromUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "");
  assert.equal(youtubeChannelIdFromUrl("https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw"), "UC_x5XG1OV2P6uZZ5FSM9Ttw");
  assert.equal(youtubeChannelIdFromUrl("https://www.youtube.com/@somehandle"), "");
});

test("durations, ids and codes", () => {
  assert.equal(isoDurationToSeconds("PT1H2M3S"), 3723);
  assert.equal(isoDurationToSeconds("PT45S"), 45);
  assert.equal(isoDurationToSeconds(""), 0);
  assert.equal(isoDurationToSeconds("garbage"), 0);
  assert.match(newId("lec"), /^lec_[0-9a-f]{20}$/);
  assert.notEqual(newId("x"), newId("x"));
  for (let i = 0; i < 50; i++) {
    const code = generateAccessCode(8);
    assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/);
  }
});

test("dates accept several human formats", () => {
  assert.equal(cleanDate("2026-05-10"), "2026-05-10T00:00:00.000Z");
  assert.equal(cleanDate("10/05/2026"), "2026-05-10T00:00:00.000Z");
  assert.equal(cleanDate("2026-05-10T09:30:00Z"), "2026-05-10T09:30:00.000Z");
  assert.equal(cleanDate(""), "");
  throws(() => cleanDate("32/13/2026"), "VALIDATION");
});

test("html escaping neutralises markup", () => {
  assert.equal(escapeHtml('<img src=x onerror="alert(1)">'), "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  assert.equal(escapeHtml(null), "");
});
