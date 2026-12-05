// Bankkonten per FinTS (System → Bank): Liste, geführte Einrichtung mit TAN/Freigabe und Verbindungstest.
// Eigene Ereignisse über data-b*-Attribute; die Formulare #bkform (Zugangsdaten) und #bkschritt (Rückfragen der Bank).

const SCHRITTE = [['daten', 'Zugangsdaten'], ['verfahren', 'TAN-Verfahren'], ['medium', 'TAN-Gerät'], ['konten', 'Konten'], ['fertig', 'Test']];

export function erstelleBank({ api, esc, render, hinweis, frage, eur, datum }) {
  const B = { konten: null, verschl: true, produktId: true, neu: null, schritt: null, erreicht: 'daten', laedt: false, fehler: null, test: null };

  async function laden() { const r = await api('/bank'); B.konten = r.konten; B.verschl = r.verschluesselung; B.produktId = r.produktId; }
  async function versuch(fn) {
    B.fehler = null; B.laedt = true; render();
    try { await fn(); } catch (e) { B.fehler = e.message; }
    B.laedt = false; render();
  }
  const zustand = (k) => (!k.aktiv ? '<span class="sub">deaktiviert</span>'
    : k.freigabe_noetig ? '<span class="st" style="--c:var(--aus)">Freigabe in der App nötig</span>'
      : k.letzter_fehler ? `<span class="st" style="--c:var(--unent)" title="${esc(k.letzter_fehler)}">Fehler</span><br><span class="sub">${esc(k.letzter_fehler)}</span>`
        : k.letzter_erfolg ? `<span class="st" style="--c:var(--ok)">verbunden</span><br><span class="sub">zuletzt ${datum(k.letzter_erfolg)}</span>` : '<span class="sub">noch nicht abgerufen</span>');

  // Fortschritt der Einrichtung
  const leiste = () => {
    const i = SCHRITTE.findIndex(([s]) => s === B.erreicht);
    return `<ol class="bk-leiste">${SCHRITTE.map(([s, l], n) => `<li class="${n < i ? 'ok' : n === i ? 'on' : ''}">${l}</li>`).join('')}</ol>`;
  };
  const warte = (text) => (B.laedt ? `<p class="hint" role="status"><b>${text}</b></p>` : '');

  function einrichtungHtml() {
    const s = B.schritt, n = B.neu;
    const kopf = `<h2 style="margin-top:0">Bankkonto hinzufügen</h2>${leiste()}${B.fehler ? `<div class="err">${esc(B.fehler)}</div>` : ''}`;
    const fuss = (weiter, extra = '') => `<div class="row" style="margin-top:12px"><button type="button" data-babbruch>Abbrechen</button>${extra}<span class="sp"></span>${weiter ? `<button class="pri" ${B.laedt ? 'disabled' : ''}>${weiter}</button>` : ''}</div>`;
    if (!s || s.schritt === 'fehler') {
      const feld = (k, l, ph = '', typ = 'text') => `<div><label for="bk-${k}">${l}</label><input id="bk-${k}" name="${k}" type="${typ}" value="${typ === 'password' ? '' : esc(n[k] ?? '')}" placeholder="${esc(ph)}" ${typ === 'password' ? 'autocomplete="new-password"' : ''} ${['url', 'blz', 'benutzer', 'pin'].includes(k) ? 'required' : ''}></div>`;
      const raster = (x) => `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:0 14px">${x}</div>`;
      return `<form class="card" id="bkform" style="max-width:720px;margin-top:16px">${kopf}
${s?.schritt === 'fehler' ? `<div class="err"><b>Die Einrichtung ist fehlgeschlagen:</b> ${esc(s.fehler)}</div>` : ''}
${raster(feld('name', 'Bezeichnung', 'z. B. Geschäftskonto') + feld('blz', 'Bankleitzahl', '40154530'))}
${feld('url', 'FinTS-Adresse der Bank', 'https://banking-wl6.s-fints-pt-wl.de/fints30')}
${raster(feld('benutzer', 'Anmeldename / Legitimations-ID') + feld('kunden_id', 'Kunden-ID (nur falls abweichend)'))}
${feld('pin', 'PIN', '', 'password')}
<p class="hint">Die Bank wird gleich nach TAN-Verfahren und Gerät gefragt; halte dein Smartphone mit der TAN-App bereit. Die FinTS-Adresse steht auf der Website der Bank (bei Sparkassen: „FinTS-Server“). Die PIN wird verschlüsselt gespeichert und nie wieder angezeigt.</p>
${warte('Verbindung zur Bank wird aufgebaut …')}${fuss('Verbinden')}</form>`;
    }
    const form = (inhalt, weiter = 'Weiter') => `<form class="card" id="bkschritt" style="max-width:720px;margin-top:16px">${kopf}${inhalt}${warte('Warte auf die Bank …')}${fuss(weiter)}</form>`;
    if (s.schritt === 'tan') {
      return form(`<h3>Freigabe erforderlich</h3><p style="white-space:pre-line">${esc(s.text || 'Die Bank verlangt eine Bestätigung.')}</p>
<p>Bestätige den Auftrag in deiner TAN-App (z. B. S-pushTAN) und klicke dann auf „Weiter“. Zeigt die Bank eine TAN an, trage sie hier ein.</p>
<label for="bk-tan">TAN (nur falls angezeigt)</label><input id="bk-tan" name="tan" autocomplete="one-time-code" inputmode="numeric" style="max-width:220px">`, 'Freigegeben – weiter');
    }
    if (s.schritt === 'verfahren') {
      return form(`<h3>TAN-Verfahren wählen</h3>${s.liste.map((v, i) => `<label class="bk-wahl"><input type="radio" name="id" value="${v.id}" ${i === 0 ? 'checked' : ''}> ${esc(v.name)} <span class="sub">(${v.id})</span></label>`).join('')}`);
    }
    if (s.schritt === 'medium') {
      return form(`<h3>TAN-Gerät wählen</h3>${s.liste.length ? s.liste.map((m, i) => `<label class="bk-wahl"><input type="radio" name="name" value="${esc(m)}" ${i === 0 ? 'checked' : ''}> ${esc(m)}</label>`).join('')
        : '<p>Die Bank verlangt den Namen des TAN-Geräts. Er steht im Online-Banking unter pushTAN-Verwaltung bzw. in der TAN-App (Sparkasse: oft „Alle Geräte“).</p><label for="bk-medium">Gerätebezeichnung</label><input id="bk-medium" name="name" required>'}`);
    }
    if (s.schritt === 'konten') {
      return form(`<h3>Konten wählen</h3><p class="sub">Für jedes gewählte Konto werden die Umsätze abgerufen; jedes erscheint als eigenes Bankkonto.</p>${s.liste.map((k) => `<label class="bk-wahl"><input type="checkbox" name="konten" value="${esc(k.konto)}" checked> <b>${esc(k.konto)}</b> <span class="sub">${esc(k.bezeichnung)}</span></label>`).join('')}`, 'Verbindung testen');
    }
    if (s.schritt === 'fertig') {
      return `<div class="card" style="max-width:720px;margin-top:16px">${kopf}<h3 style="color:var(--ok)">✓ Zugriff funktioniert</h3>
<table><thead><tr><th>Konto</th><th class="n">Buchungen</th><th class="n">Kontostand</th></tr></thead><tbody>${s.konten.map((k) => `<tr><td><b>${esc(k.name)}</b><br><span class="sub">${esc(k.konto)}</span></td><td class="n">${k.abgerufen} (${k.neu} neu)</td><td class="n">${k.saldo_cent == null ? '–' : eur(k.saldo_cent / 100)}</td></tr>`).join('')}</tbody></table>
<p class="hint">Die Umsätze stehen unter <a href="#umsaetze">Umsätze</a>; künftig werden sie zu den Zeiten unter Einstellungen → Rechnungslauf → Automatische Abläufe abgerufen.</p>
<div class="row"><span class="sp"></span><button class="pri" data-bfertig>Fertig</button></div></div>`;
    }
    return '';
  }

  function reiter() {
    if (!B.konten) { laden().then(render, (e) => { B.fehler = e.message; B.konten = []; render(); }); return '<p class="sub">Bankkonten werden geladen …</p>'; }
    const zeilen = B.konten.map((k) => `<tr><td><b>${esc(k.name)}</b><br><span class="sub">${esc(k.konto)}</span></td><td>${k.blz === '-' ? '<span class="sub">ohne Zugang</span>' : `BLZ ${esc(k.blz)}<br><span class="sub">${esc(k.benutzer)}${k.tan_medium ? ` · ${esc(k.tan_medium)}` : ''}</span>`}</td><td>${B.test === k.id ? '<span class="sub">Test läuft … ggf. in der App freigeben</span>' : zustand(k)}</td><td class="n">${k.saldo_cent == null ? '–' : `${eur(k.saldo_cent / 100)}<br><span class="sub">${datum(k.saldo_datum)}</span>`}</td>
<td class="n" style="white-space:nowrap">${k.blz === '-' ? '' : `<button class="sm" data-btest="${k.id}" ${B.test ? 'disabled' : ''}>Testen</button> <button class="sm" data-baktiv="${k.id}">${k.aktiv ? 'Deaktivieren' : 'Aktivieren'}</button>`} <button class="sm" data-bweg="${k.id}">Entfernen</button></td></tr>`).join('');
    const fehlt = !B.produktId ? '<p class="hint"><b>FINTS_PRODUKT_ID fehlt:</b> Die bei der Deutschen Kreditwirtschaft registrierte Produkt-ID in der .env des Servers eintragen und neu starten.</p>'
      : !B.verschl ? '<p class="hint"><b>Die PIN kann noch nicht gespeichert werden:</b> GEHEIM_SCHLUESSEL in der .env des Servers setzen.</p>' : '';
    return `<div class="card" style="max-width:900px"><h2 style="margin-top:0">Bankkonten (FinTS)</h2>
<table><thead><tr><th>Konto</th><th>Zugang</th><th>Status</th><th class="n">Kontostand</th><th></th></tr></thead><tbody>${zeilen || '<tr><td colspan="5" class="sub">Noch keine Bankkonten.</td></tr>'}</tbody></table>
<p class="hint">Alle aktiven Konten werden zu den Abrufzeiten unter Einstellungen → Rechnungslauf → Automatische Abläufe abgerufen. Etwa alle 90 Tage verlangt die Bank eine Freigabe in der TAN-App. Entfernen löscht nur den Zugang; abgerufene Umsätze bleiben.</p>${fehlt}
${B.neu ? '' : `${B.fehler ? `<div class="err">${esc(B.fehler)}</div>` : ''}<div class="row" style="margin-top:12px"><button class="pri" data-bneu ${B.produktId && B.verschl ? '' : 'disabled'}>Bankkonto hinzufügen</button></div>`}</div>${B.neu ? einrichtungHtml() : ''}`;
  }

  // Antwort der Bank übernehmen
  function weiter(r) {
    B.schritt = r;
    if (r.schritt !== 'tan' && r.schritt !== 'fehler') B.erreicht = r.schritt;
  }
  async function abbrechen() {
    if (B.schritt?.sid && !['fertig', 'fehler'].includes(B.schritt.schritt)) api(`/bank/einrichtung/${B.schritt.sid}`, { methode: 'DELETE' }).catch(() => {});
    B.neu = null; B.schritt = null; B.fehler = null; B.erreicht = 'daten';
  }

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-bneu],[data-babbruch],[data-bfertig],[data-btest],[data-baktiv],[data-bweg]');
    if (!b) return;
    const d = b.dataset;
    if ('bneu' in d) { B.neu = {}; B.schritt = null; B.erreicht = 'daten'; B.fehler = null; return render(); }
    if ('babbruch' in d) { await abbrechen(); return render(); }
    if ('bfertig' in d) { await abbrechen(); await laden(); return render(); }
    const k = B.konten.find((x) => x.id === +(d.btest ?? d.baktiv ?? d.bweg));
    if (!k) return;
    if (d.btest) {
      B.test = k.id; render();
      try { const r = await api(`/bank/${k.id}/test`, { methode: 'POST' }); hinweis(`Zugriff auf ${k.name} funktioniert: ${r.abgerufen} Buchungen abgerufen, ${r.neu} neu.`); } catch (x) { hinweis(`Test fehlgeschlagen: ${x.message}`); }
      B.test = null; await laden(); return render();
    }
    if (d.baktiv) return versuch(async () => { await api(`/bank/${k.id}`, { methode: 'PUT', daten: { aktiv: !k.aktiv } }); await laden(); });
    if (d.bweg && await frage(`Bankkonto „${k.name}“ entfernen? Die abgerufenen Umsätze bleiben erhalten.`, 'Entfernen')) return versuch(async () => { await api(`/bank/${k.id}`, { methode: 'DELETE' }); await laden(); });
  });

  document.addEventListener('submit', (e) => {
    const f = e.target;
    if (f.id === 'bkform') {
      const daten = Object.fromEntries(['name', 'url', 'blz', 'benutzer', 'kunden_id', 'pin'].map((n) => [n, f.elements[n].value.trim()]));
      const { pin: _p, ...ohnePin } = daten;
      B.neu = ohnePin;
      return versuch(async () => weiter(await api('/bank/einrichtung', { methode: 'POST', daten })));
    }
    if (f.id === 'bkschritt') {
      const s = B.schritt, w = new FormData(f);
      const antwort = s.schritt === 'tan' ? { tan: w.get('tan') || '' } : s.schritt === 'verfahren' ? { id: Number(w.get('id')) }
        : s.schritt === 'medium' ? { name: w.get('name') } : s.schritt === 'konten' ? { konten: w.getAll('konten') } : {};
      if (s.schritt === 'konten' && !antwort.konten.length) { B.fehler = 'Mindestens ein Konto wählen'; return render(); }
      return versuch(async () => {
        try { weiter(await api(`/bank/einrichtung/${s.sid}`, { methode: 'POST', daten: antwort })); } catch (x) { B.schritt = { schritt: 'fehler', fehler: x.message }; }
        if (B.schritt.schritt === 'fertig') await laden();
      });
    }
  });

  return { reiter, neuLaden: () => { B.konten = null; } };
}
