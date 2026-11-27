// DATEV-Export (Buchungsstapel im DATEV-Format, „EXTF“) für die EÜR eines Jahres – reine Logik ohne Datenbank.
// Zufluss-/Abflussprinzip (§ 11 EStG): gebucht wird nach Zahlungsdatum. Die Praxis ist umsatzsteuerfrei
// (§ 4 Nr. 21 UStG), daher keine BU-Schlüssel und Ausgaben brutto. Kontenvorschläge sind mit der Steuerberatung abzustimmen.
// Konten stehen je Kategorie in der Tabelle `kategorien` (Spalten skr03/skr04); hier nur die Auswahl nach Kontenrahmen.

/**
 * Konten für den Kontenrahmen ('03' | '04') aus den Kategorien [{ id, art, schluessel, name, skr03, skr04 }]:
 * `je` = Konto je kategorie_id, `bank`/`honorar`/`ausfall`/`sonst` = Konten der festen Kategorien, `fehlend` = Namen ohne Konto.
 */
export function konten(kategorien, skr = '03') {
  const sp = skr === '04' ? 'skr04' : 'skr03';
  const je = new Map(kategorien.map((k) => [k.id, k[sp] || null]));
  const fest = (s) => kategorien.find((k) => k.schluessel === s)?.[sp] || null;
  return {
    skr: skr === '04' ? '04' : '03', je, bank: fest('bank'), honorar: fest('honorar'), ausfall: fest('ausfall'), sonst: fest('sonstige_einnahmen'),
    fehlend: kategorien.filter((k) => k.aktiv !== false && !k[sp]).map((k) => k.name),
  };
}

/**
 * Zahlungseingang einer Rechnung auf Erlöskonten aufteilen. Positionen tragen `art` ('honorar' | 'ausfall').
 * Überzahlung (z. B. Mahngebühr) → sonstige Erlöse; Unterzahlung kürzt zuerst Honorar, dann Ausfall.
 */
export function aufteilen(gezahltCent, positionen) {
  const t = { honorar: 0, ausfall: 0, sonst: 0 };
  for (const p of positionen) t[p.art === 'ausfall' ? 'ausfall' : 'honorar'] += p.betrag_cent;
  let rest = gezahltCent - t.honorar - t.ausfall;
  if (rest > 0) t.sonst = rest;
  else for (const k of ['honorar', 'ausfall']) { const ab = Math.min(t[k], -rest); t[k] -= ab; rest += ab; }
  return t;
}

/** Buchungen aus Einnahmen und Ausgaben. Beträge positiv in Cent, `soll`/`haben` sind Konten. */
export function buchungen({ einnahmen, ausgaben }, kt) {
  const b = [];
  for (const e of einnahmen) {
    const t = aufteilen(e.gezahlt_cent, e.positionen);
    for (const [art, konto, txt] of [['honorar', kt.honorar, ''], ['ausfall', kt.ausfall, ' Ausfall'], ['sonst', kt.sonst, ' Mahngeb./Sonst.']]) {
      if (t[art] > 0) b.push({ datum: e.datum, betrag_cent: t[art], soll: kt.bank, haben: konto, beleg: e.nummer, text: `${e.text}${txt}` });
    }
  }
  for (const a of ausgaben) {
    for (const p of a.posten) {
      const konto = kt.je.get(p.kategorie_id);
      if (p.betrag_cent > 0) b.push({ datum: a.datum, betrag_cent: p.betrag_cent, soll: konto, haben: kt.bank, beleg: a.beleg, text: `${a.lieferant}: ${p.beschreibung}` });
      else if (p.betrag_cent < 0) b.push({ datum: a.datum, betrag_cent: -p.betrag_cent, soll: kt.bank, haben: konto, beleg: a.beleg, text: `${a.lieferant}: ${p.beschreibung}` });
    }
  }
  return b.sort((x, y) => x.datum.localeCompare(y.datum));
}

const q = (s, max) => `"${String(s ?? '').replace(/[\r\n;]+/g, ' ').replace(/"/g, '""').slice(0, max)}"`;
const betrag = (c) => (c / 100).toFixed(2).replace('.', ',');
const ttmm = (d) => d.slice(8, 10) + d.slice(5, 7);
const zeit = (d) => d.toISOString().replace(/\D/g, '').slice(0, 17);

/** CSV-Text im DATEV-Format (Kopfsatz, Spaltenüberschriften, Buchungen), CRLF. */
export function datevCsv({ jahr, buchungen: bs, berater, mandant, skr, bezeichnung = `EÜR ${jahr}`, jetzt = new Date() }) {
  const kopf = ['"EXTF"', 700, 21, '"Buchungsstapel"', 13, zeit(jetzt), '', '"RE"', '""', '""', berater || '', mandant || '',
    `${jahr}0101`, 4, `${jahr}0101`, `${jahr}1231`, q(bezeichnung, 30), '""', 1, 0, 0, '"EUR"', '', '""', '', '', `"${skr}"`, '', '', '""', '""'];
  const spalten = ['Umsatz (ohne Soll/Haben-Kz)', 'Soll/Haben-Kennzeichen', 'WKZ Umsatz', 'Kurs', 'Basis-Umsatz', 'WKZ Basis-Umsatz',
    'Konto', 'Gegenkonto (ohne BU-Schlüssel)', 'BU-Schlüssel', 'Belegdatum', 'Belegfeld 1', 'Belegfeld 2', 'Skonto', 'Buchungstext'];
  const zeilen = bs.map((b) => [betrag(b.betrag_cent), '"S"', '"EUR"', '', '', '""', b.soll, b.haben, '""', ttmm(b.datum), q(b.beleg, 36), '""', '', q(b.text, 60)].join(';'));
  return [kopf.join(';'), spalten.join(';'), ...zeilen].join('\r\n') + '\r\n';
}

/** Windows-1252/Latin-1 wie von DATEV erwartet; Zeichen außerhalb (z. B. €, Gedankenstrich) werden ersetzt. */
export function alsAnsi(text) {
  const ers = { '€': 'EUR', '–': '-', '—': '-', '„': '"', '“': '"', '”': '"', '‚': "'", '‘': "'", '’': "'", '…': '...' };
  return Buffer.from(text.replace(/[^\x00-\xff]/g, (z) => ers[z] ?? '?'), 'latin1');
}
