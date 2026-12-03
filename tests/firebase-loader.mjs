/**
 * Test-only module loader hook: the frontend imports the Firebase SDK from a
 * CDN URL, which Node's ESM loader cannot fetch. Redirect those specifiers to a
 * local stub so UI modules can be imported under jsdom in tests.
 */
const STUB = new URL("./firebase-stub.mjs", import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("https://www.gstatic.com/firebasejs/")) {
    return { url: STUB, shortCircuit: true, format: "module" };
  }
  return nextResolve(specifier, context);
}
