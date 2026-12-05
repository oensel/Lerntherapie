import crypto from 'node:crypto';

// Einstellungen, die in der Anwendung geändert werden können. Gespeichert in `konfiguration` (Schlüssel/Wert);
// was dort fehlt, kommt aus der .env. Geheimnisse (Passwörter, PIN) werden mit AES-256-GCM verschlüsselt
// abgelegt und nie an die Oberfläche zurückgegeben. Schlüssel: GEHEIM_SCHLUESSEL (sonst JWT_SECRET) aus der .env.
export const FELDER = {
  praxis: [
    ['PRAXIS_NAME', 'Name der Praxis'], ['PRAXIS_ANSCHRIFT', 'Anschrift (Zeilen mit | trennen)'],
    ['PRAXIS_IBAN', 'IBAN'], ['PRAXIS_BIC', 'BIC'], ['PRAXIS_BANK', 'Bank'], ['PRAXIS_STEUERNR', 'Steuernummer'],
    ['PRAXIS_HINWEIS', 'Hinweis auf der Rechnung'],
  ],
  // Mail-Zugänge (SMTP/IMAP, Rechnungspostfach) stehen in den E-Mail-Konten (mailkonten, postDienst);
  // Gemini (GEMINI_API_KEY, GEMINI_MODELL) nur in der .env
  // Bankkonten per FinTS stehen in `bankzugaenge` (umsatzDienst); FINTS_PRODUKT_ID nur in der .env
  // Automatische Abläufe: RECHNUNG_ZEITPLAN aus | Tag 1-28 (leer/an = 3), FINTS_ZEITPLAN an | aus mit FINTS_ABRUFZEITEN,
  // EINGANG_ZEITPLAN aus | Minuten (leer/an = 15)
  zeitplaene: [
    ['RECHNUNG_ZEITPLAN', 'Rechnungslauf'],
    ['RECHNUNG_LAUFZEIT', 'Uhrzeit des Rechnungslaufs'],
    ['FINTS_ZEITPLAN', 'Kontoumsätze per FinTS abrufen'],
    ['FINTS_ABRUFZEITEN', 'Kontoumsätze per FinTS abrufen'],
    ['EINGANG_ZEITPLAN', 'Rechnungspostfach abrufen'],
  ],
  // Mahnwesen (leer = Standard)
  mahnwesen: [
    ['MAHN_KARENZ_TAGE', 'Tage nach Fälligkeit bzw. Mahnfrist bis zur nächsten Mahnstufe (Standard 7)'],
    ['MAHN_FRIST_TAGE', 'Neue Zahlungsfrist je Mahnung in Tagen (Standard 10)'],
    ['MAHN_GEBUEHR_2_CENT', 'Gebühr für die Mahnung (Stufe 2) in Euro'],
    ['MAHN_GEBUEHR_3_CENT', 'Gebühr für die letzte Mahnung (Stufe 3) in Euro'],
  ],
  datev: [
    // Konten je Kategorie stehen in der Tabelle `kategorien` (skr03/skr04)
    ['DATEV_KONTENRAHMEN', 'Kontenrahmen (frei = Freiberufler ohne Konten, 03 = SKR03, 04 = SKR04)'], ['DATEV_BERATER', 'Beraternummer'], ['DATEV_MANDANT', 'Mandantennummer'],
  ],
};
const ALLE = Object.values(FELDER).flat();
const GEHEIM = new Set(ALLE.filter(([, , g]) => g).map(([k]) => k));
// Server-Einstellungen, die nie aus der Datenbank kommen
const NUR_ENV = new Set(['FINTS_PRODUKT_ID', 'GEMINI_API_KEY', 'GEMINI_MODELL', 'GEHEIM_SCHLUESSEL']);
const ERLAUBT = new Set(ALLE.map(([k]) => k));
// Prüfung der Werte mit festem Format (leer ist immer erlaubt = Standard). Gebühren werden in Cent gespeichert.
const UHRZEITEN = /^([01]?\d|2[0-3]):[0-5]\d(\s*,\s*([01]?\d|2[0-3]):[0-5]\d)*$/;
const tage = (w) => (w && !/^\d{1,3}$/.test(w) ? 'Tage als ganze Zahl angeben' : null);
const cent = (w) => (w && !/^\d{1,6}$/.test(w) ? 'Gebühr als Betrag in Cent angeben' : null);
const schalter = (w) => (w && !['an', 'aus'].includes(w) ? 'Schalter: an oder aus' : null);
const PRUEFUNG = {
  RECHNUNG_ZEITPLAN: (w) => (w && !['an', 'aus'].includes(w) && !/^([1-9]|1\d|2[0-8])$/.test(w) ? 'Rechnungslauf: aus oder Tag 1 bis 28' : null),
  FINTS_ZEITPLAN: schalter,
  EINGANG_ZEITPLAN: (w) => (w && !['an', 'aus'].includes(w) && !(/^\d{1,4}$/.test(w) && +w >= 1 && +w <= 1440) ? 'Postfach: aus oder Minuten 1 bis 1440' : null),
  RECHNUNG_LAUFZEIT: (w) => (w && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(w) ? 'Uhrzeit im Format HH:MM angeben' : null),
  FINTS_ABRUFZEITEN: (w) => (w && !UHRZEITEN.test(w) ? 'Abrufzeiten im Format HH:MM, durch Komma getrennt' : null),
  MAHN_KARENZ_TAGE: tage, MAHN_FRIST_TAGE: tage, MAHN_GEBUEHR_2_CENT: cent, MAHN_GEBUEHR_3_CENT: cent,
};

export function schluessel(env) {
  const s = env.GEHEIM_SCHLUESSEL || env.JWT_SECRET;
  if (!s || s === 'bitte-aendern') return null;
  return crypto.scryptSync(s, 'lerntherapie-konfiguration', 32);
}

export function verschluesseln(text, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const daten = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), daten.toString('base64')].join(':');
}

export function entschluesseln(wert, key) {
  const [, iv, tag, daten] = wert.split(':');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(daten, 'base64')), d.final()]).toString('utf8');
}

export function erstelleKonfigDienst(knex, { env = process.env } = {}) {
  const key = schluessel(env);

  // Wirksame Werte: .env, überschrieben durch die in der Anwendung gespeicherten Werte
  async function wirksam() {
    const zeilen = await knex('konfiguration').select('schluessel', 'wert');
    const aus = { ...env };
    for (const { schluessel: k, wert } of zeilen) {
      if (NUR_ENV.has(k)) continue;
      if (!GEHEIM.has(k)) { aus[k] = wert; continue; }
      if (!key) continue;
      try { aus[k] = entschluesseln(wert, key); } catch { /* falscher Schlüssel: .env-Wert bleibt */ }
    }
    return aus;
  }

  // Für die Oberfläche: Werte ohne Geheimnisse, bei Geheimnissen nur „gesetzt“
  async function fuerAnzeige() {
    const w = await wirksam();
    const werte = {};
    for (const [k] of ALLE) werte[k] = GEHEIM.has(k) ? { gesetzt: !!w[k] } : (w[k] ?? '');
    return { felder: FELDER, werte, verschluesselung: !!key, logo: !!w.PRAXIS_LOGO };
  }

  // Speichert geänderte Werte. Geheimnisse: leer = unverändert lassen, null = löschen
  async function speichern(daten) {
    for (const [k, v] of Object.entries(daten ?? {})) {
      if (!ERLAUBT.has(k)) throw Object.assign(new Error(`Unbekannte Einstellung ${k}`), { status: 400, expose: true });
      if (GEHEIM.has(k)) {
        if (v === '' || v === undefined) continue;
        if (v === null) { await knex('konfiguration').where({ schluessel: k }).del(); continue; }
        if (!key) throw Object.assign(new Error('Zum Speichern von Passwörtern GEHEIM_SCHLUESSEL in der .env setzen'), { status: 400, expose: true });
        await upsert(k, verschluesseln(String(v), key));
      } else {
        const wert = String(v ?? '').trim();
        const f = PRUEFUNG[k]?.(wert);
        if (f) throw Object.assign(new Error(f), { status: 400, expose: true });
        await upsert(k, wert);
      }
    }
  }
  const upsert = (k, wert) => knex('konfiguration').insert({ schluessel: k, wert, aktualisiert_am: knex.fn.now() })
    .onConflict('schluessel').merge();

  // Logo für den Rechnungskopf als Data-URL (PNG oder JPEG); null entfernt es
  async function logoSetzen(dataUrl) {
    if (dataUrl === null) return knex('konfiguration').where({ schluessel: 'PRAXIS_LOGO' }).del();
    if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(dataUrl ?? '')) throw Object.assign(new Error('Logo muss ein PNG- oder JPEG-Bild sein'), { status: 400, expose: true });
    if (dataUrl.length > 700_000) throw Object.assign(new Error('Logo ist zu groß (höchstens ca. 500 KB)'), { status: 400, expose: true });
    await upsert('PRAXIS_LOGO', dataUrl);
  }

  return { wirksam, fuerAnzeige, speichern, logoSetzen };
}
