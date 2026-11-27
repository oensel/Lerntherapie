import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { simpleParser } from 'mailparser';
import { schluessel, verschluesseln, entschluesseln } from './konfigDienst.js';
import { standardKonto, imapOptionen, smtpOptionen, kontoAnzeige, ordnerSortieren, adressen, adresseGueltig, reineAdresse, antwortEntwurf, ordnerNameGueltig, kontoWerte } from './postLogik.js';

const fehler = (status, text) => Object.assign(new Error(text), { status, expose: true });
const SEITE = 50;
const FELDER = ['name', 'absender', 'imap_host', 'imap_port', 'imap_user', 'smtp_host', 'smtp_port', 'smtp_user', 'bcc', 'signatur', 'rechnung_ordner'];
const SCHALTER = ['versand', 'rechnungseingang']; // je höchstens ein Konto
const sichtbar = (a) => a.contentDisposition === 'attachment' || !a.contentId || !a.related;

// Webmailer: mehrere Konten (Tabelle mailkonten) plus Konto 0 aus den Einstellungen IMAP_*/SMTP_*.
// Jede Anfrage öffnet eine eigene IMAP-Verbindung (wenige Nutzer, kein Verbindungspool nötig).
export function erstellePostDienst(knex, { werte = async () => process.env, env = process.env, imapFabrik = (o) => new ImapFlow(o), smtpFabrik = (o) => nodemailer.createTransport(o) } = {}) {
  const key = schluessel(env);
  const ent = (v) => { if (!v || !key) return null; try { return entschluesseln(v, key); } catch { return null; } };

  const dbKonten = async () => (await knex('mailkonten').orderBy('id')).map((k) => ({ ...k, imap_pass: ent(k.imap_pass), smtp_pass: ent(k.smtp_pass) }));
  // Konto 0 (Werte aus der .env) nur, solange kein Konto Rechnungen versendet
  async function konten() {
    const db = await dbKonten();
    const std = db.some((k) => k.versand) ? null : standardKonto(await werte());
    return std ? [{ ...std, versand: true }, ...db] : db;
  }
  async function konto(id) {
    const k = (await konten()).find((x) => x.id === Number(id));
    if (!k) throw fehler(404, 'Konto nicht gefunden');
    return k;
  }

  async function kontoSpeichern(id, daten = {}) {
    const z = {};
    for (const f of FELDER) if (f in daten) z[f] = ['imap_port', 'smtp_port'].includes(f) ? (Number(daten[f]) || null) : (String(daten[f] ?? '').trim() || null);
    for (const f of ['imap_pass', 'smtp_pass']) {
      const v = daten[f];
      if (v === null) z[f] = null;
      else if (v) { if (!key) throw fehler(400, 'Zum Speichern von Passwörtern GEHEIM_SCHLUESSEL in der .env setzen'); z[f] = verschluesseln(String(v), key); }
    }
    for (const f of SCHALTER) if (f in daten) z[f] = !!daten[f];
    if (z.rechnungseingang && !(daten.imap_host ?? true)) throw fehler(400, 'Für den Rechnungseingang einen Posteingang (IMAP) eintragen');
    const einzig = async (neuId) => { for (const f of SCHALTER) if (z[f]) await knex('mailkonten').whereNot({ id: neuId }).update({ [f]: false }); };
    if (id === undefined) {
      if (!z.name || !z.absender) throw fehler(400, 'Name und Absender sind Pflicht');
      const [n] = await knex('mailkonten').insert(z).returning('id');
      await einzig(n.id ?? n);
      return n.id ?? n;
    }
    if (id === 0) throw fehler(400, 'Das erste Konto wird unter System, Reiter E-Mail gepflegt');
    if ('name' in z && !z.name) throw fehler(400, 'Name ist Pflicht');
    if ('absender' in z && !z.absender) throw fehler(400, 'Absender ist Pflicht');
    if (!(await knex('mailkonten').where({ id }).update(z))) throw fehler(404, 'Konto nicht gefunden');
    await einzig(id);
    return id;
  }
  const kontoLoeschen = async (id) => { if (!id || !(await knex('mailkonten').where({ id }).del())) throw fehler(404, 'Konto nicht gefunden'); };

  // Öffnet IMAP, führt fn aus, meldet sich immer ab
  async function mitImap(k, fn) {
    if (!k.imap_host || !k.imap_user || !k.imap_pass) throw fehler(400, `Für „${k.name}“ ist kein Posteingang (IMAP) mit Passwort eingerichtet`);
    const c = imapFabrik(imapOptionen(k));
    c.on?.('error', () => {});
    try { await c.connect(); } catch (e) { throw fehler(502, `Anmeldung am Posteingang fehlgeschlagen: ${e.responseText || e.message}`); }
    try { return await fn(c); } finally { await c.logout().catch(() => {}); }
  }
  async function imOrdner(c, pfad, fn) {
    let lock;
    try { lock = await c.getMailboxLock(pfad); } catch (e) { throw fehler(404, `Ordner „${pfad}“ nicht gefunden: ${e.responseText || e.message}`); }
    try { return await fn(); } finally { lock.release(); }
  }
  const rollenOrdner = async (c, rolle) => ordnerSortieren(await c.list()).find((o) => o.rolle === rolle)?.path;

  async function ordner(id) {
    return mitImap(await konto(id), async (c) => {
      const liste = ordnerSortieren(await c.list({ statusQuery: { messages: true, unseen: true } }));
      return liste.filter((o) => !o.flags?.has?.('\\Noselect')).map((o) => ({ pfad: o.path, name: o.name, rolle: o.rolle, trenner: o.delimiter, ungelesen: o.status?.unseen ?? 0, anzahl: o.status?.messages ?? 0 }));
    });
  }

  async function liste(id, pfad, seite = 0) {
    return mitImap(await konto(id), (c) => imOrdner(c, pfad, async () => {
      const gesamt = c.mailbox.exists;
      const bis = gesamt - seite * SEITE, von = Math.max(1, bis - SEITE + 1);
      const mails = [];
      if (bis >= 1) {
        for await (const m of c.fetch(`${von}:${bis}`, { uid: true, flags: true, envelope: true, bodyStructure: true, internalDate: true, size: true })) {
          mails.push({
            uid: m.uid, betreff: m.envelope?.subject ?? '', von: m.envelope?.from ?? [], an: m.envelope?.to ?? [],
            datum: m.envelope?.date ?? m.internalDate, gelesen: !!m.flags?.has('\\Seen'), beantwortet: !!m.flags?.has('\\Answered'),
            anhang: /"disposition":"attachment"/i.test(JSON.stringify(m.bodyStructure ?? '')), groesse: m.size,
          });
        }
      }
      return { gesamt, seite, seiten: Math.max(1, Math.ceil(gesamt / SEITE)), mails: mails.reverse() };
    }));
  }

  const quelle = (c, pfad, uid) => imOrdner(c, pfad, async () => {
    const m = await c.fetchOne(String(uid), { source: true, flags: true }, { uid: true });
    if (!m) throw fehler(404, 'Mail nicht gefunden');
    return { roh: m.source, flags: m.flags };
  });
  const anhaengeVon = async (c, pfad, uid) => (await simpleParser((await quelle(c, pfad, uid)).roh)).attachments.filter(sichtbar);

  async function mail(id, pfad, uid) {
    return mitImap(await konto(id), async (c) => {
      const { roh, flags } = await quelle(c, pfad, uid);
      if (!flags?.has('\\Seen')) await imOrdner(c, pfad, () => c.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }));
      const p = await simpleParser(roh);
      return {
        uid: Number(uid), ordner: pfad, betreff: p.subject ?? '', datum: p.date, message_id: p.messageId,
        referenzen: [].concat(p.references ?? []), von: p.from?.value ?? [], an: p.to?.value ?? [], cc: p.cc?.value ?? [], antwortAn: p.replyTo?.value ?? [],
        text: p.text ?? '', html: typeof p.html === 'string' ? p.html : null, entwurf: !!flags?.has('\\Draft'),
        anhaenge: p.attachments.filter(sichtbar).map((a, i) => ({ nr: i, name: a.filename || `anhang-${i + 1}`, typ: a.contentType, groesse: a.size })),
      };
    });
  }

  async function anhang(id, pfad, uid, nr) {
    const a = (await mitImap(await konto(id), (c) => anhaengeVon(c, pfad, uid)))[Number(nr)];
    if (!a) throw fehler(404, 'Anhang nicht gefunden');
    return { name: a.filename || `anhang-${Number(nr) + 1}`, typ: a.contentType || 'application/octet-stream', daten: a.content };
  }

  // Vorlage für das Schreibfenster: antworten | allen | weiterleiten | entwurf (gespeicherten Entwurf weiterbearbeiten)
  async function entwurf(id, pfad, uid, art) {
    const k = await konto(id);
    const m = await mail(id, pfad, uid);
    const adr = (l) => l.map((a) => (a.name ? `${a.name} <${a.address}>` : a.address)).join(', ');
    if (art === 'entwurf') return { an: adr(m.an), cc: adr(m.cc), betreff: m.betreff, text: m.text, entwurf_uid: m.uid, entwurf_ordner: pfad, anhaenge: m.anhaenge, quelle: { ordner: pfad, uid: m.uid } };
    return { ...antwortEntwurf(m, art, k.absender), anhaenge: art === 'weiterleiten' ? m.anhaenge : [], quelle: { ordner: pfad, uid: m.uid } };
  }

  const pruefeUids = (uids) => { if (!uids.length) throw fehler(400, 'Keine Mail ausgewählt'); return uids.join(','); };
  async function verschieben(id, pfad, uids, ziel) {
    if (!ziel) throw fehler(400, 'Zielordner fehlt');
    return mitImap(await konto(id), (c) => imOrdner(c, pfad, () => c.messageMove(pruefeUids(uids), ziel, { uid: true })));
  }
  // In den Papierkorb verschieben; im Papierkorb selbst endgültig löschen
  async function loeschen(id, pfad, uids) {
    return mitImap(await konto(id), async (c) => {
      const papierkorb = await rollenOrdner(c, '\\Trash');
      return imOrdner(c, pfad, () => (papierkorb && papierkorb !== pfad ? c.messageMove(pruefeUids(uids), papierkorb, { uid: true }) : c.messageDelete(pruefeUids(uids), { uid: true })));
    });
  }
  async function gelesen(id, pfad, uids, ja) {
    return mitImap(await konto(id), (c) => imOrdner(c, pfad, () => c[ja ? 'messageFlagsAdd' : 'messageFlagsRemove'](pruefeUids(uids), ['\\Seen'], { uid: true })));
  }
  async function ordnerAnlegen(id, name, eltern) {
    if (!ordnerNameGueltig(name)) throw fehler(400, 'Ungültiger Ordnername');
    return mitImap(await konto(id), async (c) => {
      const r = await c.mailboxCreate(eltern ? [eltern, String(name).trim()] : String(name).trim());
      await c.mailboxSubscribe(r.path).catch(() => {});
      return { pfad: r.path };
    });
  }

  // Baut die Mail. Anhänge: neu hochgeladen ({name, typ, daten: base64}) oder aus der Quellmail übernommen ({nr})
  async function bauen(k, d, c, { pruefen = true } = {}) {
    const [an, cc, bcc] = [d.an, d.cc, d.bcc].map((x) => adressen(x).filter((a) => !pruefen || adresseGueltig(a) || (() => { throw fehler(400, `Ungültige Adresse: ${a}`); })()));
    const anhaenge = (d.anhaenge ?? []).filter((a) => a.daten).map((a) => ({ filename: a.name, contentType: a.typ || undefined, content: Buffer.from(a.daten, 'base64') }));
    const alte = (d.anhaenge ?? []).filter((a) => a.nr !== undefined && a.nr !== null);
    if (alte.length) {
      if (!d.quelle || !c) throw fehler(400, 'Quelle der übernommenen Anhänge fehlt');
      const liste = await anhaengeVon(c, d.quelle.ordner, d.quelle.uid);
      for (const a of alte) { const x = liste[a.nr]; if (x) anhaenge.push({ filename: x.filename, contentType: x.contentType, content: x.content }); }
    }
    const roh = await new MailComposer({
      from: k.absender, to: an, cc, bcc, subject: d.betreff ?? '', text: d.text ?? '', attachments: anhaenge,
      inReplyTo: d.inReplyTo || undefined, references: d.references?.length ? d.references : undefined, keepBcc: true,
    }).compile().build();
    return { roh, an, cc, bcc };
  }

  async function senden(id, d) {
    const k = await konto(id);
    if (!k.smtp_host) throw fehler(400, `Für „${k.name}“ ist kein Postausgang (SMTP) eingerichtet`);
    if (!adressen(d.an).length && !adressen(d.cc).length && !adressen(d.bcc).length) throw fehler(400, 'Mindestens einen Empfänger angeben');
    const arbeit = async (c) => {
      const { roh, an, cc, bcc } = await bauen(k, d, c);
      const empfaenger = [...an, ...cc, ...bcc, ...(k.bcc ? [k.bcc] : [])].map(reineAdresse);
      // Bcc steht nur im Umschlag; die abgelegte Kopie für „Gesendet“ behält es (keepBcc), die versendete nicht
      try {
        await smtpFabrik(smtpOptionen(k)).sendMail({ envelope: { from: reineAdresse(k.absender), to: empfaenger }, raw: ohneBcc(roh) });
      } catch (e) { throw fehler(502, `Versand fehlgeschlagen: ${e.message}`); }
      const hinweise = [];
      if (c) {
        const gesendet = await rollenOrdner(c, '\\Sent');
        if (gesendet) await c.append(gesendet, roh, ['\\Seen']).catch((e) => hinweise.push(`Nicht in „Gesendet“ abgelegt: ${e.message}`));
        else hinweise.push('Kein Ordner „Gesendet“ gefunden, Kopie nicht abgelegt');
        if (d.entwurf_uid) await imOrdner(c, d.entwurf_ordner, () => c.messageDelete(String(d.entwurf_uid), { uid: true })).catch(() => {});
        if (d.quelle && d.inReplyTo) await imOrdner(c, d.quelle.ordner, () => c.messageFlagsAdd(String(d.quelle.uid), ['\\Answered'], { uid: true })).catch(() => {});
      }
      return { ok: true, hinweise };
    };
    return k.imap_host && k.imap_pass ? mitImap(k, arbeit) : arbeit(null);
  }

  // Legt den Entwurf im Entwürfe-Ordner ab und ersetzt einen vorher gespeicherten
  async function entwurfSpeichern(id, d) {
    const k = await konto(id);
    return mitImap(k, async (c) => {
      const ordnerPfad = (await rollenOrdner(c, '\\Drafts')) ?? (await c.mailboxCreate('Drafts')).path;
      const { roh } = await bauen(k, d, c, { pruefen: false });
      const r = await c.append(ordnerPfad, roh, ['\\Draft', '\\Seen']);
      if (d.entwurf_uid) await imOrdner(c, d.entwurf_ordner, () => c.messageDelete(String(d.entwurf_uid), { uid: true })).catch(() => {});
      return { entwurf_ordner: ordnerPfad, entwurf_uid: r?.uid ?? null };
    });
  }

  async function testen(id) {
    const k = await konto(id);
    const erg = {};
    if (k.imap_host) erg.imap = await mitImap(k, async () => 'ok').catch((e) => e.message);
    if (k.smtp_host) erg.smtp = await smtpFabrik({ ...smtpOptionen(k), connectionTimeout: 10_000 }).verify().then(() => 'ok', (e) => `Anmeldung am Postausgang fehlgeschlagen: ${e.message}`);
    return erg;
  }

  return {
    konten: async () => (await konten()).map(kontoAnzeige), kontoSpeichern, kontoLoeschen, testen,
    ordner, liste, mail, anhang, entwurf, verschieben, loeschen, gelesen, ordnerAnlegen, senden, entwurfSpeichern,
    verschluesselung: !!key,
    // Einstellungen für mailDienst/eingangDienst: konfigDienst-Werte, Mail-Zugänge aus den Konten
    werte: async () => kontoWerte(await werte(), await dbKonten()),
  };
}

// Entfernt die Bcc-Kopfzeile (inkl. Folgezeilen) aus einer Rohmail
export function ohneBcc(roh) {
  const s = Buffer.isBuffer(roh) ? roh.toString('binary') : String(roh);
  const ende = s.indexOf('\r\n\r\n') + 2;
  const kopf = s.slice(0, ende).replace(/^Bcc:.*\r\n(?:[ \t].*\r\n)*/im, '');
  return Buffer.from(kopf + s.slice(ende), 'binary');
}
