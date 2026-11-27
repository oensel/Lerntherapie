// Webmailer (Seite „Post“) und Kontenpflege (System → E-Mail-Konten). Eigene Ereignisse über data-p*-Attribute.

const ROLLE = { '\\Inbox': 'Posteingang', '\\Drafts': 'Entwürfe', '\\Sent': 'Gesendet', '\\Junk': 'Spam', '\\Trash': 'Papierkorb' };
const groesse = (b) => (b > 1e6 ? `${(b / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const wann = (d) => { const x = new Date(d), h = new Date(); return x.toDateString() === h.toDateString() ? x.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : x.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' }); };
const lesen = (datei) => new Promise((ok, f) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = f; r.readAsDataURL(datei); });

export function erstellePost({ api, esc, render, hinweis, frage }) {
  const P = { konten: null, konto: null, ordner: [], pfad: 'INBOX', liste: null, seite: 0, mail: null, schreiben: null, wahl: new Set(), laedt: false, fehler: null, neuOrdner: false, bearbeiten: null, verschl: true };
  const adr = (l) => (l ?? []).map((a) => esc(a.name || a.address)).join(', ');
  const adrLang = (l) => (l ?? []).map((a) => (a.name ? `${esc(a.name)} &lt;${esc(a.address)}&gt;` : esc(a.address))).join(', ');
  const q = (pfad = P.pfad) => `ordner=${encodeURIComponent(pfad)}`;
  const k = () => P.konten?.find((x) => x.id === P.konto);
  const ordnerName = (o) => ROLLE[o.rolle] ?? o.pfad.replace(/^INBOX[./]/, '');

  async function versuch(fn) {
    P.fehler = null; P.laedt = true; render();
    try { await fn(); } catch (e) { P.fehler = e.message; }
    P.laedt = false; render();
  }

  async function kontenLaden() {
    const r = await api('/post/konten');
    P.konten = r.konten; P.verschl = r.verschluesselung;
    if (!P.konten.some((x) => x.id === P.konto)) P.konto = P.konten.find((x) => x.imap_host)?.id ?? P.konten[0]?.id ?? null;
  }
  async function ordnerLaden() { P.ordner = P.konto === null ? [] : await api(`/post/${P.konto}/ordner`); }
  async function listeLaden() { P.liste = P.konto === null ? null : await api(`/post/${P.konto}/mails?${q()}&seite=${P.seite}`); P.wahl.clear(); }

  // Beim Öffnen der Seite
  async function laden() {
    await versuch(async () => {
      await kontenLaden();
      if (P.konto !== null && k()?.imap_host) { await ordnerLaden(); if (!P.ordner.some((o) => o.pfad === P.pfad)) P.pfad = 'INBOX'; await listeLaden(); }
    });
  }
  async function aktualisieren() { await versuch(async () => { await ordnerLaden(); await listeLaden(); }); }

  // ---------- Ansicht ----------
  function ordnerSpalte() {
    const ziele = P.ordner.map((o) => `<button class="pordner${o.pfad === P.pfad ? ' on' : ''}" data-pordner="${esc(o.pfad)}" title="${esc(o.pfad)}"><span>${esc(ordnerName(o))}</span>${o.ungelesen ? `<span class="badge">${o.ungelesen}</span>` : ''}</button>`).join('');
    return `<div class="pspalte pordnerliste"><button class="pri" data-pneu style="width:100%;margin-bottom:10px">Neue Mail</button>${ziele || '<p class="sub">Keine Ordner</p>'}
${P.neuOrdner ? `<form id="pordnerform" style="margin-top:10px"><label for="po-n">Neuer Ordner</label><input id="po-n" name="name" required maxlength="100"><label for="po-e">anlegen in</label><select id="po-e" name="eltern"><option value="">oberste Ebene</option>${P.ordner.map((o) => `<option value="${esc(o.pfad)}">${esc(ordnerName(o))}</option>`).join('')}</select><div class="row" style="margin-top:6px"><button type="button" class="sm" data-pordnerneu>Abbrechen</button><button class="sm pri">Anlegen</button></div></form>` : '<button class="sm" data-pordnerneu style="margin-top:10px">+ Ordner anlegen</button>'}</div>`;
  }
  function listenSpalte() {
    const l = P.liste;
    if (!l) return '<div class="pspalte plist"><p class="sub">Wird geladen …</p></div>';
    const verschiebeZiele = P.ordner.filter((o) => o.pfad !== P.pfad).map((o) => `<option value="${esc(o.pfad)}">${esc(ordnerName(o))}</option>`).join('');
    const leiste = P.wahl.size ? `<div class="row pleiste"><b>${P.wahl.size} ausgewählt</b><select data-pziel aria-label="Verschieben nach"><option value="">Verschieben nach …</option>${verschiebeZiele}</select><button class="sm" data-pgelesen="1">gelesen</button><button class="sm" data-pgelesen="0">ungelesen</button><button class="sm" data-ploeschen>Löschen</button></div>` : '';
    return `<div class="pspalte plist">${leiste}${l.mails.map((m) => `<div class="pmail${m.gelesen ? '' : ' neu'}${P.mail?.uid === m.uid ? ' on' : ''}" data-pmail="${m.uid}" tabindex="0">
<input type="checkbox" data-pwahl="${m.uid}" ${P.wahl.has(m.uid) ? 'checked' : ''} aria-label="auswählen">
<div class="pmk"><div class="row" style="gap:6px"><b class="pvon">${(['\\Sent', '\\Drafts'].includes(P.ordner.find((o) => o.pfad === P.pfad)?.rolle) ? 'An: ' + adr(m.an) : adr(m.von)) || '(unbekannt)'}</b><span class="sp"></span><span class="sub">${m.anhang ? '📎 ' : ''}${m.beantwortet ? '↩ ' : ''}${wann(m.datum)}</span></div>
<div class="pbetreff">${esc(m.betreff) || '(kein Betreff)'}</div></div></div>`).join('') || '<p class="sub" style="padding:10px">Keine Mails in diesem Ordner.</p>'}
${l.seiten > 1 ? `<div class="row" style="padding:8px"><button class="sm" data-pseite="${l.seite - 1}" ${l.seite ? '' : 'disabled'}>Neuere</button><span class="sp"></span><span class="sub">Seite ${l.seite + 1} von ${l.seiten} · ${l.gesamt} Mails</span><span class="sp"></span><button class="sm" data-pseite="${l.seite + 1}" ${l.seite + 1 < l.seiten ? '' : 'disabled'}>Ältere</button></div>` : ''}</div>`;
  }
  function leseSpalte() {
    if (P.schreiben) return schreibSpalte();
    const m = P.mail;
    if (!m) return '<div class="pspalte plesen"><p class="sub">Mail auswählen oder neue Mail schreiben.</p></div>';
    const anh = m.anhaenge.map((a) => `<a class="btn sm" href="/api/post/${P.konto}/mails/${m.uid}/anhang/${a.nr}?${q(m.ordner)}" download="${esc(a.name)}">📎 ${esc(a.name)} <span class="sub">${groesse(a.groesse)}</span></a>`).join(' ');
    const html = m.html ? `<iframe class="phtml" sandbox="" referrerpolicy="no-referrer" title="Inhalt der Mail" srcdoc="${esc(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><base target="_blank">${m.html}`)}"></iframe>` : `<div class="ptext">${esc(m.text)}</div>`;
    const ziele = P.ordner.filter((o) => o.pfad !== m.ordner).map((o) => `<option value="${esc(o.pfad)}">${esc(ordnerName(o))}</option>`).join('');
    return `<div class="pspalte plesen"><div class="row" style="flex-wrap:wrap;gap:6px"><button class="sm pzurueck" data-pzurueck>Zurück</button>${m.entwurf ? '<button class="pri sm" data-pantwort="entwurf">Entwurf bearbeiten</button>' : '<button class="sm" data-pantwort="antworten">Antworten</button><button class="sm" data-pantwort="allen">Allen antworten</button><button class="sm" data-pantwort="weiterleiten">Weiterleiten</button>'}
<select data-pziel="${m.uid}" aria-label="Verschieben nach" style="width:auto"><option value="">Verschieben nach …</option>${ziele}</select><button class="sm" data-ploeschen="${m.uid}">Löschen</button></div>
<h2 style="margin:12px 0 4px">${esc(m.betreff) || '(kein Betreff)'}</h2>
<div class="sub">Von: ${adrLang(m.von)}<br>An: ${adrLang(m.an)}${m.cc.length ? `<br>Cc: ${adrLang(m.cc)}` : ''}<br>${new Date(m.datum).toLocaleString('de-DE')}</div>
${anh ? `<div class="row" style="flex-wrap:wrap;gap:6px;margin:10px 0">${anh}</div>` : ''}${html}</div>`;
  }
  function schreibSpalte() {
    const s = P.schreiben;
    const anh = s.anhaenge.map((a, i) => `<span class="btn sm">📎 ${esc(a.name)}${a.groesse ? ` <span class="sub">${groesse(a.groesse)}</span>` : ''} <button type="button" class="sm" data-panhweg="${i}" aria-label="Anhang entfernen">✕</button></span>`).join(' ');
    return `<form class="pspalte plesen" id="postform"><h2 style="margin-top:0">${s.titel}</h2>
<label for="p-an">An</label><input id="p-an" name="an" value="${esc(s.an)}" placeholder="name@beispiel.de, weitere mit Komma">
<label for="p-cc">Cc</label><input id="p-cc" name="cc" value="${esc(s.cc)}">
<label for="p-bcc">Bcc</label><input id="p-bcc" name="bcc" value="${esc(s.bcc)}">
<label for="p-b">Betreff</label><input id="p-b" name="betreff" value="${esc(s.betreff)}">
<label for="p-t">Text</label><textarea id="p-t" name="text" rows="16">${esc(s.text)}</textarea>
<div class="row" style="flex-wrap:wrap;gap:6px;margin-top:8px">${anh}<label class="btn sm" style="margin:0">Datei anhängen<input type="file" multiple data-panhang hidden></label></div>
<div class="row" style="margin-top:14px"><span class="sub">Von: ${esc(k()?.absender)}</span><span class="sp"></span><button type="button" data-pverwerfen>Verwerfen</button><button type="button" data-pentwurf>Als Entwurf speichern</button><button class="pri">Senden</button></div></form>`;
  }

  function ansicht() {
    const kopf = `<h1>Post</h1>`;
    if (!P.konten) return `${kopf}<p class="sub">Wird geladen …</p>`;
    if (!P.konten.length) return `${kopf}<p class="sub">Noch kein E-Mail-Konto eingerichtet. Konten legst du unter <a href="#system" data-pzukonten>System → E-Mail-Konten</a> an.</p>`;
    const wahl = P.konten.length > 1 ? `<select data-pkonto aria-label="Konto" style="width:auto">${P.konten.map((x) => `<option value="${x.id}" ${x.id === P.konto ? 'selected' : ''}>${esc(x.name)} (${esc(x.absender)})</option>`).join('')}</select>` : `<span class="sub">${esc(k()?.name)} · ${esc(k()?.absender)}</span>`;
    const leiste = `<div class="row" style="margin-bottom:12px">${wahl}<span class="sp"></span>${P.laedt ? '<span class="sub">lädt …</span>' : ''}<button class="sm" data-paktualisieren>Aktualisieren</button></div>`;
    const fehler = P.fehler ? `<div class="err">${esc(P.fehler)}</div>` : '';
    if (!k()?.imap_host) return `${kopf}${leiste}${fehler}<p class="hint">Für dieses Konto ist kein Posteingang (IMAP) eingetragen; es kann nur senden.</p><div class="pgrid" style="grid-template-columns:1fr">${P.schreiben ? schreibSpalte() : '<div><button class="pri" data-pneu>Neue Mail</button></div>'}</div>`;
    return `${kopf}${leiste}${fehler}<div class="pgrid${P.mail || P.schreiben ? ' offen' : ''}${P.schreiben ? ' schreiben' : ''}">${ordnerSpalte()}${listenSpalte()}${leseSpalte()}</div>`;
  }

  // ---------- Konten unter System ----------
  function kontenReiter() {
    if (!P.konten) { kontenLaden().then(render, (e) => { P.fehler = e.message; render(); }); return '<p class="sub">Konten werden geladen …</p>'; }
    const b = P.bearbeiten;
    const liste = P.konten.map((x) => `<tr><td><b>${esc(x.name)}</b><br><span class="sub">${esc(x.absender)}</span>${x.versand ? '<br><span class="badge" title="Rechnungen und Mahnungen werden über dieses Konto versendet">Rechnungsversand</span>' : ''}${x.rechnungseingang ? ' <span class="badge" title="Belege werden aus diesem Postfach übernommen">Rechnungseingang</span>' : ''}</td><td>${x.imap_host ? `${esc(x.imap_host)}${x.imap_pass ? '' : ' <span class="sub">(ohne Passwort)</span>'}` : '<span class="sub">–</span>'}</td><td>${x.smtp_host ? esc(x.smtp_host) : '<span class="sub">–</span>'}</td><td class="n">${x.standard ? '<span class="sub">aus der .env</span>' : `<button class="sm" data-pkbearb="${x.id}">Bearbeiten</button>`} <button class="sm" data-pktest="${x.id}">Testen</button></td></tr>`).join('');
    const feld = (n, l, typ = 'text', ph = '') => `<div><label for="pk-${n}">${l}</label><input id="pk-${n}" name="${n}" type="${typ}" ${typ === 'password' ? `autocomplete="new-password" placeholder="${b?.[n] ? 'gespeichert – leer lassen, um es zu behalten' : 'nicht gesetzt'}"` : `value="${esc(b?.[n] ?? '')}" placeholder="${esc(ph)}"`}></div>`;
    const raster = (inhalt) => `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:0 14px">${inhalt}</div>`;
    const formular = b ? `<form class="card" id="pkform" data-id="${b.id ?? ''}" style="max-width:720px;margin-top:16px"><h2 style="margin-top:0">${b.id ? 'Konto bearbeiten' : 'Neues Konto'}</h2>
${raster(feld('name', 'Bezeichnung', 'text', 'z. B. Info-Postfach') + feld('absender', 'Absender', 'text', 'Praxis Muster <info@praxis.de>'))}
<h3>Posteingang (IMAP)</h3>${raster(feld('imap_host', 'Server', 'text', 'w0123.kasserver.com') + feld('imap_port', 'Port', 'text', '993') + feld('imap_user', 'Benutzername') + feld('imap_pass', 'Passwort', 'password'))}
<h3>Postausgang (SMTP)</h3>${raster(feld('smtp_host', 'Server', 'text', 'w0123.kasserver.com') + feld('smtp_port', 'Port', 'text', '465') + feld('smtp_user', 'Benutzername') + feld('smtp_pass', 'Passwort', 'password'))}
${feld('bcc', 'Kopie jeder gesendeten Mail an (BCC, optional)')}
<h3>Verwendung</h3>
<div class="pschalter-reihe">
<label class="pschalter"><input type="checkbox" role="switch" name="versand" ${b.versand ? 'checked' : ''}><span><b>Rechnungsversand</b><span class="sub">Rechnungen und Mahnungen werden über dieses Konto versendet.</span></span></label>
<label class="pschalter"><input type="checkbox" role="switch" name="rechnungseingang" ${b.rechnungseingang ? 'checked' : ''}><span><b>Rechnungseingang</b><span class="sub">PDF- und Bild-Anhänge ungelesener Mails erscheinen unter Belege.</span></span></label>
</div>
<div class="pk-ordner">${feld('rechnung_ordner', 'Ordner für den Rechnungseingang', 'text', 'INBOX')}</div>
<p class="sub" style="margin:6px 0 0">Jede Verwendung gilt für höchstens ein Konto; ein anderes Konto verliert sie beim Speichern.</p>
${P.verschl ? '<p class="hint">Passwörter werden verschlüsselt gespeichert und nie wieder angezeigt.</p>' : '<p class="hint"><b>Passwörter können noch nicht gespeichert werden:</b> GEHEIM_SCHLUESSEL in der .env des Servers setzen.</p>'}
<div class="row">${b.id ? `<button type="button" data-pkweg="${b.id}">Konto entfernen</button>` : ''}<span class="sp"></span><button type="button" data-pkabbruch>Abbrechen</button><button class="pri">Speichern</button></div></form>` : '<div class="row" style="margin-top:12px"><button class="pri" data-pkbearb="neu">Konto hinzufügen</button></div>';
    return `<div class="card" style="max-width:900px"><h2 style="margin-top:0">E-Mail-Konten für die Seite Post</h2>
<table><thead><tr><th>Konto</th><th>Posteingang</th><th>Postausgang</th><th></th></tr></thead><tbody>${liste || '<tr><td colspan="4" class="sub">Noch keine Konten.</td></tr>'}</tbody></table>
<p class="hint">Alle Konten erscheinen auf der Seite Post. Ein Konto versendet die Rechnungen und Mahnungen, ein Konto (auch dasselbe) ist das Rechnungspostfach: ungelesene Mails mit PDF- oder Bildanhang erscheinen dann unter <a href="#eingang">Belege</a>.${P.konten.some((x) => x.standard) ? ' Das Konto „aus der .env“ gilt, bis ein eigenes Konto den Rechnungsversand übernimmt.' : ''}</p></div>${formular}`;
  }

  // ---------- Ereignisse ----------
  const formWerte = () => { const f = document.getElementById('postform'); if (f && P.schreiben) for (const n of ['an', 'cc', 'bcc', 'betreff', 'text']) P.schreiben[n] = f.elements[n].value; };
  const nachricht = () => { formWerte(); const { titel, ...d } = P.schreiben; return { ...d, anhaenge: d.anhaenge.map(({ groesse: _g, ...a }) => a) }; };
  const signatur = () => (k()?.signatur ? `\n\n-- \n${k().signatur}` : '');

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pordner],[data-pneu],[data-pordnerneu],[data-pmail],[data-pseite],[data-pgelesen],[data-ploeschen],[data-pantwort],[data-panhweg],[data-pverwerfen],[data-pentwurf],[data-paktualisieren],[data-pkbearb],[data-pkabbruch],[data-pkweg],[data-pktest],[data-pzukonten],[data-pzurueck]');
    if (!b) return;
    const d = b.dataset;
    if ('pwahl' in e.target.dataset) return; // Auswahlkästchen
    if (d.pordner !== undefined) { P.pfad = d.pordner; P.seite = 0; P.mail = null; P.liste = null; return versuch(listeLaden); }
    if ('paktualisieren' in d) return aktualisieren();
    if ('pzurueck' in d) { P.mail = null; return render(); }
    if ('pneu' in d) { P.mail = null; P.schreiben = { titel: 'Neue Mail', an: '', cc: '', bcc: '', betreff: '', text: signatur(), anhaenge: [] }; return render(); }
    if ('pordnerneu' in d) { P.neuOrdner = !P.neuOrdner; render(); document.getElementById('po-n')?.focus(); return; }
    if (d.pmail) { if (P.schreiben && !(await frage('Die begonnene Mail verwerfen?', 'Verwerfen'))) return; P.schreiben = null; return versuch(async () => { P.mail = await api(`/post/${P.konto}/mails/${d.pmail}?${q()}`); const z = P.liste?.mails.find((m) => m.uid === P.mail.uid); if (z && !z.gelesen) { z.gelesen = true; const o = P.ordner.find((x) => x.pfad === P.pfad); if (o?.ungelesen) o.ungelesen--; } }); }
    if (d.pseite) { P.seite = +d.pseite; return versuch(listeLaden); }
    if (d.pgelesen) return versuch(async () => { await api(`/post/${P.konto}/gelesen`, { methode: 'POST', daten: { ordner: P.pfad, uids: [...P.wahl], gelesen: d.pgelesen === '1' } }); await ordnerLaden(); await listeLaden(); });
    if ('ploeschen' in d) {
      const uids = d.ploeschen ? [+d.ploeschen] : [...P.wahl];
      const papierkorb = P.ordner.find((o) => o.rolle === '\\Trash');
      if (!papierkorb || papierkorb.pfad === P.pfad) { if (!(await frage(`${uids.length} Mail(s) endgültig löschen?`, 'Löschen'))) return; }
      return versuch(async () => { await api(`/post/${P.konto}/loeschen`, { methode: 'POST', daten: { ordner: P.pfad, uids } }); if (uids.includes(P.mail?.uid)) P.mail = null; await ordnerLaden(); await listeLaden(); });
    }
    if (d.pantwort) return versuch(async () => {
      const v = await api(`/post/${P.konto}/mails/${P.mail.uid}/entwurf?${q(P.mail.ordner)}&art=${d.pantwort}`);
      P.schreiben = { titel: { antworten: 'Antworten', allen: 'Allen antworten', weiterleiten: 'Weiterleiten', entwurf: 'Entwurf' }[d.pantwort], bcc: '', ...v, text: d.pantwort === 'entwurf' ? v.text : signatur() + v.text };
    });
    if (d.panhweg) { formWerte(); P.schreiben.anhaenge.splice(+d.panhweg, 1); return render(); }
    if ('pverwerfen' in d) { P.schreiben = null; return render(); }
    if ('pentwurf' in d) return versuch(async () => { const r = await api(`/post/${P.konto}/entwurf`, { methode: 'POST', daten: nachricht() }); Object.assign(P.schreiben, r);
      // Der neue Entwurf enthält alle Anhänge (erst hochgeladene, dann übernommene); künftig von dort übernehmen
      if (r.entwurf_uid) { const s = P.schreiben; s.anhaenge = [...s.anhaenge.filter((a) => a.daten), ...s.anhaenge.filter((a) => !a.daten)].map((a, i) => ({ nr: i, name: a.name, groesse: a.groesse })); s.quelle = { ordner: r.entwurf_ordner, uid: r.entwurf_uid }; } await ordnerLaden(); hinweis('Entwurf gespeichert.'); });
    if (d.pkbearb) { P.bearbeiten = d.pkbearb === 'neu' ? { imap_port: 993, smtp_port: 465 } : { ...P.konten.find((x) => x.id === +d.pkbearb) }; return render(); }
    if ('pkabbruch' in d) { P.bearbeiten = null; return render(); }
    if (d.pkweg) { if (!(await frage('Konto entfernen?\nDie Mails bleiben auf dem Mailserver.', 'Entfernen'))) return; try { await api(`/post/konten/${d.pkweg}`, { methode: 'DELETE' }); P.bearbeiten = null; await kontenLaden(); } catch (x) { hinweis(x.message); } return render(); }
    if (d.pktest) { b.disabled = true; try { const r = await api(`/post/konten/${d.pktest}/test`, { methode: 'POST' }); hinweis([r.imap && `Posteingang: ${r.imap === 'ok' ? 'Anmeldung erfolgreich' : r.imap}`, r.smtp && `Postausgang: ${r.smtp === 'ok' ? 'Anmeldung erfolgreich' : r.smtp}`].filter(Boolean).join('\n') || 'Weder IMAP noch SMTP eingetragen.'); } catch (x) { hinweis(x.message); } b.disabled = false; return; }
  });

  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.dataset.pwahl) { t.checked ? P.wahl.add(+t.dataset.pwahl) : P.wahl.delete(+t.dataset.pwahl); return render(); }
    if ('pkonto' in t.dataset) { P.konto = +t.value; P.pfad = 'INBOX'; P.seite = 0; P.mail = null; P.schreiben = null; P.liste = null; P.ordner = []; return laden(); }
    if ('pziel' in t.dataset && t.value) {
      const uids = t.dataset.pziel ? [+t.dataset.pziel] : [...P.wahl], ziel = t.value;
      return versuch(async () => { await api(`/post/${P.konto}/verschieben`, { methode: 'POST', daten: { ordner: P.pfad, uids, ziel } }); if (uids.includes(P.mail?.uid)) P.mail = null; await ordnerLaden(); await listeLaden(); });
    }
    if ('panhang' in t.dataset) {
      formWerte();
      for (const f of t.files) {
        if (f.size > 15e6) { hinweis(`${f.name} ist zu groß (höchstens 15 MB).`); continue; }
        P.schreiben.anhaenge.push({ name: f.name, typ: f.type, groesse: f.size, daten: await lesen(f) });
      }
      return render();
    }
  });

  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('.pmail[data-pmail]')) e.target.click(); });

  document.addEventListener('submit', async (e) => {
    const f = e.target;
    if (f.id === 'postform') {
      return versuch(async () => {
        const r = await api(`/post/${P.konto}/senden`, { methode: 'POST', daten: nachricht() });
        P.schreiben = null;
        if (P.ordner.length) { await ordnerLaden(); await listeLaden(); }
        hinweis(['Mail gesendet.', ...r.hinweise].join('\n'));
      });
    }
    if (f.id === 'pordnerform') {
      const name = f.elements.name.value, eltern = f.elements.eltern.value || null;
      return versuch(async () => { const r = await api(`/post/${P.konto}/ordner`, { methode: 'POST', daten: { name, eltern } }); P.neuOrdner = false; await ordnerLaden(); hinweis(`Ordner „${r.pfad}“ angelegt.`); });
    }
    if (f.id === 'pkform') {
      const daten = {};
      for (const el of f.querySelectorAll('[name]')) { if (el.type === 'checkbox') daten[el.name] = el.checked; else if (el.type !== 'password' || el.value) daten[el.name] = el.value; }
      try {
        await api(f.dataset.id ? `/post/konten/${f.dataset.id}` : '/post/konten', { methode: f.dataset.id ? 'PUT' : 'POST', daten });
        P.bearbeiten = null; await kontenLaden(); hinweis('Konto gespeichert.');
      } catch (x) { hinweis(x.message); }
      render();
    }
  });

  return { ansicht, laden, kontenReiter, kontenNeuLaden: async () => { P.konten = null; } };
}
