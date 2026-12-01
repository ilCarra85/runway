// Previsione mese per mese (sezione Previsioni).
// Per ogni mese e categoria:
// - ricorrenza attiva in quel mese → movimenti già registrati + occorrenze future della ricorrenza;
//   se l'importo della ricorrenza viene dai documenti (bollette, buste) si usa lo stesso mese degli anni precedenti;
// - altrimenti → stesso mese degli anni precedenti (media degli ultimi due), o la media mensile se mancano dati;
//   se nel mese c'è già di più registrato, vale il registrato;
// - voci regolari (stipendio, bollette): i mesi passati non ancora arrivati si aspettano nel mese in corso;
// - più i movimenti segnati come previsti.
// Le categorie escluse dalle statistiche non contano; quelle escluse dalle previsioni non vengono stimate.

import type { AppState, Kind, Movement, Recurrence } from '../types';
import { addDays, addMonths, endOfMonth, startOfMonth, todayISO } from './dates';
import { nthDate, occurrencesBetween } from './recurrence';
import { alive, allocation, effectiveMine, makeCtx, myShare, type Ctx } from './stats';

export type FcSource = 'ricorrenza' | 'storico' | 'media' | 'registrato' | 'previsto' | 'arretrato';

export interface FcLine { categoryId: string; kind: Kind; amount: number; source: FcSource }

export interface FcMonth {
  month: string; // primo giorno del mese
  income: number;
  expense: number;
  saving: number;
  /** Risparmio accumulato dall'inizio della previsione a fine mese. */
  cumulative: number;
  lines: FcLine[];
  /** Mese in corso: contiene anche movimenti già avvenuti. */
  current?: boolean;
}

/** Ultima data in cui la ricorrenza può avere un'occorrenza (undefined = senza fine). */
function lastDate(r: Recurrence): string | undefined {
  if (r.endMode === 'volte') return nthDate(r, Math.max(0, (r.count ?? 1) - 1));
  if (r.endMode === 'data') return r.until;
  return undefined;
}

const running = (r: Recurrence, from: string, to: string) => {
  if (!r.active || !r.start || r.start > to) return false;
  const last = lastDate(r);
  return !last || last >= from;
};

/** Mesi (primo giorno) toccati dal movimento, con la frazione di competenza. */
function monthsOf(m: Movement): [string, number][] {
  if (m.compFrom && m.compTo && m.compTo >= m.compFrom) {
    const out: [string, number][] = [];
    for (let mo = startOfMonth(m.compFrom); mo <= m.compTo; mo = addMonths(mo, 1)) {
      const f = allocation(m, mo, endOfMonth(mo));
      if (f > 0) out.push([mo, f]);
    }
    return out;
  }
  return [[startOfMonth(m.date), 1]];
}

const key = (c: string, k: Kind) => `${c}|${k}`;

/** Storico: categoria|tipo → mese → quota mia (senza previsti, straordinari, categorie escluse). */
function history(state: AppState, ctx: Ctx, before: string): Map<string, Map<string, number>> {
  const h = new Map<string, Map<string, number>>();
  for (const m of state.movements) {
    if (m.deleted || m.planned || m.extraordinary) continue;
    const c = ctx.cats.get(m.categoryId);
    if (!c || c.excluded || c.noForecast) continue;
    const v = effectiveMine(m, ctx);
    if (!v) continue;
    for (const [mo, f] of monthsOf(m)) {
      if (mo >= before) continue;
      const k = key(m.categoryId, m.kind);
      if (!h.has(k)) h.set(k, new Map());
      const row = h.get(k)!;
      row.set(mo, (row.get(mo) ?? 0) + v * f);
    }
  }
  return h;
}

export function monthlyForecast(state: AppState, months = 12): FcMonth[] {
  const ctx = makeCtx(state);
  const today = todayISO();
  const cur = startOfMonth(today);
  // inizio dei dati: data del primo movimento (non la competenza, che può risalire a mesi prima)
  let first: string | undefined;
  for (const m of state.movements) if (!m.deleted && !m.planned && (!first || m.date < first)) first = m.date;
  if (!first) return [];
  const firstMonth = startOfMonth(first);
  const hist = history(state, ctx, cur);
  // mesi completi di storico disponibili
  const histMonths: string[] = [];
  for (let mo = firstMonth; mo < cur; mo = addMonths(mo, 1)) histMonths.push(mo);
  const last12 = histMonths.slice(-12);
  // voci regolari (quasi ogni mese: stipendio, bollette…): i mesi dopo l'ultimo dato non sono zero ma non ancora arrivati
  // (per competenza la busta di novembre arriva a dicembre)
  const lastData = new Map<string, string>();
  // solo le voci con periodo di competenza (dai documenti): le altre, se un mese mancano, valgono zero
  const withComp = new Map<string, [number, number]>();
  for (const m of state.movements) {
    if (m.deleted || m.planned) continue;
    const k = key(m.categoryId, m.kind), c = withComp.get(k) ?? [0, 0];
    c[0]++; if (m.compFrom && m.compTo) c[1]++;
    withComp.set(k, c);
  }
  for (const [k, row] of hist) {
    const wc = withComp.get(k);
    if (!wc || wc[1] < wc[0] / 2) continue;
    const filled = histMonths.filter((p) => (row.get(p) ?? 0) > 0);
    if (histMonths.length >= 3 && filled.length >= histMonths.length * 0.75) lastData.set(k, filled[filled.length - 1]);
  }
  const recs = alive(state.recurrences).filter((r) => r.active && !ctx.cats.get(r.categoryId)?.excluded);

  /** Stima dallo storico: stesso mese degli ultimi due anni disponibili, altrimenti media mensile. */
  const seasonal = (k: string, mo: string): { v: number; source: FcSource } => {
    const row = hist.get(k);
    if (!row) return { v: 0, source: 'storico' };
    const same: string[] = [];
    for (let y = 1; y <= 5 && same.length < 2; y++) {
      const p = addMonths(mo, -12 * y);
      if (p >= firstMonth && p < cur && !(lastData.has(k) && p > lastData.get(k)!)) same.push(p);
    }
    if (same.length) return { v: same.reduce((s, p) => s + (row.get(p) ?? 0), 0) / same.length, source: 'storico' };
    if (!last12.length) return { v: 0, source: 'media' };
    return { v: last12.reduce((s, p) => s + (row.get(p) ?? 0), 0) / last12.length, source: 'media' };
  };

  // mesi passati delle voci regolari non ancora arrivati: si aspettano nel mese in corso
  const backlog = new Map<string, number>();
  // al massimo due mesi: una voce ferma da più tempo è finita, non in ritardo
  for (const [k, last] of lastData)
    if (last >= addMonths(cur, -3)) for (let p = addMonths(last, 1); p < cur; p = addMonths(p, 1)) backlog.set(k, (backlog.get(k) ?? 0) + seasonal(k, p).v);

  const out: FcMonth[] = [];
  let cumulative = 0;
  for (let i = 0; i < months; i++) {
    const mo = addMonths(cur, i);
    const end = endOfMonth(mo);
    const lines = new Map<string, FcLine>();
    const add = (categoryId: string, kind: Kind, amount: number, source: FcSource) => {
      if (Math.abs(amount) < 0.005) return;
      const k = `${key(categoryId, kind)}|${source}`;
      const l = lines.get(k);
      if (l) l.amount += amount; else lines.set(k, { categoryId, kind, amount, source });
    };

    // movimenti già registrati nel mese (reali) e previsti
    const real = new Map<string, number>();
    for (const m of state.movements) {
      if (m.deleted || ctx.cats.get(m.categoryId)?.excluded) continue;
      const f = allocation(m, mo, end);
      if (!f) continue;
      const v = effectiveMine(m, ctx) * f;
      if (!v) continue;
      if (m.planned) add(m.categoryId, m.kind, v, 'previsto');
      else real.set(key(m.categoryId, m.kind), (real.get(key(m.categoryId, m.kind)) ?? 0) + v);
    }

    // ricorrenze attive nel mese, per categoria
    const recBy = new Map<string, Recurrence[]>();
    for (const r of recs) {
      if (!running(r, mo, end)) continue;
      const k = key(r.categoryId, r.kind);
      if (!recBy.has(k)) recBy.set(k, []);
      recBy.get(k)!.push(r);
    }

    const keys = new Set<string>([...hist.keys(), ...real.keys(), ...recBy.keys()]);
    for (const k of keys) {
      const [categoryId, kind] = k.split('|') as [string, Kind];
      const c = ctx.cats.get(categoryId);
      const done = real.get(k) ?? 0;
      const rs = recBy.get(k);
      const est = c?.noForecast ? { v: 0, source: 'storico' as FcSource } : seasonal(k, mo);
      if (rs) {
        // importo dai documenti (bollette, buste): lo stesso mese degli anni precedenti è più fedele
        if (rs.every((r) => r.driveFolderId) && est.v > 0) {
          if (done >= est.v) add(categoryId, kind, done, 'registrato');
          else add(categoryId, kind, est.v, est.source);
          continue;
        }
        if (done) add(categoryId, kind, done, 'registrato');
        const from = mo > today ? mo : addDays(today, 1);
        for (const r of rs)
          for (const d of occurrencesBetween(r, from, end))
            if (!ctx.registered.has(`${r.id}|${d}`)) add(categoryId, kind, myShare(r.amount, r.split), 'ricorrenza');
        continue;
      }
      if (done >= est.v) add(categoryId, kind, done, 'registrato');
      else add(categoryId, kind, est.v, est.source);
    }

    if (i === 0) for (const [k, v] of backlog) { const [c, kind] = k.split('|') as [string, Kind]; add(c, kind, v, 'arretrato'); }

    const ls = [...lines.values()].sort((a, b) => b.amount - a.amount);
    const income = ls.filter((l) => l.kind === 'entrata').reduce((s, l) => s + l.amount, 0);
    const expense = ls.filter((l) => l.kind === 'uscita').reduce((s, l) => s + l.amount, 0);
    cumulative += income - expense;
    out.push({ month: mo, income, expense, saving: income - expense, cumulative, lines: ls, current: i === 0 });
  }
  return out;
}
