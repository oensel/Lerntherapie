// Zusätzliche E-Mail-Konten für den Webmailer (Seite „Post“). Das Konto aus den Einstellungen IMAP_*/SMTP_* gilt weiter als erstes Konto.
// Passwörter AES-GCM-verschlüsselt (wie in `konfiguration`), nie an die Oberfläche zurückgegeben.
exports.up = (knex) => knex.schema.createTable('mailkonten', (t) => {
  t.increments('id');
  t.string('name').notNullable();
  t.string('absender').notNullable();
  t.string('imap_host'); t.integer('imap_port'); t.string('imap_user'); t.text('imap_pass');
  t.string('smtp_host'); t.integer('smtp_port'); t.string('smtp_user'); t.text('smtp_pass');
  t.string('bcc');
  t.text('signatur');
  t.timestamp('angelegt_am', { useTz: true }).notNullable().defaultTo(knex.fn.now());
});
exports.down = (knex) => knex.schema.dropTableIfExists('mailkonten');
