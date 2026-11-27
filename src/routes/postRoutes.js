import { Router } from 'express';
import { erstellePostDienst } from '../services/postDienst.js';

// Webmailer: Konten (System → E-Mail-Konten) und Postfächer (Seite „Post“). Ordner per ?ordner= bzw. body.ordner, Mails per UID.
export function getPostRoutes(knex, { werte, post = erstellePostDienst(knex, { werte }) } = {}) {
  const r = Router();
  const uids = (b) => [].concat(b?.uids ?? []).map(Number).filter((n) => n > 0);
  const ordner = (req) => String(req.query.ordner ?? req.body?.ordner ?? 'INBOX');

  r.get('/konten', async (_req, res) => res.json({ konten: await post.konten(), verschluesselung: post.verschluesselung }));
  r.post('/konten', async (req, res) => res.status(201).json({ id: await post.kontoSpeichern(undefined, req.body) }));
  r.put('/konten/:id', async (req, res) => res.json({ id: await post.kontoSpeichern(Number(req.params.id), req.body) }));
  r.delete('/konten/:id', async (req, res) => { await post.kontoLoeschen(Number(req.params.id)); res.status(204).end(); });
  r.post('/konten/:id/test', async (req, res) => res.json(await post.testen(req.params.id)));

  r.get('/:konto/ordner', async (req, res) => res.json(await post.ordner(req.params.konto)));
  r.post('/:konto/ordner', async (req, res) => res.status(201).json(await post.ordnerAnlegen(req.params.konto, req.body?.name, req.body?.eltern || null)));
  r.get('/:konto/mails', async (req, res) => res.json(await post.liste(req.params.konto, ordner(req), Number(req.query.seite) || 0)));
  r.get('/:konto/mails/:uid', async (req, res) => res.json(await post.mail(req.params.konto, ordner(req), req.params.uid)));
  r.get('/:konto/mails/:uid/entwurf', async (req, res) => res.json(await post.entwurf(req.params.konto, ordner(req), req.params.uid, String(req.query.art ?? 'antworten'))));
  r.get('/:konto/mails/:uid/anhang/:nr', async (req, res) => {
    const a = await post.anhang(req.params.konto, ordner(req), req.params.uid, req.params.nr);
    res.type(a.typ).set('content-disposition', `${req.query.ansehen !== undefined ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.name)}`).send(a.daten);
  });
  r.post('/:konto/verschieben', async (req, res) => { await post.verschieben(req.params.konto, ordner(req), uids(req.body), String(req.body?.ziel ?? '')); res.json({ ok: true }); });
  r.post('/:konto/loeschen', async (req, res) => { await post.loeschen(req.params.konto, ordner(req), uids(req.body)); res.json({ ok: true }); });
  r.post('/:konto/gelesen', async (req, res) => { await post.gelesen(req.params.konto, ordner(req), uids(req.body), req.body?.gelesen !== false); res.json({ ok: true }); });
  r.post('/:konto/senden', async (req, res) => res.json(await post.senden(req.params.konto, req.body ?? {})));
  r.post('/:konto/entwurf', async (req, res) => res.json(await post.entwurfSpeichern(req.params.konto, req.body ?? {})));

  return r;
}
