/**
 * Regression tests for the admin UI plumbing.
 *
 * The original bug: `openModal()` passed a footer *array* to `appendChild()`,
 * which throws — so `openDrawer()`/`openFormDrawer()` aborted before the overlay
 * was mounted. Every "New …" / "Edit …" button in the admin panel therefore did
 * nothing at all, which is exactly the reported symptom.
 *
 * These tests run the real modules. `window`/`document` are provided by jsdom,
 * which ships as a devDependency. If it is missing, the suite skips cleanly so
 * `npm test` still works in a minimal environment.
 */
import test from "node:test";
import assert from "node:assert/strict";

let JSDOM = null;
try {
  ({ JSDOM } = await import("jsdom"));
} catch {
  JSDOM = null;
}

// The frontend loads the Firebase SDK from a CDN URL; redirect those imports to
// a local stub so the real UI modules can be imported in Node.
if (JSDOM) {
  const { register } = await import("node:module");
  register("./firebase-loader.mjs", import.meta.url);
}

const skip = JSDOM ? false : "jsdom is not installed (npm install) — UI tests skipped";

function setupDom(url = "https://easygame.pages.dev/admin/batches") {
  const dom = new JSDOM(
    `<!doctype html><html><body><div id="app"></div><div id="modal-root"></div><div id="toast-root"></div></body></html>`,
    { url, pretendToBeVisual: true }
  );
  const { window } = dom;
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.location = window.location;
  globalThis.history = window.history;
  globalThis.Node = window.Node;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.requestAnimationFrame = cb => setTimeout(() => cb(Date.now()), 0);
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  globalThis.localStorage = window.localStorage;
  window.scrollTo = () => {};
  window.matchMedia = globalThis.matchMedia;
  return window;
}

const click = (window, el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
const tick = (ms = 15) => new Promise(resolve => setTimeout(resolve, ms));

test("every admin module can be imported by the browser bundle", skip, async () => {
  // A syntax error in any of these would break the whole panel (plain ES
  // modules, no build step). Importing them exercises the real dependency graph.
  setupDom();
  const files = [
    "../src/core/modal.js", "../src/core/backend-status.js", "../src/features/admin/shared.js",
    "../src/features/admin/contentManager.js", "../src/features/admin/assessment.js",
    "../src/features/admin/governance.js", "../src/features/admin/students.js",
    "../src/features/admin/overview.js", "../src/features/admin/feedback.js"
  ];
  for (const file of files) {
    const mod = await import(file);
    assert.ok(Object.keys(mod).length, `${file} exports nothing`);
  }
});

test("drawer footer buttons are rendered and a form can be submitted", skip, async () => {
  setupDom();
  const { openFormDrawer } = await import("../src/features/admin/shared.js");
  let submitted = null;
  openFormDrawer({
    title: "New batch",
    fields: [{ key: "name", label: "Batch name", required: true }],
    onSubmit: async values => { submitted = values; }
  });
  await tick();
  const foot = document.querySelector("#modal-root .modal-foot");
  assert.ok(foot, "the drawer must be mounted");
  assert.equal(foot.classList.contains("hidden"), false, "the footer must be visible");
  const buttons = [...foot.querySelectorAll("button")].map(b => b.textContent.trim());
  assert.deepEqual(buttons, ["Cancel", "Save"], `footer buttons were ${JSON.stringify(buttons)}`);

  const nameInput = document.querySelector("#f-name");
  nameInput.value = "JEE 2027";
  click(globalThis.window, [...foot.querySelectorAll("button")].find(b => b.textContent.includes("Save")));
  await tick(30);
  assert.deepEqual(submitted, { name: "JEE 2027" });
  assert.equal(document.querySelector("#modal-root .modal-card"), null, "the drawer closes after saving");
});

test("a required field blocks submission and shows the reason", skip, async () => {
  setupDom();
  const { openFormDrawer } = await import("../src/features/admin/shared.js");
  let calls = 0;
  openFormDrawer({
    title: "New batch",
    fields: [{ key: "name", label: "Batch name", required: true }],
    onSubmit: async () => { calls += 1; }
  });
  await tick();
  const save = [...document.querySelectorAll("#modal-root .modal-foot button")].find(b => b.textContent.includes("Save"));
  click(globalThis.window, save);
  await tick(20);
  assert.equal(calls, 0, "the server must not be called with invalid input");
  assert.match(document.querySelector("#modal-root .field-error").textContent, /required/i);
});

test("a failing save keeps the drawer open and reports the error inline", skip, async () => {
  setupDom();
  const { openFormDrawer } = await import("../src/features/admin/shared.js");
  openFormDrawer({
    title: "New batch",
    fields: [{ key: "name", label: "Batch name", required: true }],
    values: { name: "Duplicate" },
    onSubmit: async () => { throw new Error("That batch already exists."); }
  });
  await tick();
  const save = [...document.querySelectorAll("#modal-root .modal-foot button")].find(b => b.textContent.includes("Save"));
  click(globalThis.window, save);
  await tick(30);
  assert.ok(document.querySelector("#modal-root .modal-card"), "the drawer stays open so the input is not lost");
  assert.match(document.querySelector("#modal-root .field-error").textContent, /already exists/);
  assert.equal(save.disabled, false, "the admin can retry");
});

test("the admin content page opens its create drawer from the toolbar button", skip, async () => {
  const window = setupDom();
  const store = await import("../src/core/store.js");
  store.state.user = { uid: "u1", email: "admin@example.com" };
  store.state.session = {
    user: { uid: "u1" }, isAdmin: true, superAdmin: true, permissions: [], profile: { name: "Admin" }, stats: {}, featureFlags: {}
  };
  const { api } = await import("../src/core/api.js");
  Object.assign(api, {
    get: async () => ({ items: [{ id: "bat_1", name: "Batch A", status: "draft", accessType: "public" }] }),
    post: async () => ({ id: "new" }),
    put: async () => ({}),
    del: async () => ({})
  });
  const { renderAdminContent } = await import("../src/features/admin/contentManager.js");
  const node = await renderAdminContent({ params: {} }, "batches");
  document.getElementById("app").appendChild(node);
  const create = [...document.querySelectorAll("button")].find(b => /New Batch/i.test(b.textContent));
  assert.ok(create, "the create button must exist");
  click(window, create);
  await tick(20);
  const modal = document.querySelector("#modal-root .modal-card");
  assert.ok(modal, "clicking New must open the form drawer");
  assert.ok(modal.querySelectorAll("input,select,textarea").length > 3, "the form fields are present");
  assert.ok(modal.querySelector(".modal-foot button"), "the footer is rendered");
});
