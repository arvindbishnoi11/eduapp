/** Shared admin UI: declarative forms, drawers, confirmations. */
import { h, clear } from "../../core/dom.js";
import { icon } from "../../core/icons.js";
import { openDrawer, openModal, confirmDialog } from "../../core/modal.js";
import { toast } from "../../core/toast.js";
import { badge, dataTable, emptyState, pageHead } from "../../core/format-extra.js";
import { can } from "../../core/store.js";

export { pageHead, badge, dataTable, emptyState, icon, h, clear };

/** Build a form element from declarative field definitions. */
export function buildForm(fields, values = {}) {
  const inputs = {};
  const form = h("form", { class: "form-grid", novalidate: false });

  for (const field of fields) {
    const value = values[field.key] ?? field.default ?? "";
    let input;
    switch (field.type) {
      case "textarea":
        input = h("textarea", { class: "textarea", id: `f-${field.key}`, maxlength: field.max || 8000, placeholder: field.placeholder || "" }, value);
        break;
      case "select":
        input = h("select", { class: "select", id: `f-${field.key}` },
          ...(field.required ? [] : [h("option", { value: "", text: field.placeholder || "— none —" })]),
          ...(field.options || []).map(option => {
            const optValue = option.value ?? option;
            const optLabel = option.label ?? option;
            return h("option", { value: String(optValue), text: String(optLabel), selected: String(value) === String(optValue) });
          })
        );
        break;
      case "checkbox":
        input = h("input", { type: "checkbox", id: `f-${field.key}`, checked: Boolean(value) });
        break;
      case "number":
        input = h("input", { class: "input", type: "number", id: `f-${field.key}`, value: value === "" || value === null || value === undefined ? "" : String(value), min: field.min ?? "", max: field.max ?? "", step: field.step || "1", placeholder: field.placeholder || "" });
        break;
      case "datetime":
        input = h("input", { class: "input", type: "datetime-local", id: `f-${field.key}`, value: toLocalInput(value) });
        break;
      case "date":
        input = h("input", { class: "input", type: "date", id: `f-${field.key}`, value: value ? String(value).slice(0, 10) : "" });
        break;
      case "url":
        input = h("input", { class: "input", type: "url", id: `f-${field.key}`, value: String(value), placeholder: field.placeholder || "https://…", inputmode: "url" });
        break;
      default:
        input = h("input", { class: "input", type: field.type || "text", id: `f-${field.key}`, value: String(value ?? ""), maxlength: field.max || 500, placeholder: field.placeholder || "", required: Boolean(field.required) });
    }
    if (field.required && field.type !== "checkbox") input.required = true;
    inputs[field.key] = input;

    const wrapper = h("div", { class: `field ${field.span === 2 ? "span-2" : ""}`.trim() },
      field.type === "checkbox"
        ? h("label", { class: "checkbox-row" }, input, h("span", { text: field.label }))
        : h("label", { for: `f-${field.key}`, text: field.label + (field.required ? " *" : "") }),
      field.type === "checkbox" ? null : input,
      field.hint ? h("span", { class: "field-hint", text: field.hint }) : null
    );
    form.appendChild(wrapper);
  }

  function toLocalInput(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const pad = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function fromLocalInput(raw) {
    if (!raw) return "";
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? "" : d.toISOString();
  }

  return {
    el: form,
    inputs,
    getValue(key) {
      const field = fields.find(f => f.key === key);
      const input = inputs[key];
      if (!input) return undefined;
      if (field.type === "checkbox") return input.checked;
      if (field.type === "datetime") return fromLocalInput(input.value);
      if (field.type === "number") return input.value === "" ? "" : Number(input.value);
      return input.value;
    },
    getValues() {
      const out = {};
      for (const field of fields) out[field.key] = this.getValue(field.key);
      return out;
    },
    validate() {
      for (const field of fields) {
        if (!field.required) continue;
        const value = this.getValue(field.key);
        if (value === "" || value === null || value === undefined) return `${field.label} is required.`;
      }
      return null;
    }
  };
}

/** Open a drawer with a form for create/edit. */
export function openFormDrawer({ title, subtitle = "", fields, values = {}, submitLabel = "Save", onSubmit, wide = false }) {
  const form = buildForm(fields, values);
  const errorEl = h("p", { class: "field-error", role: "alert", style: "min-height:1.1em;margin:0" });
  const submit = h("button", { class: "btn btn-primary", type: "button" }, submitLabel, icon("check"));

  const drawer = openDrawer({
    title,
    subtitle,
    size: wide ? "wide" : "",
    body: h("div", { class: "stack gap-12" }, form.el, errorEl),
    footer: () => [h("button", { class: "btn btn-ghost", type: "button", onclick: () => drawer.close() }, "Cancel"), submit]
  });

  let saving = false;
  const save = async () => {
    if (saving) return;
    const problem = form.validate();
    if (problem) {
      errorEl.textContent = problem;
      // Focus the first invalid control so the message is never off-screen.
      const firstInvalid = form.el.querySelector("[required]:invalid") || form.el.querySelector("input,select,textarea");
      firstInvalid?.focus?.();
      return;
    }
    errorEl.textContent = "";
    saving = true;
    submit.disabled = true;
    submit.textContent = "Saving…";
    try {
      await onSubmit(form.getValues(), form);
      drawer.close();
    } catch (error) {
      errorEl.textContent = error?.message || "Could not save. Please try again.";
      saving = false;
      submit.disabled = false;
      clear(submit);
      submit.append(document.createTextNode(`${submitLabel} `), icon("check"));
    }
  };
  submit.addEventListener("click", save);
  // Enter inside a single-line field submits the form instead of reloading the page.
  form.el.addEventListener("submit", event => { event.preventDefault(); save(); });
  form.el.addEventListener("keydown", event => {
    if (event.key === "Enter" && event.target?.tagName === "INPUT") { event.preventDefault(); save(); }
  });

  return drawer;
}

export async function removeWithConfirm({ message, onConfirm, confirmText = "Delete" }) {
  const confirmed = await confirmDialog({ title: "Delete this record?", message, confirmText, danger: true });
  if (!confirmed) return false;
  try {
    await onConfirm();
    toast.success("Deleted.");
    return true;
  } catch (error) {
    toast.error(error.message);
    return false;
  }
}

/**
 * Standard admin page scaffold with search + filters + table.
 *
 * Tables are paginated and rows are indexed for search once (not on every
 * keystroke), so a 200-row directory stays responsive while typing.
 */
export function adminTablePage({
  title, subtitle, searchPlaceholder = "Search…", filters = [], actions = [],
  columns, rows, onRowClick, emptyTitle = "Nothing here yet", emptyMessage = "",
  pageSize = 25
}) {
  const toolbarEl = h("div", { class: "toolbar" });
  const search = h("input", { class: "input", type: "search", placeholder: searchPlaceholder, "aria-label": searchPlaceholder });
  toolbarEl.appendChild(h("div", { class: "search" }, icon("search"), search));

  const filterState = {};
  for (const filter of filters) {
    const select = h("select", { class: "select filter-select", "aria-label": filter.label },
      h("option", { value: "", text: filter.label }),
      ...(filter.options || []).map(option => h("option", { value: option.value ?? option, text: option.label ?? option }))
    );
    select.addEventListener("change", () => { filterState[filter.key] = select.value; cursor = 0; redraw(); });
    toolbarEl.appendChild(select);
  }
  for (const action of actions) toolbarEl.appendChild(action);

  const body = h("div");
  const footer = h("div", { class: "table-foot hidden" });
  const page = h("div", { class: "stack gap-16" }, pageHead({ eyebrow: "Administration", title, subtitle }), toolbarEl, body, footer);

  const searchIndex = new WeakMap();
  let cursor = 0;

  function haystack(row) {
    let text = searchIndex.get(row);
    if (text === undefined) {
      text = Object.values(row).map(value => {
        if (value === null || value === undefined) return "";
        if (typeof value === "object") { try { return JSON.stringify(value); } catch { return ""; } }
        return String(value);
      }).join(" ").toLowerCase();
      searchIndex.set(row, text);
    }
    return text;
  }

  function visibleRows() {
    let list = typeof rows === "function" ? rows() : rows;
    const term = search.value.trim().toLowerCase();
    if (term) list = list.filter(row => haystack(row).includes(term));
    for (const [key, value] of Object.entries(filterState)) {
      if (value) list = list.filter(row => String(row[key] ?? "").toLowerCase() === String(value).toLowerCase());
    }
    return list;
  }

  function redraw() {
    const list = visibleRows();
    clear(body);
    clear(footer);
    if (!list.length) {
      footer.classList.add("hidden");
      body.appendChild(emptyState({ title: emptyTitle, message: emptyMessage, iconName: "list" }));
      return;
    }
    const pages = Math.max(1, Math.ceil(list.length / pageSize));
    if (cursor >= pages) cursor = pages - 1;
    if (cursor < 0) cursor = 0;
    const slice = list.slice(cursor * pageSize, cursor * pageSize + pageSize);
    body.appendChild(dataTable({ columns, rows: slice, onRowClick }));

    if (list.length > pageSize) {
      footer.classList.remove("hidden");
      footer.append(
        h("span", { class: "tiny muted", text: `Showing ${cursor * pageSize + 1}–${cursor * pageSize + slice.length} of ${list.length}` }),
        h("div", { class: "row gap-8" },
          h("button", { class: "btn btn-ghost btn-sm", type: "button", disabled: cursor === 0, onclick: () => { cursor--; redraw(); } }, icon("chevron-left", { size: 15 }), "Prev"),
          h("span", { class: "tiny muted", text: `Page ${cursor + 1} / ${pages}` }),
          h("button", { class: "btn btn-ghost btn-sm", type: "button", disabled: cursor >= pages - 1, onclick: () => { cursor++; redraw(); } }, "Next", icon("chevron-right", { size: 15 }))
        )
      );
    } else {
      footer.classList.add("hidden");
    }
  }

  let timer;
  search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => { cursor = 0; redraw(); }, 160);
  });
  redraw();
  page.redraw = redraw;
  page.setRows = next => { rows = next; cursor = 0; redraw(); };
  return page;
}

export function actionButton(label, iconName, onClick, tone = "btn-soft") {
  return h("button", { class: `btn btn-sm ${tone}`, type: "button", onclick: onClick }, icon(iconName, { size: 15 }), label);
}

/**
 * Run an async action at most once at a time: disables the button while it runs
 * and re-enables it on failure. Prevents the double-click / double-POST that
 * created duplicate batches, tests and notifications (and the duplicate rows an
 * admin then had to clean up by hand).
 */
export function once(button, action) {
  let running = false;
  return async (...args) => {
    if (running) return undefined;
    running = true;
    const wasDisabled = button?.disabled;
    if (button) { button.disabled = true; button.setAttribute("aria-busy", "true"); }
    try {
      return await action(...args);
    } finally {
      running = false;
      if (button) { button.disabled = Boolean(wasDisabled); button.removeAttribute("aria-busy"); }
    }
  };
}

/** Human-friendly singular for buttons and titles ("Batches" → "Batch"). */
export function singular(word) {
  const text = String(word || "").trim();
  if (/ies$/i.test(text)) return `${text.slice(0, -3)}y`;
  if (/ches$/i.test(text)) return text.slice(0, -2);
  if (/s$/i.test(text)) return text.slice(0, -1);
  return text;
}

export { can, openModal, toast };
