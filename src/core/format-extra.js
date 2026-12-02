/** Shared UI building blocks used by every page. */
import { h } from "./dom.js";
import { icon } from "./icons.js";

export function card(className = "", ...children) {
  return h("div", { class: `card ${className}`.trim() }, ...children);
}

export function pageHead({ eyebrow = "", title, subtitle = "", actions = null }) {
  return h("div", { class: "page-head" },
    h("div", { class: "grow" },
      eyebrow ? h("span", { class: "eyebrow", text: eyebrow }) : null,
      h("h1", { text: title }),
      subtitle ? h("p", { text: subtitle }) : null
    ),
    actions ? h("div", { class: "page-head-actions" }, actions) : null
  );
}

export function badge(text, tone = "", { dot = false } = {}) {
  const el = h("span", { class: `badge ${tone ? `badge-${tone}` : ""}`.trim() });
  if (dot) el.appendChild(h("i", { class: "dot" }));
  el.appendChild(document.createTextNode(String(text)));
  return el;
}

export function statCard({ label, value, sub = "", iconName = "activity", tone = "" }) {
  const valueEl = h("strong", { text: "—" });
  valueEl.dataset.counter = "1";
  valueEl.dataset.target = String(value ?? "—");
  return h("article", { class: `card stat-card ${tone}` },
    h("div", { class: "stat-top" },
      h("small", { text: label }),
      h("span", { class: "stat-icon" }, icon(iconName, { size: 16 }))
    ),
    valueEl,
    sub ? h("span", { class: "stat-sub", text: sub }) : null
  );
}

export function emptyState({ title, message = "", iconName = "sparkle", action = null, error = false }) {
  const el = h("div", { class: `empty ${error ? "empty-error" : ""}`.trim() },
    h("div", { class: "empty-icon" }, icon(iconName, { size: 22 })),
    h("b", { text: title }),
    message ? h("p", { text: message }) : null
  );
  if (action) el.appendChild(action);
  return el;
}

export function skeleton(lines = 3, width = "w-80") {
  const el = h("div", { class: "skeleton", "aria-hidden": "true" });
  for (let i = 0; i < lines; i++) el.appendChild(h("div", { class: `sk-line ${i === lines - 1 ? "w-40" : width}` }));
  return el;
}

export function skeletonCards(count = 4) {
  const grid = h("div", { class: "skeleton-grid", "aria-busy": "true", "aria-label": "Loading" });
  for (let i = 0; i < count; i++) grid.appendChild(h("div", { class: "skeleton sk-card" }));
  return grid;
}

export function progressBar(value, { tone = "", thick = false, thin = false } = {}) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  return h("div", { class: `progress ${tone} ${thick ? "thick" : ""} ${thin ? "thin" : ""}`.trim() },
    h("span", { style: `width:${pct}%`, role: "progressbar", "aria-valuenow": Math.round(pct), "aria-valuemin": "0", "aria-valuemax": "100" })
  );
}

export function avatar(name, { size = 40, soft = false, ring = false } = {}) {
  const initialsOf = value => {
    const parts = String(value || "S").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "S";
    return (parts.length === 1 ? parts[0].charAt(0) : parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  };
  return h("div", {
    class: `avatar ${soft ? "avatar-soft" : ""} ${ring ? "avatar-ring" : ""}`.trim(),
    style: `--size:${size}px`,
    "aria-hidden": "true",
    text: initialsOf(name)
  });
}

export function thumbnail(src, { alt = "", fallbackIcon = "video" } = {}) {
  if (!src) return h("div", { class: "thumb-fallback" }, icon(fallbackIcon, { size: 26 }));
  const img = h("img", { src, alt, loading: "lazy", decoding: "async" });
  img.addEventListener("error", () => {
    img.replaceWith(h("div", { class: "thumb-fallback" }, icon(fallbackIcon, { size: 26 })));
  });
  return img;
}

export function tabs(items, { selected = 0, onChange, underline = false } = {}) {
  const el = h("div", { class: `tabs ${underline ? "tab-underline" : ""}`.trim(), role: "tablist" });
  items.forEach((item, index) => {
    const button = h("button", {
      class: "tab", type: "button", role: "tab",
      "aria-selected": index === selected ? "true" : "false",
      onclick: () => {
        el.querySelectorAll(".tab").forEach((tab, i) => tab.setAttribute("aria-selected", i === index ? "true" : "false"));
        onChange?.(item, index);
      }
    }, typeof item === "string" ? item : item.label);
    el.appendChild(button);
  });
  return el;
}

export function dataTable({ columns, rows, empty = "Nothing here yet.", onRowClick = null }) {
  if (!rows.length) return emptyState({ title: empty, iconName: "list" });
  const table = h("table", { class: "table" });
  const thead = h("thead", null, h("tr", null, ...columns.map(col => h("th", { scope: "col", text: col.label }))));
  const tbody = h("tbody");
  rows.forEach(row => {
    const tr = h("tr", null, ...columns.map(col => {
      const td = h("td");
      const value = typeof col.render === "function" ? col.render(row) : row[col.key];
      if (value instanceof Node) td.appendChild(value);
      else td.textContent = value === null || value === undefined || value === "" ? "—" : String(value);
      if (col.numeric) td.classList.add("num");
      return td;
    }));
    if (onRowClick) {
      tr.style.cursor = "pointer";
      tr.addEventListener("click", () => onRowClick(row));
    }
    tbody.appendChild(tr);
  });
  table.append(thead, tbody);
  return h("div", { class: "table-wrap" }, table);
}

export function field({ label, hint = "", error = "", input, id = "" }) {
  if (id && input) input.id = id;
  return h("div", { class: "field" },
    label ? h("label", { for: id || undefined, text: label }) : null,
    input,
    hint && !error ? h("span", { class: "field-hint", text: hint }) : null,
    error ? h("span", { class: "field-error", text: error, role: "alert" }) : null
  );
}

export function sectionHead({ title, subtitle = "", action = null }) {
  return h("div", { class: "section-head" },
    h("div", null, h("h2", { text: title }), subtitle ? h("p", { text: subtitle }) : null),
    action
  );
}

export function alertBox(message, { tone = "info", title = "" } = {}) {
  const map = { info: "info", warn: "alert", danger: "alert", success: "check" };
  return h("div", { class: `alert alert-${tone}`.trim(), role: tone === "danger" ? "alert" : "status" },
    icon(map[tone] || "info", { size: 18 }),
    h("div", { class: "grow" }, title ? h("b", { text: title }) : null, h("div", { text: message }))
  );
}

export function keyValue(pairs) {
  const dl = h("dl", { class: "stack gap-8", style: "margin:0" });
  for (const [key, value] of pairs) {
    dl.appendChild(h("div", { class: "row between gap-12", style: "font-size:.86rem" },
      h("dt", { class: "muted", text: key }),
      h("dd", { style: "margin:0;text-align:right", text: value })
    ));
  }
  return dl;
}

export function spinner(label = "Loading…") {
  return h("div", { class: "row center gap-12 muted small", role: "status" },
    h("span", { class: "skeleton", style: "width:16px;height:16px;border-radius:50%" }),
    label
  );
}
