// Reine Hilfen für den Webmailer (ohne Netz/DB), unit-getestet.

const zahl = (v, std) => (Number(v) > 0 ? Number(v) : std);

// Das bisherige Konto aus den Einstellungen IMAP_*/SMTP_* (konfiguration bzw. .env) als Konto 0
export function standardKonto(env = {}) {
  if (!env.IMAP_HOST && !env.SMTP_HOST) return null;
  return {
    id: 0, name: env.PRAXIS_NAME ? `${env.PRAXIS_NAME} (Einstellungen)` : 'Praxis (Einstellungen)', standard: true,
    absender: env.MAIL_ABSENDER || env.SMTP_USER || env.IMAP_USER || '', bcc: env.MAIL_BCC || null, signatur: null,
    imap_host: env.IMAP_HOST || null, imap_port: zahl(env.IMAP_PORT, 993), imap_user: env.IMAP_USER || env.SMTP_USER || null, imap_pass: env.IMAP_PASS || env.SMTP_PASS || null,
    smtp_host: env.SMTP_HOST || null, smtp_port: zahl(env.SMTP_PORT, 587), smtp_user: env.SMTP_USER || null, smtp_pass: env.SMTP_PASS || null,
  };
}

export const imapOptionen = (k) => ({ host: k.imap_host, port: zahl(k.imap_port, 993), secure: zahl(k.imap_port, 993) !== 143, auth: { user: k.imap_user, pass: k.imap_pass }, logger: false });
export const smtpOptionen = (k) => ({ host: k.smtp_host, port: zahl(k.smtp_port, 587), secure: zahl(k.smtp_port, 587) === 465, auth: k.smtp_user ? { user: k.smtp_user, pass: k.smtp_pass } : undefined });

// Konto für die Oberfläche: Passwörter nur als „gesetzt“
export const kontoAnzeige = ({ imap_pass, smtp_pass, ...k }) => ({ ...k, imap_pass: !!imap_pass, smtp_pass: !!smtp_pass });

// Rolle eines IMAP-Ordners: specialUse, sonst übliche Namen (All-Inkl u. a. ohne SPECIAL-USE)
const NAMEN = {
  '\\Sent': /^(sent|gesendet|gesendete( objekte| elemente)?|sent (items|messages))$/i,
  '\\Drafts': /^(drafts?|entw(ü|ue)rfe)$/i,
  '\\Trash': /^(trash|papierkorb|gel(ö|oe)schte( objekte| elemente)?|deleted( items| messages)?)$/i,
  '\\Junk': /^(junk|spam)$/i,
};
export function ordnerRolle(o) {
  if (o.path?.toUpperCase() === 'INBOX') return '\\Inbox';
  if (o.specialUse) return o.specialUse;
  return Object.keys(NAMEN).find((r) => NAMEN[r].test(o.name ?? '')) ?? null;
}
const REIHE = ['\\Inbox', '\\Drafts', '\\Sent', '\\Junk', '\\Trash'];
export function ordnerSortieren(liste) {
  return liste.map((o) => ({ ...o, rolle: ordnerRolle(o) })).sort((a, b) => {
    const ra = a.rolle && REIHE.includes(a.rolle) ? REIHE.indexOf(a.rolle) : 99, rb = b.rolle && REIHE.includes(b.rolle) ? REIHE.indexOf(b.rolle) : 99;
    return ra - rb || a.path.localeCompare(b.path, 'de');
  });
}

// Liste "a@x.de, Name <b@y.de>; c@z.de" -> Adressen; Kommas in Anführungszeichen bleiben, leere Einträge entfallen
export function adressen(text) {
  const aus = []; let teil = '', zitat = false;
  for (const z of String(text ?? '')) {
    if (z === '"') zitat = !zitat;
    if (!zitat && (z === ',' || z === ';')) { aus.push(teil); teil = ''; } else teil += z;
  }
  aus.push(teil);
  return aus.map((s) => s.trim()).filter(Boolean);
}
export const reineAdresse = (a) => (/<([^>]+)>\s*$/.exec(a)?.[1] ?? a).trim();
export const adresseGueltig = (a) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(reineAdresse(a));

const adrText = (liste) => (liste ?? []).map((a) => (a.name ? `${a.name} <${a.address}>` : a.address)).join(', ');
const praefix = (p, betreff) => (new RegExp(`^${p}:`, 'i').test(betreff ?? '') ? betreff : `${p}: ${betreff ?? ''}`);

// Entwurf für Antworten/Weiterleiten aus einer gelesenen Mail ({von, an, cc, antwortAn, betreff, datum, text, message_id, referenzen})
export function antwortEntwurf(m, art, eigene = '') {
  const datum = new Date(m.datum).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
  const von = adrText(m.von);
  if (art === 'weiterleiten') {
    return {
      an: '', cc: '', betreff: praefix('WG', m.betreff),
      text: `\n\n-------- Weitergeleitete Nachricht --------\nVon: ${von}\nDatum: ${datum}\nBetreff: ${m.betreff ?? ''}\nAn: ${adrText(m.an)}\n\n${m.text ?? ''}`,
    };
  }
  const eigen = reineAdresse(String(eigene)).toLowerCase();
  const antwortAn = m.antwortAn?.length ? m.antwortAn : (m.von ?? []);
  const weitere = [...(m.an ?? []), ...(m.cc ?? [])].filter((a) => a.address?.toLowerCase() !== eigen && !antwortAn.some((x) => x.address === a.address));
  return {
    an: adrText(antwortAn),
    cc: art === 'allen' ? adrText(weitere) : '',
    betreff: praefix('AW', m.betreff),
    text: `\n\nAm ${datum} schrieb ${von}:\n${String(m.text ?? '').split(/\r?\n/).map((z) => `> ${z}`).join('\n')}`,
    inReplyTo: m.message_id || undefined,
    references: [...(m.referenzen ?? []), m.message_id].filter(Boolean),
  };
}

// Ordnername prüfen (Neuanlage): keine Steuer-/Platzhalterzeichen, keine Trenner am Rand
export function ordnerNameGueltig(n) {
  const s = String(n ?? '').trim();
  return s.length > 0 && s.length <= 100 && !/[\x00-\x1f*%]/.test(s) && !/^[./]|[./]$/.test(s);
}

// Einstellungen für Rechnungs-/Mahnungsversand (SMTP_*, MAIL_*) und Rechnungseingang (RECHNUNG_IMAP_*) aus den Konten.
// Ohne Versandkonto bleiben die Werte aus der .env; ohne Eingangskonto ist der Rechnungseingang aus.
export function kontoWerte(basis, konten) {
  const w = { ...basis };
  const v = konten.find((k) => k.versand);
  if (v) {
    Object.assign(w, {
      SMTP_HOST: v.smtp_host || '', SMTP_PORT: v.smtp_port ? String(v.smtp_port) : '', SMTP_USER: v.smtp_user || '', SMTP_PASS: v.smtp_pass || '',
      MAIL_ABSENDER: v.absender || '', MAIL_BCC: v.bcc || '',
      IMAP_HOST: v.imap_host || '', IMAP_PORT: v.imap_port ? String(v.imap_port) : '', IMAP_USER: v.imap_user || '', IMAP_PASS: v.imap_pass || '',
    });
  }
  const e = konten.find((k) => k.rechnungseingang);
  Object.assign(w, e
    ? { RECHNUNG_IMAP_HOST: e.imap_host || '', RECHNUNG_IMAP_PORT: e.imap_port ? String(e.imap_port) : '', RECHNUNG_IMAP_USER: e.imap_user || '', RECHNUNG_IMAP_PASS: e.imap_pass || '', RECHNUNG_IMAP_ORDNER: e.rechnung_ordner || 'INBOX' }
    : { RECHNUNG_IMAP_HOST: '', RECHNUNG_IMAP_USER: '', RECHNUNG_IMAP_PASS: '' });
  return w;
}
