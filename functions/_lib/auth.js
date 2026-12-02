/**
 * Firebase Authentication verification (server side).
 * Uses the identity toolkit `accounts:lookup` endpoint — the same mechanism the
 * original repository used, so no new secret is required.
 */
import { unauthorized } from "./http.js";

const LOOKUP = "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=";

/** Verify a Firebase ID token and return the user record from Google. */
export async function verifyFirebaseIdToken(idToken, apiKey) {
  if (!idToken) throw unauthorized("Sign in required. Please sign in again.");
  const response = await fetch(LOOKUP + encodeURIComponent(apiKey), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken })
  });
  const data = await readJson(response);
  if (!response.ok || !data.users?.length) {
    const code = data.error?.message || "INVALID_ID_TOKEN";
    throw unauthorized(`Firebase session verification failed (${code}). Sign out and sign in again. Confirm the Firebase project/API key configured in the app is correct.`);
  }
  const user = data.users[0];
  return {
    uid: user.localId,
    email: String(user.email || "").trim().toLowerCase(),
    emailVerified: Boolean(user.emailVerified),
    displayName: user.displayName || "",
    photoUrl: user.photoUrl || "",
    disabled: Boolean(user.disabled),
    createdAt: user.createdAt || ""
  };
}

async function readJson(response) {
  const raw = await response.text();
  try { return raw ? JSON.parse(raw) : {}; }
  catch { return { raw: raw.slice(0, 300) }; }
}
