import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { knex } from './db.js';
import { getKlientenRoutes } from './routes/klientenRoutes.js';
import { getTermineRoutes } from './routes/termineRoutes.js';
import { getUmsaetzeRoutes } from './routes/umsaetzeRoutes.js';
import { getBankRoutes } from './routes/bankRoutes.js';
import { erstelleUmsatzDienst } from './services/umsatzDienst.js';
import { getRechnungenRoutes } from './routes/rechnungenRoutes.js';
import { erstelleRechnungsDienst } from './services/rechnungsDienst.js';
import { erstelleMailDienst } from './services/mailDienst.js';
import { getEinstellungenRoutes } from './routes/einstellungenRoutes.js';
import { getKonfigRoutes } from './routes/konfigRoutes.js';
import { getZahlerRoutes, getTherapienRoutes } from './routes/zahlerTherapienRoutes.js';
import { erstelleKonfigDienst } from './services/konfigDienst.js';
import { erstelleRechnungsVersand } from './services/rechnungsVersand.js';
import { erstelleEingangDienst } from './services/eingangDienst.js';
import { getEingangRoutes } from './routes/eingangRoutes.js';
import { getKategorienRoutes } from './routes/kategorienRoutes.js';
import { erstelleDatevDienst } from './services/datevDienst.js';
import { getTerminartenRoutes } from './routes/terminartenRoutes.js';
import { getPostRoutes } from './routes/postRoutes.js';
import { erstellePostDienst } from './services/postDienst.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

export function erstelleApp(db, {
  konfig = erstelleKonfigDienst(db),
  postDienst = erstellePostDienst(db, { werte: konfig.wirksam }),
  werte = postDienst.werte, // Einstellungen inkl. Mail-Zugängen aus den E-Mail-Konten
  rechnungsDienst = erstelleRechnungsDienst(db, { werte: konfig.wirksam }),
  umsatzDienst = erstelleUmsatzDienst(db, { werte: konfig.wirksam, nachAbruf: rechnungsDienst.abgleichen }),
  mailDienst = erstelleMailDienst(db, { werte }),
  eingangDienst = erstelleEingangDienst(db, { werte }),
  rechnungsVersand = erstelleRechnungsVersand(db, mailDienst, { werte }),
} = {}) {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', async (_req, res) => {
    try {
      await db.raw('select 1');
      res.json({ ok: true, db: true });
    } catch {
      res.status(503).json({ ok: false, db: false });
    }
  });

  app.use('/api/klienten', getKlientenRoutes(db));
  app.use('/api/termine', getTermineRoutes(db));
  app.use('/api/terminarten', getTerminartenRoutes(db));
  app.use('/api/umsaetze', getUmsaetzeRoutes(db, umsatzDienst));
  app.use('/api/bank', getBankRoutes(umsatzDienst));
  app.use('/api/einstellungen', getEinstellungenRoutes(db));
  app.use('/api/konfiguration', getKonfigRoutes(konfig));
  app.use('/api/zahler', getZahlerRoutes(db));
  app.use('/api/therapien', getTherapienRoutes(db));
  const datev = erstelleDatevDienst(db, { werte: konfig.wirksam });
  app.get('/api/datev/:jahr', async (req, res) => {
    const x = await datev.exportieren(Number(req.params.jahr));
    if (x.frei) return req.query.datei === undefined ? res.json(x) : res.status(409).json({ fehler: 'Kein Kontenrahmen gewählt (Freiberufler) – kein DATEV-Export' });
    if (req.query.datei === undefined) { const { datei, ...vorschau } = x; return res.json(vorschau); }
    res.type('text/csv; charset=windows-1252').set('content-disposition', `attachment; filename="${x.dateiname}"`).send(x.datei);
  });
  app.use('/api/eingang', getEingangRoutes(eingangDienst));
  app.use('/api/kategorien', getKategorienRoutes(db));
  app.use('/api/post', getPostRoutes(db, { post: postDienst }));
  app.use('/api/rechnungen', getRechnungenRoutes(db, rechnungsDienst, mailDienst, werte, rechnungsVersand));

  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use((err, _req, res, _next) => {
    console.error(err);
    res.status(err.status || 500).json({ fehler: err.expose ? err.message : 'Interner Fehler' });
  });
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.env.DB_AUTO_MIGRATE === 'true') await knex.migrate.latest();
  const konfig = erstelleKonfigDienst(knex);
  const rechnungsDienst = erstelleRechnungsDienst(knex, { werte: konfig.wirksam });
  const umsatzDienst = erstelleUmsatzDienst(knex, { werte: konfig.wirksam, nachAbruf: rechnungsDienst.abgleichen });
  umsatzDienst.starteZeitplan(); // Schalter FINTS_ZEITPLAN wird bei jedem Lauf gelesen
  const postDienst = erstellePostDienst(knex, { werte: konfig.wirksam });
  const werte = postDienst.werte;
  const mailDienst = erstelleMailDienst(knex, { werte });
  const rechnungsVersand = erstelleRechnungsVersand(knex, mailDienst, { werte });
  rechnungsDienst.starteZeitplan({ nachLauf: rechnungsVersand.nachLauf }); // Schalter RECHNUNG_ZEITPLAN
  const eingangDienst = erstelleEingangDienst(knex, { werte });
  eingangDienst.starteZeitplan(); // Schalter EINGANG_ZEITPLAN
  erstelleApp(knex, { konfig, postDienst, werte, umsatzDienst, rechnungsDienst, eingangDienst, mailDienst, rechnungsVersand }).listen(PORT, () => console.log(`Lerntherapie-Manager auf http://localhost:${PORT}`));
}
