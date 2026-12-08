// Streifzug – Einstellungen, Lesezeichen, Verlauf, Downloads, Erweiterungen, Web-Apps
const section = location.hostname
const main = document.getElementById('main')
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const ICON = {
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 6h6l2 2h10v11H3z"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7 7 17"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M9 6v12M15 6v12"/></svg>',
  retry: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
  open: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/></svg>'
}
const COLORS = ['#5b8def', '#e8710a', '#1e8e3e', '#d93025', '#9334e6', '#12a4af']
const color = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return COLORS[Math.abs(h) % COLORS.length] }
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return u } }
const favHtml = (fav, url) => fav ? `<img class="favi" src="${esc(fav)}" data-letter="${esc((host(url)[0] || '?').toUpperCase())}" data-color="${color(host(url))}">` : `<span class="letter" style="background:${color(host(url))}">${esc((host(url)[0] || '?').toUpperCase())}</span>`
function fixImages(root) {
  root.querySelectorAll('img.favi').forEach(i => { i.onerror = () => { const s = document.createElement('span'); s.className = 'letter'; s.style.background = i.dataset.color; s.textContent = i.dataset.letter; i.replaceWith(s) } })
}
function toast(msg, ms = 3200) {
  const t = document.getElementById('toast')
  t.textContent = msg; t.hidden = false
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true }, ms)
}
function fmtBytes(n) { if (!n) return '0 B'; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++ } return n.toFixed(i ? 1 : 0).replace('.', ',') + ' ' + u[i] }
const switchHtml = (key, on) => `<label class="switch"><input type="checkbox" data-set="${key}" ${on ? 'checked' : ''}><span></span></label>`

document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.s === section))
let G = null

// ================= Einstellungen =================
async function renderSettings() {
  G = await sz.invoke('settings.get')
  const S = G.settings
  document.title = 'Einstellungen'
  const perms = await sz.invoke('perms.list')
  const sites = Object.entries(perms.sites)
  main.innerHTML = `
  <h1>Einstellungen</h1>
  <div class="card">
    <div class="row"><div class="grow"><div class="t">Erscheinungsbild</div><div class="s">Hell, dunkel oder wie das System</div></div>
      <select data-set="theme">${[['system', 'Wie System'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([v, l]) => `<option value="${v}" ${S.theme === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="row"><div class="grow"><div class="t">Akzentfarbe</div><div class="s">Für Fokusrahmen, Ladebalken und Knöpfe</div></div><input type="color" data-set="accent" value="${esc(S.accent)}"></div>
    <div class="row"><div class="grow"><div class="t">Breite der Adressleiste</div><div class="s">Anteil an der Fensterbreite – der Rest gehört den Tabs</div></div>
      <input type="range" min="18" max="55" data-set="urlWidth" value="${S.urlWidth}"><span class="muted" id="uw">${S.urlWidth} %</span></div>
    <div class="row"><div class="grow"><div class="t">Startseiten-Knopf anzeigen</div></div>${switchHtml('homeButton', S.homeButton)}</div>
    <div class="row"><div class="grow"><div class="t">Startseite</div><div class="s">Für den Startseiten-Knopf und neue Fenster</div></div><input type="text" data-set="homepage" value="${esc(S.homepage)}" style="width:300px"></div>
  </div>

  <h2>Suche</h2>
  <div class="card">
    <div class="row"><div class="grow"><div class="t">Suchmaschine</div></div>
      <select data-set="searchEngine">${Object.entries(G.engines).map(([k, v]) => `<option value="${k}" ${S.searchEngine === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
    <div class="row"><div class="grow"><div class="t">Suchvorschläge</div><div class="s">Beim Tippen in der Adressleiste Vorschläge der Suchmaschine laden</div></div>${switchHtml('searchSuggestions', S.searchSuggestions)}</div>
  </div>

  <h2>Datenschutz</h2>
  <div class="card">
    <div class="row"><div class="grow"><div class="t">Werbung und Tracker blockieren</div><div class="s">Eingebauter Blocker mit EasyList/EasyPrivacy (Ghostery-Engine)</div></div>${switchHtml('adblock', S.adblock)}</div>
  </div>

  <h2>Beim Start</h2>
  <div class="card">
    <div class="row"><div class="grow"><div class="t">Letzte Sitzung wiederherstellen</div><div class="s">Fenster und Tabs vom letzten Mal wieder öffnen</div></div>${switchHtml('restoreSession', S.restoreSession)}</div>
  </div>

  <h2>Downloads</h2>
  <div class="card">
    <div class="row"><div class="grow"><div class="t">Speicherort</div><div class="s" id="dldir">${esc(G.downloadDir)}</div></div><button class="btn sm" data-act="pickdir">Ändern…</button></div>
    <div class="row"><div class="grow"><div class="t">Jedes Mal fragen, wo gespeichert wird</div></div>${switchHtml('askDownload', S.askDownload)}</div>
  </div>

  <h2 id="berechtigungen">Berechtigungen von Websites</h2>
  <div class="card">${sites.length ? sites.map(([origin, p]) => `
    <div class="row wrap"><div class="grow"><div class="t">${esc(origin)}</div>
      <div class="perm">${Object.entries(p).map(([k, v]) => `<label>${esc(perms.names[k] || k)}<select data-perm="${esc(origin)}" data-k="${esc(k)}"><option value="1" ${v ? 'selected' : ''}>Zulassen</option><option value="0" ${!v ? 'selected' : ''}>Blockieren</option><option value="">Fragen</option></select></label>`).join('')}</div>
    </div></div>`).join('') : '<div class="empty">Noch keine gespeicherten Entscheidungen. Wenn eine Seite z. B. das Mikrofon möchte, fragt Streifzug nach.</div>'}</div>

  <h2 id="daten">Browserdaten löschen</h2>
  <div class="card">
    <div class="checks">
      <label><input type="checkbox" id="c-history" checked> Verlauf</label>
      <label><input type="checkbox" id="c-cache" checked> Zwischengespeicherte Bilder und Dateien</label>
      <label><input type="checkbox" id="c-cookies"> Cookies und Websitedaten (meldet dich überall ab)</label>
      <label><input type="checkbox" id="c-downloads"> Downloadliste</label>
    </div>
    <div class="row"><div class="grow"></div><button class="btn danger" data-act="clear">Jetzt löschen</button></div>
  </div>

  <h2>Tastenkürzel</h2>
  <div class="card"><table class="keys">${[
    ['<kbd>Strg</kbd>+<kbd>T</kbd> / <kbd>Strg</kbd>+<kbd>N</kbd>', 'Neuer Tab / neues Fenster'],
    ['<kbd>Strg</kbd>+<kbd>W</kbd>', 'Tab schließen'],
    ['<kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>T</kbd>', 'Geschlossenen Tab wiederherstellen'],
    ['<kbd>Strg</kbd>+<kbd>Tab</kbd> / <kbd>Strg</kbd>+<kbd>1</kbd>…<kbd>9</kbd>', 'Tab wechseln'],
    ['<kbd>Strg</kbd>+<kbd>L</kbd> / <kbd>F6</kbd> / <kbd>Alt</kbd>+<kbd>D</kbd>', 'Adressleiste'],
    ['<kbd>%</kbd> + Suchbegriff in der Adressleiste', 'In offenen Tabs suchen (auch <kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>A</kbd>)'],
    ['<kbd>Alt</kbd>+<kbd>Enter</kbd> in der Adressleiste', 'In neuem Tab öffnen'],
    ['<kbd>Strg</kbd>+<kbd>F</kbd>, <kbd>F3</kbd>', 'Auf Seite suchen'],
    ['<kbd>Strg</kbd>+<kbd>D</kbd>', 'Lesezeichen setzen/entfernen'],
    ['<kbd>Strg</kbd>+<kbd>H</kbd> / <kbd>Strg</kbd>+<kbd>J</kbd>', 'Verlauf / Downloads'],
    ['<kbd>Strg</kbd>+<kbd>+</kbd> / <kbd>-</kbd> / <kbd>0</kbd>', 'Zoom'],
    ['<kbd>F11</kbd> / <kbd>F12</kbd>', 'Vollbild / Entwicklertools'],
    ['Mittlere Maustaste auf Tab', 'Tab schließen'],
    ['Tab aus der Leiste ziehen', 'In neues Fenster – oder auf die Leiste eines anderen Fensters']
  ].map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table></div>

  <h2 id="update">Über Streifzug &amp; Updates</h2>
  <div class="card">
    <div class="row wrap"><div class="grow"><div class="t">Streifzug ${esc(G.version)}</div>
      <div class="s">Chromium ${esc(G.chrome)} · Electron ${esc(G.electron)} · Daten: ${esc(G.userData)}</div></div></div>
    <div class="row wrap"><div class="grow"><div class="t">Status</div><div class="s" id="upmsg" style="white-space:normal"></div><div class="bar" id="upbar" hidden><i></i></div></div>
      <button class="btn sm" data-act="upcheck">Jetzt suchen</button><button class="btn sm primary" data-act="upinstall" hidden>Neu starten und aktualisieren</button></div>
    <div class="row"><div class="grow"><div class="t">Automatisch aktualisieren</div><div class="s">Neue Versionen (vor allem Chromium-Sicherheitsupdates) im Hintergrund laden und beim Schließen installieren</div></div>${switchHtml('autoUpdate', S.autoUpdate)}</div>
  </div>`

  main.querySelectorAll('[data-set]').forEach(el => {
    const ev = el.type === 'range' || el.type === 'color' ? 'input' : 'change'
    el.addEventListener(ev, async () => {
      const v = el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value
      if (el.type === 'range') document.getElementById('uw').textContent = v + ' %'
      await sz.invoke('settings.set', el.dataset.set, v)
      if (el.dataset.set === 'accent') document.documentElement.style.setProperty('--accent', v)
    })
  })
  main.querySelectorAll('[data-perm]').forEach(sel => sel.addEventListener('change', () => {
    sz.invoke('perms.set', sel.dataset.perm, sel.dataset.k, sel.value === '' ? null : sel.value === '1')
  }))
  const showUp = (u) => {
    const m = document.getElementById('upmsg'); if (!m) return
    m.textContent = u.message || (u.phase === 'idle' ? 'Noch nicht gesucht.' : '')
    const bar = document.getElementById('upbar')
    bar.hidden = u.phase !== 'downloading'; bar.querySelector('i').style.width = (u.progress || 0) + '%'
    main.querySelector('[data-act=upinstall]').hidden = u.phase !== 'ready'
    main.querySelector('[data-act=upcheck]').hidden = !u.supported
  }
  sz.invoke('update.status').then(showUp)
  window.__showUp = showUp
  if (!window.__upBound) { window.__upBound = true; sz.on('update-status', (u) => window.__showUp && window.__showUp(u)) }
  main.querySelector('[data-act=upcheck]').onclick = () => sz.invoke('update.check')
  main.querySelector('[data-act=upinstall]').onclick = () => sz.invoke('update.install')
  main.querySelector('[data-act=pickdir]').onclick = async () => { document.getElementById('dldir').textContent = await sz.invoke('settings.pickDownloadDir') }
  main.querySelector('[data-act=clear]').onclick = async () => {
    const o = { history: c('history'), cache: c('cache'), cookies: c('cookies'), downloads: c('downloads') }
    function c(n) { return document.getElementById('c-' + n).checked }
    await sz.invoke('data.clear', o)
    toast('Browserdaten gelöscht')
  }
  document.documentElement.style.setProperty('--accent', S.accent)
  if (location.hash) setTimeout(() => document.querySelector(location.hash)?.scrollIntoView(), 50)
}

// ================= Datenschutz & Sicherheit =================
async function renderPrivacy() {
  document.title = 'Datenschutz & Sicherheit'
  const P = await sz.invoke('privacy.get')
  const S = P.settings
  G = G || await sz.invoke('settings.get')
  const ok = (b) => b ? '<span class="badge ok">aktiv</span>' : '<span class="badge warn">aus</span>'
  const proxyOn = S.proxyMode === 'socks5' || S.proxyMode === 'http'
  const checks = [
    [S.dohProvider !== 'off', 'DNS verschlüsselt (DoH)', S.dohProvider !== 'off' ? 'Dein Provider sieht keine DNS-Anfragen mehr. Encrypted Client Hello (ECH) ist damit auch aktiv, wo Seiten es anbieten.' : 'Dein Provider sieht jede Domain, die du aufrufst.'],
    [S.httpsOnly, 'Nur HTTPS', 'Unverschlüsselte Seiten werden auf HTTPS umgestellt.'],
    [S.block3pCookies, 'Drittanbieter-Cookies blockiert', 'Werbenetzwerke können dich nicht über Seiten hinweg per Cookie verfolgen.'],
    [S.stripTracking, 'Tracking-Parameter entfernt', 'utm_…, fbclid, gclid usw. werden aus Links gelöscht.'],
    [S.fingerprintProtect !== false, 'Fingerprint-Schutz', 'Canvas, WebGL und Audio liefern pro Seite leicht veränderte Werte – Seiten können dich so nicht wiedererkennen.'],
    [S.adblock, 'Werbe- und Trackerblocker', 'Bekannte Tracker werden gar nicht erst geladen.'],
    [S.webrtcProtect || proxyOn, 'WebRTC-Schutz', 'Webseiten erfahren über WebRTC nicht deine lokale bzw. echte IP.'],
    [!S.searchSuggestions, 'Keine Suchvorschläge aus dem Netz', S.searchSuggestions ? 'Jeder Tastendruck in der Adressleiste geht an deine Suchmaschine. Abschaltbar unter Einstellungen → Suche.' : 'Getipptes bleibt bei dir, bis du Enter drückst.'],
    [proxyOn, 'Proxy/VPN für normale Fenster', proxyOn ? `Alles läuft über ${S.proxyMode.toUpperCase()} ${S.proxyHost}:${S.proxyPort}.` : 'Ohne VPN/Proxy sieht dein Provider weiterhin die IP-Adressen der Server (und damit oft die Seite). Für völlige Verschleierung: Tor-Fenster.']
  ]
  const torSt = P.tor
  main.innerHTML = `
  <h1>Datenschutz &amp; Sicherheit</h1>
  <div class="card">${checks.map(([on, t, s]) => `<div class="row"><div class="grow"><div class="t">${t}</div><div class="s" style="white-space:normal">${s}</div></div>${ok(on)}</div>`).join('')}</div>

  <h2>DNS über HTTPS</h2>
  <div class="card">
    <div class="row"><div class="grow"><div class="t">Anbieter</div><div class="s">Wer deine DNS-Anfragen verschlüsselt beantwortet. Quad9 blockt zusätzlich bekannte Phishing- und Schadseiten.</div></div>
      <select data-set="dohProvider">${Object.entries(P.doh).map(([k, v]) => `<option value="${k}" ${S.dohProvider === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}<option value="custom" ${S.dohProvider === 'custom' ? 'selected' : ''}>Eigene Adresse …</option><option value="off" ${S.dohProvider === 'off' ? 'selected' : ''}>Aus (DNS des Providers)</option></select></div>
    <div class="row" ${S.dohProvider === 'custom' ? '' : 'hidden'}><div class="grow"><div class="t">Eigene DoH-Adresse</div></div><input type="text" data-set="dohCustom" value="${esc(S.dohCustom)}" placeholder="https://…/dns-query" style="width:320px"></div>
    <div class="row"><div class="grow"><div class="t">Strenger Modus</div><div class="s" style="white-space:normal">Nie auf unverschlüsseltes DNS zurückfallen. Achtung: Namen aus deinem Heimnetz oder Tailscale (z. B. <code>kalenderpi</code>, <code>….ts.net</code>) funktionieren dann evtl. nicht mehr.</div></div>${switchHtml('dohStrict', S.dohStrict)}</div>
  </div>

  <h2>Verbindungen</h2>
  <div class="card">
    <div class="row"><div class="grow"><div class="t">Nur HTTPS</div><div class="s" style="white-space:normal">http:// wird automatisch zu https://. Klappt das nicht, bietet die Fehlerseite „unsicher öffnen“ an. Heimnetz-Adressen sind ausgenommen.</div></div>${switchHtml('httpsOnly', S.httpsOnly)}</div>
    <div class="row wrap"><div class="grow"><div class="t">Erlaubte HTTP-Seiten</div><div class="s">Eine Domain pro Zeile</div><textarea data-list="allowHttpHosts" rows="2" style="width:100%;margin-top:6px">${esc((S.allowHttpHosts || []).join('\n'))}</textarea></div></div>
    <div class="row"><div class="grow"><div class="t">WebRTC-Schutz</div><div class="s">Verhindert, dass Seiten deine lokale IP erfahren. Mit Proxy/VPN wird WebRTC ganz durch den Proxy gezwungen.</div></div>${switchHtml('webrtcProtect', S.webrtcProtect)}</div>
    <div class="row"><div class="grow"><div class="t">„Nicht verkaufen/teilen“ senden (GPC)</div><div class="s">Global Privacy Control – Seiten in der EU/Kalifornien müssen das teils beachten.</div></div>${switchHtml('gpc', S.gpc)}</div>
  </div>

  <h2 id="fingerprint">Fingerprint-Schutz</h2>
  <div class="card">
    <div class="row"><div class="grow"><div class="t">Fingerprinting erschweren</div><div class="s" style="white-space:normal">Wie bei Brave: Canvas-, WebGL- und Audio-Werte bekommen ein unsichtbares Rauschen, das pro Seite und Sitzung anders ist. Grafikkarten-Name und Prozessorkerne werden verallgemeinert. Im Tor-Fenster immer an, dort zusätzlich mit gerundeter Bildschirmgröße.</div></div>${switchHtml('fingerprintProtect', S.fingerprintProtect !== false)}</div>
    <div class="row wrap"><div class="grow"><div class="t">Ausnahmen</div><div class="s">Falls eine Seite (z. B. ein Bildeditor oder Captcha) Probleme macht. Geht auch über ⋮ → „Fingerprint-Schutz auf …“.</div><textarea data-list="fpExceptions" rows="2" style="width:100%;margin-top:6px">${esc((S.fpExceptions || []).join('\n'))}</textarea></div></div>
  </div>

  <h2 id="popups">Pop-ups</h2>
  <div class="card">
    <div class="row"><div class="grow"><div class="t">Pop-ups blockieren</div><div class="s" style="white-space:normal">Neue Fenster/Tabs, die eine Seite ohne deinen Klick öffnen will, Pop-ups aus fremden Werbe-Rahmen und alle Pop-ups zu bekannten Werbeadressen. Blockierte Pop-ups zeigt ein rotes Symbol in der Adressleiste.</div></div>${switchHtml('popupBlock', S.popupBlock !== false)}</div>
    <div class="row wrap"><div class="grow"><div class="t">Pop-ups erlaubt auf</div><div class="s">Eine Domain pro Zeile (z. B. für Online-Banking)</div><textarea data-list="popupAllow" rows="2" style="width:100%;margin-top:6px">${esc((S.popupAllow || []).join('\n'))}</textarea></div></div>
  </div>

  <h2>Proxy / VPN</h2>
  <div class="card">
    <div class="row"><div class="grow"><div class="t">Verbindung für normale und private Fenster</div><div class="s" style="white-space:normal">Z. B. SOCKS5 deines VPN-Anbieters (Mullvad: 10.64.0.1:1080) oder ein eigener Proxy. Tor-Fenster nutzen immer Tor.</div></div>
      <select data-set="proxyMode">${[['off', 'Direkt (kein Proxy)'], ['system', 'Wie Windows/System'], ['socks5', 'SOCKS5'], ['http', 'HTTP-Proxy']].map(([v, l]) => `<option value="${v}" ${S.proxyMode === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="row" ${proxyOn ? '' : 'hidden'}><div class="grow"><div class="t">Adresse und Port</div></div><input type="text" data-set="proxyHost" value="${esc(S.proxyHost)}" style="width:200px"><input type="text" data-set="proxyPort" value="${esc(S.proxyPort)}" style="width:90px"></div>
  </div>

  <h2>Cookies</h2>
  <div class="card">
    <div class="row"><div class="grow"><div class="t">Drittanbieter-Cookies blockieren</div><div class="s">Eingebettete Inhalte fremder Seiten bekommen keine Cookies.</div></div>${switchHtml('block3pCookies', S.block3pCookies)}</div>
    <div class="row wrap"><div class="grow"><div class="t">Ausnahmen</div><div class="s">Seiten, auf denen Drittanbieter-Cookies erlaubt sind (falls eine Anmeldung klemmt)</div><textarea data-list="cookieExceptions" rows="2" style="width:100%;margin-top:6px">${esc((S.cookieExceptions || []).join('\n'))}</textarea></div></div>
    <div class="row"><div class="grow"><div class="t">Tracking-Parameter aus Links entfernen</div></div>${switchHtml('stripTracking', S.stripTracking)}</div>
    <div class="row"><div class="grow"><div class="t">Cookies beim Beenden löschen</div><div class="s">Meldet dich überall ab – außer auf den Seiten unten.</div></div>${switchHtml('clearCookiesOnExit', S.clearCookiesOnExit)}</div>
    <div class="row wrap"><div class="grow"><div class="t">Angemeldet bleiben auf</div><div class="s">Eine Domain pro Zeile, z. B. google.com, github.com</div><textarea data-list="cookieKeep" rows="3" style="width:100%;margin-top:6px">${esc((S.cookieKeep || []).join('\n'))}</textarea></div></div>
    <div class="row"><div class="grow"></div><button class="btn sm danger" data-act="clearnow">Cookies jetzt löschen (außer Ausnahmen)</button></div>
  </div>

  <h2>Tor</h2>
  <div class="card">
    <div class="row wrap"><div class="grow"><div class="t">Status: ${esc(torSt.message)}</div>
      <div class="s" style="white-space:normal">${torSt.found ? 'Tor-Programm: ' + esc(torSt.found) : 'Beim ersten Öffnen eines Tor-Fensters lädt Streifzug das offizielle „Tor Expert Bundle“ (ca. 15 MB) von torproject.org und prüft die digitale Signatur des Tor-Projekts, bevor es gestartet wird.'}</div></div>
      <button class="btn sm primary" data-act="toropen">Tor-Fenster öffnen</button></div>
    <div class="row"><div class="grow"><div class="t">Werbe- und Trackerblocker im Tor-Fenster</div><div class="s" style="white-space:normal">Spart Daten auf der langsamen Tor-Verbindung und hält Tracker fern. Kleiner Nachteil: Wer blockiert, unterscheidet sich etwas von anderen Tor-Nutzern – das Tor-Projekt rät deshalb im Tor Browser davon ab.</div></div>${switchHtml('torAdblock', S.torAdblock)}</div>
    <div class="row"><div class="grow"><div class="t">Eigenes Tor-Programm</div><div class="s">${S.torPath ? esc(S.torPath) : 'Optional, z. B. tor.exe aus einem installierten Tor Browser'}</div></div>
      <button class="btn sm" data-act="torpick">Wählen…</button>${S.torPath ? '<button class="btn sm" data-act="torreset">Zurücksetzen</button>' : ''}</div>
  </div>

  <h2>Selbst testen</h2>
  <div class="card"><div class="row wrap"><div class="grow s" style="white-space:normal;line-height:1.9">
    <a href="https://crypto.cloudflare.com/cdn-cgi/trace">ECH-Test (sni=encrypted?)</a> ·
    <a href="https://www.dnsleaktest.com/">DNS-Leak-Test</a> ·
    <a href="https://browserleaks.com/webrtc">WebRTC-Leak-Test</a> ·
    <a href="https://coveryourtracks.eff.org/">Fingerprint-Test (EFF)</a> ·
    <a href="https://check.torproject.org/">Tor-Check</a>
  </div></div></div>
  <p class="muted" style="font-size:12.5px;margin-top:14px">Ehrlich gesagt: Gegen den Provider schützen DoH + ECH die Namen der Seiten, aber die Ziel-IP-Adresse bleibt sichtbar. Komplett verbergen können das nur ein VPN oder Tor.</p>`
  main.querySelectorAll('[data-set]').forEach(el => {
    el.addEventListener('change', async () => {
      let v = el.type === 'checkbox' ? el.checked : el.value
      if (el.dataset.set === 'proxyPort') v = parseInt(v, 10) || 0
      await sz.invoke('settings.set', el.dataset.set, v)
      if (['dohProvider', 'proxyMode'].includes(el.dataset.set) || el.type === 'checkbox') renderPrivacy()
    })
  })
  main.querySelectorAll('[data-list]').forEach(el => el.addEventListener('change', () => sz.invoke('privacy.setList', el.dataset.list, el.value).then(() => toast('Gespeichert'))))
  main.onclick = async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return
    const a = b.dataset.act
    if (a === 'clearnow') { await sz.invoke('cookies.clearNow'); toast('Cookies gelöscht') }
    if (a === 'toropen') sz.invoke('window.open', 'tor')
    if (a === 'torpick') { await sz.invoke('tor.pickPath'); renderPrivacy() }
    if (a === 'torreset') { await sz.invoke('tor.resetPath'); renderPrivacy() }
  }
}

// ================= Lesezeichen =================
let bmFilter = ''
async function renderBookmarks() {
  document.title = 'Lesezeichen'
  const items = await sz.invoke('bookmarks.list')
  const q = bmFilter.toLowerCase()
  const list = items.filter(b => !q || (b.title + ' ' + b.url).toLowerCase().includes(q))
  main.innerHTML = `
    <h1>Lesezeichen<span class="grow"></span><button class="btn sm" data-act="import">Importieren…</button><button class="btn sm" data-act="export">Exportieren…</button></h1>
    <div class="toolbar"><input type="search" id="f" placeholder="Lesezeichen durchsuchen" value="${esc(bmFilter)}"></div>
    <div class="toolbar"><input type="text" id="nt" placeholder="Titel" style="width:220px"><input type="url" id="nu" placeholder="https://…" style="flex:1"><button class="btn primary" data-act="add">Hinzufügen</button></div>
    <div class="card">${list.length ? list.map((b) => `
      <div class="row" data-id="${esc(b.id)}">
        ${favHtml(b.favicon, b.url)}
        <div class="grow view"><div class="t"><a href="${esc(b.url)}">${esc(b.title || b.url)}</a></div><div class="s">${esc(b.url)}</div></div>
        <div class="grow edit" hidden><input type="text" class="et" value="${esc(b.title)}"><input type="url" class="eu" value="${esc(b.url)}" style="width:100%"></div>
        ${q ? '' : `<button class="ibtn" data-act="up" title="Nach oben">${ICON.up}</button><button class="ibtn" data-act="down" title="Nach unten">${ICON.down}</button>`}
        <button class="ibtn" data-act="edit" title="Bearbeiten">${ICON.edit}</button>
        <button class="ibtn" data-act="del" title="Löschen">${ICON.trash}</button>
      </div>`).join('') : '<div class="empty">Keine Lesezeichen. Tipp: <kbd>Strg</kbd>+<kbd>D</kbd> oder der Stern in der Adressleiste.</div>'}</div>`
  fixImages(main)
  const f = document.getElementById('f')
  f.addEventListener('input', () => { bmFilter = f.value; renderBookmarks().then(() => { const n = document.getElementById('f'); n.focus(); n.setSelectionRange(n.value.length, n.value.length) }) })
  main.onclick = async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return
    const row = b.closest('[data-id]'); const id = row && row.dataset.id
    const act = b.dataset.act
    if (act === 'add') { const u = document.getElementById('nu').value.trim(); if (!u) return; await sz.invoke('bookmarks.add', { url: u, title: document.getElementById('nt').value.trim() }) }
    if (act === 'del') await sz.invoke('bookmarks.remove', id)
    if (act === 'up' || act === 'down') await sz.invoke('bookmarks.move', id, items.findIndex(x => x.id === id) + (act === 'up' ? -1 : 1))
    if (act === 'edit') {
      const ed = row.querySelector('.edit')
      if (ed.hidden) { ed.hidden = false; row.querySelector('.view').hidden = true; ed.querySelector('.et').focus(); b.innerHTML = '✓'; return }
      await sz.invoke('bookmarks.update', id, { title: ed.querySelector('.et').value, url: ed.querySelector('.eu').value })
    }
    if (act === 'export') { if (await sz.invoke('bookmarks.export')) toast('Exportiert'); return }
    if (act === 'import') { const n = await sz.invoke('bookmarks.import'); if (n) toast(n + ' Lesezeichen importiert'); else return }
    renderBookmarks()
  }
}

// ================= Verlauf =================
let hFilter = ''
async function renderHistory() {
  document.title = 'Verlauf'
  const items = await sz.invoke('history.list', hFilter)
  let html = `<h1>Verlauf<span class="grow"></span>
    <select id="clr"><option value="">Verlauf löschen …</option><option value="3600000">Letzte Stunde</option><option value="86400000">Letzte 24 Stunden</option><option value="604800000">Letzte 7 Tage</option><option value="0">Gesamten Verlauf</option></select></h1>
    <div class="toolbar"><input type="search" id="f" placeholder="Verlauf durchsuchen" value="${esc(hFilter)}"></div>`
  if (!items.length) html += '<div class="card"><div class="empty">Nichts gefunden.</div></div>'
  let day = ''
  let open = false
  const today = new Date().toDateString(), yest = new Date(Date.now() - 864e5).toDateString()
  for (const h of items) {
    const d = new Date(h.time)
    const ds = d.toDateString()
    if (ds !== day) {
      if (open) html += '</div>'
      day = ds
      const label = ds === today ? 'Heute' : ds === yest ? 'Gestern' : d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      html += `<div class="day">${label}</div><div class="card">`
      open = true
    }
    html += `<div class="row" style="min-height:44px;padding-top:7px;padding-bottom:7px" data-url="${esc(h.url)}" data-time="${h.time}">
      <span class="time">${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</span>
      <div class="grow" style="display:flex;gap:10px;align-items:center;min-width:0"><a href="${esc(h.url)}" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--fg)">${esc(h.title || h.url)}</a><span class="s" style="flex:1">${esc(host(h.url))}</span></div>
      <button class="ibtn" data-act="del" title="Aus Verlauf entfernen">${ICON.x}</button></div>`
  }
  if (open) html += '</div>'
  main.innerHTML = html
  const f = document.getElementById('f')
  f.addEventListener('input', () => { clearTimeout(f.t); f.t = setTimeout(() => { hFilter = f.value; renderHistory().then(() => { const n = document.getElementById('f'); n.focus(); n.setSelectionRange(n.value.length, n.value.length) }) }, 150) })
  document.getElementById('clr').onchange = async (e) => {
    const v = e.target.value; if (v === '') return
    if (v === '0' && !confirm('Gesamten Verlauf löschen?')) { e.target.value = ''; return }
    await sz.invoke('history.clear', +v); toast('Verlauf gelöscht'); renderHistory()
  }
  main.onclick = async (e) => {
    const b = e.target.closest('[data-act=del]'); if (!b) return
    const row = b.closest('[data-url]')
    await sz.invoke('history.delete', row.dataset.url, +row.dataset.time)
    row.remove()
  }
}

// ================= Downloads =================
async function renderDownloads(items) {
  document.title = 'Downloads'
  items = items || await sz.invoke('downloads.list')
  const st = { progressing: 'Lädt …', paused: 'Pausiert', completed: 'Fertig', cancelled: 'Abgebrochen', interrupted: 'Unterbrochen' }
  main.innerHTML = `<h1>Downloads<span class="grow"></span><button class="btn sm" data-act="folder">${ICON.folder} Ordner öffnen</button><button class="btn sm" data-act="clear">Liste leeren</button></h1>
    <div class="card">${items.length ? items.map(d => {
      const pct = d.total ? Math.round(d.received / d.total * 100) : 0
      const running = d.state === 'progressing' || d.state === 'paused'
      return `<div class="row" data-id="${esc(d.id)}">
        <div class="grow">
          <div class="t">${d.state === 'completed' ? `<a href="#" data-act="open">${esc(d.filename)}</a>` : esc(d.filename)}</div>
          <div class="s">${esc(st[d.state] || d.state)} · ${running ? fmtBytes(d.received) + (d.total ? ' von ' + fmtBytes(d.total) + ' (' + pct + ' %)' : '') : fmtBytes(d.total || d.received)} · ${esc(host(d.url))}</div>
          ${running ? `<div class="bar"><i style="width:${d.total ? pct : 15}%"></i></div>` : ''}
        </div>
        ${running ? `<button class="ibtn" data-act="pause" title="${d.state === 'paused' ? 'Fortsetzen' : 'Pausieren'}">${d.state === 'paused' ? ICON.retry : ICON.pause}</button><button class="ibtn" data-act="cancel" title="Abbrechen">${ICON.x}</button>` : ''}
        ${d.state === 'completed' ? `<button class="ibtn" data-act="show" title="Im Ordner anzeigen">${ICON.folder}</button>` : ''}
        ${d.state === 'interrupted' || d.state === 'cancelled' ? `<button class="ibtn" data-act="retry" title="Erneut versuchen">${ICON.retry}</button>` : ''}
        ${!running ? `<button class="ibtn" data-act="remove" title="Aus Liste entfernen">${ICON.trash}</button>` : ''}
      </div>`
    }).join('') : '<div class="empty">Noch keine Downloads.</div>'}</div>`
  main.onclick = async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return
    e.preventDefault()
    const id = b.closest('[data-id]')?.dataset.id
    const a = b.dataset.act
    if (a === 'folder') return sz.invoke('downloads.openFolder')
    if (a === 'clear') await sz.invoke('downloads.clear')
    if (a === 'open') { if (!await sz.invoke('downloads.open', id)) toast('Datei nicht gefunden – wurde sie verschoben?') ; return }
    if (a === 'show') return sz.invoke('downloads.show', id)
    if (['pause', 'cancel', 'retry', 'remove'].includes(a)) await sz.invoke('downloads.' + a, id)
    renderDownloads()
  }
}

// ================= Erweiterungen =================
async function renderExtensions() {
  document.title = 'Erweiterungen'
  if (!G) G = await sz.invoke('settings.get')
  const list = await sz.invoke('ext.list')
  const srcBadge = { firefox: '<span class="badge ff">Firefox</span>', 'chrome-web-store': '<span class="badge cws">Chrome Web Store</span>', crx: '<span class="badge">CRX-Datei</span>', zip: '<span class="badge">ZIP</span>', ordner: '<span class="badge">Entpackt</span>' }
  main.innerHTML = `
  <h1>Erweiterungen</h1>
  <div class="installs">
    <div class="inst">
      <h3><span class="dot" style="background:#4285f4"></span>Chrome Web Store</h3>
      <p>Öffne den Store, such dir eine Erweiterung aus und klick dort auf „Hinzufügen“. Streifzug installiert sie direkt und hält sie aktuell.</p>
      <div class="acts"><button class="btn primary sm" data-act="cws">Chrome Web Store öffnen</button></div>
      <input type="text" id="cwsid" placeholder="…oder Link/ID einer Erweiterung einfügen">
      <div class="acts"><button class="btn sm" data-act="cwsid">Per Link installieren</button></div>
    </div>
    <div class="inst">
      <h3><span class="dot" style="background:#ff7139"></span>Firefox-Add-ons</h3>
      <p>Link von addons.mozilla.org einfügen (z. B. https://addons.mozilla.org/de/firefox/addon/ublock-origin/). Streifzug lädt das Add-on und baut es für Chromium um.</p>
      <input type="text" id="amo" placeholder="https://addons.mozilla.org/…/addon/…">
      <div class="acts"><button class="btn primary sm" data-act="amo">Installieren</button><button class="btn sm" data-act="amosite">addons.mozilla.org öffnen</button></div>
    </div>
    <div class="inst">
      <h3><span class="dot" style="background:#888"></span>Aus Datei oder Ordner</h3>
      <p>.crx (Chrome), .xpi (Firefox) oder .zip – oder einen entpackten Ordner mit manifest.json (für eigene Erweiterungen).</p>
      <div class="acts"><button class="btn sm" data-act="file">Datei wählen…</button><button class="btn sm" data-act="folder">Ordner wählen…</button></div>
    </div>
  </div>
  <div class="card" style="margin:18px 0 0"><div class="row"><div class="grow"><div class="t">Neue Erweiterungen direkt in der Leiste anzeigen</div><div class="s">Aus: Sie landen zuerst in der Ablage (Puzzle-Knopf) und du heftest nur an, was du wirklich brauchst.</div></div><label class="switch"><input type="checkbox" id="newpin" ${G && G.settings.newExtensionsPinned ? 'checked' : ''}><span></span></label></div></div>
  <h2>Installiert (${list.length})</h2>
  <div class="card">${list.length ? list.map(x => `
    <div class="row wrap" data-id="${esc(x.id)}">
      ${x.icon ? `<img class="exticon" src="${esc(x.icon)}">` : `<span class="letter exticon" style="background:${color(x.name || '?')};font-size:15px">${esc((x.name || '?')[0])}</span>`}
      <div class="grow"><div class="t">${esc(x.name)} <span class="muted" style="font-weight:400;font-size:12px">${esc(x.version || '')}</span> ${srcBadge[x.source] || ''} ${x.error ? '<span class="badge err">Fehler</span>' : ''}</div>
        <div class="s">${esc(x.error || x.description || '')}</div>
        ${(x.notes || []).length ? `<div class="notes">${x.notes.map(esc).join(' · ')}</div>` : ''}</div>
      ${x.enabled ? `<button class="btn sm" data-act="pin" title="${x.pinned ? 'Steht in der Leiste – klicken für Ablage' : 'Liegt in der Ablage – klicken zum Anheften'}">${x.pinned ? 'In der Leiste' : 'In der Ablage'}</button>` : ''}
      ${x.options ? '<button class="btn sm" data-act="options">Optionen</button>' : ''}
      ${x.source !== 'chrome-web-store' && x.source !== 'sonstige' ? `<label class="switch" title="Aktiv"><input type="checkbox" data-act="toggle" ${x.enabled ? 'checked' : ''}><span></span></label>` : ''}
      <button class="ibtn" data-act="remove" title="Entfernen">${ICON.trash}</button>
    </div>`).join('') : '<div class="empty">Noch keine Erweiterungen installiert.</div>'}</div>
  <p class="muted" style="font-size:12.5px;margin-top:14px">Hinweis: Streifzug unterstützt die gängigen Erweiterungs-Schnittstellen (Tabs, Popups, Kontextmenüs, Speicher, Werbeblocker-Regeln …). Sehr spezielle Erweiterungen, etwa solche mit Seitenleiste oder Proxy-Steuerung, funktionieren nicht oder nur teilweise.</p>`
  const busy = (b, on) => { b.disabled = on; b.dataset.l = b.dataset.l || b.textContent; b.textContent = on ? 'Bitte warten …' : b.dataset.l }
  const report = (r) => { if (!r) return; if (r.ok) toast(`„${r.name || 'Erweiterung'}“ installiert` + ((r.notes || []).length ? '\n' + r.notes.join('\n') : ''), 5000); else toast('Fehlgeschlagen: ' + r.error, 6000); renderExtensions() }
  main.onclick = async (e) => {
    const b = e.target.closest('[data-act]'); if (!b || b.dataset.act === 'toggle') return
    const id = b.closest('[data-id]')?.dataset.id
    switch (b.dataset.act) {
      case 'cws': sz.invoke('open', 'https://chromewebstore.google.com/', { newTab: true }); break
      case 'amosite': sz.invoke('open', 'https://addons.mozilla.org/de/firefox/', { newTab: true }); break
      case 'cwsid': busy(b, true); report(await sz.invoke('ext.installCws', document.getElementById('cwsid').value)); break
      case 'amo': busy(b, true); report(await sz.invoke('ext.installAmo', document.getElementById('amo').value)); break
      case 'file': report(await sz.invoke('ext.installFile')); break
      case 'folder': report(await sz.invoke('ext.installFolder')); break
      case 'options': sz.invoke('ext.options', id); break
      case 'pin': { const x = list.find(e => e.id === id); await sz.invoke('ext.pin', id, !x.pinned); renderExtensions(); break }
      case 'remove': if (confirm('Erweiterung entfernen?')) { await sz.invoke('ext.remove', id); renderExtensions() } break
    }
  }
  document.getElementById('newpin').addEventListener('change', async (e) => { await sz.invoke('settings.set', 'newExtensionsPinned', e.target.checked); G = await sz.invoke('settings.get') })
  main.querySelectorAll('[data-act=toggle]').forEach(c => c.addEventListener('change', async () => { await sz.invoke('ext.enable', c.closest('[data-id]').dataset.id, c.checked); renderExtensions() }))
}

// ================= Web-Apps =================
async function renderApps() {
  document.title = 'Web-Apps'
  const apps = await sz.invoke('apps.list')
  const G2 = G || await sz.invoke('settings.get')
  const win = G2.platform === 'win32'
  main.innerHTML = `
  <h1>Web-Apps</h1>
  <p class="muted" style="margin-top:-8px">Seiten, die als eigene App mit eigenem ${win ? 'Taskleisten-Knopf' : 'Fenster und Starter'} laufen. Neue Web-App: auf einer Seite Rechtsklick → „Als App in der Taskleiste speichern“ oder das Bildschirm-Symbol in der Adressleiste.
  ${win ? 'Zum Anheften an die Taskleiste: App öffnen, dann Rechtsklick auf ihr Symbol in der Taskleiste → „An Taskleiste anheften“.' : ''}</p>
  <div class="card">${apps.length ? apps.map(a => `
    <div class="row" data-id="${esc(a.id)}">
      ${a.icon ? `<img class="appicon" src="${esc(a.icon)}">` : `<span class="letter appicon" style="background:${color(a.name)};font-size:18px">${esc(a.name[0])}</span>`}
      <div class="grow view"><div class="t">${esc(a.name)}</div><div class="s">${esc(a.url)}</div></div>
      <div class="grow edit" hidden><input type="text" class="et" value="${esc(a.name)}"><input type="url" class="eu" value="${esc(a.url)}" style="width:100%"></div>
      <label class="muted" style="font-size:12px;display:flex;gap:5px;align-items:center"><input type="checkbox" data-sc="desktop" ${a.desktop ? 'checked' : ''}>Desktop</label>
      <label class="muted" style="font-size:12px;display:flex;gap:5px;align-items:center"><input type="checkbox" data-sc="startmenu" ${a.startmenu ? 'checked' : ''}>${win ? 'Startmenü' : 'Menü'}</label>
      <button class="btn sm primary" data-act="launch">Öffnen</button>
      <button class="ibtn" data-act="edit" title="Umbenennen / Adresse ändern">${ICON.edit}</button>
      <button class="ibtn" data-act="remove" title="Entfernen">${ICON.trash}</button>
    </div>`).join('') : '<div class="empty">Noch keine Web-Apps.</div>'}</div>`
  main.onclick = async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return
    const row = b.closest('[data-id]'); const id = row.dataset.id
    if (b.dataset.act === 'launch') sz.invoke('apps.launch', id)
    if (b.dataset.act === 'remove' && confirm('Web-App und ihre Verknüpfungen entfernen?')) { await sz.invoke('apps.remove', id); renderApps() }
    if (b.dataset.act === 'edit') {
      const ed = row.querySelector('.edit')
      if (ed.hidden) { ed.hidden = false; row.querySelector('.view').hidden = true; b.innerHTML = '✓'; ed.querySelector('.et').focus(); return }
      await sz.invoke('apps.update', id, { name: ed.querySelector('.et').value.trim() || 'Web-App', url: ed.querySelector('.eu').value.trim() })
      renderApps()
    }
  }
  main.querySelectorAll('[data-sc]').forEach(c => c.addEventListener('change', () => {
    sz.invoke('apps.update', c.closest('[data-id]').dataset.id, { [c.dataset.sc]: c.checked }).then(() => toast('Verknüpfungen aktualisiert'))
  }))
}

// ================= Start =================
const R = { datenschutz: renderPrivacy, einstellungen: renderSettings, lesezeichen: renderBookmarks, verlauf: renderHistory, downloads: renderDownloads, erweiterungen: renderExtensions, apps: renderApps }
;(async () => {
  if (!G) { try { G = await sz.invoke('settings.get'); document.documentElement.style.setProperty('--accent', G.settings.accent) } catch {} }
  ;(R[section] || renderSettings)()
})()
sz.on('downloads-changed', (items) => { if (section === 'downloads') renderDownloads(items) })
sz.on('bookmarks-changed', () => { if (section === 'lesezeichen' && !main.querySelector('.edit:not([hidden])') && document.activeElement?.tagName !== 'INPUT') renderBookmarks() })
sz.on('extensions-changed', () => { if (section === 'erweiterungen') renderExtensions() })
sz.on('apps-changed', () => { if (section === 'apps') renderApps() })
sz.on('permissions-changed', () => { if (section === 'einstellungen' && document.activeElement?.tagName !== 'SELECT') renderSettings() })
