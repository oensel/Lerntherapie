// Kategorien der Einnahmen und Ausgaben als Tabelle, je mit Buchungskonto für SKR03 und SKR04.
// Posten von Eingangsrechnungen und Rechnungspositionen verweisen per kategorie_id darauf; der Kontenrahmen
// (DATEV_KONTENRAHMEN: frei | 03 | 04) wird erst bei der Auswertung gewählt, die Daten bleiben unverändert.
// art: einnahme | ausgabe | geldkonto (Gegenkonto der Zahlungen). schluessel: fester Code für die Logik.
const KATEGORIEN = [
  ['geldkonto', 'bank', 'Bankkonto', 'Geschäftskonto, über das die Zahlungen laufen', '1200', '1800'],
  ['einnahme', 'honorar', 'Honorare Therapiestunden', 'stattgefundene Termine (steuerfrei nach § 4 Nr. 21 UStG)', '8100', '4100'],
  ['einnahme', 'ausfall', 'Ausfall- und Nichterscheinen-Honorare', 'kurzfristig abgesagte oder versäumte Termine', '2700', '4830'],
  ['einnahme', 'sonstige_einnahmen', 'Mahngebühren und sonstige Einnahmen', 'Mahngebühren, Überzahlungen', '2700', '4830'],
  ['ausgabe', 'raumkosten', 'Raumkosten', 'Miete, Nebenkosten, Strom, Heizung, Reinigung der Praxisräume', '4210', '6310'],
  ['ausgabe', 'lernmaterial', 'Therapie- und Lernmaterial', 'Lernspiele, Arbeitshefte, Testverfahren, Diagnostikmaterial, Verbrauchsmaterial für die Therapie', '4980', '6850'],
  ['ausgabe', 'fachliteratur', 'Fachliteratur', 'Fachbücher, Fachzeitschriften, Abonnements', '4940', '6820'],
  ['ausgabe', 'fortbildung', 'Fortbildung', 'Seminare, Kurse, Supervision, Tagungen inkl. Teilnahmegebühren', '4945', '6821'],
  ['ausgabe', 'buero', 'Büromaterial', 'Papier, Druckerpatronen, Ordner, Schreibwaren', '4930', '6815'],
  ['ausgabe', 'porto', 'Porto', 'Briefmarken, Versandkosten, Paketdienste', '4910', '6800'],
  ['ausgabe', 'telefon', 'Telefon und Internet', 'Telefon, Mobilfunk, Internetanschluss', '4920', '6805'],
  ['ausgabe', 'edv', 'Software und EDV', 'Softwarelizenzen, Cloud-Dienste, Webhosting, Domains, EDV-Zubehör unter 250 €', '4806', '6495'],
  ['ausgabe', 'gwg', 'Geringwertige Wirtschaftsgüter', 'bewegliche Anschaffungen von 250 € bis 800 € netto (Sofortabschreibung)', '4855', '6260'],
  ['ausgabe', 'anschaffungen', 'Anschaffungen (Abschreibung)', 'Anschaffungen über 800 € netto, z. B. Computer, Möbel – werden über die Nutzungsdauer abgeschrieben', '0490', '0690'],
  ['ausgabe', 'versicherungen', 'Versicherungen und Beiträge', 'Berufshaftpflicht, Berufsverband, Kammer- und Vereinsbeiträge', '4360', '6400'],
  ['ausgabe', 'werbung', 'Werbung', 'Flyer, Visitenkarten, Anzeigen, Website-Gestaltung', '4600', '6600'],
  ['ausgabe', 'fahrtkosten', 'Fahrtkosten', 'Bahn, ÖPNV, Tankbelege, Parkgebühren für berufliche Fahrten', '4670', '6673'],
  ['ausgabe', 'bewirtung', 'Bewirtung und Geschenke', 'Bewirtung von Geschäftspartnern, Geschenke (nur teilweise abziehbar)', '4650', '6640'],
  ['ausgabe', 'gebuehren', 'Kontoführung und Gebühren', 'Bankgebühren, Zahlungsdienstleister', '4970', '6855'],
  ['ausgabe', 'beratung', 'Rechts- und Steuerberatung', 'Steuerberater, Rechtsanwalt, Buchhaltung', '4950', '6825'],
  ['ausgabe', 'sonstige', 'Sonstige Ausgaben', 'alles, was in keine andere Kategorie passt', '4900', '6300'],
];
// Bisher in `konfiguration` eingetragene Konten (DATEV_K01… in der Reihenfolge der Ausgaben)
const ALTE_SCHLUESSEL = { DATEV_BANK: 'bank', DATEV_ERLOES: 'honorar', DATEV_ERLOES_AUSFALL: 'ausfall', DATEV_ERLOES_SONST: 'sonstige_einnahmen' };
KATEGORIEN.filter((k) => k[0] === 'ausgabe').forEach((k, i) => { ALTE_SCHLUESSEL[`DATEV_K${String(i + 1).padStart(2, '0')}`] = k[1]; });

exports.up = async (knex) => {
  await knex.schema.createTable('kategorien', (t) => {
    t.increments('id');
    t.string('art').notNullable();
    t.string('schluessel').unique();
    t.string('name').notNullable();
    t.string('beschreibung');
    t.string('skr03', 10); t.string('skr04', 10);
    t.integer('sortierung').notNullable().defaultTo(0);
    t.boolean('aktiv').notNullable().defaultTo(true);
  });
  await knex.raw("alter table kategorien add constraint kategorien_art_chk check (art in ('einnahme','ausgabe','geldkonto'))");
  await knex('kategorien').insert(KATEGORIEN.map(([art, schluessel, name, beschreibung, skr03, skr04], i) => ({ art, schluessel, name, beschreibung, skr03, skr04, sortierung: i + 1 })));

  // Eigene Konten aus den Einstellungen in die Spalte des bisher gewählten Kontenrahmens übernehmen
  const konf = Object.fromEntries((await knex('konfiguration').select('schluessel', 'wert')).map((z) => [z.schluessel, z.wert]));
  const spalte = konf.DATEV_KONTENRAHMEN === '04' ? 'skr04' : 'skr03';
  for (const [alt, neu] of Object.entries(ALTE_SCHLUESSEL)) {
    if (String(konf[alt] ?? '').trim()) await knex('kategorien').where({ schluessel: neu }).update({ [spalte]: String(konf[alt]).trim() });
  }
  await knex('konfiguration').whereIn('schluessel', Object.keys(ALTE_SCHLUESSEL)).del();

  // Posten der Eingangsrechnungen: Name → kategorie_id
  await knex.schema.alterTable('eingangsrechnung_posten', (t) => { t.integer('kategorie_id').references('kategorien.id'); });
  await knex.raw('update eingangsrechnung_posten p set kategorie_id = k.id from kategorien k where k.name = p.kategorie and k.art = ?', ['ausgabe']);
  await knex.raw("update eingangsrechnung_posten set kategorie_id = (select id from kategorien where schluessel = 'sonstige') where kategorie_id is null");
  await knex.raw('alter table eingangsrechnung_posten alter column kategorie_id set not null');
  await knex.schema.alterTable('eingangsrechnung_posten', (t) => { t.dropColumn('kategorie'); });

  // Rechnungspositionen: Honorar bzw. Ausfall nach Status des Termins
  await knex.schema.alterTable('rechnungspositionen', (t) => { t.integer('kategorie_id').references('kategorien.id'); });
  await knex.raw(`update rechnungspositionen p set kategorie_id = (select id from kategorien where schluessel =
    case when exists (select 1 from termine t where t.id = p.termin_id and t.status in ('ausgefallen','unentschuldigt')) then 'ausfall' else 'honorar' end)`);
};

exports.down = async (knex) => {
  await knex.schema.alterTable('rechnungspositionen', (t) => { t.dropColumn('kategorie_id'); });
  await knex.schema.alterTable('eingangsrechnung_posten', (t) => { t.string('kategorie'); });
  await knex.raw('update eingangsrechnung_posten p set kategorie = k.name from kategorien k where k.id = p.kategorie_id');
  await knex.raw("update eingangsrechnung_posten set kategorie = 'Sonstige Ausgaben' where kategorie is null");
  await knex.raw('alter table eingangsrechnung_posten alter column kategorie set not null');
  await knex.schema.alterTable('eingangsrechnung_posten', (t) => { t.dropColumn('kategorie_id'); });
  await knex.schema.dropTableIfExists('kategorien');
};
