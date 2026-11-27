// E-Mail-Konten übernehmen alle Mail-Einstellungen: ein Konto versendet Rechnungen/Mahnungen (versand),
// ein Konto ist das Rechnungspostfach für die Belege (rechnungseingang + rechnung_ordner).
// Die bisherigen Einzelwerte (SMTP_*, IMAP_*, MAIL_*, RECHNUNG_IMAP_*) aus `konfiguration` bzw. .env werden zu Konten.
const crypto = require('node:crypto');

const ALT = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'MAIL_ABSENDER', 'MAIL_BCC', 'IMAP_HOST', 'IMAP_PORT', 'IMAP_USER', 'IMAP_PASS',
  'RECHNUNG_IMAP_HOST', 'RECHNUNG_IMAP_PORT', 'RECHNUNG_IMAP_USER', 'RECHNUNG_IMAP_PASS', 'RECHNUNG_IMAP_ORDNER'];
const GEHEIM = new Set(['SMTP_PASS', 'IMAP_PASS', 'RECHNUNG_IMAP_PASS']);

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
  await knex.schema.alterTable('mailkonten', (t) => {
    t.boolean('versand').notNullable().defaultTo(false);
    t.boolean('rechnungseingang').notNullable().defaultTo(false);
    t.string('rechnung_ordner');
  });

  // Werte: .env, überschrieben durch `konfiguration`; Geheimnisse verschlüsselt (aus der DB unverändert, aus der .env neu verschlüsselt)
  const env = process.env, enc = verschluessler(env);
  const w = {};
  for (const k of ALT) if (env[k]) w[k] = GEHEIM.has(k) ? (enc ? enc(env[k]) : null) : env[k];
  for (const { schluessel, wert } of await knex('konfiguration').whereIn('schluessel', ALT)) if (wert) w[schluessel] = wert;
  const port = (v) => (Number(v) > 0 ? Number(v) : null);

  let hauptId = null;
  if ((w.SMTP_HOST || w.IMAP_HOST) && !(await knex('mailkonten').where({ versand: true }).first())) {
    const [r] = await knex('mailkonten').insert({
      name: 'Praxis', absender: w.MAIL_ABSENDER || w.SMTP_USER || w.IMAP_USER || 'praxis', bcc: w.MAIL_BCC || null, versand: true,
      imap_host: w.IMAP_HOST || null, imap_port: port(w.IMAP_PORT) ?? 993, imap_user: w.IMAP_USER || w.SMTP_USER || null, imap_pass: w.IMAP_PASS || w.SMTP_PASS || null,
      smtp_host: w.SMTP_HOST || null, smtp_port: port(w.SMTP_PORT) ?? 587, smtp_user: w.SMTP_USER || null, smtp_pass: w.SMTP_PASS || null,
    }).returning('id');
    hauptId = r.id ?? r;
  }
  if (w.RECHNUNG_IMAP_HOST && !(await knex('mailkonten').where({ rechnungseingang: true }).first())) {
    const ordner = w.RECHNUNG_IMAP_ORDNER || null;
    const gleich = hauptId && w.RECHNUNG_IMAP_HOST === w.IMAP_HOST && w.RECHNUNG_IMAP_USER === (w.IMAP_USER || w.SMTP_USER);
    if (gleich) await knex('mailkonten').where({ id: hauptId }).update({ rechnungseingang: true, rechnung_ordner: ordner });
    else {
      await knex('mailkonten').insert({
        name: 'Rechnungseingang', absender: w.RECHNUNG_IMAP_USER || 'rechnungen', rechnungseingang: true, rechnung_ordner: ordner,
        imap_host: w.RECHNUNG_IMAP_HOST, imap_port: port(w.RECHNUNG_IMAP_PORT) ?? 993, imap_user: w.RECHNUNG_IMAP_USER || null, imap_pass: w.RECHNUNG_IMAP_PASS || null,
      });
    }
  }
  // GEMINI_MODELL ist eine Server-Einstellung (.env), nicht mehr in der Anwendung
  await knex('konfiguration').whereIn('schluessel', [...ALT, 'GEMINI_MODELL']).del();
};

exports.down = (knex) => knex.schema.alterTable('mailkonten', (t) => {
  t.dropColumn('versand'); t.dropColumn('rechnungseingang'); t.dropColumn('rechnung_ordner');
});
