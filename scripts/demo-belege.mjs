// Beispiel-Belege für den Rechnungseingang: einige neue Belege im Postfach (mit Vorschlag), verbuchte offene
// und bezahlte Eingangsrechnungen mit Posten. Je Beleg ein einfaches PDF. Nur bei leerer Belegtabelle.
// Aufruf: npm run demo:belege
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { knex } from '../src/db.js';

if (process.env.NODE_ENV === 'production') throw new Error('Nicht in Produktion ausführen');
const vorhanden = Number((await knex('eingangsrechnungen').count({ n: '*' }))[0].n);
if (vorhanden) { console.log(`Es gibt schon ${vorhanden} Belege – nichts angelegt.`); await knex.destroy(); process.exit(0); }

const tag = (d) => { const t = new Date(); t.setDate(t.getDate() + d); return t.toISOString().slice(0, 10); };
const euro = (c) => (c / 100).toFixed(2).replace('.', ',') + ' €';

// [status, tage zurück, lieferant, absender, nr, beschreibung, posten [beschreibung, cent, Kategorie-Name aus `kategorien`], bezahlt]
const BELEGE = [
  ['neu', -1, 'Thalia Bücher GmbH', 'rechnung@thalia.de', 'TH-884213', 'Fachbücher Legasthenie',
    [['Handbuch Legasthenie', 3800, 'Fachliteratur'], ['Rechenschwäche verstehen', 2490, 'Fachliteratur'], ['Versand', 0, 'Porto']]],
  ['neu', -2, 'Telekom Deutschland GmbH', 'rechnung@telekom.de', '4711-0825', 'Festnetz und Internet',
    [['MagentaZuhause M', 3995, 'Telefon und Internet']]],
  ['neu', 0, 'Finken Verlag', 'service@finken.de', 'FV-20261', 'Lernspiele und Arbeitshefte',
    [['Lesespiel Silbenzauber', 2990, 'Therapie- und Lernmaterial'], ['Arbeitshefte Mathe (5 Stk.)', 4250, 'Therapie- und Lernmaterial'], ['Versandkosten', 495, 'Porto']]],
  ['eingang', -10, 'All-Inkl.com', 'buchhaltung@all-inkl.com', 'AI-2026-11-0391', 'Webhosting Praxis-Website',
    [['PrivatPlus Jahrespaket', 9588, 'Software und EDV']]],
  ['eingang', -6, 'Bundesverband Legasthenie e.V.', 'beitrag@bvl-legasthenie.de', 'BVL-26-1187', 'Mitgliedsbeitrag 2027',
    [['Jahresbeitrag Mitglied', 12000, 'Versicherungen und Beiträge']]],
  ['bezahlt', -25, 'Hausverwaltung Kemper', 'kemper@hv-kemper.de', 'M-2026-11', 'Miete Praxisraum November',
    [['Kaltmiete', 45000, 'Raumkosten'], ['Nebenkostenvorauszahlung', 9000, 'Raumkosten']]],
  ['bezahlt', -40, 'Büro Discount Münsterland', 'info@buero-ms.de', 'BD-55821', 'Druckerpatronen und Papier',
    [['Druckerpatronen Set', 5490, 'Büromaterial'], ['Kopierpapier 5x500', 2495, 'Büromaterial']]],
  ['bezahlt', -55, 'Institut für Lerntherapie Münster', 'kurse@ilt-muenster.de', 'ILT-2026-214', 'Fortbildung Dyskalkulie',
    [['Seminar Dyskalkulie-Diagnostik (2 Tage)', 29000, 'Fortbildung']]],
];

async function pdf(lieferant, nr, datum, posten, summe) {
  const doc = await PDFDocument.create();
  const s = doc.addPage([595, 842]);
  const f = await doc.embedFont(StandardFonts.Helvetica), fb = await doc.embedFont(StandardFonts.HelveticaBold);
  let y = 780;
  const z = (t, x = 50, font = f, size = 11) => { s.drawText(t, { x, y, font, size }); };
  z(lieferant, 50, fb, 16); y -= 40;
  z(`Rechnung Nr. ${nr}`, 50, fb, 13); y -= 18; z(`Datum: ${datum.split('-').reverse().join('.')}`); y -= 30;
  z('Lernpraxis, Musterstr. 1, 48653 Coesfeld'); y -= 40;
  for (const [b, c] of posten) { z(b); z(euro(c), 450); y -= 18; }
  y -= 10; z('Gesamtbetrag (brutto)', 50, fb); z(euro(summe), 450, fb); y -= 30;
  z('Zahlbar innerhalb von 14 Tagen ohne Abzug.', 50, f, 9);
  return Buffer.from(await doc.save());
}

const katId = Object.fromEntries((await knex('kategorien').where({ art: 'ausgabe' }).select('id', 'name')).map((k) => [k.name, k.id]));
for (const [status, d, lieferant, absender, nr, beschreibung, posten] of BELEGE) {
  const summe = posten.reduce((a, p) => a + p[1], 0);
  const datum = tag(d);
  const [{ id }] = await knex('eingangsrechnungen').insert({
    status, verarbeitung: 'fertig', quelle: 'mail', mail_absender: absender, mail_betreff: `Ihre Rechnung ${nr}`,
    empfangen_am: datum, dateiname: `Rechnung_${nr}.pdf`, mime: 'application/pdf', datei: await pdf(lieferant, nr, datum, posten, summe),
    lieferant, rechnungsnummer: nr, rechnungsdatum: datum, faellig_am: tag(d + 14), bezahlt_am: status === 'bezahlt' ? tag(d + 5) : null,
    brutto_cent: summe, ust_cent: Math.round(summe - summe / 1.19), beschreibung, ki_modell: 'demo',
  }).returning('id');
  await knex('eingangsrechnung_posten').insert(posten.map(([b, c, k], i) => ({ rechnung_id: id, pos: i, beschreibung: b, betrag_cent: c, kategorie_id: katId[k] ?? katId['Sonstige Ausgaben'] })));
}
console.log(`Angelegt: ${BELEGE.length} Belege (3 neu, 2 offen, 3 bezahlt).`);
await knex.destroy();
