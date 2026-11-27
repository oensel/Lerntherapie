import { test } from 'node:test';
import assert from 'node:assert/strict';
import { standardKonto, imapOptionen, smtpOptionen, kontoAnzeige, ordnerSortieren, adressen, adresseGueltig, antwortEntwurf, ordnerNameGueltig, kontoWerte } from '../../src/services/postLogik.js';
import { ohneBcc } from '../../src/services/postDienst.js';

test('Bisherige IMAP/SMTP-Einstellungen werden Konto 0', () => {
  assert.equal(standardKonto({}), null);
  const k = standardKonto({ SMTP_HOST: 'w0.kasserver.com', SMTP_PORT: '465', SMTP_USER: 'm@praxis.de', SMTP_PASS: 'x', IMAP_HOST: 'w0.kasserver.com', MAIL_ABSENDER: 'Praxis <m@praxis.de>' });
  assert.equal(k.id, 0); assert.equal(k.imap_user, 'm@praxis.de'); assert.equal(k.imap_pass, 'x'); assert.equal(k.imap_port, 993);
  assert.deepEqual(smtpOptionen(k), { host: 'w0.kasserver.com', port: 465, secure: true, auth: { user: 'm@praxis.de', pass: 'x' } });
  assert.equal(imapOptionen(k).secure, true);
  assert.equal(imapOptionen({ ...k, imap_port: 143 }).secure, false);
  assert.deepEqual([kontoAnzeige(k).smtp_pass, kontoAnzeige({ ...k, imap_pass: null }).imap_pass], [true, false]);
});

test('Ordner: Rollen auch ohne SPECIAL-USE, Posteingang zuerst', () => {
  const l = ordnerSortieren([{ path: 'Zeugnisse', name: 'Zeugnisse' }, { path: 'INBOX.Papierkorb', name: 'Papierkorb' }, { path: 'Sent', name: 'Sent', specialUse: '\\Sent' }, { path: 'INBOX', name: 'INBOX' }, { path: 'Entwürfe', name: 'Entwürfe' }]);
  assert.deepEqual(l.map((o) => [o.path, o.rolle]), [['INBOX', '\\Inbox'], ['Entwürfe', '\\Drafts'], ['Sent', '\\Sent'], ['INBOX.Papierkorb', '\\Trash'], ['Zeugnisse', null]]);
});

test('Adresslisten und Prüfung', () => {
  assert.deepEqual(adressen('a@x.de; "Muster, Mia" <m@y.de>, ,'), ['a@x.de', '"Muster, Mia" <m@y.de>']);
  assert.ok(adresseGueltig('"Muster, Mia" <m@y.de>'));
  assert.ok(!adresseGueltig('mia@'));
});

test('Antworten, allen antworten, weiterleiten', () => {
  const m = { von: [{ name: 'Eva', address: 'eva@x.de' }], an: [{ address: 'praxis@p.de' }, { address: 'opa@x.de' }], cc: [{ address: 'oma@x.de' }], betreff: 'Termin', datum: '2026-11-20T10:00:00Z', text: 'Hallo\nGeht Montag?', message_id: '<1@x>', referenzen: ['<0@x>'] };
  const a = antwortEntwurf(m, 'antworten', 'Praxis <praxis@p.de>');
  assert.equal(a.an, 'Eva <eva@x.de>'); assert.equal(a.cc, ''); assert.equal(a.betreff, 'AW: Termin');
  assert.match(a.text, /> Geht Montag\?/); assert.deepEqual(a.references, ['<0@x>', '<1@x>']); assert.equal(a.inReplyTo, '<1@x>');
  assert.equal(antwortEntwurf(m, 'allen', 'Praxis <praxis@p.de>').cc, 'opa@x.de, oma@x.de');
  assert.equal(antwortEntwurf({ ...m, betreff: 'AW: Termin' }, 'antworten').betreff, 'AW: Termin');
  const w = antwortEntwurf(m, 'weiterleiten');
  assert.equal(w.betreff, 'WG: Termin'); assert.equal(w.an, ''); assert.match(w.text, /Weitergeleitete Nachricht[\s\S]*Geht Montag/);
});

test('Ordnernamen und Bcc-Entfernung', () => {
  assert.ok(ordnerNameGueltig('Eltern 2026'));
  assert.ok(!ordnerNameGueltig(' ')); assert.ok(!ordnerNameGueltig('a*')); assert.ok(!ordnerNameGueltig('.x'));
  const roh = 'From: a@x.de\r\nBcc: geheim@x.de,\r\n zwei@x.de\r\nSubject: Hi\r\n\r\nText Bcc: bleibt\r\n';
  assert.equal(ohneBcc(roh).toString(), 'From: a@x.de\r\nSubject: Hi\r\n\r\nText Bcc: bleibt\r\n');
  assert.equal(ohneBcc('From: a\r\nBcc: b\r\n\r\nx').toString(), 'From: a\r\n\r\nx');
});

test('Mail-Einstellungen für Rechnungsversand und Rechnungseingang kommen aus den Konten', () => {
  const basis = { SMTP_HOST: 'alt', RECHNUNG_IMAP_HOST: 'alt', PRAXIS_NAME: 'P' };
  assert.deepEqual([kontoWerte(basis, []).SMTP_HOST, kontoWerte(basis, []).RECHNUNG_IMAP_HOST], ['alt', '']);
  const w = kontoWerte(basis, [
    { versand: true, absender: 'Praxis <p@x.de>', smtp_host: 's', smtp_port: 465, smtp_user: 'u', smtp_pass: 'pw', imap_host: 'i' },
    { rechnungseingang: true, imap_host: 'r', imap_port: 993, imap_user: 'ru', imap_pass: 'rp', rechnung_ordner: null },
  ]);
  assert.deepEqual([w.SMTP_HOST, w.SMTP_PORT, w.SMTP_PASS, w.MAIL_ABSENDER, w.RECHNUNG_IMAP_HOST, w.RECHNUNG_IMAP_PASS, w.RECHNUNG_IMAP_ORDNER, w.PRAXIS_NAME],
    ['s', '465', 'pw', 'Praxis <p@x.de>', 'r', 'rp', 'INBOX', 'P']);
});
