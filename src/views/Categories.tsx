import { useState } from 'react';
import { EyeOff, Plus, Star, TrendingUp, Trash2 } from 'lucide-react';
import type { Account, AccountKind, AppState, Category, CategoryKind, Kind, Split } from '../types';
import { useStore } from '../data/store';
import { Badge, ICONS, Icon } from '../components/Icon';
import { Field, Segmented, Sheet, SplitBadge, SplitPicker, Toggle, groupCategories } from '../components/ui';
import { COLORS } from '../data/seed';
import { uid } from '../lib/format';
import { confirmDialog } from '../components/Dialog';
import { fitsKind } from '../lib/stats';

const KIND_OPTIONS: { value: CategoryKind; label: string }[] = [
  { value: 'uscita', label: 'Uscita' }, { value: 'entrata', label: 'Entrata' }, { value: 'entrambe', label: 'Entrambe' }
];

/** Cambio di tipo: avvisa se ci sono movimenti dell'altro tipo che resterebbero con una categoria non valida. */
async function kindChangeOk(state: AppState, c: Category, kind: CategoryKind): Promise<boolean> {
  if (kind === 'entrambe' || kind === c.kind) return true;
  const other = state.movements.filter((m) => !m.deleted && m.categoryId === c.id && m.kind !== kind).length;
  if (!other) return true;
  return confirmDialog(`«${c.name}» è usata da ${other} ${kind === 'uscita' ? 'entrate' : 'uscite'}: resteranno con questa categoria, ma non potrai più sceglierla per quel tipo. Continuare?`, { ok: 'Cambia' });
}

export function Categories() {
  const { state, upsert } = useStore();
  const [show, setShow] = useState<'tutte' | Kind>('tutte');
  const [edit, setEdit] = useState<Category | 'new' | null>(null);
  const groups = groupCategories(state.categories.filter((c) => !c.deleted && (show === 'tutte' || fitsKind(c, show))));
  const setKind = async (c: Category, kind: CategoryKind) => {
    if (await kindChangeOk(state, c, kind)) upsert('categories', { ...c, kind, updatedAt: Date.now() });
  };
  return (
    <div className="page">
      <div className="page-actions">
        <Segmented<'tutte' | Kind> value={show} onChange={setShow} options={[{ value: 'tutte', label: 'Tutte' }, { value: 'uscita', label: 'Uscite' }, { value: 'entrata', label: 'Entrate' }]} />
        <button className="btn primary" onClick={() => setEdit('new')}><Plus size={18} /> Nuova</button>
      </div>
      <p className="muted small">Per ogni categoria scegli se vale per le uscite, per le entrate o per entrambe: compare solo dove serve.</p>
      {groups.map(([g, cs]) => (
        <section key={g}>
          <h3 className="section-title">{g}</h3>
          <div className="card list">
            {cs.map((c) => (
              <div key={c.id} className="row cat-row">
                <button className="cat-open" onClick={() => setEdit(c)}>
                  <Badge icon={c.icon} color={c.color} />
                  <span className="row-main">
                    <span className="row-title">{c.name}</span>
                    <span className="row-tags">
                      <SplitBadge split={c.split} />
                      {c.excluded && <span className="tag"><EyeOff size={12} /> Esclusa dalle statistiche</span>}
                      {!c.excluded && c.noForecast && <span className="tag"><TrendingUp size={12} /> Esclusa dalle previsioni</span>}
                    </span>
                  </span>
                </button>
                <Segmented<CategoryKind> className="small cat-kind" value={c.kind} onChange={(v) => setKind(c, v)} options={KIND_OPTIONS} />
              </div>
            ))}
          </div>
        </section>
      ))}
      {edit && <CategoryForm initial={edit === 'new' ? undefined : edit} kind={show === 'tutte' ? 'uscita' : show} onClose={() => setEdit(null)} />}
    </div>
  );
}

const NEW_GROUP = '__nuovo__';

function CategoryForm({ initial, kind: k0, onClose }: { initial?: Category; kind: Kind; onClose: () => void }) {
  const { state, upsert, remove } = useStore();
  const [name, setName] = useState(initial?.name ?? '');
  const [kind, setKind] = useState<CategoryKind>(initial?.kind ?? k0);
  const [group, setGroup] = useState(initial?.group ?? '');
  const [icon, setIcon] = useState(initial?.icon ?? 'CircleHelp');
  const [color, setColor] = useState(initial?.color ?? COLORS[0]);
  const [split, setSplit] = useState<Split>(initial?.split ?? { mode: 'pct', value: 100 });
  const [excluded, setExcluded] = useState(!!initial?.excluded);
  const [noForecast, setNoForecast] = useState(!!initial?.noForecast);
  const groups = [...new Set(state.categories.filter((c) => !c.deleted).map((c) => c.group).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  // gruppo esistente dal menu, oppure uno nuovo scritto a mano
  const [newGroup, setNewGroup] = useState(!!initial?.group && !groups.includes(initial.group));
  const used = initial ? state.movements.some((m) => !m.deleted && m.categoryId === initial.id) : false;

  const save = async () => {
    if (!name.trim()) return;
    if (initial && !(await kindChangeOk(state, initial, kind))) return;
    upsert('categories', {
      id: initial?.id ?? uid(), name: name.trim(), kind, group: group.trim() || 'Altro', icon, color, split, excluded: excluded || undefined, noForecast: noForecast || undefined,
      order: initial?.order ?? Math.max(0, ...state.categories.map((c) => c.order)) + 1, updatedAt: Date.now()
    });
    onClose();
  };

  return (
    <Sheet title={initial ? 'Modifica categoria' : 'Nuova categoria'} onClose={onClose} footer={<>
      {initial && <button className="btn ghost danger" onClick={async () => {
        if (await confirmDialog(used ? 'Questa categoria è usata da alcuni movimenti, che resteranno senza categoria. Eliminarla comunque?' : 'Eliminare la categoria?', { ok: 'Elimina', danger: true })) { remove('categories', initial.id); onClose(); }
      }}><Trash2 size={18} /> Elimina</button>}
      <button className="btn primary grow" onClick={save}>Salva</button>
    </>}>
      <div className="amount-row"><Badge icon={icon} color={color} size={52} /><input className="title-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome categoria" autoFocus={!initial} /></div>
      <Segmented<CategoryKind> value={kind} onChange={setKind} options={KIND_OPTIONS} />
      <Field label="Gruppo">
        <select value={newGroup ? NEW_GROUP : group} onChange={(e) => {
          const v = e.target.value;
          if (v === NEW_GROUP) { setNewGroup(true); setGroup(''); } else { setNewGroup(false); setGroup(v); }
        }}>
          {!group && !newGroup && <option value="">Scegli un gruppo…</option>}
          {groups.map((g) => <option key={g} value={g}>{g}</option>)}
          <option value={NEW_GROUP}>Nuovo gruppo…</option>
        </select>
        {newGroup && <input value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Nome del nuovo gruppo, es. Figlie" autoFocus style={{ marginTop: 8 }} />}
      </Field>
      <Field label="Colore">
        <div className="swatches">{COLORS.map((c) => (
          <button key={c} type="button" className={`swatch ${c === color ? 'on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />
        ))}</div>
      </Field>
      <Field label="Icona">
        <div className="icon-picker">{Object.keys(ICONS).map((n) => (
          <button key={n} type="button" className={`icon-opt ${n === icon ? 'on' : ''}`} onClick={() => setIcon(n)} aria-label={n} title={n}><Icon name={n} size={20} /></button>
        ))}</div>
      </Field>
      <Field label="Ripartizione predefinita" hint="Proposta automaticamente quando scegli questa categoria">
        <SplitPicker split={split} onChange={setSplit} amount={0} kind={kind === 'entrata' ? 'entrata' : 'uscita'} />
      </Field>
      <Toggle checked={excluded} onChange={setExcluded} icon={<EyeOff size={20} />} label="Escludi dalle statistiche"
        hint="Non conta nelle entrate/uscite, né nei periodi passati né nelle previsioni (es. giroconti e ricariche)" />
      <Toggle checked={excluded || noForecast} onChange={setNoForecast} icon={<TrendingUp size={20} />} label="Escludi dalle previsioni"
        hint={excluded ? 'Già esclusa: non conta nelle statistiche' : 'Conta nei periodi passati e in corso, ma non viene stimata per i periodi successivi'} />
    </Sheet>
  );
}

const ACCOUNT_KINDS: { value: AccountKind; label: string }[] = [
  { value: 'banca', label: 'Conto bancario' }, { value: 'carta', label: 'Carta' }, { value: 'app', label: 'App di pagamento' },
  { value: 'buoni', label: 'Buoni pasto' }, { value: 'welfare', label: 'Buoni welfare' }, { value: 'contanti', label: 'Contanti' },
  { value: 'genitore', label: 'Altro genitore (spese pagate da lui/lei)' }
];

export function Accounts() {
  const { state, upsert, upsertMany, remove } = useStore();
  const [edit, setEdit] = useState<Account | 'new' | null>(null);
  const [isDefault, setIsDefault] = useState(false);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('Landmark');
  const [kind, setKind] = useState<AccountKind>('banca');
  const open = (a: Account | 'new') => {
    setEdit(a);
    setName(a === 'new' ? '' : a.name); setIcon(a === 'new' ? 'Landmark' : a.icon); setKind(a === 'new' ? 'banca' : a.kind);
    setIsDefault(a !== 'new' && !!a.isDefault);
  };
  const save = () => {
    if (!name.trim() || !edit) return;
    const now = Date.now();
    // si conservano gli altri campi del conto (controllo buoni, riferimenti degli estratti)
    const acc: Account = { ...(edit === 'new' ? { id: uid(), order: state.accounts.length } : edit), name: name.trim(), icon, kind, isDefault: isDefault || undefined, updatedAt: now };
    // un solo conto predefinito: gli altri perdono il segno
    const others = isDefault ? state.accounts.filter((a) => a.isDefault && a.id !== acc.id).map((a) => ({ ...a, isDefault: undefined, updatedAt: now })) : [];
    if (others.length) upsertMany('accounts', [acc, ...others]); else upsert('accounts', acc);
    setEdit(null);
  };
  return (
    <div className="page">
      <div className="page-actions"><button className="btn primary" onClick={() => open('new')}><Plus size={18} /> Nuovo conto</button></div>
      <div className="card list">
        {state.accounts.filter((a) => !a.deleted).sort((a, b) => a.order - b.order).map((a) => (
          <button key={a.id} className="row" onClick={() => open(a)}>
            <Badge icon={a.icon} color="#64748b" />
            <span className="row-main"><span className="row-title">{a.name}</span><span className="row-sub">{ACCOUNT_KINDS.find((k) => k.value === a.kind)?.label}{a.isDefault && ' · predefinito'}</span></span>
          </button>
        ))}
      </div>
      {edit && (
        <Sheet title={edit === 'new' ? 'Nuovo conto' : 'Modifica conto'} onClose={() => setEdit(null)} footer={<>
          {edit !== 'new' && <button className="btn ghost danger" onClick={async () => { if (await confirmDialog('Eliminare il conto?', { ok: 'Elimina', danger: true })) { remove('accounts', edit.id); setEdit(null); } }}><Trash2 size={18} /> Elimina</button>}
          <button className="btn primary grow" onClick={save}>Salva</button>
        </>}>
          <Field label="Nome"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Tipo"><select value={kind} onChange={(e) => setKind(e.target.value as AccountKind)}>{ACCOUNT_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select></Field>
          <Field label="Icona"><div className="icon-picker">{['Landmark', 'CreditCard', 'Smartphone', 'Wallet', 'Banknote', 'PiggyBank', 'Coins', 'HandCoins'].map((n) => (
            <button key={n} type="button" className={`icon-opt ${n === icon ? 'on' : ''}`} onClick={() => setIcon(n)} aria-label={n}><Icon name={n} size={20} /></button>
          ))}</div></Field>
          <div className="toggles">
            <Toggle checked={isDefault} onChange={setIsDefault} icon={<Star size={20} />} label="Conto predefinito"
              hint="Già selezionato quando registri un nuovo movimento o una nuova ricorrenza" />
          </div>
        </Sheet>
      )}
    </div>
  );
}

const NEW_GROUP_TARGET = '__nuovo__';

/** Altro → Gruppi di categorie: rinomina un gruppo (vale per tutte le sue categorie) o lo elimina spostandole in un altro. */
export function Groups() {
  const { state, upsertMany } = useStore();
  const groups = groupCategories(state.categories.filter((x) => !x.deleted));
  const [edit, setEdit] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [target, setTarget] = useState('');
  const [newName, setNewName] = useState('');
  const cats = edit !== null ? state.categories.filter((x) => !x.deleted && x.group === edit) : [];
  const others = groups.map(([g]) => g).filter((g) => g !== edit);

  const open = (g: string) => { setEdit(g); setName(g); setDeleting(false); setTarget(others.find((x) => x !== g) ?? NEW_GROUP_TARGET); setNewName(''); };
  const moveTo = (to: string) => {
    const now = Date.now();
    if (cats.length) upsertMany('categories', cats.map((x) => ({ ...x, group: to, updatedAt: now })));
    setEdit(null);
  };
  const save = () => {
    const n = name.trim();
    if (!n || edit === null) return;
    if (n !== edit) moveTo(n); else setEdit(null);
  };
  const doDelete = () => {
    const to = target === NEW_GROUP_TARGET ? newName.trim() : target;
    if (!to) return;
    moveTo(to);
  };
  const merging = !!edit && name.trim() !== edit && others.includes(name.trim());

  return (
    <div className="page">
      <div className="card list">
        {groups.map(([g, cs]) => (
          <button key={g} className="row" onClick={() => open(g)}>
            <span className="row-main">
              <span className="row-title">{g}</span>
              <span className="row-sub">{cs.length} {cs.length === 1 ? 'categoria' : 'categorie'}: {cs.map((x) => x.name).join(', ')}</span>
            </span>
          </button>
        ))}
        {!groups.length && <p className="muted small center">Nessun gruppo</p>}
      </div>
      <p className="muted small center">Un gruppo nuovo si crea dalla categoria (Gruppo → Nuovo gruppo…).</p>
      {edit !== null && !deleting && (
        <Sheet title="Modifica gruppo" onClose={() => setEdit(null)} footer={<>
          <button className="btn ghost danger" onClick={() => setDeleting(true)}><Trash2 size={18} /> Elimina</button>
          <button className="btn primary grow" onClick={save} disabled={!name.trim()}>Salva</button>
        </>}>
          <Field label="Nome" hint={merging ? `Esiste già: le categorie di «${edit}» passano in «${name.trim()}».` : `Vale per le ${cats.length} categorie del gruppo.`}>
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        </Sheet>
      )}
      {edit !== null && deleting && (
        <Sheet title={`Eliminare «${edit}»?`} onClose={() => setDeleting(false)} footer={<>
          <button className="btn ghost" onClick={() => setDeleting(false)}>Annulla</button>
          <button className="btn primary danger grow" onClick={doDelete} disabled={target === NEW_GROUP_TARGET && !newName.trim()}><Trash2 size={18} /> Elimina</button>
        </>}>
          <p className="small">Le sue <strong>{cats.length}</strong> categorie ({cats.map((x) => x.name).join(', ')}) non vengono eliminate: in quale gruppo le sposto?</p>
          <Field label="Sposta in">
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              {others.map((g) => <option key={g} value={g}>{g}</option>)}
              <option value={NEW_GROUP_TARGET}>Nuovo gruppo…</option>
            </select>
          </Field>
          {target === NEW_GROUP_TARGET && (
            <Field label="Nome del nuovo gruppo"><input value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus /></Field>
          )}
        </Sheet>
      )}
    </div>
  );
}
