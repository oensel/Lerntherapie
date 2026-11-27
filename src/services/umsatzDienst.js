import { holeUmsaetze } from './fintsAbruf.js';
import { starteTagesplan, uhrzeitenAus, zeitplanAn } from './zeitplan.js';

// Abrufzeiten der Kontoumsätze, z.B. FINTS_ABRUFZEITEN=08:00,16:00
export const STANDARD_ABRUFZEITEN = ['08:00', '16:00'];

// Höchstens ein Abruf gleichzeitig (Zeitplan und Knopf „Jetzt abrufen“ teilen sich die Sperre)
export function erstelleUmsatzDienst(knex, { env = process.env, werte = async () => env, log = console, abruf = holeUmsaetze, nachAbruf } = {}) {
  let laufend = null;

  function starteAbruf(ausloeser, { voll = false } = {}) {
    if (!laufend) {
      laufend = werte().then((aktuell) => abruf(knex, { env: aktuell, ausloeser, log, voll }))
        .then(async (e) => { if (nachAbruf) await nachAbruf().catch((f) => log.error?.('Nach dem Abruf:', f)); return e; })
        .finally(() => { laufend = null; });
    }
    return laufend;
  }

  function starteZeitplan() {
    return starteTagesplan('Kontoumsätze', async () => uhrzeitenAus((await werte()).FINTS_ABRUFZEITEN, STANDARD_ABRUFZEITEN), async () => { if (zeitplanAn((await werte()).FINTS_ZEITPLAN)) await starteAbruf('zeitplan'); }, log);
  }

  return { starteAbruf, starteZeitplan, laeuft: () => !!laufend };
}
