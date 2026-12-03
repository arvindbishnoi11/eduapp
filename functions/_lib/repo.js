/**
 * Repository layer: typed CRUD over Google Sheets tabs.
 *
 * Every collection is one tab; every record has a stable `ID`. Writes are
 * buffered per request and flushed as a single batched API call, which keeps
 * Google API quota usage low and makes a request behave like a transaction.
 *
 * Reads are cached per isolate for a few seconds and invalidated on write, so a
 * dashboard render never re-downloads the whole spreadsheet.
 */
import { TABS, TAB_NAMES, schemaPlan, rowsToObjects, objectToRow, rowRange, normKey } from "./sheetmap.js";
import { newId } from "./validate.js";

const CACHE_TTL_MS = 15_000;
const SCHEMA_TTL_MS = 5 * 60_000;
const READ_RANGE = "A:AZ";
const isolates = new Map(); // sheetId -> { rows: Map(tab -> {at, rows}), schema: {at} }

function cacheFor(sheetId) {
  if (!isolates.has(sheetId)) isolates.set(sheetId, { rows: new Map(), schema: null, schemaPromise: null, pendingReads: new Map() });
  return isolates.get(sheetId);
}

export function invalidate(sheetId, tab) {
  const cache = isolates.get(sheetId);
  if (!cache) return;
  if (tab) cache.rows.delete(tab); else cache.rows.clear();
  cache.schema = null;
}

export class Repo {
  constructor(client, sheetId) {
    this.client = client;
    this.sheetId = sheetId;
    this.cache = cacheFor(sheetId);
    this.pendingInserts = new Map();
    this.pendingUpdates = new Map(); // `${tab}:${id}` -> {rowIndex, values}
    this.pendingDeletes = new Map();
  }

  /** Create missing tabs + append missing header columns. Never overwrites data. */
  async ensureSchema(options = {}) {
    if (this.cache.schemaPromise) return this.cache.schemaPromise;
    const promise = this._ensureSchema(options);
    this.cache.schemaPromise = promise;
    try { return await promise; }
    finally { if (this.cache.schemaPromise === promise) this.cache.schemaPromise = null; }
  }

  async _ensureSchema({ force = false } = {}) {
    const cached = this.cache.schema;
    if (!force && cached && Date.now() - cached.at < SCHEMA_TTL_MS) return cached.plan;
    const meta = await this.client.meta("sheets.properties(title)");
    const existingTabs = (meta.sheets || []).map(s => s.properties.title);
    const headers = {};
    // Read the full header row so writes follow the actual user column order.
    await Promise.all(TAB_NAMES.filter(tab => existingTabs.includes(tab)).map(async tab => {
      try { headers[tab] = (await this.client.values(rowRange(tab, 1, 52)))[0] || []; }
      catch { headers[tab] = []; }
    }));
    const plan = schemaPlan(existingTabs, headers);
    plan.headers = {};
    for (const [tab, canonical] of Object.entries(TABS)) {
      if (!existingTabs.includes(tab)) {
        plan.headers[tab] = [...canonical];
        continue;
      }
      const current = (headers[tab] || []).map(h => String(h ?? "").trim());
      while (current.length && !current[current.length - 1]) current.pop();
      const missing = plan.addColumns.find(item => item.title === tab)?.missing || [];
      plan.headers[tab] = [...current, ...missing];
    }
    // Creating 25 tabs is the very first thing that happens on a fresh
    // spreadsheet. `addSheet` rejects the WHOLE batch if a single tab name is
    // unacceptable to Google or already exists (a race with another isolate), so
    // one bad tab used to abort bootstrap on every request and the app could
    // never recover without "recreating the database". Add them one by one and
    // keep going, ignoring only "already exists".
    plan.failedTabs = [];
    for (const tab of plan.addTabs) {
      try {
        await this.client.batchUpdate({ requests: [{ addSheet: { properties: { title: tab.title } } }] });
      } catch (error) {
        const message = String(error?.message || "");
        if (!/already exists|ALREADY_EXISTS|duplicate/i.test(message)) {
          plan.failedTabs.push({ title: tab.title, error: message });
          console.error("Could not create tab", { tab: tab.title, message });
        }
      }
    }
    if (plan.failedTabs.length) {
      // Re-read what really exists so headers are not written for absent tabs.
      try {
        const fresh = await this.client.meta("sheets.properties(title)");
        const freshTitles = (fresh.sheets || []).map(s => s.properties.title);
        plan.addTabs = plan.addTabs.filter(t => freshTitles.includes(t.title));
        plan.failedTabs = plan.failedTabs.filter(t => !freshTitles.includes(t.title));
      } catch { /* keep the original plan */ }
    }
    // `addColumns.offset` is the length of the header row that was read *before*
    // the new tabs were created. createSheets adds a tab with an empty grid, so
    // the offsets of existing tabs stay valid. Send header writes in two passes
    // (existing tabs first, brand-new tabs last) and verify the resulting header
    // row, so a column can never be written into the wrong position and mis-map
    // every record in that tab.
    const existingWrites = plan.addColumns.map(c => ({
      range: `'${c.title.replace(/'/g, "''")}'!${colLetter(c.offset)}1:${colLetter(c.offset + c.missing.length - 1)}1`,
      values: [c.missing]
    }));
    const newTabWrites = plan.addTabs.map(t => ({ range: rowRange(t.title, 1, t.headers.length), values: [t.headers] }));
    if (existingWrites.length) await this.client.valuesBatchUpdate("RAW", existingWrites);
    if (newTabWrites.length) await this.client.valuesBatchUpdate("RAW", newTabWrites);
    if (existingWrites.length) {
      for (const item of existingWrites) {
        const tab = item.range.slice(1, item.range.indexOf("'!", 1)).replace(/''/g, "'");
        try {
          const header = (await this.client.values(rowRange(tab, 1, 60)))[0] || [];
          plan.headers[tab] = header.map(h => String(h ?? "").trim());
        } catch { /* keep the planned header order */ }
      }
    }
    this.cache.schema = { at: Date.now(), plan };
    this.cache.rows.clear();
    return plan;
  }

  /** All records of a tab as objects (cached). */
  async all(tab) {
    const hit = this.cache.rows.get(tab);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.rows;
    const pending = this.cache.pendingReads.get(tab);
    if (pending) return pending;
    const promise = (async () => {
      let values = [];
      try { values = await this.client.values(`'${tab.replace(/'/g, "''")}'!${READ_RANGE}`); }
      catch (e) {
        if (e.status === 400 || /Unable to parse range|does not exist/i.test(e.message || "")) values = [];
        else throw e;
      }
      const rows = rowsToObjects(values);
      this.cache.rows.set(tab, { at: Date.now(), rows });
      return rows;
    })();
    this.cache.pendingReads.set(tab, promise);
    try { return await promise; }
    finally { if (this.cache.pendingReads.get(tab) === promise) this.cache.pendingReads.delete(tab); }
  }

  /**
   * Read many tabs at once, using the cache where possible and a single
   * `values:batchGet` request for whatever is missing. Returns a Map.
   */
  async allMany(tabs) {
    const result = new Map();
    const missing = [];
    for (const tab of tabs) {
      if (result.has(tab)) continue;
      const hit = this.cache.rows.get(tab);
      if (hit && Date.now() - hit.at < CACHE_TTL_MS) { result.set(tab, hit.rows); continue; }
      missing.push(tab);
    }
    if (!missing.length) return result;
    const ranges = missing.map(tab => `'${tab.replace(/'/g, "''")}'!${READ_RANGE}`);
    let payload = null;
    try { payload = await this.client.batchGet(ranges); }
    catch { payload = null; }
    if (!payload) {
      // A missing tab fails the whole batch — fall back to per-tab reads that
      // tolerate absent sheets.
      for (const tab of missing) result.set(tab, await this.all(tab));
      return result;
    }
    const valueRanges = payload.valueRanges || [];
    missing.forEach((tab, index) => {
      const rows = rowsToObjects(valueRanges[index]?.values || []);
      this.cache.rows.set(tab, { at: Date.now(), rows });
      result.set(tab, rows);
    });
    return result;
  }

  async find(tab, id) {
    if (!id) return null;
    const rows = await this.all(tab);
    return rows.find(r => r.ID === id) || null;
  }

  async where(tab, predicate) {
    const rows = await this.all(tab);
    return rows.filter(predicate);
  }

  async findBy(tab, key, value) {
    const rows = await this.all(tab);
    return rows.filter(r => String(r[key] ?? "") === String(value ?? ""));
  }

  async findOneBy(tab, key, value) {
    const rows = await this.findBy(tab, key, value);
    return rows[0] || null;
  }

  /** Insert (or replace) a record. Returns the stored object. */
  async put(tab, record) {
    // Discover/repair schema before composing a row. Reads remain schema-free.
    await this.ensureSchema();
    const headers = this.cache.schema?.plan?.headers?.[tab] || TABS[tab];
    const existing = record.ID ? await this.find(tab, record.ID) : null;
    const now = new Date().toISOString();
    const merged = { ...(existing || {}), ...record };
    delete merged.__row;
    if (!merged.ID) merged.ID = newId(tab.slice(0, 3).toLowerCase());
    if (headers.includes("UpdatedAt")) merged.UpdatedAt = now;
    if (!existing && headers.includes("CreatedAt") && !merged.CreatedAt) merged.CreatedAt = now;
    const row = objectToRow(merged, headers);
    if (existing) {
      this.pendingUpdates.set(`${tab}:${merged.ID}`, { tab, rowIndex: existing.__row, values: row });
    } else {
      this.pendingInserts.set(`${tab}:${merged.ID}`, { tab, values: row });
    }
    return merged;
  }

  /** Convenience: patch an existing record by id. */
  async patch(tab, id, changes) {
    const existing = await this.find(tab, id);
    if (!existing) return null;
    return this.put(tab, { ID: id, ...changes });
  }

  async remove(tab, id) {
    const existing = await this.find(tab, id);
    if (!existing) return false;
    this.pendingDeletes.set(`${tab}:${id}`, { tab, rowIndex: existing.__row });
    this.pendingInserts.delete(`${tab}:${id}`);
    this.pendingUpdates.delete(`${tab}:${id}`);
    return true;
  }

  hasPending() {
    return this.pendingInserts.size > 0 || this.pendingUpdates.size > 0 || this.pendingDeletes.size > 0;
  }

  /** Write every buffered change with as few API calls as possible. */
  async flush() {
    if (!this.hasPending()) return { touched: [] };
    // Schema checks are required for writes only, not ordinary reads.
    await this.ensureSchema();
    const touched = new Set();
    if (this.pendingDeletes.size) {
      const deletes = [...this.pendingDeletes.values()];
      const byTab = groupBy(deletes, d => d.tab);
      for (const [tab, items] of byTab) {
        await this.client.deleteRows(tab, items.map(i => i.rowIndex));
        touched.add(tab);
      }
      this.pendingDeletes.clear();
      // Deleting rows shifts every later row up, so a buffered update (or a
      // request that deleted one record and edited another) would otherwise be
      // written to the WRONG row and silently corrupt it. Re-read the affected
      // tabs and re-resolve each pending update by its ID.
      for (const tab of byTab.keys()) this.cache.rows.delete(tab);
      const stillValid = [];
      for (const upd of this.pendingUpdates.values()) {
        const fresh = (await this.all(upd.tab)).find(r => r.ID === upd.values[0]);
        if (fresh) stillValid.push({ ...upd, rowIndex: fresh.__row });
      }
      this.pendingUpdates = new Map(stillValid.map(u => [`${u.tab}:${u.values[0]}`, u]));
    }
    if (this.pendingUpdates.size) {
      const data = [...this.pendingUpdates.values()].map(u => ({
        range: rowRange(u.tab, u.rowIndex, u.values.length),
        values: [u.values]
      }));
      await this.client.valuesBatchUpdate("RAW", data);
      for (const u of this.pendingUpdates.values()) touched.add(u.tab);
      this.pendingUpdates.clear();
    }
    if (this.pendingInserts.size) {
      const byTab = groupBy([...this.pendingInserts.values()], i => i.tab);
      for (const [tab, items] of byTab) {
        await this.client.append(tab, items.map(i => i.values));
        touched.add(tab);
      }
      this.pendingInserts.clear();
    }
    for (const tab of touched) this.cache.rows.delete(tab);
    return { touched: [...touched] };
  }

  // ---- Settings helpers -------------------------------------------------
  async getSetting(key, fallback = null) {
    const rows = await this.all("Settings");
    const row = rows.find(r => r.Key === key);
    if (!row || row.Value === undefined || row.Value === "") return fallback;
    return row.Value;
  }

  async getSettingJson(key, fallback = null) {
    const raw = await this.getSetting(key, null);
    if (!raw) return fallback;
    try { return JSON.parse(raw); } catch { return fallback; }
  }

  async setSetting(key, value) {
    const raw = typeof value === "string" ? value : JSON.stringify(value);
    const existing = (await this.all("Settings")).find(r => r.Key === key);
    return this.put("Settings", { ID: existing?.ID || newId("set"), Key: key, Value: raw });
  }
}

function groupBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

function colLetter(index) {
  let n = index + 1, out = "";
  while (n > 0) { const rem = (n - 1) % 26; out = String.fromCharCode(65 + rem) + out; n = Math.floor((n - 1) / 26); }
  return out;
}

/** Access-level helpers shared by student-facing routes. */
export function canAccessBatch(batch, { exam, level, enrolledIds }) {
  const access = String(batch.AccessType || "public").toLowerCase();
  if (access === "free" || access === "public") return true;
  if (enrolledIds.includes(batch.ID)) return true;
  if (access === "invite" || access === "secret" || access === "premium") return false;
  return false;
}

export function batchMatchesProfile(batch, profile) {
  if (!batch) return true;
  const exam = String(batch.Exam || "").trim().toLowerCase();
  const klass = String(batch.Class || "").trim().toLowerCase();
  if (exam && profile?.exam && !exam.includes(profile.exam.toLowerCase())) return false;
  if (klass && profile?.level && normKey(klass) !== normKey(profile.level)) return false;
  return true;
}
