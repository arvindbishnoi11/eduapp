/** Modal + drawer overlays with focus management and Escape handling. */
import { h, clear, frag } from "./dom.js";
import { icon } from "./icons.js";

const root = () => document.getElementById("modal-root") || document.body;

let activeStack = [];

export function closeModal() {
  const top = activeStack.pop();
  if (top) top();
}

export function closeAllModals() {
  while (activeStack.length) closeModal();
}

/**
 * Footer/body content may be a single node, an array of nodes — the usual shape
 * for form drawers — a document fragment, or a factory receiving `close`.
 * Returns one node (or null) so callers can simply append it.
 */
function contentNodes(content, close) {
  if (content === null || content === undefined || content === false) return null;
  const resolved = typeof content === "function" ? content(close) : content;
  const nodes = [].concat(resolved).flat(Infinity).filter(node => node !== null && node !== undefined && node !== false);
  return nodes.length ? frag(...nodes) : null;
}

/**
 * @param {object} options { title, subtitle, body, footer, size, onClose, dismissible }
 * @returns {{ close, el, body, setBody }}
 */
export function openModal({ title = "", subtitle = "", body = null, footer = null, size = "", onClose = null, dismissible = true } = {}) {
  const card = h("div", { class: `modal-card ${size}`, role: "dialog", "aria-modal": "true", "aria-label": title || "Dialog" });
  const bodyEl = h("div", { class: "modal-body" });
  const head = h("div", { class: "modal-head" },
    h("div", { class: "grow" }, h("h2", { text: title }), subtitle ? h("p", { class: "muted small", text: subtitle }) : null),
    dismissible ? h("button", { class: "modal-close", type: "button", "aria-label": "Close", onclick: () => close() }, icon("x")) : null
  );
  const foot = h("div", { class: "modal-foot" });
  // Footer/body content may be a node, an array of nodes (the usual shape for
  // form drawers) or a factory. `appendChild()` throws on arrays, which used to
  // abort openModal() before the backdrop was mounted — the admin "New" and
  // "Edit" buttons therefore did nothing at all. Normalise through append().
  const fill = (target, content) => {
    const nodes = contentNodes(content, close);
    if (nodes) target.appendChild(nodes);
    return Boolean(nodes);
  };
  card.append(head, bodyEl, foot);
  const backdrop = h("div", { class: "modal-backdrop" }, card);
  const hasFooter = fill(foot, footer);
  foot.classList.toggle("hidden", !hasFooter);
  fill(bodyEl, body);

  const previousFocus = document.activeElement;
  document.body.style.overflow = "hidden";
  root().appendChild(backdrop);
  const focusTarget = card.querySelector("input,select,textarea,button:not(.modal-close)") || card;
  requestAnimationFrame(() => focusTarget.focus?.());

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    const index = activeStack.indexOf(close);
    if (index >= 0) activeStack.splice(index, 1);
    // Unbind here (not in a wrapper) so the stack and the Escape handler keep
    // referring to the same function — this was why Escape never closed a dialog.
    document.removeEventListener("keydown", onKey);
    backdrop.remove();
    if (!activeStack.length) document.body.style.overflow = "";
    previousFocus?.focus?.();
    onClose?.();
  }

  backdrop.addEventListener("mousedown", e => { if (e.target === backdrop && dismissible) close(); });
  const onKey = e => {
    if (e.key !== "Escape" || activeStack[activeStack.length - 1] !== close) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  activeStack.push(close);
  document.addEventListener("keydown", onKey);

  return {
    close,
    el: card,
    body: bodyEl,
    footer: foot,
    setBody(node) { clear(bodyEl); const next = contentNodes(node, close); if (next) bodyEl.appendChild(next); },
    setFooter(node) {
      clear(foot);
      const next = contentNodes(node, close);
      if (next) foot.appendChild(next);
      foot.classList.toggle("hidden", !next);
    }
  };
}

export function openDrawer(options = {}) {
  const modal = openModal({ ...options });
  const backdrop = modal.el.parentElement;
  backdrop.classList.add("drawer-backdrop");
  modal.el.classList.add("drawer-card");
  return modal;
}

/** Promise-based confirm dialog. Resolves true when confirmed. */
export function confirmDialog({ title = "Are you sure?", message = "", confirmText = "Confirm", cancelText = "Cancel", danger = false } = {}) {
  return new Promise(resolve => {
    let settled = false;
    const modal = openModal({
      title,
      size: "narrow",
      body: h("p", { class: "muted", text: message }),
      footer: close => [
        h("button", { class: "btn btn-ghost", type: "button", onclick: () => { settled = true; close(); resolve(false); } }, cancelText),
        h("button", { class: `btn ${danger ? "btn-danger" : "btn-primary"}`, type: "button", onclick: () => { settled = true; close(); resolve(true); } }, confirmText)
      ],
      onClose: () => { if (!settled) resolve(false); }
    });
    void modal;
  });
}

/** Promise-based prompt dialog for a single text value. */
export function promptDialog({ title = "Enter a value", label = "Value", value = "", placeholder = "", type = "text", confirmText = "Save", validate = null } = {}) {
  return new Promise(resolve => {
    let settled = false;
    const input = h("input", { class: "input", type, value, placeholder, id: "prompt-input" });
    const error = h("p", { class: "field-error", "aria-live": "polite" });
    const submit = () => {
      const next = input.value.trim();
      const problem = validate ? validate(next) : null;
      if (problem) { error.textContent = problem; input.focus(); return; }
      settled = true;
      modal.close();
      resolve(next);
    };
    const modal = openModal({
      title,
      size: "narrow",
      body: h("div", { class: "stack gap-8" },
        h("label", { class: "field-label", for: "prompt-input", text: label }),
        input,
        error
      ),
      footer: close => [
        h("button", { class: "btn btn-ghost", type: "button", onclick: () => { settled = true; close(); resolve(null); } }, "Cancel"),
        h("button", { class: "btn btn-primary", type: "button", onclick: submit }, confirmText)
      ],
      onClose: () => { if (!settled) resolve(null); }
    });
    input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); submit(); } });
    requestAnimationFrame(() => { input.focus(); input.select(); });
  });
}
