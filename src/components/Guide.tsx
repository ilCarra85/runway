// Legenda "Come registrare": lo schema da seguire sempre (pulsante "?" in alto).
import { Sheet } from './ui';

type Rule = { when: string; what: string[] };

const SECTIONS: { title: string; hint?: string; rules: Rule[] }[] = [
  {
    title: 'Spese ed entrate',
    rules: [
      { when: 'Spesa mia', what: ['Uscita', 'conto usato', 'sua categoria', '100%'] },
      { when: 'Entrata (stipendio, rimborsi…)', what: ['Entrata', 'conto di arrivo', 'sua categoria'] },
      { when: 'Spesa dei figli pagata da me', what: ['Uscita', 'conto usato', 'categoria figli', '50%'] },
      { when: "Spesa dei figli pagata dall'altro genitore", what: ['Uscita', "conto dell'altro genitore", 'categoria figli', '50%'] },
      { when: 'Spesa in contanti', what: ['Uscita', 'Contanti', 'sua categoria', '50% se è dei figli'] }
    ]
  },
  {
    title: "Pareggi con l'altro genitore",
    hint: 'Non sono né spese né entrate: la tua metà è già contata nelle spese.',
    rules: [
      { when: 'Mi dà contanti', what: ['Entrata', 'Contanti', 'Giroconto'] },
      { when: 'Gli/le do contanti', what: ['Uscita', 'Contanti', 'Giroconto'] },
      { when: 'Bonifico mio a lui/lei', what: ['Uscita', 'conto usato', 'Giroconto'] },
      { when: 'Bonifico suo a me', what: ['Entrata', 'conto di arrivo', 'Giroconto'] }
    ]
  },
  {
    title: 'Tra i miei conti',
    hint: 'Due movimenti, uno per conto, entrambi Giroconto. Gli import li creano da soli.',
    rules: [
      { when: 'Prelievo al bancomat', what: ['Uscita dal conto', 'Entrata su Contanti', 'Giroconto'] },
      { when: 'Ricarica Satispay o bonifico tra miei conti', what: ['Uscita dal conto di partenza', 'Entrata sul conto di arrivo', 'Giroconto'] }
    ]
  }
];

export function Guide({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Come registrare" onClose={onClose}>
      {SECTIONS.map((s) => (
        <section key={s.title} className="guide-sec">
          <h3 className="guide-title">{s.title}</h3>
          {s.hint && <p className="muted small">{s.hint}</p>}
          <div className="guide-rules">
            {s.rules.map((r) => (
              <div key={r.when} className="guide-rule">
                <strong>{r.when}</strong>
                <span className="guide-chips">{r.what.map((w) => <span key={w} className="guide-chip">{w}</span>)}</span>
              </div>
            ))}
          </div>
        </section>
      ))}
      <p className="muted small">
        Il Giroconto non conta nelle statistiche. Il saldo del conto dell'altro genitore è il totale delle spese dei figli pagate da
        lui/lei: non va azzerato. Ogni tanto confronta i saldi in Home con banca, portafoglio e app: se non tornano, manca un movimento.
      </p>
    </Sheet>
  );
}
