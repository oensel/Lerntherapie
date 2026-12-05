import { Router } from 'express';

// Bankkonten per FinTS (System → Bank): Liste, geführte Einrichtung mit Test, Abruf je Konto, Bezeichnung/aktiv, Entfernen.
// PIN und Bankparameter werden nie zurückgegeben.
export function getBankRoutes(umsatzDienst) {
  const r = Router();
  const id = (req) => Number(req.params.id);

  r.get('/', async (_req, res) => res.json({ konten: await umsatzDienst.liste(), verschluesselung: umsatzDienst.verschluesselung, produktId: umsatzDienst.produktId }));

  // Einrichtung: Start mit Zugangsdaten, dann je Rückfrage POST /einrichtung/:sid mit der Antwort
  r.post('/einrichtung', async (req, res) => res.json(await umsatzDienst.einrichtungStarten(req.body)));
  r.post('/einrichtung/:sid', async (req, res) => res.json(await umsatzDienst.einrichtungWeiter(req.params.sid, req.body ?? {})));
  r.delete('/einrichtung/:sid', async (req, res) => { await umsatzDienst.einrichtungAbbrechen(req.params.sid); res.status(204).end(); });

  // Verbindung eines Kontos testen = Abruf nur dieses Kontos (wartet ggf. auf die Freigabe in der App)
  r.post('/:id/test', async (req, res) => res.json(await umsatzDienst.starteAbruf('test', { id: id(req) })));
  r.put('/:id', async (req, res) => { await umsatzDienst.aendern(id(req), req.body ?? {}); res.json({ ok: true }); });
  r.delete('/:id', async (req, res) => { await umsatzDienst.entfernen(id(req)); res.status(204).end(); });
  return r;
}
