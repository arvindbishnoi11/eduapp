/**
 * API client. Every call carries the Firebase ID token; the server re-verifies it
 * and authorises the action. The client never decides permissions.
 */
import { idToken } from "./auth.js";

export class ApiError extends Error {
  constructor(message, { status = 0, code = "", extra = {} } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    Object.assign(this, extra);
  }
}

function buildUrl(path, query) {
  const url = new URL(path, location.origin);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === "") continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

/**
 * Public entry point: retries once with a freshly minted Firebase token when the
 * server answers 401 (expired ID token). Without this, an admin who left the tab
 * open saw "Sign in required" on every action until a manual reload.
 */
async function request(path, options = {}) {
  try {
    return await cachedRequest(path, options);
  } catch (error) {
    if (options.retried || error?.status !== 401) throw error;
    const fresh = await idToken(true).catch(() => "");
    if (!fresh) throw error;
    getCache.clear();
    inflight.clear();
    return cachedRequest(path, { ...options, retried: true });
  }
}

async function cachedRequest(path, { method = "GET", body, query, signal } = {}) {
  const url = buildUrl(path, query);
  const token = await idToken();
  const cacheKey = method === "GET" ? `${url}::${token || "anonymous"}` : "";
  if (cacheKey) {
    const cached = getCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.data;
    const active = inflight.get(cacheKey);
    if (active) return active;
  }
  const operation = performRequest(path, { method, body, query, signal, token });
  if (cacheKey) {
    inflight.set(cacheKey, operation);
    try {
      const data = await operation;
      getCache.set(cacheKey, { data, expiresAt: Date.now() + GET_CACHE_TTL_MS });
      return data;
    } finally {
      if (inflight.get(cacheKey) === operation) inflight.delete(cacheKey);
    }
  }
  return operation;
}

async function performRequest(path, { method = "GET", body, query, signal, token: suppliedToken } = {}) {
  const token = suppliedToken ?? await idToken();
  const headers = { accept: "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";

  let response;
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
      cache: "no-store"
    });
  } catch (e) {
    if (e.name === "AbortError") throw e;
    throw new ApiError("Network error. Check your connection and try again.", { code: "NETWORK" });
  }

  let data = null;
  const text = await response.text();
  try { data = text ? JSON.parse(text) : {}; }
  catch { data = { error: "The server returned an unreadable response." }; }

  if (!response.ok || data?.ok === false) {
    throw new ApiError(data?.error || `Request failed (${response.status}).`, {
      status: response.status,
      code: data?.code || "",
      extra: data || {}
    });
  }
  return data;
}

export const api = {
  get: (path, query, options) => request(path, { ...options, method: "GET", query }),
  post: (path, body, options) => { invalidateReads(); return request(path, { ...options, method: "POST", body }); },
  put: (path, body, options) => { invalidateReads(); return request(path, { ...options, method: "PUT", body }); },
  del: (path, query, options) => { invalidateReads(); return request(path, { ...options, method: "DELETE", query }); },

  /** GET with an in-flight de-duplication guard for list endpoints. */
  async cached(key, path, query) {
    const hit = inflight.get(key);
    if (hit) return hit;
    const promise = request(path, { method: "GET", query }).finally(() => inflight.delete(key));
    inflight.set(key, promise);
    return promise;
  }
};

const inflight = new Map();
const getCache = new Map();
const GET_CACHE_TTL_MS = 15000;

/** A write must invalidate both cached and in-flight reads, or the UI can show
 *  pre-write data right after a successful save. */
function invalidateReads() {
  getCache.clear();
  inflight.clear();
}

export function isAuthError(error) {
  return error?.code === "AUTH_REQUIRED" || error?.status === 401;
}
