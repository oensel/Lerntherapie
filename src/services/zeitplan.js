// Einfacher Tageszeitplan ohne Zusatzpaket: führt eine Aufgabe täglich zu festen Uhrzeiten aus (lokale Zeit des Servers,
// im Container über TZ=Europe/Berlin). Verpasste Zeitpunkte (Server aus) werden nicht nachgeholt.

// Nächster Zeitpunkt nach `jetzt` für Uhrzeiten wie ['08:00', '16:00']
export function naechsterZeitpunkt(uhrzeiten, jetzt = new Date()) {
  const kandidaten = [];
  for (const tag of [0, 1]) {
    for (const u of uhrzeiten) {
      const [h, m] = u.split(':').map(Number);
      const d = new Date(jetzt);
      d.setDate(d.getDate() + tag);
      d.setHours(h, m, 0, 0);
      if (d > jetzt) kandidaten.push(d);
    }
  }
  return kandidaten.sort((a, b) => a - b)[0];
}

// Schalter für automatische Abläufe (FINTS_ZEITPLAN, RECHNUNG_ZEITPLAN, EINGANG_ZEITPLAN): nur 'aus' schaltet ab
export const zeitplanAn = (wert) => String(wert ?? '').trim().toLowerCase() !== 'aus';

// Tag des Rechnungslaufs aus RECHNUNG_ZEITPLAN: 'aus' = keiner (null), 1-28 = Tag des Monats, sonst ('an', leer) der 3.
export function laufTagAus(wert) {
  const w = String(wert ?? '').trim().toLowerCase();
  if (w === 'aus') return null;
  const n = Number(w);
  return w && Number.isInteger(n) && n >= 1 && n <= 28 ? n : 3;
}

// Abrufabstand des Rechnungspostfachs in Minuten aus EINGANG_ZEITPLAN: 'aus' = nur manuell (null), Zahl = Minuten, sonst 15
export function eingangMinutenAus(wert) {
  const w = String(wert ?? '').trim().toLowerCase();
  if (w === 'aus') return null;
  const n = Number(w);
  return w && Number.isInteger(n) && n >= 1 && n <= 1440 ? n : 15;
}

// Gültige Uhrzeiten aus einem Text wie '08:00, 16:00'; ungültige fallen weg, leer = `standard`
export function uhrzeitenAus(text, standard) {
  const z = String(text ?? '').split(',').map((s) => s.trim()).filter((s) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(s));
  return z.length ? z : standard;
}

const NACHSEHEN_MS = 15 * 60 * 1000;

// `uhrzeiten`: Liste oder (async) Funktion, die sie liefert – dann wird sie spätestens alle 15 Minuten neu gelesen,
// damit geänderte Zeiten aus den Einstellungen ohne Neustart greifen.
export function starteTagesplan(name, uhrzeiten, aufgabe, log = console) {
  let timer;
  let laeuft = false;
  let gemeldet = 0;
  const planen = async () => {
    let z;
    try { z = typeof uhrzeiten === 'function' ? await uhrzeiten() : uhrzeiten; } catch { z = null; }
    if (!z?.length) { timer = setTimeout(planen, NACHSEHEN_MS); return; }
    const wann = naechsterZeitpunkt(z);
    if (+wann !== gemeldet) { gemeldet = +wann; log.info?.(`Zeitplan „${name}“: nächster Lauf ${wann.toLocaleString('de-DE')}`); }
    timer = setTimeout(async () => {
      if (Date.now() >= wann - 1000 && !laeuft) {
        laeuft = true;
        try { await aufgabe(); } catch { /* Fehler protokolliert die Aufgabe selbst */ }
        laeuft = false;
      }
      planen();
    }, Math.min(wann - Date.now(), NACHSEHEN_MS));
  };
  planen();
  return { stopp: () => clearTimeout(timer) };
}
