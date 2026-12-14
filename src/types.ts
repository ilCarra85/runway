export type Kind = 'uscita' | 'entrata';

/** La "mia quota" di un importo: percentuale oppure importo fisso in euro. */
export type SplitMode = 'pct' | 'amount';
export interface Split {
  mode: SplitMode;
  value: number;
}

interface Base {
  id: string;
  updatedAt: number;
  deleted?: boolean;
}

/** Una categoria può valere per le uscite, per le entrate o per entrambe. */
export type CategoryKind = Kind | 'entrambe';

export interface Category extends Base {
  name: string;
  icon: string;
  color: string;
  kind: CategoryKind;
  group: string;
  split: Split;
  order: number;
  /** Non conta nelle statistiche (es. giroconti, ricariche Satispay). */
  excluded?: boolean;
  /** Conta nelle statistiche ma non viene stimata nella previsione dei periodi successivi (media e ricorrenze future). */
  noForecast?: boolean;
}

/** genitore: spese dei figli pagate dall'altro genitore (registrate al 50%). */
export type AccountKind = 'banca' | 'app' | 'buoni' | 'welfare' | 'contanti' | 'carta' | 'genitore';
export interface Account extends Base {
  name: string;
  icon: string;
  kind: AccountKind;
  order: number;
  /** Conto buoni pasto o welfare: ultimo controllo del saldo della carta (data, saldo in euro, valore di un buono). */
  checkDate?: string;
  checkBalance?: number;
  /** Momento dell'ultimo controllo: i movimenti del conto inseriti dopo aggiornano il saldo. */
  checkAt?: number;
  voucherValue?: number;
  /** Conto bancario: riferimenti degli estratti conto importati qui (fine del numero di conto o intestatari), separati da "|". */
  bankRef?: string;
  /** Conto proposto quando si registra un nuovo movimento o una nuova ricorrenza (uno solo). */
  isDefault?: boolean;
}

/** Spesa anticipata da me e rimborsata dal lavoro in busta paga. */
export type RefundStatus = 'none' | 'pending' | 'reimbursed';

export interface Movement extends Base {
  date: string; // YYYY-MM-DD
  /** Orario (HH:MM), se noto (es. letto dall'estratto conto). */
  time?: string;
  kind: Kind;
  amount: number; // importo totale, sempre positivo
  categoryId: string;
  accountId: string;
  description: string;
  split: Split;
  refund: RefundStatus;
  /** Importo rimborsato dall'azienda (se assente = importo intero). */
  refundAmount?: number;
  /** Impronta del movimento bancario da cui è stato importato (anti-doppioni). */
  importId?: string;
  /** Chiave dell'esercente letta dall'estratto conto (per riconoscere gli altri movimenti dello stesso ente). */
  importKey?: string;
  /** Importato e lasciato in sospeso ("Decidi dopo"): si registra o si salta da Home. Conta già nei totali. */
  toConfirm?: boolean;
  /** Spesa/entrata straordinaria (una tantum): conta nei totali ma non nelle medie né nella previsione. */
  extraordinary?: boolean;
  /** Categoria esclusa dalle statistiche: parte dell'importo che conta comunque (assente = tutto escluso). */
  countedAmount?: number;
  /** File Drive (bolletta, busta paga) da cui è stato registrato o confermato. */
  docFileId?: string;
  docName?: string;
  /** Busta paga: buoni pasto caricati sulla carta (non registrati: contano al controllo dei buoni). */
  mealVouchers?: number;
  /** Entrata (busta paga) che ha incluso il rimborso. */
  refundIncomeId?: string;
  /** Entrata che contiene rimborsi di uscite rimborsabili (es. busta paga con rimborso spese). */
  refundIn?: boolean;
  /** Rimborso spese indicato in busta paga: si confronta con le uscite collegate (differenza). */
  refundExpected?: number;
  /** Periodo di competenza (es. bolletta bimestrale): l'importo viene spalmato sui giorni. */
  compFrom?: string;
  compTo?: string;
  /** Spesa/entrata futura o ipotetica: conta solo nelle proiezioni. */
  planned: boolean;
  recurrenceId?: string;
  occurrence?: string;
  /** Giroconto: movimento gemello sull'altro conto (uscita ↔ entrata), creato e aggiornato insieme. */
  transferId?: string;
  notes?: string;
  demo?: boolean;
  createdAt: number;
}

export type Unit = 'giorni' | 'settimane' | 'mesi' | 'anni';
export type EndMode = 'mai' | 'volte' | 'data';

export interface Recurrence extends Base {
  name: string;
  kind: Kind;
  amount: number;
  categoryId: string;
  accountId: string;
  split: Split;
  every: number;
  unit: Unit;
  start: string;
  endMode: EndMode;
  count?: number;
  until?: string;
  active: boolean;
  /** Importo da verificare (importato dal vecchio prospetto). */
  toVerify?: boolean;
  /** Chiedi conferma prima di registrare (importi variabili). Se falso le occorrenze passate vengono registrate da sole. */
  confirm?: boolean;
  /** Importo stimato dai documenti confermati (ricorrenza con cartella): ricalcolato a ogni conferma. */
  amountAuto?: boolean;
  /** Spesa rimborsabile dal lavoro: i movimenti generati nascono "da rimborsare". */
  refundable?: boolean;
  /** Parte rimborsata di ogni occorrenza; assente = tutto l'importo. */
  refundAmount?: number;
  /** Data lasciata vuota (solo con cartella monitorata): la data dei movimenti è quella del documento. */
  docDate?: boolean;
  /** Entrata: ogni movimento nasce con «Contiene rimborso». */
  refundIn?: boolean;
  /** Occorrenze saltate (date ISO). */
  skipped: string[];
  /** Cartella Google Drive monitorata per questa voce. */
  driveFolderId?: string;
  driveFolderName?: string;
  /** Modello di lettura dei PDF della cartella (es. "octopus"); assente = riconoscimento automatico. */
  docTemplate?: string;
  /** Fornitura da leggere nella cartella (es. "luce", "gas"): una cartella può contenere più forniture. */
  docSupply?: string;
  /** File della cartella scartati dall'utente (id Drive): non vengono più proposti. */
  docIgnored?: string[];
  notes?: string;
}

/** Regola appresa dall'import: esercente/beneficiario → categoria. */
export interface Rule extends Base {
  /** Chiave normalizzata dell'esercente (es. "PAM"). */
  key: string;
  kind: Kind;
  categoryId: string;
  /** Ripartizione da usare al posto di quella della categoria (es. quota mutuo già solo mia). */
  split?: Split;
  /** Descrizione da dare ai movimenti di questo esercente (il nome letto dal file va nelle note). */
  description?: string;
  /** Nome dell'ente come letto dall'estratto conto (va all'inizio delle note). */
  name?: string;
}

/** Cronologia degli import: un record per ogni file importato. */
export interface ImportLog extends Base {
  name: string;
  /** Periodo coperto dal file. */
  from?: string;
  to?: string;
  /** Movimenti letti dal file. */
  rows: number;
  /** Istante dell'import (= createdAt dei movimenti creati): lega il file all'import da annullare. */
  at: number;
  /** Import annullato con «Annulla l'ultimo import». */
  undone?: boolean;
}

export interface Settings {
  spreadsheetId?: string;
  lastSync?: number;
}

export interface AppState {
  categories: Category[];
  accounts: Account[];
  movements: Movement[];
  recurrences: Recurrence[];
  rules: Rule[];
  imports: ImportLog[];
  settings: Settings;
}

export type Collection = 'categories' | 'accounts' | 'movements' | 'recurrences' | 'rules' | 'imports';
export type Entity = Category | Account | Movement | Recurrence | Rule | ImportLog;
