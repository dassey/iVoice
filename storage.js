/* =========================================================
   iVoice Web — Data File Layer
   storage.js

   All application data lives in ONE workbook (.xlsx) chosen by
   the user. Nothing is sent anywhere; nothing is kept in the
   browser beyond the current session (only a reopen handle).

   Workbook sheets
     Meta          Key / Value  — format version, next invoice number
     Settings      Key / Value  — business profile + preferences
     Customers     one row per customer
     Invoices      one row per invoice (header totals)
     InvoiceItems  one row per line item, keyed by InvoiceID
     Logos         base64 logo images, chunked, referenced by index
   ========================================================= */
'use strict';

const FILE_FORMAT = 1;
const DEFAULT_FILENAME = 'ivoice-data.xlsx';
const CELL_CHUNK = 30000;          // Excel's hard cell limit is 32767 chars
const AUTOSAVE_DELAY = 900;        // ms of quiet before writing to disk

const SHEET = {
  meta: 'Meta',
  settings: 'Settings',
  customers: 'Customers',
  invoices: 'Invoices',
  items: 'InvoiceItems',
  logos: 'Logos',
};

const CUSTOMER_COLS = [
  ['id', 'ID'], ['name', 'Name'], ['company', 'Company'], ['address', 'Address'],
  ['email', 'Email'], ['phone', 'Phone'], ['createdAt', 'CreatedAt'], ['updatedAt', 'UpdatedAt'],
];

const INVOICE_COLS = [
  ['id', 'ID'], ['invNum', 'InvoiceNumber'], ['invDate', 'InvoiceDate'], ['dueDate', 'DueDate'],
  ['status', 'Status'], ['clientName', 'ClientName'], ['clientCompany', 'ClientCompany'],
  ['clientAddress', 'ClientAddress'], ['clientEmail', 'ClientEmail'], ['clientPhone', 'ClientPhone'],
  ['subtotal', 'Subtotal'], ['discountType', 'DiscountType'], ['discountAmt', 'DiscountAmount'],
  ['taxPct', 'TaxPercent'], ['taxAmt', 'TaxAmount'], ['shipping', 'Shipping'], ['total', 'Total'],
  ['totalMaterials', 'TotalMaterials'], ['grossProfit', 'GrossProfit'],
  ['notes', 'Notes'], ['terms', 'Terms'], ['savedAt', 'SavedAt'], ['logoRef', 'LogoRef'],
];

const ITEM_COLS = [
  ['invoiceId', 'InvoiceID'], ['lineNo', 'LineNo'], ['desc', 'Description'], ['qty', 'Qty'],
  ['price', 'UnitPrice'], ['materialCost', 'MaterialCost'], ['total', 'LineTotal'],
];

const NUMERIC_INVOICE_FIELDS = ['subtotal', 'discountAmt', 'taxPct', 'taxAmt', 'shipping',
  'total', 'totalMaterials', 'grossProfit'];

/* ── small helpers ─────────────────────────────────────── */
function str(v) { return v === null || v === undefined ? '' : String(v); }
function num(v) { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; }

// Accepts 'YYYY-MM-DD', a Date (if someone retyped the cell in Excel), or junk.
function dateStr(v) {
  if (v instanceof Date && !isNaN(v)) {
    const p = n => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  const s = str(v).trim();
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return s;
}

function sheetRows(wb, name) {
  const ws = wb.Sheets[name];
  if (!ws) return [];
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: false });
}

// Header row -> { columnName: index }
function headerMap(rows) {
  const map = {};
  (rows[0] || []).forEach((h, i) => { map[str(h).trim().toLowerCase()] = i; });
  return map;
}

function chunk(text) {
  const out = [];
  for (let i = 0; i < text.length; i += CELL_CHUNK) out.push(text.slice(i, i + CELL_CHUNK));
  return out;
}


/* ── Sanitizing the file boundary ───────────────────────────
   A data file is untrusted input: it may have been emailed to
   the user, or hand-edited in Excel. Ids reach inline event
   handlers and logos reach an <img src>, so both are
   whitelisted here rather than trusted downstream.
   ──────────────────────────────────────────────────────── */
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const STATUSES = ['Draft', 'Sent', 'Paid', 'Overdue'];
const DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;

function safeId(v) { const s = str(v).trim(); return ID_RE.test(s) ? s : generateUID(); }
function safeStatus(v) {
  const s = str(v).trim().toLowerCase();
  return STATUSES.find(x => x.toLowerCase() === s) || 'Draft';
}
/** Only base64 raster data URLs; anything else (svg, javascript:, a
 *  quote-breaking string) becomes no logo at all. */
function safeImage(v) {
  const s = str(v).trim();
  return DATA_IMAGE_RE.test(s) ? s : '';
}

/** Normalizes a bundle from ANY source: workbook, .json backup, or
 *  the Import Backup button. Safe to run more than once. */
function sanitizeBundle(bundle) {
  const b = bundle || {};
  const settings = { ...(b.settings || {}) };
  settings.bizLogo = safeImage(settings.bizLogo);
  Object.keys(settings).forEach(k => {
    if (k !== 'bizLogo') settings[k] = coerceSetting(k, settings[k]);
  });

  const invoices = (Array.isArray(b.invoices) ? b.invoices : []).map(inv => {
    const r = { ...inv };
    r.id = safeId(r.id);
    r.status = safeStatus(r.status);
    r.logo = safeImage(r.logo);
    r.invNum = str(r.invNum);
    r.invDate = dateStr(r.invDate);
    r.dueDate = dateStr(r.dueDate);
    r.discountType = str(r.discountType) === 'fixed' ? 'fixed' : 'percent';
    ['clientName', 'clientCompany', 'clientAddress', 'clientEmail', 'clientPhone',
      'notes', 'terms', 'savedAt'].forEach(k => { r[k] = str(r[k]); });
    NUMERIC_INVOICE_FIELDS.forEach(k => { r[k] = num(r[k]); });
    r.items = (Array.isArray(r.items) ? r.items : []).map(it => ({
      desc: str(it && it.desc),
      qty: num(it && it.qty),
      price: num(it && it.price),
      materialCost: num(it && it.materialCost),
      total: num(it && it.total),
    }));
    return r;
  });

  const customers = (Array.isArray(b.customers) ? b.customers : [])
    .filter(c => c && str(c.name).trim())
    .map(c => {
      const r = {};
      CUSTOMER_COLS.forEach(([k]) => { r[k] = str(c[k]).trim(); });
      r.id = safeId(c.id);
      return r;
    });

  return {
    settings,
    invoices,
    customers,
    nextInvoiceNumber: str(b.nextInvoiceNumber).slice(0, 32),
  };
}

/* ── workbook  ->  data bundle ─────────────────────────── */
function parseWorkbook(wb) {
  const bundle = { settings: {}, invoices: [], customers: [], nextInvoiceNumber: '' };

  // Meta
  keyValueRows(wb, SHEET.meta).forEach(([k, v]) => {
    if (k.toLowerCase() === 'nextinvoicenumber') bundle.nextInvoiceNumber = str(v).trim();
  });

  // Settings (values are coerced against DEFAULTS so a hand-edited
  // "TRUE"/"1" in Excel still lands as the right type)
  keyValueRows(wb, SHEET.settings).forEach(([k, v]) => {
    if (!k) return;
    bundle.settings[k] = coerceSetting(k, v);
  });

  // Logos: index -> full data URL
  const logos = {};
  const logoRows = sheetRows(wb, SHEET.logos);
  if (logoRows.length) {
    const h = headerMap(logoRows);
    const iRef = h['ref'] ?? 0, iPart = h['part'] ?? 1, iData = h['data'] ?? 2;
    const parts = {};
    logoRows.slice(1).forEach(r => {
      const ref = str(r[iRef]).trim();
      if (!ref) return;
      (parts[ref] = parts[ref] || []).push([num(r[iPart]), str(r[iData])]);
    });
    Object.keys(parts).forEach(ref => {
      logos[ref] = parts[ref].sort((a, b) => a[0] - b[0]).map(p => p[1]).join('');
    });
  }
  if (bundle.settings.bizLogoRef !== undefined) {
    bundle.settings.bizLogo = logos[str(bundle.settings.bizLogoRef)] || '';
    delete bundle.settings.bizLogoRef;
  }

  // Line items grouped by invoice id
  const itemsByInvoice = {};
  const itemRows = sheetRows(wb, SHEET.items);
  if (itemRows.length) {
    const h = headerMap(itemRows);
    const col = name => h[name.toLowerCase()];
    itemRows.slice(1).forEach(r => {
      const id = str(r[col('InvoiceID')]).trim();
      if (!id) return;
      (itemsByInvoice[id] = itemsByInvoice[id] || []).push({
        lineNo: num(r[col('LineNo')]),
        desc: str(r[col('Description')]),
        qty: num(r[col('Qty')]),
        price: num(r[col('UnitPrice')]),
        materialCost: num(r[col('MaterialCost')]),
        total: num(r[col('LineTotal')]),
      });
    });
    Object.keys(itemsByInvoice).forEach(id => {
      itemsByInvoice[id].sort((a, b) => a.lineNo - b.lineNo).forEach(it => delete it.lineNo);
    });
  }

  // Invoices
  const invRows = sheetRows(wb, SHEET.invoices);
  if (invRows.length) {
    const h = headerMap(invRows);
    invRows.slice(1).forEach(r => {
      const rec = {};
      INVOICE_COLS.forEach(([key, header]) => {
        const i = h[header.toLowerCase()];
        rec[key] = i === undefined ? '' : r[i];
      });
      if (!str(rec.id).trim() && !str(rec.invNum).trim()) return;
      rec.id = str(rec.id).trim() || generateUID();
      rec.invNum = str(rec.invNum).trim();
      rec.invDate = dateStr(rec.invDate);
      rec.dueDate = dateStr(rec.dueDate);
      rec.status = str(rec.status) || 'Draft';
      ['clientName', 'clientCompany', 'clientAddress', 'clientEmail', 'clientPhone',
        'notes', 'terms', 'savedAt', 'discountType'].forEach(k => { rec[k] = str(rec[k]); });
      NUMERIC_INVOICE_FIELDS.forEach(k => { rec[k] = num(rec[k]); });
      rec.discountType = rec.discountType || 'percent';
      rec.logo = logos[str(rec.logoRef).trim()] || '';
      delete rec.logoRef;
      rec.items = itemsByInvoice[rec.id] || [];
      bundle.invoices.push(rec);
    });
  }

  // Customers
  const custRows = sheetRows(wb, SHEET.customers);
  if (custRows.length) {
    const h = headerMap(custRows);
    custRows.slice(1).forEach(r => {
      const c = {};
      CUSTOMER_COLS.forEach(([key, header]) => {
        const i = h[header.toLowerCase()];
        c[key] = str(i === undefined ? '' : r[i]).trim();
      });
      if (!c.name) return;
      bundle.customers.push(c);
    });
  }

  return sanitizeBundle(bundle);
}

function keyValueRows(wb, name) {
  const rows = sheetRows(wb, name);
  if (!rows.length) return [];
  const h = headerMap(rows);
  const iKey = h['key'] ?? 0, iVal = h['value'] ?? 1;
  return rows.slice(1).map(r => [str(r[iKey]).trim(), r[iVal]]).filter(p => p[0]);
}

// DEFAULTS lives in script.js and tells us the intended type of each setting.
function coerceSetting(key, raw) {
  const def = (typeof DEFAULTS === 'object' && DEFAULTS) ? DEFAULTS[key] : undefined;
  if (typeof def === 'boolean') {
    if (typeof raw === 'boolean') return raw;
    const s = str(raw).trim().toLowerCase();
    return s === 'true' || s === '1' || s === 'yes';
  }
  if (typeof def === 'number') return num(raw);
  return str(raw);
}

/* ── data bundle  ->  workbook ─────────────────────────── */
function buildWorkbook(bundle) {
  const wb = XLSX.utils.book_new();

  // Collect distinct logos so one image is stored once, however many
  // invoices point at it.
  const logoIndex = new Map();   // dataURL -> ref
  const refFor = url => {
    const s = str(url);
    if (!s) return '';
    if (!logoIndex.has(s)) logoIndex.set(s, 'L' + (logoIndex.size + 1));
    return logoIndex.get(s);
  };

  const settings = { ...bundle.settings };
  const settingsLogoRef = refFor(settings.bizLogo);
  delete settings.bizLogo;

  const metaAoa = [
    ['Key', 'Value'],
    ['FileFormat', FILE_FORMAT],
    ['App', 'iVoice Web'],
    ['NextInvoiceNumber', str(bundle.nextInvoiceNumber)],
    ['SavedAt', new Date().toISOString()],
  ];
  addSheet(wb, SHEET.meta, metaAoa, [{ wch: 20 }, { wch: 34 }]);

  const settingsAoa = [['Key', 'Value']];
  Object.keys(settings).sort().forEach(k => settingsAoa.push([k, settings[k]]));
  settingsAoa.push(['bizLogoRef', settingsLogoRef]);
  addSheet(wb, SHEET.settings, settingsAoa, [{ wch: 20 }, { wch: 46 }]);

  const custAoa = [CUSTOMER_COLS.map(c => c[1])];
  (bundle.customers || []).forEach(c => custAoa.push(CUSTOMER_COLS.map(([k]) => str(c[k]))));
  addSheet(wb, SHEET.customers, custAoa,
    [{ wch: 14 }, { wch: 22 }, { wch: 22 }, { wch: 30 }, { wch: 26 }, { wch: 16 }, { wch: 22 }, { wch: 22 }]);

  const invAoa = [INVOICE_COLS.map(c => c[1])];
  const itemAoa = [ITEM_COLS.map(c => c[1])];
  (bundle.invoices || []).forEach(inv => {
    const logoRef = refFor(inv.logo);
    invAoa.push(INVOICE_COLS.map(([k]) => {
      if (k === 'logoRef') return logoRef;
      if (NUMERIC_INVOICE_FIELDS.includes(k)) return num(inv[k]);
      return str(inv[k]);
    }));
    (inv.items || []).forEach((it, i) => {
      itemAoa.push([str(inv.id), i + 1, str(it.desc), num(it.qty),
        num(it.price), num(it.materialCost), num(it.total)]);
    });
  });
  addSheet(wb, SHEET.invoices, invAoa,
    [{ wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 22 }, { wch: 22 },
    { wch: 30 }, { wch: 26 }, { wch: 16 }, { wch: 11 }, { wch: 12 }, { wch: 11 }, { wch: 10 },
    { wch: 10 }, { wch: 10 }, { wch: 11 }, { wch: 13 }, { wch: 12 }, { wch: 30 }, { wch: 30 },
    { wch: 22 }, { wch: 9 }]);
  addSheet(wb, SHEET.items, itemAoa,
    [{ wch: 14 }, { wch: 7 }, { wch: 40 }, { wch: 8 }, { wch: 11 }, { wch: 13 }, { wch: 11 }]);

  const logoAoa = [['Ref', 'Part', 'Data']];
  logoIndex.forEach((ref, url) => {
    chunk(url).forEach((part, i) => logoAoa.push([ref, i + 1, part]));
  });
  addSheet(wb, SHEET.logos, logoAoa, [{ wch: 8 }, { wch: 6 }, { wch: 80 }]);

  return wb;
}

function addSheet(wb, name, aoa, cols) {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  if (cols) ws['!cols'] = cols;
  ws['!freeze'] = { xSplit: 0, ySplit: 1 };
  XLSX.utils.book_append_sheet(wb, ws, name);
}

function workbookBytes(bundle) {
  return XLSX.write(buildWorkbook(bundle), { bookType: 'xlsx', type: 'array' });
}

/* ── remembering the chosen file between visits ────────────
   Only a File System Access handle is stored, in IndexedDB.
   It carries no invoice data — just a pointer the browser can
   re-authorise. Nothing can be read from it without the user
   granting permission again.
   ──────────────────────────────────────────────────────── */
const HANDLE_DB = 'ivoice-web';
const HANDLE_STORE = 'handles';
const HANDLE_KEY = 'dataFile';

function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(HANDLE_DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(HANDLE_STORE)) req.result.createObjectStore(HANDLE_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbPut(key, value) {
  try {
    const db = await idb();
    await new Promise((res, rej) => {
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      tx.objectStore(HANDLE_STORE).put(value, key);
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
    db.close();
  } catch (e) { /* private mode / no IndexedDB — remembering is optional */ }
}
async function idbGet(key) {
  try {
    const db = await idb();
    const val = await new Promise((res, rej) => {
      const tx = db.transaction(HANDLE_STORE, 'readonly');
      const r = tx.objectStore(HANDLE_STORE).get(key);
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    db.close();
    return val;
  } catch (e) { return undefined; }
}

/* ── the DataFile controller ────────────────────────────── */
const DataFile = {
  supportsFSA: typeof window !== 'undefined' && 'showOpenFilePicker' in window,
  handle: null,
  name: '',
  dirty: false,
  lastSaved: null,
  loaded: false,          // a file (or a new empty file) is in play
  autosave: true,
  saving: false,
  _timer: null,
  /** Set by script.js: receives a parsed bundle, puts it on screen. */
  onLoad: null,
  /** Set by script.js: returns the current bundle to write. */
  collect: null,
  /** Set by script.js: called whenever the status line should redraw. */
  onStatus: null,

  status() {
    return {
      name: this.name,
      loaded: this.loaded,
      dirty: this.dirty,
      linked: !!this.handle,
      saving: this.saving,
      lastSaved: this.lastSaved,
      mode: this.handle ? 'linked' : (this.supportsFSA ? 'none' : 'download'),
    };
  },

  _ping() { if (this.onStatus) this.onStatus(this.status()); },

  /* called by every persist* function in script.js */
  markDirty() {
    this.dirty = true;
    this._ping();
    if (this.autosave && this.handle) {
      clearTimeout(this._timer);
      this._timer = setTimeout(() => this.save().catch(() => { }), AUTOSAVE_DELAY);
    }
  },

  async pickAndOpen() {
    if (!this.supportsFSA) { document.getElementById('dataFileInput').click(); return; }
    let handle;
    try {
      [handle] = await window.showOpenFilePicker({
        multiple: false,
        types: [{ description: 'iVoice data file', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'], 'application/json': ['.json'] } }],
      });
    } catch (e) { return; }                       // user cancelled
    const file = await handle.getFile();
    await this.loadFile(file);
    this.handle = handle;
    this.name = handle.name;
    await idbPut(HANDLE_KEY, handle);
    this._ping();
  },

  /** <input type=file> path, for browsers without the File System Access API. */
  async openFromInput(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    await this.loadFile(file);
    this.handle = null;
    this._ping();
  },

  async loadFile(file) {
    const bundle = /\.json$/i.test(file.name)
      ? normalizeBundle(JSON.parse(await file.text()))
      : parseWorkbook(XLSX.read(await file.arrayBuffer(), { type: 'array' }));
    this.name = file.name;
    this.loaded = true;
    this.dirty = /\.json$/i.test(file.name);      // imported JSON still needs saving as .xlsx
    this.lastSaved = this.dirty ? null : new Date();
    if (this.onLoad) this.onLoad(bundle);
    this._ping();
  },

  /** Start a brand-new data file from whatever is on screen now. */
  async createNew() {
    if (this.supportsFSA) {
      let handle;
      try {
        handle = await window.showSaveFilePicker({
          suggestedName: DEFAULT_FILENAME,
          types: [{ description: 'iVoice data file', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }],
        });
      } catch (e) { return false; }
      this.handle = handle;
      this.name = handle.name;
      this.loaded = true;
      await idbPut(HANDLE_KEY, handle);
      await this.save();
      return true;
    }
    this.handle = null;
    this.name = DEFAULT_FILENAME;
    this.loaded = true;
    await this.save();
    return true;
  },

  /** Write to the linked file, or download a copy when we have no handle. */
  async save() {
    if (!this.collect) return;
    clearTimeout(this._timer);
    this.saving = true;
    this._ping();
    try {
      const bytes = workbookBytes(this.collect());
      if (this.handle) {
        const perm = await this.handle.queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted') {
          const asked = await this.handle.requestPermission({ mode: 'readwrite' });
          if (asked !== 'granted') throw new Error('permission denied');
        }
        const w = await this.handle.createWritable();
        await w.write(bytes);
        await w.close();
      } else {
        downloadBytes(bytes, this.name || DEFAULT_FILENAME);
      }
      this.dirty = false;
      this.lastSaved = new Date();
      this.loaded = true;
      return true;
    } finally {
      this.saving = false;
      this._ping();
    }
  },

  /** Write to a different file and link to that one from now on. */
  async saveAs() {
    if (!this.supportsFSA) return this.save();
    let handle;
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: this.name || DEFAULT_FILENAME,
        types: [{ description: 'iVoice data file', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }],
      });
    } catch (e) { return false; }
    this.handle = handle;
    this.name = handle.name;
    this.loaded = true;
    await idbPut(HANDLE_KEY, handle);
    await this.save();
    return true;
  },

  /** Forget the remembered file (data on disk is untouched). */
  async detach() {
    clearTimeout(this._timer);
    this.handle = null;
    this.dirty = false;
    this.loaded = false;
    this.name = '';
    this.lastSaved = null;
    await idbPut(HANDLE_KEY, null);
    this._ping();
  },

  /** On startup: reopen the remembered file if the browser still allows it. */
  async restore() {
    if (!this.supportsFSA) { this._ping(); return false; }
    const handle = await idbGet(HANDLE_KEY);
    if (!handle) { this._ping(); return false; }
    let perm = 'prompt';
    try { perm = await handle.queryPermission({ mode: 'readwrite' }); } catch (e) { return false; }
    this.handle = handle;
    this.name = handle.name;
    if (perm === 'granted') {
      try { await this.loadFile(await handle.getFile()); return true; }
      catch (e) { this.handle = null; this.name = ''; }
    }
    this.pendingReopen = perm === 'prompt';
    this._ping();
    return false;
  },

  /** Re-grant permission for the remembered file (needs a click). */
  async reopenRemembered() {
    if (!this.handle) return false;
    const perm = await this.handle.requestPermission({ mode: 'readwrite' });
    if (perm !== 'granted') return false;
    this.pendingReopen = false;
    await this.loadFile(await this.handle.getFile());
    return true;
  },
};

function downloadBytes(bytes, filename) {
  const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Accepts the old desktop JSON backup shape. */
function normalizeBundle(data) {
  const out = { settings: {}, invoices: [], customers: [], nextInvoiceNumber: '' };
  if (data && typeof data === 'object') {
    if (data.settings && typeof data.settings === 'object') out.settings = data.settings;
    if (Array.isArray(data.invoices)) out.invoices = data.invoices;
    if (Array.isArray(data.customers)) out.customers = data.customers;
    out.nextInvoiceNumber = str(data.nextInvoiceNumber || data.invNum || '');
  }
  return sanitizeBundle(out);
}
