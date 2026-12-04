// Movimenti di una categoria o di un gruppo (da "Spese per categoria" in Home), anno per anno.
// Con accountId: tutti i movimenti di un conto (dai saldi in Home), con l'importo intero come nel saldo;
// ci sono anche i movimenti previsti (segnati come previsti, prossime scadenze delle ricorrenze nei 12 mesi, data futura),
// con l'etichetta «Prevista» e fuori dai totali, come nel saldo.
import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { useStore } from '../data/store';
import { Badge } from '../components/Icon';
import { Sheet } from '../components/ui';
import { VIRTUAL_PREFIX, effectiveMine, makeCtx, upcomingMovements } from '../lib/stats';
import { addMonths, formatDate, monthLabel, todayISO } from '../lib/dates';
import { money } from '../lib/format';
import type { Movement } from '../types';

/** Note brevi: per i bonifici importati dall'estratto conta la causale ("PER: …"), non l'intestazione della banca. */
function shortNote(n: string): string {
  const per = n.match(/PER:\s*(.+?)(?:\s*·?\s*(?:TRN|COMM|SPESE|E2E ID)\b|$)/i);
  return (per ? per[1] : n).replace(/\s*·\s*/g, ' ').trim();
}

export function CategoryMovements({ title, categoryIds = [], accountId, initialYear, onClose, onEdit }: {
  title: string;
  categoryIds?: string[];
  accountId?: string;
  initialYear: string;
  onClose: () => void;
  onEdit: (m: Movement) => void;
}) {
  const { state } = useStore();
  const ctx = useMemo(() => makeCtx(state), [state]);
  const ids = useMemo(() => new Set(categoryIds), [categoryIds]);
  const today = todayISO();
  const all = useMemo(() => {
    if (!accountId) return state.movements.filter((m) => !m.deleted && !m.planned && ids.has(m.categoryId));
    const upcoming = upcomingMovements(state, today, addMonths(today, 12));
    return [...state.movements, ...upcoming].filter((m) => !m.deleted && m.accountId === accountId);
  }, [state, ids, accountId, today]);
  // conto: previsto = segnato come previsto, scadenza futura di una ricorrenza o movimento con data futura (non ancora nel saldo)
  const future = (m: Movement) => !!accountId && (m.planned || m.date > today);
  const open = (m: Movement) => {
    // scadenza futura di una ricorrenza: si apre come registrazione anticipata
    if (m.id.startsWith(VIRTUAL_PREFIX)) {
      const { id: _id, createdAt: _c, updatedAt: _u, ...draft } = m;
      onEdit({ ...draft, planned: false } as Movement);
    } else onEdit(m);
  };
  // anni sfogliabili: dal primo movimento all'anno in corso (o all'ultimo con movimenti previsti)
  const lastYear = all.reduce((y, m) => (m.date.slice(0, 4) > y ? m.date.slice(0, 4) : y), todayISO().slice(0, 4));
  const firstYear = all.reduce((y, m) => (m.date.slice(0, 4) < y ? m.date.slice(0, 4) : y), lastYear);
  const [year, setYear] = useState(initialYear < firstYear ? firstYear : initialYear > lastYear ? lastYear : initialYear);
  const shift = (n: number) => setYear(String(Number(year) + n));

  const list = all.filter((m) => m.date.startsWith(year)).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  // conto: importo intero con segno (entrate +, uscite −); categoria: la mia quota di spesa (entrate in negativo)
  const mine = (m: Movement) => accountId ? (m.kind === 'entrata' ? m.amount : -m.amount) : effectiveMine(m, ctx) * (m.kind === 'entrata' ? -1 : 1);
  const counted = (ms: Movement[]) => ms.filter((m) => !future(m)).reduce((s, m) => s + mine(m), 0);
  const total = counted(list);
  const byMonth = new Map<string, Movement[]>();
  for (const m of list) {
    const k = m.date.slice(0, 7) + '-01';
    if (!byMonth.has(k)) byMonth.set(k, []);
    byMonth.get(k)!.push(m);
  }
  const accounts = new Map(state.accounts.map((a) => [a.id, a.name]));
  const group = categoryIds.length > 1 || !!accountId;

  return (
    <Sheet title={title} onClose={onClose}>
      <div className="month-nav">
        <button className="icon-btn" aria-label="Anno precedente" disabled={year <= firstYear} onClick={() => shift(-1)}><ChevronLeft /></button>
        <span className="month-label">{year}</span>
        <button className="icon-btn" aria-label="Anno successivo" disabled={year >= lastYear} onClick={() => shift(1)}><ChevronRight /></button>
      </div>
      <p className="muted small center">
        {list.length
          ? accountId
            ? <>{list.length} movimenti · entrate meno uscite <strong className={total < 0 ? 'neg' : 'pos'}>{money(total)}</strong> · importi interi</>
            : <>{list.length} movimenti · totale <strong>{money(total)}</strong> · solo la tua quota</>
          : 'Nessun movimento in questo anno.'}
      </p>
      {[...byMonth].map(([mo, ms]) => (
        <div key={mo}>
          <h4 className="sheet-sub">{monthLabel(mo)} <span className="muted">{money(counted(ms))}</span></h4>
          <div className="list">
            {ms.map((m) => {
              const c = ctx.cats.get(m.categoryId);
              const v = accountId ? m.amount : effectiveMine(m, ctx);
              return (
                <button key={m.id} className={`row ${future(m) ? 'planned' : ''}`} onClick={() => open(m)}>
                  <Badge icon={c?.icon ?? 'CircleHelp'} color={c?.color ?? '#64748b'} size={34} />
                  <span className="row-main">
                    <span className="row-title">{m.description || c?.name}{m.extraordinary && <span className="tag tag-planned">straordinaria</span>}</span>
                    {future(m) && <span className="row-tags"><span className="tag tag-planned"><Clock size={12} /> Prevista</span></span>}
                    <span className="row-sub">{formatDate(m.date)} · {group && c ? `${c.name}${accountId ? '' : ' · '}` : ''}{accountId ? '' : accounts.get(m.accountId) ?? ''}</span>
                    {m.notes && <span className="row-note">{shortNote(m.notes)}</span>}
                  </span>
                  <span className="row-amount">
                    <strong className={m.kind === 'entrata' ? 'pos' : ''}>{m.kind === 'entrata' ? '+' : accountId ? '−' : ''}{money(v)}</strong>
                    {Math.abs(v - m.amount) > 0.005 && <small>su {money(m.amount)}</small>}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </Sheet>
  );
}
