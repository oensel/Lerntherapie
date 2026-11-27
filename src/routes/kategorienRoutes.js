import { Router } from 'express';

// Kategorien der Einnahmen und Ausgaben mit Buchungskonten je Kontenrahmen (Einstellungen → Kategorien & DATEV).
// Kategorien mit festem Schlüssel (von der Logik genutzt) lassen sich umbenennen, aber nicht ausblenden.
const konto = (v) => (v == null || String(v).trim() === '' ? null : String(v).trim());

export function getKategorienRoutes(knex) {
  const r = Router();
  const pruefe = (b) => (b.name != null && !String(b.name).trim() ? 'Name fehlt'
    : [b.skr03, b.skr04].some((k) => konto(k) && !/^\d{4,8}$/.test(konto(k))) ? 'Konten sind 4 bis 8 Ziffern' : null);
  const felder = (b) => Object.fromEntries([
    ['name', b.name != null ? String(b.name).trim().slice(0, 120) : undefined], ['beschreibung', b.beschreibung != null ? String(b.beschreibung).trim().slice(0, 250) : undefined],
    ['skr03', 'skr03' in b ? konto(b.skr03) : undefined], ['skr04', 'skr04' in b ? konto(b.skr04) : undefined], ['aktiv', typeof b.aktiv === 'boolean' ? b.aktiv : undefined],
  ].filter(([, v]) => v !== undefined));

  r.get('/', async (req, res) => {
    const q = knex('kategorien').orderBy(['sortierung', 'id']);
    if (req.query.art) q.where({ art: req.query.art });
    res.json(await q);
  });
  r.post('/', async (req, res) => {
    const b = req.body ?? {};
    if (!['einnahme', 'ausgabe'].includes(b.art)) return res.status(400).json({ fehler: 'Art muss einnahme oder ausgabe sein' });
    const f = pruefe(b) || (!b.name ? 'Name fehlt' : null);
    if (f) return res.status(400).json({ fehler: f });
    const { max } = await knex('kategorien').max({ max: 'sortierung' }).first();
    const [k] = await knex('kategorien').insert({ art: b.art, ...felder(b), sortierung: (max ?? 0) + 1 }).returning('*');
    res.status(201).json(k);
  });
  r.put('/:id', async (req, res) => {
    const alt = await knex('kategorien').where({ id: req.params.id }).first();
    if (!alt) return res.status(404).json({ fehler: 'Kategorie nicht gefunden' });
    const f = pruefe(req.body ?? {});
    if (f) return res.status(400).json({ fehler: f });
    const daten = felder(req.body ?? {});
    if (alt.schluessel && daten.aktiv === false) return res.status(400).json({ fehler: 'Diese Kategorie wird von der Anwendung gebraucht' });
    const [k] = await knex('kategorien').where({ id: alt.id }).update(daten).returning('*');
    res.json(k);
  });
  return r;
}
