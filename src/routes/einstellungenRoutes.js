import { Router } from 'express';
import { laufTagAus } from '../services/zeitplan.js';

const SAETZE = ['stundensatz_cent', 'ausfall_cent', 'unentschuldigt_cent'];

// Allgemeine Abrechnungssätze (Standard für alle Klienten ohne eigenen Wert)
export function getEinstellungenRoutes(knex) {
  const r = Router();

  // laufzeit: Uhrzeit des Rechnungslaufs aus den Einstellungen (konfiguration), sonst .env, sonst 06:00
  r.get('/', async (_req, res) => {
    const e = await knex('einstellungen').where({ id: 1 }).first();
    const z = (await knex('konfiguration').where({ schluessel: 'RECHNUNG_LAUFZEIT' }).first('wert'))?.wert || process.env.RECHNUNG_LAUFZEIT || '06:00';
    const tag = (await knex('konfiguration').where({ schluessel: 'RECHNUNG_ZEITPLAN' }).first('wert'))?.wert ?? process.env.RECHNUNG_ZEITPLAN;
    res.json({ ...e, lauftag: laufTagAus(tag), laufzeit: /^\d{1,2}:\d{2}$/.test(z) ? z.padStart(5, '0') : '06:00' });
  });

  r.put('/', async (req, res) => {
    const daten = {};
    if ('autoversand' in (req.body ?? {})) daten.autoversand = req.body.autoversand === true;
    for (const f of SAETZE) {
      if (!(f in (req.body ?? {}))) continue;
      const v = req.body[f];
      if (!Number.isInteger(v) || v < 0) return res.status(400).json({ fehler: 'Beträge als ganze Cent ≥ 0 angeben' });
      daten[f] = v;
    }
    const [e] = await knex('einstellungen').where({ id: 1 }).update({ ...daten, aktualisiert_am: knex.fn.now() }).returning('*');
    res.json(e);
  });

  return r;
}
