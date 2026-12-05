// Mehrere Bankkonten per FinTS: je Konto eine Zeile in `bankzugaenge` (Zugangsdaten, PIN verschlüsselt, Bankparameter,
// Abrufstand, Kontostand). Ersetzt `fints_zustand` und die Einzelwerte FINTS_* in `konfiguration`.
// FINTS_PRODUKT_ID ist eine Server-Einstellung und steht nur noch in der .env.
const crypto = require('node:crypto');
const fs = require('node:fs');

const ALT = ['FINTS_URL', 'FINTS_BLZ', 'FINTS_BENUTZER', 'FINTS_KUNDEN_ID', 'FINTS_PIN', 'FINTS_KONTO', 'FINTS_TAN_MEDIUM', 'FINTS_PRODUKT_ID'];

// wie konfigDienst.verschluesseln (gleiches Format, gleicher Schlüssel)
function verschluessler(env) {
  const s = env.GEHEIM_SCHLUESSEL || env.JWT_SECRET;
  if (!s || s === 'bitte-aendern') return null;
  const key = crypto.scryptSync(s, 'lerntherapie-konfiguration', 32);
  return (text) => {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    const daten = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), daten.toString('base64')].join(':');
  };
}

exports.up = async (knex) => {
  await knex.schema.createTable('bankzugaenge', (t) => {
    t.increments('id');
    t.string('name').notNullable();
    t.string('url').notNullable();
    t.string('blz').notNullable();
    t.string('benutzer').notNullable();
    t.string('kunden_id');
    t.text('pin'); // AES-GCM wie in `konfiguration`
    t.integer('tan_methode');
    t.string('tan_medium');
    t.jsonb('banking_information');
    t.string('konto').notNullable(); // IBAN bzw. Kontonummer
    t.boolean('aktiv').notNullable().defaultTo(true);
    t.timestamp('letzter_abruf', { useTz: true });
    t.timestamp('letzter_erfolg', { useTz: true });
    t.text('letzter_fehler');
    t.boolean('freigabe_noetig').notNullable().defaultTo(false);
    t.bigInteger('saldo_cent');
    t.date('saldo_datum');
    t.timestamp('angelegt_am', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
  await knex.schema.alterTable('fints_abrufe', (t) => { t.integer('bankzugang_id').references('bankzugaenge.id').onDelete('SET NULL'); });

  // Bisherigen Zugang übernehmen: .env, überschrieben durch `konfiguration`; Bankparameter aus fints_zustand bzw. Datei
  const env = process.env, enc = verschluessler(env);
  const w = {};
  for (const k of ALT) if (env[k]) w[k] = k === 'FINTS_PIN' ? (enc ? enc(env[k]) : null) : env[k];
  for (const { schluessel, wert } of await knex('konfiguration').whereIn('schluessel', ALT)) if (wert) w[schluessel] = wert;
  const z = (await knex('fints_zustand').where({ id: 1 }).first()) ?? {};
  let info = z.banking_information ? { bankingInformation: z.banking_information, tanMethodId: z.tan_methode, tanMedium: z.tan_medium } : null;
  const datei = env.FINTS_BANKINFO_DATEI || 'data/fints-bankinfo.json';
  if (!info && fs.existsSync(datei)) { try { info = JSON.parse(fs.readFileSync(datei, 'utf8')); } catch { info = null; } }
  const bi = info?.bankingInformation;
  const konto = z.konto || w.FINTS_KONTO || bi?.upd?.bankAccounts?.[0]?.iban || bi?.upd?.bankAccounts?.[0]?.accountNumber;
  if (w.FINTS_BENUTZER && w.FINTS_URL && w.FINTS_BLZ && konto) {
    await knex('bankzugaenge').insert({
      name: 'Praxiskonto', url: w.FINTS_URL, blz: w.FINTS_BLZ, benutzer: w.FINTS_BENUTZER, kunden_id: w.FINTS_KUNDEN_ID || null, pin: w.FINTS_PIN || null,
      tan_methode: info?.tanMethodId ?? null, tan_medium: info?.tanMedium ?? w.FINTS_TAN_MEDIUM ?? null,
      banking_information: bi ? JSON.stringify(bi) : null, konto,
      letzter_abruf: z.letzter_abruf ?? null, letzter_erfolg: z.letzter_erfolg ?? null, letzter_fehler: z.letzter_fehler ?? null,
      saldo_cent: z.saldo_cent ?? null, saldo_datum: z.saldo_datum ?? null,
    });
  } else if (z.saldo_cent != null) {
    // Demo-Daten ohne echten Zugang: Kontostand an ein inaktives Konto hängen, damit der Kontoverlauf bleibt
    const k = (await knex('umsaetze').first('konto'))?.konto ?? 'DEMO';
    await knex('bankzugaenge').insert({ name: 'Praxiskonto', url: '-', blz: '-', benutzer: '-', konto: k, aktiv: false, saldo_cent: z.saldo_cent, saldo_datum: z.saldo_datum, letzter_erfolg: z.letzter_erfolg ?? null });
  }
  await knex('konfiguration').whereIn('schluessel', ALT).del();
  await knex.schema.dropTable('fints_zustand');
};

exports.down = async (knex) => {
  await knex.schema.createTable('fints_zustand', (t) => {
    t.integer('id').primary().defaultTo(1);
    t.jsonb('banking_information'); t.integer('tan_methode'); t.string('tan_medium'); t.string('konto');
    t.timestamp('letzter_abruf', { useTz: true }); t.timestamp('letzter_erfolg', { useTz: true }); t.text('letzter_fehler');
    t.boolean('freigabe_noetig').notNullable().defaultTo(false); t.bigInteger('saldo_cent'); t.date('saldo_datum');
  });
  const b = await knex('bankzugaenge').orderBy('id').first();
  await knex('fints_zustand').insert({ id: 1, ...(b ? { banking_information: b.banking_information ? JSON.stringify(b.banking_information) : null, tan_methode: b.tan_methode, tan_medium: b.tan_medium, konto: b.konto, saldo_cent: b.saldo_cent, saldo_datum: b.saldo_datum } : {}) });
  await knex.schema.alterTable('fints_abrufe', (t) => { t.dropColumn('bankzugang_id'); });
  await knex.schema.dropTable('bankzugaenge');
};
