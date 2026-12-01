import { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, ChevronRight, Clock, PiggyBank, TriangleAlert } from 'lucide-react';
import { useStore } from '../data/store';
import { Badge } from '../components/Icon';
import { AmountInput, Segmented, Sheet } from '../components/ui';
import { MonthlyChart } from '../components/MonthlyChart';
import { monthlyForecast, type FcLine, type FcMonth, type FcSource } from '../lib/forecast';
import { NORM_DAYS, NORM_LABEL, type NormUnit } from '../lib/stats';
import { daysBetween, endOfMonth, monthLabel } from '../lib/dates';
import { money, money0, parseAmount } from '../lib/format';

const SOURCE: Record<FcSource, string> = {
  ricorrenza: 'Ricorrenza',
  storico: 'Come gli anni scorsi',
  media: 'Media mensile',
  registrato: 'Già registrato',
  previsto: 'Spesa prevista',
  arretrato: 'Mese scorso, in arrivo'
};

export function Forecast() {
  const { state } = useStore();
  const months = useMemo(() => monthlyForecast(state, 12), [state]);
  const [unit, setUnit] = useState<NormUnit>(() => (localStorage.getItem('runway.fcUnit') as NormUnit) || 'mese');
  const [open, setOpen] = useState<FcMonth | null>(null);
  const [whatIf, setWhatIf] = useState('');
  const setU = (u: NormUnit) => { setUnit(u); try { localStorage.setItem('runway.fcUnit', u); } catch { /* */ } };

  if (!months.length) return <div className="page"><p className="muted center">Servono dei movimenti per fare una previsione.</p></div>;

  const income = months.reduce((s, m) => s + m.income, 0);
  const expense = months.reduce((s, m) => s + m.expense, 0);
  const saving = income - expense;
  const days = daysBetween(months[0].month, endOfMonth(months[months.length - 1].month)) + 1;
  const norm = (v: number) => (v / days) * NORM_DAYS[unit];
  const negative = months.filter((m) => m.saving < 0);
  const lowest = months.reduce((a, m) => (m.cumulative < a.cumulative ? m : a), months[0]);
  const extra = parseAmount(whatIf);
  const fcWhatIf = Number.isFinite(extra) && extra > 0 ? saving - extra : null;

  return (
    <div className="page">
      <Segmented value={unit} onChange={setU} className="small"
        options={[{ value: 'settimana', label: 'Sett.' }, { value: 'mese', label: 'Mese' }, { value: 'anno', label: 'Anno' }]} />
      <p className="range-note">{monthLabel(months[0].month)} – {monthLabel(months[months.length - 1].month)} · solo la tua quota</p>

      <section className="hero card">
        <div className="hero-main">
          <span className="hero-label"><PiggyBank size={18} /> Risparmio previsto {NORM_LABEL[unit]}</span>
          <span className={`hero-value ${saving < 0 ? 'neg' : ''}`}>{money0(norm(saving))}</span>
          <span className="hero-sub">{money0(saving)} nei prossimi 12 mesi · {income > 0 ? `${Math.round((saving / income) * 100)}% delle entrate` : '—'}</span>
        </div>
        <div className="hero-tiles">
          <div className="tile">
            <span className="tile-label"><ArrowDownLeft size={16} /> Entrate {NORM_LABEL[unit]}</span>
            <strong className="pos">{money0(norm(income))}</strong>
            <small>{money0(income)} totali</small>
          </div>
          <div className="tile">
            <span className="tile-label"><ArrowUpRight size={16} /> Uscite {NORM_LABEL[unit]}</span>
            <strong>{money0(norm(expense))}</strong>
            <small>{money0(expense)} totali</small>
          </div>
        </div>
      </section>

      {negative.length > 0 && (
        <section className="card notice">
          <TriangleAlert size={18} className="neg" />{' '}
          <strong>{negative.length === 1 ? '1 mese' : `${negative.length} mesi`} in negativo:</strong>{' '}
          {negative.map((m) => `${monthLabel(m.month)} (${money0(m.saving)})`).join(', ')}.
          {lowest.cumulative < 0 && <> L'accumulato scende fino a <strong className="neg">{money0(lowest.cumulative)}</strong> a {monthLabel(lowest.month)}: in quel periodo le sole entrate non bastano.</>}
        </section>
      )}

      <section className="card">
        <h3 className="card-title">Entrate e uscite previste</h3>
        <MonthlyChart data={months.map((m) => ({ month: m.month, income: m.income, expense: m.expense }))} label="Entrate e uscite previste nei prossimi 12 mesi" />
      </section>

      <section className="card">
        <h3 className="card-title">Mese per mese</h3>
        <div className="list">
          {months.map((m) => (
            <button key={m.month} className="row" onClick={() => setOpen(m)}>
              <span className="row-main">
                <span className="row-title">{monthLabel(m.month)}{m.current && <span className="tag tag-planned">in corso</span>}</span>
                <span className="row-sub">Entrate {money0(m.income)} · Uscite {money0(m.expense)} · accumulato {money0(m.cumulative)}</span>
              </span>
              <span className="row-amount"><strong className={m.saving < 0 ? 'neg' : 'pos'}>{m.saving >= 0 ? '+' : ''}{money0(m.saving)}</strong></span>
              <ChevronRight size={18} className="muted" />
            </button>
          ))}
        </div>
      </section>

      <section className="card">
        <div className="whatif">
          <span><Clock size={16} /> E se spendessi…</span>
          <AmountInput value={whatIf} onChange={setWhatIf} placeholder="es. 2.000" />
        </div>
        {fcWhatIf !== null && (
          <p className="whatif-result">
            Il risparmio dei prossimi 12 mesi passerebbe a <strong className={fcWhatIf < 0 ? 'neg' : 'pos'}>{money0(fcWhatIf)}</strong>
            {saving > 0 && <> ({Math.round((extra / saving) * 100)}% del risparmio previsto)</>}.
          </p>
        )}
      </section>

      <p className="muted small">
        Come si calcola: le ricorrenze nei loro mesi; le voci che variano (bollette, buste paga, spese senza ricorrenza) come lo stesso
        mese degli ultimi due anni, o con la media mensile se mancano dati; più le spese segnate come previste. Nel mese in corso conta
        ciò che è già registrato se supera la stima. Le categorie escluse dalle previsioni non vengono stimate.
      </p>

      {open && <MonthSheet m={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function MonthSheet({ m, onClose }: { m: FcMonth; onClose: () => void }) {
  const { state } = useStore();
  const cats = new Map(state.categories.map((c) => [c.id, c]));
  const group = (kind: 'entrata' | 'uscita', title: string, total: number) => {
    const ls = m.lines.filter((l) => l.kind === kind);
    if (!ls.length) return null;
    return (
      <>
        <h4 className="sheet-sub">{title} <span className="muted">{money(total)}</span></h4>
        <div className="list">{ls.map((l, i) => <Line key={i} l={l} c={cats.get(l.categoryId)} />)}</div>
      </>
    );
  };
  return (
    <Sheet title={monthLabel(m.month)} onClose={onClose}>
      <p className="muted small">
        Risparmio previsto <strong className={m.saving < 0 ? 'neg' : 'pos'}>{money(m.saving)}</strong> · accumulato a fine mese {money(m.cumulative)}
      </p>
      {group('entrata', 'Entrate', m.income)}
      {group('uscita', 'Uscite', m.expense)}
    </Sheet>
  );
}

function Line({ l, c }: { l: FcLine; c?: { name: string; icon: string; color: string } }) {
  return (
    <div className="row">
      <Badge icon={c?.icon ?? 'CircleHelp'} color={c?.color ?? '#64748b'} />
      <span className="row-main">
        <span className="row-title">{c?.name ?? 'Senza categoria'}</span>
        <span className="row-sub">{SOURCE[l.source]}</span>
      </span>
      <span className="row-amount"><strong className={l.kind === 'entrata' ? 'pos' : ''}>{money(l.amount)}</strong></span>
    </div>
  );
}
