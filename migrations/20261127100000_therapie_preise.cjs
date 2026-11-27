// Eigene Preise je Therapie (Klient) und Terminart. NULL = Betrag der Terminart. Ein Termin friert beim Anlegen
// bzw. Ändern der Art den für seine Therapie gültigen Betrag ein (`mitArt` in termineRoutes.js).
exports.up = (knex) => knex.schema.createTable('therapie_preise', (t) => {
  t.increments('id');
  t.integer('therapie_id').notNullable().references('therapien.id').onDelete('CASCADE');
  t.integer('terminart_id').notNullable().references('terminarten.id').onDelete('CASCADE');
  t.integer('preis_cent'); t.integer('ausfall_cent'); t.integer('unentschuldigt_cent');
  t.unique(['therapie_id', 'terminart_id']);
});
exports.down = (knex) => knex.schema.dropTableIfExists('therapie_preise');
