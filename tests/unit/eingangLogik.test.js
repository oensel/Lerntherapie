import { test } from 'node:test';
import assert from 'node:assert/strict';
import { istBeleg, kopfAusKi, postenAusKi, schema, schemaPruefen, SONSTIGE } from '../../src/services/eingangLogik.js';

const KAT = [
  { id: 5, schluessel: 'lernmaterial', name: 'Therapie- und Lernmaterial' }, { id: 6, schluessel: 'fachliteratur', name: 'Fachliteratur' },
  { id: 9, schluessel: 'porto', name: 'Porto' }, { id: 21, schluessel: 'sonstige', name: 'Sonstige Ausgaben' },
];
const NAMEN = KAT.map((k) => k.name);
const ki = (x = {}) => ({ lieferant: 'Lernverlag', rechnungsnummer: 'R-1', rechnungsdatum: '2026-11-02', faellig_am: null, brutto_cent: 5950, ust_cent: 950, beschreibung: 'Lernmaterial', kategorie: 'Therapie- und Lernmaterial', positionen: [], ...x });

test('Posten passen zum Bruttobetrag: werden übernommen', () => {
  const p = postenAusKi(ki({ positionen: [
    { beschreibung: 'Lernspiel', betrag_cent: 3570, kategorie: 'Therapie- und Lernmaterial' },
    { beschreibung: 'Fachbuch', betrag_cent: 1785, kategorie: 'Fachliteratur' },
    { beschreibung: 'Versand', betrag_cent: 594, kategorie: 'Porto' },
  ] }), 5950, KAT);
  assert.deepEqual(p.map((x) => [x.kategorie_id, x.betrag_cent]), [[5, 3571], [6, 1785], [9, 594]]);
});

test('Summe passt nicht: ein Posten mit Hauptkategorie', () => {
  const p = postenAusKi(ki({ positionen: [{ beschreibung: 'a', betrag_cent: 1000, kategorie: 'Porto' }, { beschreibung: 'b', betrag_cent: 1000, kategorie: 'Porto' }] }), 5950, KAT);
  assert.deepEqual(p, [{ beschreibung: 'Lernmaterial', menge: 1, betrag_cent: 5950, kategorie_id: 5 }]);
});

test('unbekannte Kategorie wird zu Sonstige Ausgaben', () => {
  assert.equal(postenAusKi(ki({ kategorie: 'Erfunden' }), 100, KAT)[0].kategorie_id, KAT.find((k) => k.schluessel === SONSTIGE).id);
  assert.deepEqual(postenAusKi(ki(), null, KAT), []);
});

test('Posten übernehmen die Anzahl, fehlend oder ungültig = 1', () => {
  const p = postenAusKi(ki({ positionen: [
    { beschreibung: 'Hefte', menge: 5, betrag_cent: 5000, kategorie: 'Therapie- und Lernmaterial' },
    { beschreibung: 'Versand', menge: 0, betrag_cent: 950, kategorie: 'Porto' },
  ] }), 5950, KAT);
  assert.deepEqual(p.map((x) => x.menge), [5, 1]);
});

test('Schema prüft Kategorien und Pflichtfelder', () => {
  assert.deepEqual(schemaPruefen(ki(), schema(NAMEN)), []);
  assert.ok(schemaPruefen(ki({ kategorie: 'Erfunden' }), schema(NAMEN)).length);
  const { positionen, ...ohne } = ki();
  assert.ok(schemaPruefen(ohne, schema(NAMEN)).length);
});

test('Kopfdaten: ungültige Werte werden verworfen', () => {
  assert.deepEqual(kopfAusKi(ki({ rechnungsdatum: '02.11.2026', brutto_cent: -5 })), { lieferant: 'Lernverlag', rechnungsnummer: 'R-1', rechnungsdatum: null, faellig_am: null, brutto_cent: null, ust_cent: 950, beschreibung: 'Lernmaterial' });
});

test('Belege: PDF und Bilder', () => {
  assert.ok(istBeleg({ contentType: 'application/pdf' }));
  assert.ok(istBeleg({ contentType: 'application/octet-stream', filename: 'Rechnung.PDF' }));
  assert.ok(!istBeleg({ contentType: 'text/html', filename: 'agb.html' }));
});
