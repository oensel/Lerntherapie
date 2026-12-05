import { FinTSClient, FinTSConfig } from 'lib-fints';
import { setzeTanMedium } from './fintsTanMedium.js';
import { PRODUKT_VERSION, bankFehler, kontoKennung, letzterSaldo, speicherTage } from './fintsAbruf.js';

// Geführte Einrichtung eines FinTS-Zugangs (wie scripts/fints-test.mjs, aber Schritt für Schritt über die Oberfläche):
// Synchronisieren → TAN-Verfahren → TAN-Medium (Gerät) → Konten wählen → Test: Umsätze abrufen.
// Als Generator: jedes `yield` ist eine Rückfrage an die Oberfläche, die Antwort kommt mit next(antwort) zurück.
//   { schritt: 'tan', text }                  → { tan } (leer = in der App freigegeben)
//   { schritt: 'verfahren', liste: [{id,name}] } → { id }
//   { schritt: 'medium', liste: [name] }       → { name } (Liste leer = Name frei eingeben)
//   { schritt: 'konten', liste: [{konto,bezeichnung}] } → { konten: [konto] }
// Ergebnis (return): { tanMethodId, tanMedium, bankingInformation, konten: [{ konto, bezeichnung, statements, saldo }] }

const ERFORDERLICH = 2, OPTIONAL = 1;

// Auftrag mit TAN-Abfrage: fragt so lange nach, bis die Bank nicht mehr nach einer TAN/Freigabe verlangt
async function* mitTan(start, fortsetzen) {
  let a = await start();
  while (a.success && a.requiresTan) {
    const { tan } = (yield { schritt: 'tan', text: a.tanChallenge ?? '' }) ?? {};
    a = await fortsetzen(a.tanReference, String(tan ?? '').trim() || undefined);
  }
  if (!a.success) throw bankFehler(a);
  return a;
}

export async function* einrichtung(d, { produktId, lib = { FinTSClient, FinTSConfig }, jetzt = () => new Date() }) {
  if (!produktId) throw new Error('FINTS_PRODUKT_ID fehlt in der .env des Servers');
  const config = lib.FinTSConfig.forFirstTimeUse(produktId, PRODUKT_VERSION, d.url, d.blz, d.benutzer, d.pin, d.kunden_id || undefined);
  const client = new lib.FinTSClient(config);
  const sync = () => mitTan(() => client.synchronize(), (ref, tan) => client.synchronizeWithTan(ref, tan));

  let s = yield* sync();
  const verfahren = (config.availableTanMethods ?? []).map((v) => ({ id: v.id, name: v.name }));
  let tanMethodId = verfahren[0]?.id ?? s.bankingInformation?.bpd?.availableTanMethodIds?.[0];
  if (verfahren.length > 1) {
    const { id } = yield { schritt: 'verfahren', liste: verfahren };
    if (!verfahren.some((v) => v.id === Number(id))) throw new Error('Unbekanntes TAN-Verfahren');
    tanMethodId = Number(id);
  }
  if (tanMethodId != null) client.selectTanMethod(tanMethodId);

  // Verlangt die Bank eine Gerätebezeichnung (Sparkasse pushTAN), zuerst die Medien holen (HKTAB): für diese eine
  // Synchronisierung gilt das Medium als optional, damit kein Name mitgeht; danach den gemeldeten Namen 1:1 übernehmen.
  const tm = config.selectedTanMethod;
  let synchronisiert = false;
  if (tm?.tanMediaRequirement === ERFORDERLICH) {
    tm.tanMediaRequirement = OPTIONAL;
    try { s = yield* sync(); synchronisiert = true; } catch { /* Bank verlangt den Namen sofort */ } finally { tm.tanMediaRequirement = ERFORDERLICH; }
    const medien = tm.activeTanMedia ?? [];
    let name = medien.length === 1 ? medien[0] : null;
    if (!name) name = String((yield { schritt: 'medium', liste: medien })?.name ?? '').trim();
    if (!name) throw new Error('Kein TAN-Gerät gewählt');
    if (!medien.includes(name)) synchronisiert = false;
    setzeTanMedium(config, name);
  }
  if (!synchronisiert || !config.bankingInformation?.upd?.bankAccounts?.length) s = yield* sync();

  const alle = (config.bankingInformation?.upd?.bankAccounts ?? []).map((k) => ({ k, konto: kontoKennung(k), bezeichnung: [k.product, k.accountType].filter(Boolean).join(' ') }));
  if (!alle.length) throw new Error('Die Bank hat keine Konten geliefert');
  let gewaehlt = alle;
  if (alle.length > 1) {
    const { konten } = (yield { schritt: 'konten', liste: alle.map(({ konto, bezeichnung }) => ({ konto, bezeichnung })) }) ?? {};
    gewaehlt = alle.filter((a) => (konten ?? []).includes(a.konto));
    if (!gewaehlt.length) throw new Error('Kein Konto gewählt');
  }

  // Test: Umsätze so weit zurück, wie die Bank sie vorhält – zugleich der erste Abruf
  const von = new Date(jetzt().getTime() - (speicherTage(config.bankingInformation) - 1) * 86400000);
  const konten = [];
  for (const g of gewaehlt) {
    const a = yield* mitTan(() => client.getAccountStatements(g.k, von), (ref, tan) => client.getAccountStatementsWithTan(ref, tan));
    konten.push({ konto: g.konto, bezeichnung: g.bezeichnung, statements: a.statements ?? [], saldo: letzterSaldo(a.statements) });
  }
  return { tanMethodId, tanMedium: config.tanMediaName ?? null, bankingInformation: config.bankingInformation, konten };
}
