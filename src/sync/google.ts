// Sincronizzazione con un Google Sheet nel Drive dell'utente.
// Accesso: Google Identity Services (token OAuth nel browser).
// Scope: drive.file (scrive solo i file creati da Runway, cioè il foglio dati) +
// drive.readonly (legge i PDF delle cartelle monitorate; non può modificare né cancellare nulla).
import type { AppState, Collection, Entity } from '../types';

const SCOPE = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.readonly';
const SHEET_TITLE = 'Runway - Dati';
const TOKEN_KEY = 'runway.gtoken';

export const CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || '';
export const isConfigured = () => !!CLIENT_ID;

export const TABS: Record<Collection, string> = {
  movements: 'Movimenti',
  categories: 'Categorie',
  accounts: 'Conti',
  recurrences: 'Ricorrenze',
  rules: 'Regole',
  imports: 'Import'
};

const COLUMNS: Record<Collection, string[]> = {
  movements: ['id', 'date', 'kind', 'amount', 'categoryId', 'accountId', 'description', 'splitMode', 'splitValue', 'refund',
    'refundIncomeId', 'compFrom', 'compTo', 'planned', 'recurrenceId', 'occurrence', 'notes', 'demo', 'createdAt', 'updatedAt', 'deleted', 'refundAmount', 'importId', 'docFileId', 'docName', 'mealVouchers', 'refundIn', 'refundExpected', 'toConfirm', 'extraordinary', 'time', 'importKey', 'transferId', 'countedAmount'],
  categories: ['id', 'name', 'icon', 'color', 'kind', 'group', 'splitMode', 'splitValue', 'order', 'excluded', 'updatedAt', 'deleted', 'noForecast'],
  accounts: ['id', 'name', 'icon', 'kind', 'order', 'updatedAt', 'deleted', 'checkDate', 'checkBalance', 'voucherValue', 'bankRef', 'checkAt', 'isDefault'],
  recurrences: ['id', 'name', 'kind', 'amount', 'categoryId', 'accountId', 'splitMode', 'splitValue', 'every', 'unit', 'start', 'endMode',
    'count', 'until', 'active', 'toVerify', 'skipped', 'driveFolderId', 'driveFolderName', 'notes', 'updatedAt', 'deleted', 'confirm', 'docTemplate', 'docSupply', 'docIgnored', 'refundable', 'refundAmount', 'amountAuto', 'refundIn', 'docDate'],
  rules: ['id', 'key', 'kind', 'categoryId', 'splitMode', 'splitValue', 'updatedAt', 'deleted', 'description', 'name'],
  imports: ['id', 'name', 'from', 'to', 'rows', 'at', 'undone', 'updatedAt', 'deleted']
};

const NUM = new Set(['amount', 'countedAmount', 'refundAmount', 'splitValue', 'order', 'every', 'count', 'createdAt', 'updatedAt', 'mealVouchers', 'refundExpected', 'checkBalance', 'voucherValue', 'rows', 'at']);
const BOOL = new Set(['noForecast', 'planned', 'demo', 'deleted', 'excluded', 'active', 'toVerify', 'confirm', 'refundable', 'amountAuto', 'refundIn', 'docDate', 'toConfirm', 'undone', 'extraordinary', 'isDefault']);
const JSONF = new Set(['skipped', 'docIgnored']);

// ---------- Token ----------

interface TokenInfo { token: string; exp: number; scope?: string }
// un token ottenuto con permessi diversi da quelli attuali non vale: serve un nuovo consenso
let tokenInfo: TokenInfo | null = (() => {
  try { const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null'); return t?.scope === SCOPE ? t : null; } catch { return null; }
})();
/** I permessi sono cambiati dall'ultimo consenso (es. aggiunta della lettura del Drive). */
const scopeChanged = () => { try { return localStorage.getItem(TOKEN_KEY + '.scope') !== SCOPE; } catch { return true; } };

export const hasValidToken = () => !!tokenInfo && Date.now() < tokenInfo.exp;
export const hasSignedInBefore = () => !!localStorage.getItem(TOKEN_KEY + '.seen');

let gisPromise: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { gisPromise = null; reject(new Error('Impossibile caricare il login Google')); };
    document.head.appendChild(s);
  });
  return gisPromise;
}

/** Va chiamata da un click (apre il popup Google). */
export async function signIn(): Promise<void> {
  if (!CLIENT_ID) throw new Error('Client ID Google non configurato');
  await loadGis();
  const g = (window as any).google;
  await new Promise<void>((resolve, reject) => {
    const client = g.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      callback: (r: any) => {
        if (r.error) return reject(new Error(r.error_description || r.error));
        tokenInfo = { token: r.access_token, exp: Date.now() + (Number(r.expires_in) - 60) * 1000, scope: SCOPE };
        try {
          localStorage.setItem(TOKEN_KEY, JSON.stringify(tokenInfo));
          localStorage.setItem(TOKEN_KEY + '.seen', '1');
          localStorage.setItem(TOKEN_KEY + '.scope', SCOPE);
        } catch { /* storage non disponibile */ }
        resolve();
      },
      error_callback: (e: any) => reject(new Error(e?.type === 'popup_failed_to_open' ? 'Il browser ha bloccato la finestra di accesso di Google: consenti i popup e riprova' : 'Accesso annullato'))
    });
    client.requestAccessToken({ prompt: hasSignedInBefore() && !scopeChanged() ? '' : 'consent' });
  });
}

export function signOut() {
  const g = (window as any).google;
  if (tokenInfo && g?.accounts?.oauth2) g.accounts.oauth2.revoke(tokenInfo.token, () => {});
  tokenInfo = null;
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* */ }
}

export class AuthError extends Error {}

const ACCOUNT_KEY = 'runway.account';
/** Account Google dell'ultimo accesso su questo dispositivo (id Drive, non l'email). */
export const lastAccount = () => { try { return localStorage.getItem(ACCOUNT_KEY); } catch { return null; } };
export const rememberAccount = (id: string) => { try { localStorage.setItem(ACCOUNT_KEY, id); } catch { /* */ } };
/** Id stabile dell'account collegato (serve un token valido). */
export async function currentAccount(): Promise<string> {
  const r = await api<{ user: { permissionId: string } }>('https://www.googleapis.com/drive/v3/about?fields=user(permissionId)');
  return r.user.permissionId;
}

/** Token OAuth corrente (per il Picker), o null se scaduto. */
export const accessToken = () => (hasValidToken() ? tokenInfo!.token : null);

export async function api<T = any>(url: string, init: RequestInit = {}): Promise<T> {
  if (!hasValidToken()) throw new AuthError('Sessione Google scaduta');
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${tokenInfo!.token}`, 'Content-Type': 'application/json', ...(init.headers || {}) }
  });
  if (res.status === 401) {
    tokenInfo = null;
    throw new AuthError('Sessione Google scaduta');
  }
  if (!res.ok) throw new Error(`Google API ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.status === 204 ? (undefined as T) : res.json();
}

// ---------- Spreadsheet ----------

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';

async function findOrCreateSpreadsheet(knownId?: string): Promise<string> {
  if (knownId) {
    try {
      await api(`${SHEETS}/${knownId}?fields=spreadsheetId`);
      return knownId;
    } catch (e) {
      if (e instanceof AuthError) throw e;
    }
  }
  const q = encodeURIComponent(`name='${SHEET_TITLE}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`);
  const found = await api<{ files: { id: string }[] }>(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&orderBy=createdTime`);
  if (found.files?.length) return found.files[0].id;
  const created = await api<{ spreadsheetId: string }>(SHEETS, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title: SHEET_TITLE, locale: 'it_IT' },
      sheets: Object.values(TABS).map((title) => ({ properties: { title, gridProperties: { frozenRowCount: 1 } } }))
    })
  });
  return created.spreadsheetId;
}

async function ensureTabs(id: string) {
  const meta = await api<{ sheets: { properties: { title: string } }[] }>(`${SHEETS}/${id}?fields=sheets.properties.title`);
  const have = new Set(meta.sheets.map((s) => s.properties.title));
  const missing = Object.values(TABS).filter((t) => !have.has(t));
  if (missing.length)
    await api(`${SHEETS}/${id}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ requests: missing.map((title) => ({ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } })) })
    });
}

// ---------- Serializzazione ----------

function toRow(cols: string[], e: any): (string | number | boolean)[] {
  return cols.map((k) => {
    let v: any = k === 'splitMode' ? e.split?.mode : k === 'splitValue' ? e.split?.value : e[k];
    if (v === undefined || v === null) return '';
    if (JSONF.has(k)) return JSON.stringify(v);
    if (BOOL.has(k)) return v ? true : '';
    return v;
  });
}

function fromRow(col: Collection, header: string[], row: any[]): Entity | null {
  const o: any = {};
  header.forEach((k, i) => {
    const v = row[i];
    if (v === '' || v === undefined || v === null) return;
    // colonna di una versione più nuova dell'app: il valore si conserva così com'è
    if (!COLUMNS[col].includes(k)) o[k] = v;
    else if (NUM.has(k)) o[k] = Number(v);
    else if (BOOL.has(k)) o[k] = v === true || v === 'TRUE' || v === 'true' || v === 1;
    else if (JSONF.has(k)) { try { o[k] = JSON.parse(v); } catch { o[k] = []; } }
    else o[k] = String(v);
  });
  if (!o.id) return null;
  if ('splitMode' in o || 'splitValue' in o) {
    o.split = { mode: o.splitMode === 'amount' ? 'amount' : 'pct', value: o.splitValue ?? 100 };
    delete o.splitMode; delete o.splitValue;
  }
  if (col === 'movements') { o.planned = !!o.planned; o.refund = o.refund || 'none'; }
  if (col === 'recurrences') { o.active = !!o.active; o.skipped = o.skipped || []; }
  o.updatedAt = o.updatedAt || 0;
  return o as Entity;
}

type Data = Pick<AppState, Collection>;
const COLS = Object.keys(TABS) as Collection[];

async function pull(id: string): Promise<{ data: Data; headers: Record<Collection, string[]> }> {
  const ranges = COLS.map((c) => `ranges=${encodeURIComponent(TABS[c] + '!A1:ZZ')}`).join('&');
  const res = await api<{ valueRanges: { values?: any[][] }[] }>(`${SHEETS}/${id}/values:batchGet?${ranges}&valueRenderOption=UNFORMATTED_VALUE`);
  const data: any = {}, headers: any = {};
  COLS.forEach((c, i) => {
    const values = res.valueRanges[i]?.values ?? [];
    const [header = [], ...rows] = values;
    headers[c] = (header as any[]).map(String);
    data[c] = rows.map((r) => fromRow(c, headers[c], r)).filter(Boolean);
  });
  return { data, headers };
}

/** Colonne da scrivere: quelle note più quelle già sul foglio aggiunte da una versione più nuova dell'app. */
const columnsFor = (c: Collection, header: string[]) => [...COLUMNS[c], ...header.filter((k) => k && !COLUMNS[c].includes(k) && k !== 'split')];

async function push(id: string, data: Data, cols: Record<Collection, string[]>) {
  await api(`${SHEETS}/${id}/values:batchClear`, {
    method: 'POST',
    body: JSON.stringify({ ranges: COLS.map((c) => `${TABS[c]}!A1:ZZ`) })
  });
  await api(`${SHEETS}/${id}/values:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'RAW',
      data: COLS.map((c) => ({
        range: `${TABS[c]}!A1`,
        values: [cols[c], ...(data[c] as any[]).map((e) => toRow(cols[c], e))]
      }))
    })
  });
}

function mergeList<T extends { id: string; updatedAt: number }>(a: T[], b: T[], extra: string[] = []): T[] {
  const m = new Map<string, T>();
  for (const x of a) m.set(x.id, x);
  for (const y of b) {
    const x = m.get(y.id);
    if (!x || (y.updatedAt ?? 0) > (x.updatedAt ?? 0)) m.set(y.id, y);
    else if (extra.length) {
      // vince la copia locale: i campi che questa versione non conosce restano quelli del foglio
      const keep: any = {};
      for (const k of extra) if ((x as any)[k] === undefined && (y as any)[k] !== undefined) keep[k] = (y as any)[k];
      if (Object.keys(keep).length) m.set(y.id, { ...x, ...keep });
    }
  }
  return [...m.values()];
}

/** Scarica, unisce (vince la modifica più recente) e ricarica tutto sullo Sheet. */
export async function syncAll(local: AppState): Promise<{ data: Data; spreadsheetId: string }> {
  const id = await findOrCreateSpreadsheet(local.settings.spreadsheetId);
  await ensureTabs(id);
  const { data: remote, headers } = await pull(id);
  const data: any = {}, cols: any = {};
  for (const c of COLS) {
    cols[c] = columnsFor(c, headers[c]);
    data[c] = mergeList(local[c] as any[], remote[c] as any[], cols[c].slice(COLUMNS[c].length));
  }
  await push(id, data, cols);
  return { data, spreadsheetId: id };
}

export const sheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${id}`;
