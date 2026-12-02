/** Toast notifications. */
import { icon } from "./icons.js";

let root = null;

function ensureRoot() {
  if (!root) root = document.getElementById("toast-root");
  return root;
}

const ICONS = { success: "check", error: "alert", info: "info", warning: "alert" };

export function toast(message, { type = "info", title = "", duration = 5200 } = {}) {
  const host = ensureRoot();
  if (!host) return () => {};
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.setAttribute("role", type === "error" ? "alert" : "status");
  el.innerHTML = `
    <span aria-hidden="true">${iconHtmlSafe(ICONS[type] || "info")}</span>
    <div class="grow">${title ? `<b>${escapeHtml(title)}</b>` : ""}<span>${escapeHtml(message)}</span></div>
    <button class="modal-close" style="width:26px;height:26px" aria-label="Dismiss">${iconHtmlSafe("x")}</button>`;
  let timer = setTimeout(dismiss, duration);
  function dismiss() {
    clearTimeout(timer);
    el.classList.add("leaving");
    setTimeout(() => el.remove(), 260);
  }
  el.querySelector("button").addEventListener("click", dismiss);
  host.appendChild(el);
  while (host.children.length > 4) host.firstElementChild.remove();
  return dismiss;
}

toast.success = (message, options) => toast(message, { ...options, type: "success" });
toast.error = (message, options) => toast(message, { ...options, type: "error", duration: 7000 });
toast.info = (message, options) => toast(message, { ...options, type: "info" });
toast.warning = (message, options) => toast(message, { ...options, type: "warning" });

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

function iconHtmlSafe(name) {
  const span = document.createElement("span");
  span.appendChild(icon(name, { size: 18 }));
  return span.innerHTML;
}
