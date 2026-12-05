import crypto from 'node:crypto';
import { holeUmsaetze, speichereBuchungen } from './fintsAbruf.js';
import { einrichtung } from './fintsEinrichtung.js';
import { schluessel, verschluesseln, entschluesseln } from './konfigDienst.js';
import { starteTagesplan, uhrzeitenAus, zeitplanAn } from './zeitplan.js';

// Abrufzeiten der Kontoumsätze, z.B. FINTS_ABRUFZEITEN=08:00,16:00
export const STANDARD_ABRUFZEITEN = ['08:00', '16:00'];
const EINRICHTUNG_GUELTIG_MS = 15 * 60_000;
const ANZEIGE = ['id', 'name', 'url', 'blz', 'benutzer', 'kunden_id', 'tan_medium', 'konto', 'aktiv', 'letzter_abruf', 'letzter_erfolg', 'letzter_fehler', 'freigabe_noetig', 'saldo_cent', 'saldo_datum'];
const fehler = (text, status = 400) => Object.assign(new Error(text), { status, expose: true });

// Bankkonten (`bankzugaenge`), Abruf und geführte Einrichtung. Höchstens ein Abruf gleichzeitig
// (Zeitplan und Knopf „Jetzt abrufen“ teilen sich die Sperre). FINTS_PRODUKT_ID nur aus der .env.
export function erstelleUmsatzDienst(knex, { env = process.env, werte = async () => env, log = console, abruf = holeUmsaetze, nachAbruf, einrichten = einrichtung } = {}) {
  const key = schluessel(env);
  const produktId = env.FINTS_PRODUKT_ID;
  let laufend = null;
  const sitzungen = new Map(); // laufende Einrichtungen: sid → { gen, daten, bis }

  const pinVon = (z) => { if (!z.pin || !key) return null; try { return entschluesseln(z.pin, key); } catch { return null; } };

  async function liste() {
    const z = await knex('bankzugaenge').orderBy('id').select(ANZEIGE);
    return z.map((x) => ({ ...x, saldo_cent: x.saldo_cent == null ? null : Number(x.saldo_cent) }));
  }

  // Ruft alle aktiven Konten nacheinander ab (oder nur `id`); Fehler je Konto stehen am Konto
  function starteAbruf(ausloeser, { voll = false, id } = {}) {
    if (!laufend) {
      laufend = (async () => {
        const q = knex('bankzugaenge').orderBy('id');
        const zugaenge = await (id ? q.where({ id }) : q.where({ aktiv: true }));
        const summe = { neu: 0, abgerufen: 0, fehler: 0 };
        for (const z of zugaenge) {
          try { const e = await abruf(knex, z, { pin: pinVon(z), produktId, ausloeser, log, voll }); summe.neu += e.neu; summe.abgerufen += e.abgerufen; } catch { summe.fehler++; }
        }
        if (nachAbruf && zugaenge.length) await nachAbruf().catch((f) => log.error?.('Nach dem Abruf:', f));
        if (id && summe.fehler) throw fehler((await knex('bankzugaenge').where({ id }).first('letzter_fehler'))?.letzter_fehler ?? 'Abruf fehlgeschlagen', 502);
        return summe;
      })().finally(() => { laufend = null; });
    }
    return laufend;
  }

  function starteZeitplan() {
    return starteTagesplan('Kontoumsätze', async () => uhrzeitenAus((await werte()).FINTS_ABRUFZEITEN, STANDARD_ABRUFZEITEN), async () => { if (zeitplanAn((await werte()).FINTS_ZEITPLAN)) await starteAbruf('zeitplan').catch(() => {}); }, log);
  }

  // ---- Geführte Einrichtung ----
  // Führt die Einrichtung bis zur nächsten Rückfrage; am Ende werden die gewählten Konten mit ihren Umsätzen gespeichert
  async function schritt(sid, antwort) {
    const s = sitzungen.get(sid);
    if (!s || s.bis < Date.now()) { sitzungen.delete(sid); throw fehler('Die Einrichtung ist abgelaufen – bitte neu beginnen', 410); }
    s.bis = Date.now() + EINRICHTUNG_GUELTIG_MS;
    let r;
    try { r = await s.gen.next(antwort); } catch (e) { sitzungen.delete(sid); return { sid, schritt: 'fehler', fehler: meldung(e, s.daten) }; }
    if (!r.done) return { sid, ...r.value };
    sitzungen.delete(sid);
    return { sid, schritt: 'fertig', konten: await speichern(s.daten, r.value) };
  }

  const meldung = (e, d) => (e.cause?.code === 'ENOTFOUND' ? `Die FinTS-Adresse ist nicht erreichbar: ${d.url}` : e.message);

  async function speichern(d, erg) {
    const aus = [];
    for (const k of erg.konten) {
      const daten = {
        name: erg.konten.length > 1 || !d.name ? [d.name, k.bezeichnung || k.konto].filter(Boolean).join(' – ') : d.name,
        url: d.url, blz: d.blz, benutzer: d.benutzer, kunden_id: d.kunden_id || null, pin: verschluesseln(d.pin, key),
        tan_methode: erg.tanMethodId ?? null, tan_medium: erg.tanMedium, banking_information: JSON.stringify(erg.bankingInformation),
        konto: k.konto, aktiv: true, letzter_abruf: knex.fn.now(), letzter_erfolg: knex.fn.now(), letzter_fehler: null, freigabe_noetig: false, ...k.saldo,
      };
      const alt = await knex('bankzugaenge').where({ konto: k.konto }).first('id');
      const [z] = alt ? await knex('bankzugaenge').where({ id: alt.id }).update(daten).returning('id') : await knex('bankzugaenge').insert(daten).returning('id');
      const id = z.id ?? z;
      const { neu, abgerufen } = await speichereBuchungen(knex, k.konto, k.statements);
      await knex('fints_abrufe').insert({ bankzugang_id: id, ausloeser: 'einrichtung', ergebnis: 'ok', neue_umsaetze: neu, meldung: `${abgerufen} Buchungen bei der Einrichtung` });
      aus.push({ id, konto: k.konto, name: daten.name, neu, abgerufen, saldo_cent: k.saldo.saldo_cent ?? null });
    }
    if (nachAbruf) await nachAbruf().catch((f) => log.error?.('Nach dem Abruf:', f));
    return aus;
  }

  async function einrichtungStarten(d = {}) {
    if (!produktId) throw fehler('FINTS_PRODUKT_ID fehlt in der .env des Servers');
    if (!key) throw fehler('Zum Speichern der PIN GEHEIM_SCHLUESSEL in der .env setzen');
    const daten = Object.fromEntries(['name', 'url', 'blz', 'benutzer', 'kunden_id', 'pin'].map((k) => [k, String(d[k] ?? '').trim()]));
    const fehlt = [['url', 'FinTS-Adresse'], ['blz', 'Bankleitzahl'], ['benutzer', 'Anmeldename'], ['pin', 'PIN']].filter(([k]) => !daten[k]).map(([, l]) => l);
    if (fehlt.length) throw fehler(`Bitte angeben: ${fehlt.join(', ')}`);
    if (!/^https:\/\//.test(daten.url)) throw fehler('Die FinTS-Adresse beginnt mit https://');
    for (const [sid, s] of sitzungen) if (s.bis < Date.now()) sitzungen.delete(sid);
    const sid = crypto.randomUUID();
    sitzungen.set(sid, { gen: einrichten(daten, { produktId }), daten, bis: Date.now() + EINRICHTUNG_GUELTIG_MS });
    return schritt(sid);
  }

  async function einrichtungAbbrechen(sid) { const s = sitzungen.get(sid); sitzungen.delete(sid); await s?.gen.return?.(); }

  async function aendern(id, { name, aktiv }) {
    const d = {};
    if (name !== undefined) { if (!String(name).trim()) throw fehler('Bezeichnung angeben'); d.name = String(name).trim(); }
    if (aktiv !== undefined) d.aktiv = aktiv === true;
    const n = await knex('bankzugaenge').where({ id }).update(d);
    if (!n) throw fehler('Konto nicht gefunden', 404);
  }

  // Entfernt den Zugang; die abgerufenen Umsätze bleiben
  const entfernen = (id) => knex('bankzugaenge').where({ id }).del();

  return { liste, starteAbruf, starteZeitplan, laeuft: () => !!laufend, einrichtungStarten, einrichtungWeiter: schritt, einrichtungAbbrechen, aendern, entfernen, verschluesselung: !!key, produktId: !!produktId };
}
