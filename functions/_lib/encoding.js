/** Base64url + PEM helpers shared by the Google JWT flow (Workers + Node). */
export function b64url(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export function pemBytes(pem) {
  const body = String(pem || "").replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  if (!body) throw new Error("SHEET_JSON private_key is empty. Add the complete private_key from the service-account JSON.");
  try { return Uint8Array.from(atob(body), c => c.charCodeAt(0)); }
  catch { throw new Error("SHEET_JSON private_key is not valid PEM/base64. Paste the original downloaded service-account JSON without editing it."); }
}
