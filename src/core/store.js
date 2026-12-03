/**
 * Session store: the single client-side source of truth for who is signed in,
 * what role they hold and which platform features are switched on.
 * The server remains authoritative — this only mirrors /api/session.
 */
import { api } from "./api.js";

const listeners = new Set();
export const state = {
  user: null,
  session: null,
  loading: true,
  error: null,
  featureFlags: {},
  homepage: null
};

export function getState() {
  return state;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit() {
  for (const listener of listeners) {
    try { listener(state); } catch (e) { console.error(e); }
  }
}

/**
 * Resolve the server session.
 *
 * On failure the Firebase user is deliberately kept: a signed-in administrator
 * whose backend is misconfigured (missing SHEET_JSON, revoked service account,
 * Sheets API disabled…) must never be treated as "signed out" — that produced a
 * silent bounce to /login, so the admin panel looked completely dead and the
 * only visible advice was "create the database again". `state.error` now carries
 * the real cause and the router renders a recovery screen for it.
 */
export async function loadSession() {
  state.loading = true;
  state.error = null;
  emit();
  try {
    const session = await api.get("/api/session");
    state.session = session;
    state.user = session.user || state.user;
    state.loading = false;
    emit();
    return session;
  } catch (error) {
    state.session = null;
    state.loading = false;
    state.error = error;
    emit();
    throw error;
  }
}

/** Remember who Firebase says is signed in, before/without a server session. */
export function setUser(user) {
  state.user = user
    ? { uid: user.uid, email: user.email || "", name: user.displayName || "" }
    : null;
  emit();
}

export function clearSession() {
  state.user = null;
  state.session = null;
  state.loading = false;
  state.error = null;
  emit();
}

/** Convenience accessors used across the UI. */
export const session = () => state.session;
export const profile = () => state.session?.profile || null;
export const stats = () => state.session?.stats || null;
export const levelInfo = () => state.session?.level || null;
export const permissions = () => state.session?.permissions || [];
export const isAdmin = () => Boolean(state.session?.isAdmin);
export const isSuperAdmin = () => Boolean(state.session?.superAdmin);

export function can(permission) {
  if (!state.session?.isAdmin) return false;
  if (state.session.superAdmin) return true;
  return (state.session.permissions || []).includes(permission);
}

export function featureEnabled(flag) {
  const flags = state.featureFlags || {};
  return flags[flag] !== false;
}

export async function loadFeatureFlags() {
  try {
    const data = await api.get("/api/content/notifications");
    void data;
  } catch { /* non-fatal */ }
}

export async function loadPublicSettings() {
  try {
    const data = await api.get("/api/public/settings");
    state.featureFlags = data.featureFlags || {};
    state.homepage = data.homepage || null;
    emit();
  } catch {
    state.featureFlags = {};
    state.homepage = null;
    emit();
  }
}

export function patchSession(patch) {
  state.session = { ...(state.session || {}), ...patch };
  emit();
}

export function patchProfile(patch) {
  if (!state.session) return;
  state.session = { ...state.session, profile: { ...(state.session.profile || {}), ...patch } };
  emit();
}

export function patchStats(patch) {
  if (!state.session) return;
  const stats = { ...(state.session.stats || {}), ...patch };
  state.session = { ...state.session, stats };
  emit();
}
