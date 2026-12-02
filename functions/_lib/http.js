/**
 * HTTP helpers shared by every Pages Function.
 * Responses always carry security headers and never leak stack traces.
 */

export class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const badRequest = (message, code = "BAD_REQUEST", extra) => new HttpError(400, code, message, extra);
export const unauthorized = (message = "Sign in required.", code = "AUTH_REQUIRED") => new HttpError(401, code, message);
export const forbidden = (message = "You do not have permission to do that.", code = "FORBIDDEN") => new HttpError(403, code, message);
export const notFound = (message = "Not found.", code = "NOT_FOUND") => new HttpError(404, code, message);
export const conflict = (message, code = "CONFLICT") => new HttpError(409, code, message);
export const tooMany = (message = "Too many requests. Please slow down.", code = "RATE_LIMITED") => new HttpError(429, code, message);

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "SAMEORIGIN",
  "referrer-policy": "strict-origin-when-cross-origin",
  "cache-control": "no-store"
};

/** Build a JSON response. Errors are normalised so callers get {ok:false, code, error}. */
export function json(data, init = {}) {
  const status = init.status || 200;
  const headers = { "content-type": "application/json; charset=utf-8", ...SECURITY_HEADERS, ...(init.headers || {}) };
  return new Response(JSON.stringify(data), { status, headers });
}

export function ok(payload = {}, init = {}) {
  return json({ ok: true, ...payload }, init);
}

export function errorResponse(error) {
  const sheetsError = error?.name === "SheetsApiError";
  const status = error instanceof HttpError ? error.status : (sheetsError ? 502 : 500);
  const code = error instanceof HttpError ? error.code : (sheetsError ? "SHEETS_API_ERROR" : "INTERNAL_ERROR");
  const message = error instanceof HttpError || sheetsError
    ? (error.message || "Request failed.")
    : "The server could not complete this request. Please try again.";
  if (status >= 500) console.error("EasyGame API error", { code, message: error.message, stack: error.stack });
  return json({ ok: false, code, error: message, ...(error.extra || {}), ...(sheetsError ? { hint: error.hint || "" } : {}) }, { status });
}

const MAX_BODY_BYTES = 512 * 1024;

/** Parse a JSON request body with a hard size cap. */
export async function readJsonBody(request) {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > MAX_BODY_BYTES) throw badRequest("Request body is too large.", "BODY_TOO_LARGE");
  const text = await request.text();
  if (!text) return {};
  if (text.length > MAX_BODY_BYTES) throw badRequest("Request body is too large.", "BODY_TOO_LARGE");
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw badRequest("Request body must be a JSON object.", "INVALID_BODY");
    }
    return parsed;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw badRequest("Request body is not valid JSON.", "INVALID_JSON");
  }
}

export function methodNotAllowed(allowed) {
  return json(
    { ok: false, code: "METHOD_NOT_ALLOWED", error: `Use ${allowed.join(", ")}.` },
    { status: 405, headers: { allow: allowed.join(", ") } }
  );
}

/** Extract the Firebase ID token from an `Authorization: Bearer …` header. */
export function bearerToken(request) {
  const header = request.headers.get("authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

export function clientIp(request) {
  const cf = request.cf;
  return (cf && cf.country) || "";
}
