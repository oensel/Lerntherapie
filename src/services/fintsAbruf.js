import { FinTSClient, FinTSConfig } from 'lib-fints';
import { bildeUmsaetze } from './umsatzAbbildung.js';
import { setzeTanMedium } from './fintsTanMedium.js';

export const PRODUKT_VERSION = '0.1';
const STANDARD_SPEICHER_TAGE = 365; // falls die Bank keinen Speicherzeitraum nennt
const UEBERLAPPUNG_TAGE = 10;
const FREIGABE_WARTEZEIT_MS = 5 * 60_000; // so lange wird auf die Freigabe in der S-pushTAN-App gewartet
const FREIGABE_INTERVALL_MS = 5_000;

// Wie viele Tage die Bank Umsätze vorhält (maxDays aus HIKAZS/HICAZS der Bankparameter)
export function speicherTage(bankingInformation) {
  const tage = [];
  const suche = (o) => {
    if (!o || typeof o !== 'object') return;
    if ((o.transId === 'HKKAZ' || o.transId === 'HKCAZ') && o.params?.maxDays > 0) tage.push(o.params.maxDays);
    Object.values(o).forEach(suche);
  };
  suche(bankingInformation);
  return tage.length ? Math.max(...tage) : STANDARD_SPEICHER_TAGE;
}

// Jüngster Schlusssaldo aus den Kontoauszügen in Cent, mit Datum
export function letzterSaldo(statements) {
  const b = (statements ?? []).map((s) => s.closingBalance).filter((x) => x && Number.isFinite(x.value))
    .sort((a, b) => new Date(b.date) - new Date(a.date))[0];
  return b ? { saldo_cent: Math.round(b.value * 100), saldo_datum: new Date(b.date) } : {};
}

export const kontoKennung = (k) => k.iban ?? k.accountNumber;

// Fehlertext aus den Bankantworten
export function bankFehler(antwort) {
  const text = (antwort.bankAnswers ?? []).map((a) => `${a.code} ${a.text}`).join(' / ');
  return new Error(`Bank lehnt ab: ${text || 'ohne Begründung'}`);
}

// Neue Buchungen speichern (Doppelte über den Fingerabdruck verworfen); liefert die Zahl der neuen
export async function speichereBuchungen(knex, konto, statements) {
  const zeilen = bildeUmsaetze(konto, (statements ?? []).flatMap((s) => s.transactions ?? []));
  const neu = zeilen.length ? (await knex('umsaetze').insert(zeilen).onConflict('fingerabdruck').ignore().returning('id')).length : 0;
  return { neu, abgerufen: zeilen.length };
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// Führt einen Auftrag aus. Verlangt die Bank eine Freigabe (pushTAN), wird bis zu 5 Minuten auf die Freigabe in der App gewartet.
async function mitFreigabe(start, fortsetzen, beiFreigabe) {
  let antwort = await start();
  if (antwort.success && antwort.requiresTan) {
    await beiFreigabe?.(antwort.tanChallenge);
    const ende = Date.now() + FREIGABE_WARTEZEIT_MS;
    while (antwort.success && antwort.requiresTan && Date.now() < ende) {
      await pause(FREIGABE_INTERVALL_MS);
      antwort = await fortsetzen(antwort.tanReference);
    }
    if (antwort.requiresTan) {
      const e = new Error('Freigabe in der S-pushTAN-App ist nicht erfolgt');
      e.freigabe = true;
      throw e;
    }
  }
  if (!antwort.success) throw bankFehler(antwort);
  return antwort;
}

/**
 * Ruft die Umsätze eines Bankkontos (Zeile aus `bankzugaenge`, `pin` entschlüsselt) seit dem letzten erfolgreichen Abruf
 * (mit Überlappung) ab und speichert neue Buchungen.
 * @returns {{ neu: number, abgerufen: number }}
 */
export async function holeUmsaetze(knex, zugang, { pin, produktId, ausloeser = 'manuell', log = console, voll = false } = {}) {
  const setze = (werte) => knex('bankzugaenge').where({ id: zugang.id }).update(werte);
  const protokoll = async (ergebnis, neu, meldung) =>
    knex('fints_abrufe').insert({ bankzugang_id: zugang.id, ausloeser, ergebnis, neue_umsaetze: neu, meldung });
  await setze({ letzter_abruf: knex.fn.now() });

  try {
    if (!produktId) throw new Error('FINTS_PRODUKT_ID fehlt in der .env des Servers');
    if (!pin) throw new Error('PIN fehlt – Konto neu einrichten');
    if (!zugang.banking_information) throw new Error('Konto ist noch nicht eingerichtet – Konto neu einrichten');

    const config = FinTSConfig.fromBankingInformation(produktId, PRODUKT_VERSION, zugang.banking_information,
      zugang.benutzer, pin, zugang.tan_methode);
    setzeTanMedium(config, zugang.tan_medium);
    const client = new FinTSClient(config);

    const konten = config.bankingInformation?.upd?.bankAccounts ?? [];
    const konto = konten.find((k) => k.iban === zugang.konto || k.accountNumber === zugang.konto);
    if (!konto) throw new Error(`Konto ${zugang.konto} ist in den Bankparametern nicht (mehr) enthalten`);

    // Erster Abruf bzw. „alles holen“: so weit zurück, wie die Bank Umsätze vorhält; sonst seit dem letzten Erfolg
    const von = zugang.letzter_erfolg && !voll
      ? new Date(new Date(zugang.letzter_erfolg).getTime() - UEBERLAPPUNG_TAGE * 86400000)
      : new Date(Date.now() - (speicherTage(config.bankingInformation) - 1) * 86400000);

    const antwort = await mitFreigabe(
      () => client.getAccountStatements(konto, von),
      (ref) => client.getAccountStatementsWithTan(ref),
      async () => {
        log.info?.(`FinTS ${zugang.name}: Freigabe in der S-pushTAN-App erforderlich, warte …`);
        await setze({ freigabe_noetig: true });
      },
    );

    const { neu, abgerufen } = await speichereBuchungen(knex, kontoKennung(konto), antwort.statements);
    await setze({
      banking_information: JSON.stringify(config.bankingInformation),
      letzter_erfolg: knex.fn.now(), letzter_fehler: null, freigabe_noetig: false,
      ...letzterSaldo(antwort.statements),
    });
    await protokoll('ok', neu, `${abgerufen} Buchungen seit ${von.toLocaleDateString('de-DE')}`);
    log.info?.(`FinTS ${zugang.name}: ${neu} neue von ${abgerufen} Buchungen`);
    return { neu, abgerufen };
  } catch (e) {
    await setze({ letzter_fehler: e.message, freigabe_noetig: !!e.freigabe });
    await protokoll(e.freigabe ? 'freigabe_noetig' : 'fehler', 0, e.message);
    log.error?.(`FinTS-Abruf ${zugang.name} fehlgeschlagen: ${e.message}`);
    throw e;
  }
}
