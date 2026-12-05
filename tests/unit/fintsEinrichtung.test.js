import { test } from 'node:test';
import assert from 'node:assert/strict';
import { einrichtung } from '../../src/services/fintsEinrichtung.js';

// Nachbildung von lib-fints: Sparkasse mit pushTAN (Gerätename erforderlich), zwei Konten, TAN bei der ersten Synchronisierung
function bank({ medien = ['Alle Geräte'], konten = ['DE01', 'DE02'], verfahren = [{ id: 921, name: 'pushTAN 2.0' }, { id: 942, name: 'mobile TAN' }] } = {}) {
  const tm = { tanMediaRequirement: 2, activeTanMedia: [] };
  const aufrufe = [];
  let syncs = 0;
  class FinTSConfig {
    static forFirstTimeUse(...a) { const c = new FinTSConfig(); c.args = a; return c; }
    get availableTanMethods() { return verfahren; }
    selectTanMedia(n) { this.tanMediaName = n; }
  }
  class FinTSClient {
    constructor(c) { this.c = c; }
    async synchronize() {
      syncs++; aufrufe.push(`sync${syncs}`);
      if (syncs === 1) return { success: true, requiresTan: true, tanReference: 'r1', tanChallenge: 'Bitte freigeben' };
      if (this.c.selectedTanMethod) tm.activeTanMedia = medien;
      this.c.bankingInformation = { upd: { bankAccounts: konten.map((iban) => ({ iban, product: 'Giro' })) } };
      return { success: true };
    }
    async synchronizeWithTan(ref, tan) { aufrufe.push(`tan:${ref}:${tan ?? ''}`); return { success: true }; }
    selectTanMethod(id) { aufrufe.push(`verfahren:${id}`); this.c.selectedTanMethod = tm; }
    async getAccountStatements(k) {
      aufrufe.push(`umsaetze:${k.iban}`);
      return { success: true, statements: [{ transactions: [{}], closingBalance: { value: 12.34, date: '2026-11-26' } }] };
    }
  }
  return { lib: { FinTSClient, FinTSConfig }, aufrufe };
}

const daten = { url: 'https://bank', blz: '1', benutzer: 'u', pin: 'p' };

test('führt durch TAN, Verfahren, Konten und testet den Abruf', async () => {
  const { lib, aufrufe } = bank();
  const g = einrichtung(daten, { produktId: 'X', lib });
  let r = await g.next();
  assert.equal(r.value.schritt, 'tan');
  assert.equal(r.value.text, 'Bitte freigeben');
  r = await g.next({ tan: '' });
  assert.deepEqual(r.value, { schritt: 'verfahren', liste: [{ id: 921, name: 'pushTAN 2.0' }, { id: 942, name: 'mobile TAN' }] });
  r = await g.next({ id: 921 });
  assert.equal(r.value.schritt, 'konten'); // ein Gerät gemeldet → ohne Rückfrage übernommen
  assert.equal(r.value.liste.length, 2);
  r = await g.next({ konten: ['DE02'] });
  assert.equal(r.done, true);
  assert.equal(r.value.tanMethodId, 921);
  assert.equal(r.value.tanMedium, 'Alle Geräte');
  assert.deepEqual(r.value.konten.map((k) => [k.konto, k.saldo.saldo_cent]), [['DE02', 1234]]);
  assert.ok(aufrufe.includes('tan:r1:') && aufrufe.includes('umsaetze:DE02') && !aufrufe.includes('umsaetze:DE01'));
});

test('fragt nach dem Gerät, wenn die Bank mehrere oder keines meldet', async () => {
  const { lib } = bank({ medien: [], konten: ['DE01'], verfahren: [{ id: 921, name: 'pushTAN' }] });
  const g = einrichtung(daten, { produktId: 'X', lib });
  await g.next();
  const r = await g.next({});
  assert.deepEqual(r.value, { schritt: 'medium', liste: [] });
  const ende = await g.next({ name: 'Mein Handy' });
  assert.equal(ende.done, true);
  assert.equal(ende.value.tanMedium, 'Mein Handy');
});

test('ohne Produkt-ID bricht die Einrichtung ab', async () => {
  await assert.rejects(einrichtung(daten, { produktId: '' }).next(), /FINTS_PRODUKT_ID/);
});
