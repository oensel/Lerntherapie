// Anzahl Artikel je Posten einer Eingangsrechnung (für die Aufschlüsselung in der EÜR)
exports.up = (knex) => knex.schema.alterTable('eingangsrechnung_posten', (t) => { t.integer('menge').notNullable().defaultTo(1); });
exports.down = (knex) => knex.schema.alterTable('eingangsrechnung_posten', (t) => { t.dropColumn('menge'); });
