import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aufteilen, buchungen, datevCsv, konten, alsAnsi } from '../../src/services/datevLogik.js';

test('Zahlung auf Honorar, Ausfall und Sonstiges aufteilen', () => {
  const pos = [{ art: 'honorar', betrag_cent: 12000 }, { art: 'ausfall', betrag_cent: 3000 }];
  assert.deepEqual(aufteilen(15000, pos), { honorar: 12000, ausfall: 3000, sonst: 0 });
  assert.deepEqual(aufteilen(15500, pos), { honorar: 12000, ausfall: 3000, sonst: 500 });
  assert.deepEqual(aufteilen(2000, pos), { honorar: 0, ausfall: 2000, sonst: 0 });
});

const KAT = [
  { id: 1, art: 'geldkonto', schluessel: 'bank', name: 'Bankkonto', skr03: '1200', skr04: '1800' },
  { id: 2, art: 'einnahme', schluessel: 'honorar', name: 'Honorare', skr03: '8100', skr04: '4100' },
  { id: 3, art: 'einnahme', schluessel: 'ausfall', name: 'Ausfall', skr03: '2700', skr04: '4830' },
  { id: 4, art: 'einnahme', schluessel: 'sonstige_einnahmen', name: 'Sonstige Einnahmen', skr03: '2700', skr04: '4830' },
  { id: 7, art: 'ausgabe', schluessel: 'fachliteratur', name: 'Fachliteratur', skr03: '4940', skr04: '6820' },
  { id: 30, art: 'ausgabe', schluessel: null, name: 'Eigene', skr03: '4999', skr04: null },
];

test('Konten je Kontenrahmen aus den Kategorien, fehlende werden gemeldet', () => {
  const k3 = konten(KAT, '03');
  assert.equal(k3.bank, '1200'); assert.equal(k3.je.get(7), '4940'); assert.deepEqual(k3.fehlend, []);
  const k4 = konten(KAT, '04');
  assert.equal(k4.skr, '04'); assert.equal(k4.bank, '1800'); assert.equal(k4.honorar, '4100'); assert.deepEqual(k4.fehlend, ['Eigene']);
});

test('Buchungen und CSV im DATEV-Format', () => {
  const kt = konten(KAT, '03');
  const bs = buchungen({
    einnahmen: [{ datum: '2026-03-05', nummer: '2026-02-001', text: 'Mia Muster 02/2026', gezahlt_cent: 15500, positionen: [{ art: 'honorar', betrag_cent: 15000 }] }],
    ausgaben: [{ datum: '2026-01-10', beleg: 'R-77', lieferant: 'Verlag', posten: [{ beschreibung: 'Buch "Lesen"', betrag_cent: 2490, kategorie_id: 7 }] }],
  }, kt);
  assert.deepEqual(bs.map((b) => [b.soll, b.haben, b.betrag_cent]), [['4940', '1200', 2490], ['1200', '8100', 15000], ['1200', '2700', 500]]);
  const csv = datevCsv({ jahr: 2026, buchungen: bs, berater: '1001', mandant: '42', skr: '03', jetzt: new Date('2026-11-26T10:00:00Z') });
  const z = csv.split('\r\n');
  assert.match(z[0], /^"EXTF";700;21;"Buchungsstapel";13;20261126100000000;.*;1001;42;20260101;4;20260101;20261231;/);
  assert.equal(z[2], '24,90;"S";"EUR";;;"";4940;1200;"";1001;"R-77";"";;"Verlag: Buch ""Lesen"""');
  assert.equal(z.length, 6);
});

test('ANSI-Kodierung ersetzt Zeichen außerhalb von Latin-1', () => {
  assert.deepEqual([...alsAnsi('ä–€')], [0xe4, 0x2d, 0x45, 0x55, 0x52]);
});
