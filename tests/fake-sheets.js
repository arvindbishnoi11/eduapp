/**
 * In-memory stand-in for the Google Sheets REST client used by Repo.
 * It implements exactly the surface `functions/_lib/repo.js` relies on, so the
 * write path (schema bootstrap, updates, deletes, batching) can be exercised in
 * tests without network access or credentials.
 */

function tabOf(range) {
  const match = /^'((?:[^']|'')+)'!/.exec(String(range));
  return match ? match[1].replace(/''/g, "'") : String(range).split("!")[0].replace(/'/g, "");
}

function colIndex(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.toUpperCase().charCodeAt(0) - 64);
  return n - 1;
}

function colLetter(index) {
  let n = index + 1, out = "";
  while (n > 0) { const rem = (n - 1) % 26; out = String.fromCharCode(65 + rem) + out; n = Math.floor((n - 1) / 26); }
  return out;
}

export class FakeSheetsClient {
  constructor(tabs = {}) {
    this.tabs = new Map(Object.entries(tabs).map(([name, rows]) => [name, rows.map(row => [...row])]));
    this.calls = [];
    this.failAddSheet = new Set();
  }

  order() { return [...this.tabs.keys()]; }

  headers(tab) { return (this.tabs.get(tab) || [[]])[0] || []; }

  async meta() {
    return {
      properties: { title: "Test spreadsheet" },
      sheets: this.order().map(title => ({ properties: { title, sheetId: this.order().indexOf(title) } }))
    };
  }

  async values(range) {
    const tab = tabOf(range);
    const grid = this.tabs.get(tab);
    if (!grid) throw Object.assign(new Error(`Unable to parse range: ${range}`), { status: 400 });
    const rowMatch = /![A-Z]+(\d+):[A-Z]+(\d+)$/.exec(range);
    if (rowMatch) {
      const from = Number(rowMatch[1]) - 1;
      const to = Number(rowMatch[2]);
      return grid.slice(from, to).map(row => [...row]);
    }
    return grid.map(row => [...row]);
  }

  async batchGet(ranges) {
    const valueRanges = [];
    for (const range of ranges) {
      const tab = tabOf(range);
      if (!this.tabs.has(tab)) throw Object.assign(new Error(`Unable to parse range: ${range}`), { status: 400 });
      valueRanges.push({ values: this.tabs.get(tab).map(row => [...row]) });
    }
    return { valueRanges };
  }

  async batchUpdate(data) {
    this.calls.push(["batchUpdate", data]);
    for (const request of data.requests || []) {
      if (request.addSheet) {
        const title = request.addSheet.properties.title;
        if (this.failAddSheet.has(title)) {
          // Simulates Google rejecting one tab for a reason that is NOT
          // "already exists" (e.g. a reserved/invalid name).
          throw Object.assign(new Error(`Invalid requests[0].addSheet: Unable to create sheet "${title}".`), { status: 400 });
        }
        if (this.tabs.has(title)) {
          throw Object.assign(new Error(`Invalid requests[0].addSheet: A sheet with the name "${title}" already exists.`), { status: 400 });
        }
        this.tabs.set(title, []);
      }
      if (request.deleteDimension) {
        const name = this.order()[request.deleteDimension.range.sheetId];
        const grid = this.tabs.get(name);
        grid.splice(request.deleteDimension.range.startIndex, request.deleteDimension.range.endIndex - request.deleteDimension.range.startIndex);
      }
    }
    return {};
  }

  async valuesBatchUpdate(_option, data) {
    this.calls.push(["valuesBatchUpdate", data]);
    for (const item of data) {
      const match = /^'((?:[^']|'')+)'!([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(item.range);
      if (!match) continue;
      const tab = match[1].replace(/''/g, "'");
      const fromCol = colIndex(match[2]);
      const fromRow = Number(match[3]) - 1;
      const toCol = match[4] ? colIndex(match[4]) : fromCol;
      const toRow = match[5] ? Number(match[5]) : fromRow + 1;
      const grid = this.tabs.get(tab) || [];
      while (grid.length < toRow) grid.push([]);
      for (let rowIndex = fromRow; rowIndex < toRow; rowIndex++) {
        const row = grid[rowIndex] || (grid[rowIndex] = []);
        const source = (item.values || [])[rowIndex - fromRow] || [];
        for (let col = fromCol; col <= toCol; col++) row[col] = source[col - fromCol] ?? "";
      }
      this.tabs.set(tab, grid);
    }
    return {};
  }

  async append(tab, rows) {
    this.calls.push(["append", tab, rows]);
    const grid = this.tabs.get(tab) || [];
    for (const row of rows) grid.push([...row]);
    this.tabs.set(tab, grid);
    return {};
  }

  async deleteRows(tab, rowIndexes) {
    this.calls.push(["deleteRows", tab, [...rowIndexes]]);
    const sheetId = this.order().indexOf(tab);
    return this.batchUpdate({
      requests: [...rowIndexes].sort((a, b) => b - a).map(row => ({
        deleteDimension: { range: { sheetId, dimension: "ROWS", startIndex: row - 1, endIndex: row } }
      }))
    });
  }

  async sheetIdFor(tab) { return this.order().indexOf(tab); }

  rows(tab) { return this.tabs.get(tab) || []; }
}

export { tabOf, colLetter };
