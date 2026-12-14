import { useMemo, useState } from 'react';
import { Briefcase, CalendarRange, Clock, FileText, Search, Sparkle, Trash2 } from 'lucide-react';
import type { Kind, Movement, Split } from '../types';
import { useStore } from '../data/store';
import { AccountChips, AmountInput, CategoryGrid, Field, Segmented, Sheet, SplitPicker, Toggle, categoryUsage } from '../components/ui';
import { amountToInput, money, parseAmount, uid } from '../lib/format';
import { endOfMonth, formatDate, todayISO } from '../lib/dates';
import { Badge } from '../components/Icon';
import { defaultAccountId, fitsKind, myShare, refundOf } from '../lib/stats';
import { confirmDialog } from '../components/Dialog';
import { RefundLinks } from '../components/RefundLinks';
import { PdfPreview } from './DocReview';
import { calendarUrl, isPhone, timelineUrl } from '../lib/links';
import { propagateCategory, sameMerchantToConfirm, withOldName } from '../import/commit';

/** Icona in stile calendario Google: bordi colorati e il giorno del movimento. */
function CalendarIcon({ day }: { day: number }) {
  return (
    <svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">
      <rect x="3" y="3" width="30" height="30" rx="4" fill="#fff" />
      <path d="M7 3h22a4 4 0 0 1 4 4v1H3V7a4 4 0 0 1 4-4z" fill="#4285F4" />
      <path d="M3 8h5v21H7a4 4 0 0 1-4-4z" fill="#4285F4" />
      <path d="M28 8h5v19h-5z" fill="#FBBC04" />
      <path d="M8 28h20v5H7a4 4 0 0 1-4-4v-1z" fill="#34A853" />
      <path d="M28 27h5v2l-4 4h-1z" fill="#EA4335" />
      <text x="18" y="23.5" textAnchor="middle" fontSize="12" fontWeight="700" fill="#4285F4" fontFamily="Arial, sans-serif">{day}</text>
    </svg>
  );
}

/** Icona «Spostamenti»: percorso a zigzag con freccia e segnaposto di Maps. */
function TimelineIcon() {
  return (
    <svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">
      <path d="M5 31l7-8 6 5 9-11" fill="none" stroke="#4285F4" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M22.5 16.5l5-0.5-0.5 5" fill="none" stroke="#4285F4" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M24 2.5a6.5 6.5 0 0 0-6.5 6.5c0 4.6 6.5 10.5 6.5 10.5s6.5-5.9 6.5-10.5A6.5 6.5 0 0 0 24 2.5z" fill="#EA4335" />
      <circle cx="24" cy="9" r="2.4" fill="#fff" />
    </svg>
  );
}

/** Categorie dei giroconti: uscita dal conto di partenza, entrata sul conto di arrivo. */
const TRANSFER: Record<Kind, string> = { uscita: 'giroconto-out', entrata: 'giroconto-in' };

export type MovementDraft = Partial<Movement> & { kind?: Kind };

export function MovementForm({ initial, onClose }: { initial?: MovementDraft; onClose: () => void }) {
  const { state, upsert, upsertMany, remove } = useStore();
  const editing = !!initial?.id && state.movements.some((m) => m.id === initial.id);
  const [kind, setKind] = useState<Kind>(initial?.kind ?? 'uscita');
  const [amount, setAmount] = useState(amountToInput(initial?.amount));
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? '');
  const [accountId, setAccountId] = useState(initial?.accountId ?? defaultAccountId(state.accounts));
  const [date, setDate] = useState(initial?.date ?? todayISO());
  const [time, setTime] = useState(initial?.time ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [split, setSplit] = useState<Split>(initial?.split ?? { mode: 'pct', value: 100 });
  const [splitTouched, setSplitTouched] = useState(!!initial?.split);
  const [refund, setRefund] = useState(initial?.refund ?? 'none');
  // vuoto = rimborso dell'importo intero
  const [refundAmt, setRefundAmt] = useState(amountToInput(initial?.refundAmount));
  const [planned, setPlanned] = useState(initial?.planned ?? false);
  const [plannedTouched, setPlannedTouched] = useState(initial?.planned !== undefined);
  const [comp, setComp] = useState(!!(initial?.compFrom && initial?.compTo));
  const [compFrom, setCompFrom] = useState((initial?.compFrom ?? date).slice(0, 7));
  const [compTo, setCompTo] = useState((initial?.compTo ?? date).slice(0, 7));
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [extraordinary, setExtraordinary] = useState(!!initial?.extraordinary);
  // categoria esclusa: parte dell'importo che conta comunque nelle statistiche (vuoto = tutto escluso)
  const [counted, setCounted] = useState(amountToInput(initial?.countedAmount));
  const [error, setError] = useState('');
  // giroconto: conto di arrivo (uscita) o di partenza (entrata); il movimento gemello si crea e si aggiorna insieme
  const peer = initial?.transferId ? state.movements.find((m) => m.id === initial.transferId && !m.deleted) : undefined;
  const [otherAcc, setOtherAcc] = useState(peer?.accountId ?? '');
  // dopo «Registra» di un movimento da confermare: gli altri dello stesso ente da registrare insieme
  const [others, setOthers] = useState<{ list: Movement[]; pick: Set<string>; saved: Movement } | null>(null);

  // Uscite rimborsabili da collegare a un'entrata (busta paga): quelle da rimborsare, quelle già collegate a questa
  // e anche quelle collegate a un'altra entrata (per correggere un collegamento sbagliato: scegliendola si sposta qui)
  const refundsAvailable = useMemo(
    () => state.movements.filter((m) => !m.deleted && m.kind === 'uscita' && m.refund !== 'none'),
    [state.movements]
  );
  const incomeOf = useMemo(() => new Map(state.movements.filter((m) => !m.deleted && m.kind === 'entrata').map((m) => [m.id, m])), [state.movements]);
  const refundNote = (m: Movement) => {
    if (m.refund !== 'reimbursed' || !m.refundIncomeId || m.refundIncomeId === initial?.id) return undefined;
    const inc = incomeOf.get(m.refundIncomeId);
    return inc ? `ora con «${inc.description}» del ${formatDate(inc.date)}` : undefined;
  };
  // uscita già collegata a un'altra entrata esistente: non si propone tra quelle da aggiungere
  const linkedElsewhere = (m: Movement) => m.refund === 'reimbursed' && !!m.refundIncomeId && m.refundIncomeId !== initial?.id && incomeOf.has(m.refundIncomeId);
  const [preview, setPreview] = useState(false);
  const [linked, setLinked] = useState<Set<string>>(
    () => new Set(state.movements.filter((m) => !m.deleted && m.refundIncomeId && m.refundIncomeId === initial?.id).map((m) => m.id))
  );
  // entrata: «Contiene rimborso» (dalla ricorrenza o dal movimento) e uscite che rimborsa
  const [linkRefunds, setLinkRefunds] = useState(!!initial?.refundIn || linked.size > 0);
  // rimborso spese indicato in busta (letto dal documento o inserito a mano): mostra la differenza con le uscite collegate
  const [refundExp, setRefundExp] = useState(amountToInput(initial?.refundExpected));
  const refundExpValue = parseAmount(refundExp);
  const refundTarget = refundExp.trim() && Number.isFinite(refundExpValue) && refundExpValue > 0 ? refundExpValue : undefined;
  const linkedTotal = refundsAvailable.filter((m) => linked.has(m.id)).reduce((s, m) => s + refundOf(m), 0);
  // uscita: entrata che la rimborsa, scelta tra quelle con «Contiene rimborso» (vuoto = ancora da rimborsare)
  const [incomeId, setIncomeId] = useState(initial?.refundIncomeId && incomeOf.has(initial.refundIncomeId) ? initial.refundIncomeId : '');
  const refundIncomes = useMemo(() => [...incomeOf.values()]
    .filter((m) => m.refundIn || m.id === incomeId || state.movements.some((x) => !x.deleted && x.refundIncomeId === m.id))
    .sort((a, b) => b.date.localeCompare(a.date)), [incomeOf, incomeId, state.movements]);

  const usage = useMemo(() => categoryUsage(state.movements), [state.movements]);
  const value = parseAmount(amount);
  const refundValue = parseAmount(refundAmt);
  const countedValue = parseAmount(counted);
  // undefined = rimborso totale
  const refundAmount = refundAmt.trim() && Number.isFinite(refundValue) && !(Number.isFinite(value) && refundValue >= value)
    ? Math.max(0, refundValue) : undefined;
  const refunded = Number.isFinite(value) ? (refundAmount ?? value) : 0;
  const leftToMe = Number.isFinite(value) ? Math.max(0, myShare(value, split) - refunded) : 0;
  const cat = state.categories.find((c) => c.id === categoryId);
  // categoria esclusa dalle statistiche (es. giroconto): rimborso, previsione, straordinaria e competenza non hanno senso
  const excl = !!cat?.excluded;
  const exclHint = 'Non disponibile: la categoria è esclusa dalle statistiche';
  const isTransfer = categoryId === TRANSFER.uscita || categoryId === TRANSFER.entrata;

  const pickCategory = (id: string) => {
    setCategoryId(id);
    const c = state.categories.find((x) => x.id === id);
    if (c && !splitTouched) setSplit(c.split);
    if (!description || state.categories.some((x) => x.name === description)) setDescription(c?.name ?? '');
  };

  const changeKind = (k: Kind) => {
    setKind(k);
    // una categoria valida per entrambi resta scelta
    if (!cat || !fitsKind(cat, k)) setCategoryId('');
    if (k === 'entrata') setRefund('none');
  };

  const changeDate = (d: string) => {
    setDate(d);
    if (!plannedTouched) setPlanned(d > todayISO());
  };

  const save = () => {
    if (!Number.isFinite(value) || value <= 0) return setError("Inserisci un importo maggiore di zero");
    if (!categoryId) return setError('Scegli una categoria');
    if (excl && countedValue > value) return setError("La parte che conta nelle statistiche supera l'importo");
    const now = Date.now();
    const id = initial?.id ?? uid();
    // confermando un movimento importato con una descrizione nuova, il nome originale va all'inizio delle note
    const renamed = !!initial?.toConfirm && !!description.trim() && description.trim() !== (initial.description ?? '').trim();
    const m: Movement = {
      // campi non modificabili qui (documento, import, buoni pasto) restano quelli del movimento
      importId: initial?.importId, docFileId: initial?.docFileId, docName: initial?.docName, mealVouchers: initial?.mealVouchers,
      id, kind, amount: value, categoryId, accountId, date, time: time || undefined,
      description: description.trim() || cat?.name || '',
      split, refund: kind === 'uscita' && refund !== 'none' && !excl ? (incomeId ? 'reimbursed' : 'pending') : 'none',
      refundAmount: kind === 'uscita' && refund !== 'none' && !excl ? refundAmount : undefined,
      refundIncomeId: kind === 'uscita' && refund !== 'none' && !excl && incomeId ? incomeId : undefined,
      refundIn: kind === 'entrata' && linkRefunds ? true : undefined,
      refundExpected: kind === 'entrata' && linkRefunds ? refundTarget : undefined,
      compFrom: comp && !excl ? compFrom + '-01' : undefined,
      compTo: comp && !excl ? endOfMonth(compTo + '-01') : undefined,
      planned: planned && !excl, extraordinary: (extraordinary && !excl) || undefined,
      countedAmount: excl && countedValue > 0 ? countedValue : undefined, recurrenceId: initial?.recurrenceId, occurrence: initial?.occurrence,
      notes: (renamed ? withOldName(initial?.description, notes.trim()) : notes.trim()) || undefined, demo: initial?.demo, createdAt: initial?.createdAt ?? now, updatedAt: now
    };
    // giroconto con l'altro conto: il gemello ha tipo e categoria opposti, stessi importo, data, ora, descrizione e note
    if (isTransfer && otherAcc && otherAcc !== accountId) {
      const other: Kind = kind === 'uscita' ? 'entrata' : 'uscita';
      const twin: Movement = {
        ...(peer ?? { id: uid(), refund: 'none' as const, createdAt: now }),
        kind: other, categoryId: TRANSFER[other], accountId: otherAcc, amount: value, date, time: time || undefined,
        description: m.description, notes: m.notes, split: { mode: 'pct', value: 100 }, planned: m.planned, transferId: id, updatedAt: now
      };
      m.transferId = twin.id;
      upsertMany('movements', [m, twin]);
    } else {
      // tolto l'altro conto (o non più giroconto): il gemello creato qui si elimina, uno importato resta ma scollegato
      if (peer) {
        if (peer.importId) upsert('movements', { ...peer, transferId: undefined, updatedAt: now });
        else remove('movements', peer.id);
      }
      upsert('movements', m);
    }
    // categoria cambiata confermando un movimento importato: si adeguano gli altri dello stesso ente e gli import futuri
    if (initial?.toConfirm && initial.id) {
      const p = propagateCategory(state, initial as Movement, m);
      if (p.movements.length) upsertMany('movements', p.movements);
      if (p.rule) upsert('rules', p.rule);
    }
    if (kind === 'entrata') {
      const changes: Movement[] = [];
      for (const r of refundsAvailable) {
        const want = linkRefunds && linked.has(r.id);
        const has = r.refundIncomeId === id && r.refund === 'reimbursed';
        if (want && !has) changes.push({ ...r, refund: 'reimbursed', refundIncomeId: id });
        if (!want && has) changes.push({ ...r, refund: 'pending', refundIncomeId: undefined });
      }
      if (changes.length) upsertMany('movements', changes);
    }
    if (initial?.toConfirm && initial.id) {
      const list = sameMerchantToConfirm(state, initial as Movement);
      if (list.length) return setOthers({ list, pick: new Set(list.map((x) => x.id)), saved: m });
    }
    onClose();
  };

  // registra gli altri scelti con la stessa categoria e ripartizione (restano data, ora, importo, conto e note di ciascuno)
  const saveOthers = () => {
    if (!others) return;
    const sel = others.list.filter((x) => others.pick.has(x.id))
      .map((x) => {
        const renamed = x.description.trim() !== others.saved.description.trim();
        return { ...x, toConfirm: undefined, categoryId: others.saved.categoryId, split: others.saved.split,
          description: others.saved.description, notes: renamed ? withOldName(x.description, x.notes) : x.notes };
      });
    if (sel.length) upsertMany('movements', sel);
    onClose();
  };

  if (others) {
    const n = others.pick.size;
    const ocat = state.categories.find((c) => c.id === others.saved.categoryId);
    const toggle = (id: string, on: boolean) => setOthers((o) => { if (!o) return o; const p = new Set(o.pick); if (on) p.add(id); else p.delete(id); return { ...o, pick: p }; });
    return (
      <Sheet title="Altri movimenti dello stesso ente" onClose={onClose} footer={<>
        <button className="btn ghost" onClick={onClose}>Solo questo</button>
        <button className="btn primary grow" onClick={saveOthers} disabled={!n}>Registra {n} {n === 1 ? 'movimento' : 'movimenti'}</button>
      </>}>
        <p className="small">Ci sono altri <strong>{others.list.length}</strong> movimenti da confermare di «{initial?.description}». Li registro con la categoria <strong>{ocat?.name ?? ''}</strong>{others.saved.description !== initial?.description && <> e la descrizione <strong>{others.saved.description}</strong> (il nome originale va nelle note)</>}?</p>
        <div className="imp-list">
          {others.list.map((x) => (
            <label key={x.id} className={`imp-row ${others.pick.has(x.id) ? '' : 'off'}`}>
              <input type="checkbox" checked={others.pick.has(x.id)} onChange={(e) => toggle(x.id, e.target.checked)} aria-label="Registra" />
              <span className="imp-date">{formatDate(x.date)}{x.time && <small>{x.time}</small>}</span>
              <span className="imp-text">{x.description}{x.notes && <small>{x.notes}</small>}</span>
              <strong className={x.kind === 'entrata' ? 'pos' : ''}>{x.kind === 'entrata' ? '+' : '−'}{money(x.amount)}</strong>
            </label>
          ))}
        </div>
        <div className="chips">
          <button type="button" className="chip" onClick={() => setOthers({ ...others, pick: new Set(others.list.map((x) => x.id)) })}>Tutti</button>
          <button type="button" className="chip" onClick={() => setOthers({ ...others, pick: new Set() })}>Nessuno</button>
        </div>
      </Sheet>
    );
  }

  const del = async () => {
    if (!initial?.id) return;
    if (!await confirmDialog(peer
      ? `Eliminare questo giroconto? Viene eliminato anche il movimento sul conto ${state.accounts.find((a) => a.id === peer.accountId)?.name ?? 'collegato'}.`
      : initial.recurrenceId
      ? 'Eliminare questo movimento? Vale come "saltato" per questa occorrenza della ricorrenza: non verrà ricreato.'
      : 'Eliminare questo movimento?', { ok: 'Elimina', danger: true })) return;
    // libera eventuali rimborsi collegati
    const freed = state.movements.filter((m) => m.refundIncomeId === initial.id).map((m) => ({ ...m, refund: 'pending' as const, refundIncomeId: undefined }));
    if (freed.length) upsertMany('movements', freed);
    remove('movements', initial.id);
    if (peer) remove('movements', peer.id);
    onClose();
  };

  return (
    <Sheet title={initial?.toConfirm ? 'Registra movimento' : editing ? 'Modifica movimento' : initial?.recurrenceId ? 'Registra ricorrenza' : 'Nuovo movimento'} onClose={onClose}
      footer={<>
        {editing && <button className="btn ghost danger" onClick={del}><Trash2 size={18} /> Elimina</button>}
        {/* da confermare: salvando diventa un movimento normale (toConfirm non viene riportato) */}
        <button className="btn primary grow" onClick={save}>{initial?.toConfirm ? 'Registra' : 'Salva'}</button>
      </>}>
      <Segmented<Kind> className={`kind-switch ${kind}`} value={kind} onChange={changeKind} options={[
        { value: 'uscita', label: 'Uscita' }, { value: 'entrata', label: 'Entrata' }
      ]} />

      <div className="amount-row">
        {cat && <Badge icon={cat.icon} color={cat.color} size={44} />}
        <AmountInput big value={amount} onChange={setAmount} autoFocus={!editing} />
      </div>

      <Field label="Categoria">
        <CategoryGrid categories={state.categories} kind={kind} value={categoryId} onChange={pickCategory} usage={usage} />
      </Field>

      {/* data sopra, ora sotto; poi il calendario (solo da telefono) e la descrizione su due righe */}
      <div className="when-desc">
        <Field label="Data e ora">
          <div className="date-time">
            <input type="date" value={date} onChange={(e) => changeDate(e.target.value)} />
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Ora (facoltativa)" />
          </div>
        </Field>
        {isPhone && date && (
          <div className="side-btns">
            <a className="side-btn" href={calendarUrl(date, time)} target="_blank" rel="noopener" aria-label="Apri il calendario a questa data" title="Calendario">
              <CalendarIcon day={Number(date.slice(8, 10))} />
            </a>
            <a className="side-btn" href={timelineUrl(date)} target="_blank" rel="noopener" aria-label="Apri gli spostamenti di Google Maps a questa data" title="Spostamenti">
              <TimelineIcon />
            </a>
          </div>
        )}
        <div className="field">
          <span className="field-label label-with-action">
            <label htmlFor="mov-desc">Descrizione</label>
            {/* ricerca Google di quanto scritto nella descrizione (es. per capire chi è l'ente) */}
            {description.trim() && (
              <a className="label-action" href={`https://www.google.com/search?q=${encodeURIComponent(description.trim())}`}
                target="_blank" rel="noopener" aria-label="Cerca la descrizione su Google" title="Cerca su Google">
                <Search size={16} />
              </a>
            )}
          </span>
          <textarea id="mov-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value.replace(/\s*\n\s*/g, ' '))} placeholder="es. Supermercato" />
        </div>
      </div>

      <Field label={kind === 'uscita' ? 'Pagato con' : 'Accreditato su'}>
        <AccountChips accounts={state.accounts} value={accountId} onChange={setAccountId} />
      </Field>

      {isTransfer && (
        <Field label={kind === 'uscita' ? 'Verso il conto' : 'Dal conto'}
          hint={otherAcc ? `Registra anche ${kind === 'uscita' ? "l'entrata" : "l'uscita"} su questo conto` : "Facoltativo: scegli un conto per non registrare a mano l'altro movimento"}>
          <AccountChips accounts={state.accounts.filter((a) => a.id !== accountId)} value={otherAcc}
            onChange={(id) => setOtherAcc(id === otherAcc ? '' : id)} />
        </Field>
      )}

      <Field label="Ripartizione" hint={cat && cat.split.value !== 100 ? `Predefinita per ${cat.name}` : undefined}>
        <SplitPicker split={split} onChange={(s) => { setSplit(s); setSplitTouched(true); }} amount={value} kind={kind} />
      </Field>

      {excl && (
        <Field label="Parte che conta nelle statistiche"
          hint={countedValue > 0 && Number.isFinite(value)
            ? `Escluso ${money(Math.max(0, value - countedValue))} · conta ${money(Math.min(countedValue, value))}`
            : 'Vuoto: il totale è escluso dalle statistiche'}>
          <div className="refund-amount">
            <AmountInput value={counted} onChange={setCounted} placeholder="Niente" />
            {counted && <button type="button" className="btn small ghost" onClick={() => setCounted('')}>Niente</button>}
          </div>
        </Field>
      )}

      <div className="toggles">
        {kind === 'uscita' && (
          <Toggle checked={refund !== 'none'} onChange={(v) => setRefund(v ? (refund === 'reimbursed' ? 'reimbursed' : 'pending') : 'none')}
            icon={<Briefcase size={20} />} label="Rimborsabile" disabled={excl}
            hint={excl ? exclHint : refund === 'none' ? 'Nessun rimborso'
              : incomeId ? 'Rimborsata: la parte rimborsata non conta nelle tue spese'
              : "Da rimborsare: scegli l'entrata che la rimborsa quando arriva"} />
        )}
        {kind === 'uscita' && refund !== 'none' && !excl && (
          <Field label="Rimborsata da" hint={!refundIncomes.some((m) => m.date >= date) && !incomeId ? 'Nessuna entrata con «Contiene rimborso» da questa data in poi' : undefined}>
            <select value={incomeId} onChange={(e) => setIncomeId(e.target.value)}>
              <option value="">Non ancora rimborsata</option>
              {refundIncomes.filter((m) => m.date >= date || m.id === incomeId).map((m) => (
                <option key={m.id} value={m.id}>{m.description} · {formatDate(m.date)} · {money(m.amount)}</option>
              ))}
            </select>
          </Field>
        )}
        {kind === 'uscita' && refund !== 'none' && !excl && (
          <Field label="Importo rimborsato"
            hint={leftToMe > 0 ? `${money(leftToMe)} restano a tuo carico e contano come spesa` : 'Rimborso totale: non conta nelle tue spese'}>
            <div className="refund-amount">
              <AmountInput value={refundAmt} onChange={setRefundAmt}
                placeholder={Number.isFinite(value) && value > 0 ? amountToInput(value) : 'Tutto'} />
              {refundAmt && <button type="button" className="btn small ghost" onClick={() => setRefundAmt('')}>Tutto</button>}
            </div>
          </Field>
        )}
        <Toggle checked={planned} onChange={(v) => { setPlanned(v); setPlannedTouched(true); }} icon={<Clock size={20} />}
          label={kind === 'uscita' ? 'Spesa prevista / ipotetica' : 'Entrata prevista'}
          disabled={excl} hint={excl ? exclHint : 'Conta solo nelle proiezioni, non nel consuntivo'} />
        <Toggle checked={extraordinary} onChange={setExtraordinary} icon={<Sparkle size={20} />}
          label={kind === 'uscita' ? 'Spesa straordinaria' : 'Entrata straordinaria'}
          disabled={excl} hint={excl ? exclHint : 'Una tantum: conta nei totali ma non nelle medie né nella previsione'} />
        <Toggle checked={comp} onChange={setComp} icon={<CalendarRange size={20} />} label="Periodo di competenza" disabled={excl}
          hint={excl ? exclHint : "Es. bolletta bimestrale: l'importo viene spalmato sui mesi"} />
      </div>

      {comp && !excl && (
        <div className="row-2">
          <Field label="Dal mese"><input type="month" value={compFrom} onChange={(e) => setCompFrom(e.target.value)} /></Field>
          <Field label="Al mese"><input type="month" value={compTo} onChange={(e) => setCompTo(e.target.value)} /></Field>
        </div>
      )}

      {kind === 'entrata' && (
        <div className="toggles">
          <Toggle checked={linkRefunds} onChange={setLinkRefunds} icon={<Briefcase size={20} />} label="Contiene rimborso"
            hint={linkRefunds
              ? (linkedTotal > 0 ? `${money(linkedTotal)} di rimborsi (${linked.size}): non contano come reddito` : 'Aggiungi le uscite rimborsate da questa entrata')
              : `${refundsAvailable.filter((m) => m.refund === 'pending' && m.date <= date).length} uscite da rimborsare`} />
        </div>
      )}
      {kind === 'entrata' && linkRefunds && (
        <>
        <Field label="Rimborso spese in busta" hint="Vuoto se non lo sai: senza importo non si vede la differenza">
          <AmountInput value={refundExp} onChange={setRefundExp} placeholder="—" />
        </Field>
        <Field label="Uscite rimborsate">
          <RefundLinks selected={[...linked]} categories={state.categories} near={date} noteOf={refundNote} target={refundTarget}
            candidates={refundsAvailable.filter((m) => linked.has(m.id) || (m.date <= date && !linkedElsewhere(m)))}
            onChange={(ids) => setLinked(new Set(ids))} />
        </Field>
        </>
      )}

      {editing && initial?.docFileId && (
        <button type="button" className="btn ghost doc-open" onClick={() => setPreview(true)}>
          <FileText size={18} /> Documento: {initial.docName ?? 'anteprima'}
        </button>
      )}
      {preview && initial?.docFileId && <PdfPreview fileId={initial.docFileId} name={initial.docName ?? 'Documento'} onClose={() => setPreview(false)} />}

      <Field label="Note"><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      {error && <div className="error-msg">{error}</div>}
    </Sheet>
  );
}
