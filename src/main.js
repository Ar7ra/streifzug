// Streifzug – Hauptprozess
const fs = require('fs')
const path = require('path')
const { pathToFileURL } = require('url')
const { app, session, protocol, ipcMain, net, nativeTheme, dialog, shell, Menu, BaseWindow, webContents } = require('electron')

app.setName('Streifzug')
// Chromium-Funktionen abschalten, die im lokalen Netz lauschen (mDNS für WebRTC, Chromecast-Suche).
// Sie lösen sonst die Windows-Firewall-Abfrage aus – ein Browser braucht keine eingehenden Verbindungen.
// Lokale IPs verbirgt Streifzug ohnehin über die WebRTC-Richtlinie.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns,MediaRouter,DialMediaRouteProvider,CastMediaRouteProvider,GlobalMediaControlsCastStartStop')
if (process.platform === 'win32') app.setAppUserModelId('de.clem.streifzug')

protocol.registerSchemesAsPrivileged([
  { scheme: 'streifzug', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
])

// Nur eine Instanz: weitere Starts (z. B. über App-Verknüpfungen) landen hier
if (!app.requestSingleInstanceLock({ argv: process.argv })) {
  app.quit()
  return
}

const state = require('./state')
const { Store } = require('./store')
const util = require('./util')
const { BrowserWin, themeColors } = require('./browser-window')
const webapps = require('./webapps')
const extensions = require('./extensions')
const adblock = require('./adblock')
const netfilter = require('./netfilter')
const tor = require('./tor')
const updater = require('./updater')

process.on('unhandledRejection', (e) => console.warn('Unbehandelt:', e && e.message))

// ---------- Globale Hilfen ----------
state.openTab = (url, { background = false, opener, focus = false, profile } = {}) => {
  let w = (opener && BrowserWin.ownerOf(opener)) || BrowserWin.lastFocused(profile)
  if (!w) { w = new BrowserWin({ urls: [url || state.NEWTAB], profile }); return }
  w.createTab(url || state.NEWTAB, { background, opener: opener && BrowserWin.ownerOf(opener) === w ? opener : undefined })
  if (focus || !background) { if (w.win.isMinimized()) w.win.restore(); w.win.focus() }
}
state.openWindow = (url, profile = 'normal') => {
  if (profile === 'tor') return openTorWindow(url)
  const home = profile === 'private' ? 'streifzug://privat/' : (state.settings.data.homepage || state.NEWTAB)
  return new BrowserWin({ urls: [url || home], emptyStart: !url, profile })
}
function openTorWindow(url) {
  const w = new BrowserWin({ urls: [url || 'streifzug://tor/'], emptyStart: false, profile: 'tor' })
  tor.start().catch(() => {})
  return w
}
state.openTorWindow = openTorWindow
state.torNewIdentity = async () => {
  const ses = state.sessionFor('tor')
  try { await tor.newnym() } catch {}
  state.resetFpKey('tor')
  try { await ses.clearStorageData(); await ses.clearCache(); await ses.clearAuthCache(); await ses.closeAllConnections() } catch {}
  for (const w of [...BrowserWin.all].filter(x => x.profile === 'tor')) {
    const old = w.tabs.map(t => t.id)
    w.createTab('streifzug://tor/')
    old.forEach(id => w.closeTab(id, { keepWindow: true }))
  }
}

// ---------- Sitzungen für normale, private und Tor-Fenster ----------
const sessions = {}
function cleanUa(ses) { ses.setUserAgent(ses.getUserAgent().replace(/\s(Electron|Streifzug|streifzug)\/\S+/gi, '')) }
function setupSession(ses, kind) {
  cleanUa(ses)
  try { ses.setSpellCheckerLanguages(['de-DE', 'en-US']) } catch {}
  ses.protocol.handle('streifzug', handleInternal)
  netfilter.install(ses, kind)
  setupPermissions(ses, kind)
  setupDownloads(ses, kind)
  ses.setProxy(kind === 'tor' ? tor.proxyConfig() : netfilter.proxyConfig())
  adblock.attach(ses)
}
state.sessionFor = (kind) => {
  if (kind === 'normal' || !kind) return state.ses
  if (!sessions[kind]) {
    // Ohne "persist:" bleibt alles nur im Arbeitsspeicher
    sessions[kind] = session.fromPartition(kind === 'tor' ? 'streifzug-tor' : 'streifzug-privat')
    setupSession(sessions[kind], kind)
  }
  return sessions[kind]
}
// Letztes Fenster eines Profils zu: Spuren im Speicher wegwischen
state.profileClosed = async (kind) => {
  if (kind === 'normal') return
  if ([...BrowserWin.all].some(w => w.profile === kind)) return
  const ses = sessions[kind]
  if (ses) { try { await ses.clearStorageData(); await ses.clearCache(); await ses.clearAuthCache() } catch {} }
  state.downloadStore.data.items = state.downloadStore.data.items.filter(d => !(d.ephemeral && d.state !== 'progressing'))
  state.closedTabs = state.closedTabs.filter(c => c.profile !== kind)
  state.resetFpKey && state.resetFpKey(kind)
  netfilter.clearHttpTemp(kind)
  if (kind === 'tor') tor.stop()
}
state.refreshAll = () => { for (const w of BrowserWin.all) w.pushState() }
state.saveAsApp = (wc) => webapps.saveAsApp(wc)
state.launchApp = (id) => webapps.launchApp(id)
state.saveSession = () => {
  // Nur normale Fenster – private und Tor-Fenster dürfen nie auf der Festplatte landen
  state.session.data.windows = [...BrowserWin.all].filter(w => !w.win.isDestroyed() && w.profile === 'normal').map(w => w.serialize()).filter(w => w.urls.length)
  state.session.flush()
}
state.savePage = async (wc, win) => {
  const name = util.safeFileName(wc.getTitle() || 'Seite') + '.html'
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), name), filters: [{ name: 'Webseite, komplett', extensions: ['html'] }] })
  if (!r.canceled && r.filePath) wc.savePage(r.filePath, 'HTMLComplete').catch(e => dialog.showErrorBox('Speichern fehlgeschlagen', e.message))
}

// ---------- Interne Seiten: streifzug:// ----------
const PAGES = path.join(__dirname, 'pages')
const PAGE_MAP = { 'neuer-tab': 'newtab.html', fehler: 'error.html' }
for (const s of ['einstellungen', 'lesezeichen', 'verlauf', 'downloads', 'erweiterungen', 'apps', 'datenschutz']) PAGE_MAP[s] = 'settings.html'
PAGE_MAP.privat = 'special.html'
PAGE_MAP.tor = 'special.html'

function handleInternal(req) {
  const u = new URL(req.url)
  let file
  if (u.hostname === 'assets') file = path.join(PAGES, path.normalize(u.pathname).replace(/^([/\\])+/, ''))
  else if (PAGE_MAP[u.hostname] && (u.pathname === '/' || u.pathname === '')) file = path.join(PAGES, PAGE_MAP[u.hostname])
  else if (PAGE_MAP[u.hostname]) file = path.join(PAGES, path.normalize(u.pathname).replace(/^([/\\])+/, ''))
  if (!file || !file.startsWith(PAGES) || !fs.existsSync(file)) return new Response('Nicht gefunden', { status: 404 })
  return net.fetch(pathToFileURL(file).toString())
}

// ---------- Downloads ----------
const dlItems = new Map()
let dlCounter = 0
function downloadSummary() {
  let active = 0, received = 0, total = 0, recent = false
  for (const r of state.downloadStore.data.items) {
    if (r.state === 'progressing' || r.state === 'paused') { active++; received += r.received; total += r.total || 0 }
    if (r.session === sessionStamp && r.end && Date.now() - r.end < 30 * 60 * 1000) recent = true
  }
  return { active, received, total, recent }
}
state.downloadSummary = downloadSummary
const sessionStamp = Date.now()
let dlPushTimer = null
function pushDownloads() {
  if (dlPushTimer) return
  dlPushTimer = setTimeout(() => {
    dlPushTimer = null
    const s = downloadSummary()
    for (const w of BrowserWin.all) {
      w.pushState()
      try { w.win.setProgressBar(s.active ? (s.total ? s.received / s.total : 2) : -1) } catch {}
    }
    util.broadcastPages('downloads-changed', state.downloadStore.data.items.slice(0, 200))
  }, 250)
}

function uniquePath(p) {
  if (!fs.existsSync(p)) return p
  const ext = path.extname(p), base = p.slice(0, -ext.length || undefined)
  for (let i = 1; i < 1000; i++) { const c = `${base} (${i})${ext}`; if (!fs.existsSync(c)) return c }
  return p
}

function setupDownloads(ses, kind = 'normal') {
  ses.on('will-download', (e, item, wc) => {
    const fname = item.getFilename()
    const mime = item.getMimeType()
    if (/\.(crx|xpi)$/i.test(fname) || /x-xpinstall|x-chrome-extension/.test(mime)) {
      // Erweiterung: in Temp laden und Installation anbieten
      const tmp = path.join(app.getPath('temp'), `sz-${Date.now()}-${fname}`)
      item.setSavePath(tmp)
      item.once('done', (ev, st) => {
        if (st !== 'completed') return
        const w = (wc && BrowserWin.ownerOf(wc)) || BrowserWin.lastFocused()
        extensions.offerInstall(tmp, w && w.win)
      })
      return
    }
    const dlDir = state.settings.data.downloadDir || app.getPath('downloads')
    if (state.settings.data.askDownload) item.setSaveDialogOptions({ defaultPath: path.join(dlDir, fname) })
    else item.setSavePath(uniquePath(path.join(dlDir, fname)))
    const rec = {
      id: 'd' + (++dlCounter) + '-' + sessionStamp, url: item.getURL(), filename: fname, path: item.getSavePath(),
      received: 0, total: item.getTotalBytes(), state: 'progressing', start: Date.now(), session: sessionStamp,
      ephemeral: kind !== 'normal' || undefined, profile: kind
    }
    dlItems.set(rec.id, item)
    state.downloadStore.data.items.unshift(rec)
    if (state.downloadStore.data.items.length > 300) state.downloadStore.data.items.length = 300
    item.on('updated', (ev, st) => {
      rec.received = item.getReceivedBytes(); rec.total = item.getTotalBytes()
      rec.state = st === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing'
      rec.path = item.getSavePath() || rec.path
      if (rec.path) rec.filename = path.basename(rec.path)
      pushDownloads()
    })
    item.once('done', (ev, st) => {
      rec.received = item.getReceivedBytes(); rec.total = item.getTotalBytes() || rec.received
      rec.state = st; rec.end = Date.now()
      rec.path = item.getSavePath() || rec.path
      if (rec.path) rec.filename = path.basename(rec.path)
      dlItems.delete(rec.id)
      if (st === 'completed' && process.platform === 'win32' && rec.path) {
        try {
          const ads = rec.path + ':Zone.Identifier'
          if (!fs.existsSync(ads)) fs.writeFileSync(ads, `[ZoneTransfer]\r\nZoneId=3\r\n${kind === 'normal' ? 'HostUrl=' + rec.url + '\r\n' : ''}`)
        } catch {}
      }
      state.downloadStore.save()
      pushDownloads()
    })
    pushDownloads()
  })
}

// ---------- Berechtigungen ----------
const PERM_LABELS = {
  media: 'Kamera oder Mikrofon verwenden',
  geolocation: 'deinen Standort abfragen',
  notifications: 'Benachrichtigungen anzeigen',
  'clipboard-read': 'die Zwischenablage lesen',
  midi: 'MIDI-Geräte verwenden',
  midiSysex: 'MIDI-Geräte vollständig steuern',
  'display-capture': 'deinen Bildschirm aufnehmen',
  'idle-detection': 'erkennen, ob du am Gerät bist',
  'window-management': 'Fenster auf allen Bildschirmen anordnen',
  'speaker-selection': 'Lautsprecher auswählen',
  hid: 'HID-Geräte verwenden', serial: 'serielle Geräte verwenden', usb: 'USB-Geräte verwenden'
}
const PERM_NAMES = { media: 'Kamera/Mikrofon', geolocation: 'Standort', notifications: 'Benachrichtigungen', 'clipboard-read': 'Zwischenablage lesen', midi: 'MIDI', midiSysex: 'MIDI (voll)', 'display-capture': 'Bildschirmaufnahme', 'idle-detection': 'Anwesenheit', 'window-management': 'Fensterverwaltung', 'speaker-selection': 'Lautsprecherwahl', hid: 'HID', serial: 'Seriell', usb: 'USB' }
const pendingPerms = new Map()
let permCounter = 0

function setupPermissions(ses, kind = 'normal') {
  ses.setPermissionRequestHandler((wc, perm, cb, details) => {
    if (!(perm in PERM_LABELS)) return cb(true)
    const origin = util.originOf(details.requestingUrl || (wc && wc.getURL()) || '')
    if (/^(streifzug|chrome-extension|devtools):/.test(origin)) return cb(true)
    if (kind === 'tor') return cb(false) // Im Tor-Fenster grundsätzlich keine Kamera, kein Standort usw.
    const saved = kind === 'normal' ? (state.permissions.data.sites[origin] || {})[perm] : undefined
    if (saved !== undefined) return cb(saved)
    let label = PERM_LABELS[perm]
    if (perm === 'media') {
      const t = details.mediaTypes || []
      label = t.includes('video') && t.includes('audio') ? 'Kamera und Mikrofon verwenden' : t.includes('video') ? 'die Kamera verwenden' : t.includes('audio') ? 'das Mikrofon verwenden' : label
    }
    const owner = wc && BrowserWin.ownerOf(wc)
    if (owner) {
      const id = ++permCounter
      pendingPerms.set(id, { cb, origin, perm, kind })
      owner.setExpanded(true)
      owner.sendUi('permission', { id, origin, label })
    } else {
      // App-Fenster oder Popup: normaler Dialog
      const parent = wc && require('electron').BrowserWindow.fromWebContents(wc)
      dialog.showMessageBox(parent, { type: 'question', buttons: ['Zulassen', 'Blockieren'], defaultId: 0, cancelId: 1, message: `${origin} möchte ${label}.`, checkboxLabel: 'Entscheidung merken', checkboxChecked: true })
        .then(r => { const allow = r.response === 0; if (r.checkboxChecked) rememberPerm(origin, perm, allow); cb(allow) })
    }
  })
  ses.setPermissionCheckHandler((wc, perm, origin) => {
    if (!(perm in PERM_LABELS)) return true
    const o = util.originOf(origin)
    if (/^(streifzug|chrome-extension|devtools):/.test(o)) return true
    if (kind !== 'normal') return false
    return (state.permissions.data.sites[o] || {})[perm] === true
  })
}
function rememberPerm(origin, perm, allow) {
  const sites = state.permissions.data.sites
  sites[origin] = sites[origin] || {}
  if (allow === null) delete sites[origin][perm]; else sites[origin][perm] = allow
  if (!Object.keys(sites[origin]).length) delete sites[origin]
  state.permissions.save()
  util.broadcastPages('permissions-changed')
}

// ---------- Adressleisten-Vorschläge ----------
async function suggest(q, w) {
  const out = []
  const raw = q.trim()
  if (!raw) return out
  // Offene Tabs durchsuchen: "% text"
  if (raw.startsWith('%')) {
    const qq = raw.slice(1).trim().toLowerCase()
    for (const bw of BrowserWin.all) for (const t of bw.tabs) {
      const url = t.wc.isDestroyed() ? t.pendingUrl : t.wc.getURL()
      if (!qq || (t.title || '').toLowerCase().includes(qq) || url.toLowerCase().includes(qq)) out.push({ type: 'tab', title: t.title, url, favicon: t.favicon, tabId: t.id, winId: bw.win.id })
    }
    if (out.length) out[0].autoSelect = true
    return out.slice(0, 10)
  }
  const forceSearch = raw.startsWith('?')
  const text = forceSearch ? raw.slice(1).trim() : raw
  const ql = text.toLowerCase()
  const looksUrl = !forceSearch && !/\s/.test(text) && /^(https?:|file:|streifzug:|localhost|[\w-]+(\.[\w-]+)+|[\w.-]+:\d+)/i.test(text)
  if (looksUrl) out.push({ type: 'url', title: text, url: util.normalizeInput(text) })
  else out.push({ type: 'search', title: text, url: '' })

  // Verlauf + Lesezeichen gewichten
  const words = ql.split(/\s+/).filter(Boolean)
  const match = (title, url) => { const s = (title + ' ' + url).toLowerCase(); return words.every(x => s.includes(x)) }
  const score = new Map()
  const now = Date.now()
  for (const h of state.history.data.items) {
    if (!match(h.title || '', h.url)) continue
    const e = score.get(h.url) || { type: 'history', title: h.title || h.url, url: h.url, s: 0 }
    e.s += 1 + Math.max(0, 3 - (now - h.time) / 86400000 / 3)
    e.title = h.title || e.title
    score.set(h.url, e)
  }
  for (const b of state.bookmarks.data.items) {
    if (!match(b.title || '', b.url)) continue
    const e = score.get(b.url) || { title: b.title || b.url, url: b.url, s: 0 }
    e.type = 'bookmark'; e.s += 25; e.favicon = b.favicon; e.title = b.title || e.title
    score.set(b.url, e)
  }
  for (const e of score.values()) {
    const host = e.url.replace(/^https?:\/\/(www\.)?/, '')
    if (host.toLowerCase().startsWith(ql)) e.s += 20
  }
  const hist = [...score.values()].sort((a, b) => b.s - a.s).slice(0, 5)
  // Zu offenem Tab wechseln
  const tabsOut = []
  if (ql.length > 1) for (const bw of BrowserWin.all) for (const t of bw.tabs) {
    if (bw === w && t.id === w.activeId) continue
    const url = t.wc.isDestroyed() ? t.pendingUrl : t.wc.getURL()
    if (match(t.title || '', url) && tabsOut.length < 2) tabsOut.push({ type: 'tab', title: t.title, url, favicon: t.favicon, tabId: t.id, winId: bw.win.id })
  }
  out.push(...tabsOut, ...hist.filter(h => !tabsOut.some(t => t.url === h.url)).map(({ s, ...h }) => h))

  // Suchvorschläge der Suchmaschine
  const eng = state.SEARCH_ENGINES[state.settings.data.searchEngine]
  if (state.settings.data.searchSuggestions && (!w || w.profile === 'normal') && eng && eng.suggest && !looksUrl && text.length > 1) {
    try {
      const ctrl = new AbortController()
      const tm = setTimeout(() => ctrl.abort(), 900)
      const r = await state.ses.fetch(eng.suggest.replace('%s', encodeURIComponent(text)), { signal: ctrl.signal })
      clearTimeout(tm)
      const j = await r.json()
      const list = Array.isArray(j) ? (Array.isArray(j[1]) ? j[1] : j.map(x => x.phrase || x)) : []
      for (const s of list.slice(0, 4)) if (typeof s === 'string' && s.toLowerCase() !== ql) out.push({ type: 'search', title: s, url: '' })
    } catch {}
  }
  // Im privaten/Tor-Fenster keine Symbole von außen nachladen lassen
  if (w && w.profile !== 'normal') for (const o of out) if (o.favicon && !String(o.favicon).startsWith('data:')) delete o.favicon
  return out.slice(0, 11)
}

// ---------- Pop-up-Blocker ----------
// Pro Sitzung neue Schlüssel: der Fingerprint-Schutz liefert pro Seite feste, aber nach Neustart andere Werte
const fpKeys = { normal: require('crypto').randomBytes(32), private: require('crypto').randomBytes(32), tor: require('crypto').randomBytes(32) }
state.resetFpKey = (kind) => { fpKeys[kind] = require('crypto').randomBytes(32) }
const hostMatches = (host, list) => (list || []).some(d => host === d || host.endsWith('.' + d))
ipcMain.on('sz-page-policy', (e) => {
  try {
    const top = (e.senderFrame && e.senderFrame.top && e.senderFrame.top.url) || e.sender.getURL()
    const s = state.settings.data
    const kind = netfilter.kindOf(e.sender.session) || 'normal'
    let host = ''
    try { host = new URL(top).hostname } catch {}
    const popups = s.popupBlock === false || hostMatches(host, s.popupAllow)
    const fpOn = kind === 'tor' || (s.fingerprintProtect !== false && !hostMatches(host, s.fpExceptions))
    const seed = require('crypto').createHmac('sha256', fpKeys[kind] || fpKeys.normal).update(netfilter.siteOf(host) || 'x').digest().readUInt32LE(0)
    e.returnValue = { popups, fp: fpOn ? { seed, strict: kind === 'tor' } : null }
  } catch { e.returnValue = { popups: false, fp: { seed: 12345, strict: false } } }
})
ipcMain.on('sz-popup-blocked', (e, url) => {
  const { notePopup } = require('./browser-window')
  notePopup(e.sender, url)
})

// ---------- IPC: Leiste ----------
function winFromUi(e) { return BrowserWin.byUi.get(e.sender.id) }

ipcMain.on('ui', (e, cmd, ...a) => {
  const w = winFromUi(e)
  if (!w) return
  const t = w.active()
  switch (cmd) {
    case 'newTab': w.createTab(); w.focusUrl(); break
    case 'closeTab': w.closeTab(a[0]); break
    case 'activate': w.activate(a[0]); break
    case 'reorder': w.reorder(a[0], a[1]); break
    case 'detach': w.detach(a[0], a[1], a[2]); break
    case 'navigate': w.navigate(a[0], { newTab: !!a[1] }); break
    case 'back': if (t && t.wc.navigationHistory.canGoBack()) t.wc.navigationHistory.goBack(); break
    case 'forward': if (t && t.wc.navigationHistory.canGoForward()) t.wc.navigationHistory.goForward(); break
    case 'reload': w.reload(!!a[0]); break
    case 'stop': t && t.wc.stop(); break
    case 'home': w.navigate(state.settings.data.homepage || state.NEWTAB); break
    case 'bookmark': w.toggleBookmark(); break
    case 'install': t && webapps.saveAsApp(t.wc); break
    case 'zoomReset': w.zoom(0); break
    case 'openInternal': w.openInternal(a[0], a[1]); break
    case 'menu': w.showMainMenu(a[0], a[1]); break
    case 'installUpdate': updater.installNow(); break
    case 'popupMenu': {
      if (!t) break
      let host = ''
      try { host = new URL(t.wc.getURL()).hostname.replace(/^www\./, '') } catch {}
      const list = (t.popups || []).filter(Boolean)
      Menu.buildFromTemplate([
        { label: `${(t.popups || []).length} Pop-up(s) blockiert`, enabled: false },
        ...list.slice(-8).reverse().map(u => ({ label: 'Öffnen: ' + (u.length > 70 ? u.slice(0, 70) + '…' : u), click: () => w.createTab(u, { opener: t.wc }) })),
        { type: 'separator' },
        { label: `Pop-ups von ${host} immer erlauben`, enabled: !!host, click: () => { const S = state.settings.data; if (!S.popupAllow.includes(host)) S.popupAllow.push(host); state.settings.save(); t.popups = []; t.wc.reload() } },
        { label: 'Pop-up-Einstellungen …', click: () => w.openInternal('datenschutz', 'popups') }
      ]).popup({ window: w.win, x: Math.round(a[0]), y: Math.round(a[1]) })
      break
    }
    case 'tabMenu': w.showTabMenu(a[0], a[1], a[2]); break
    case 'extMenu': w.showExtMenu(a[0], a[1], a[2]); break
    case 'profileMenu': {
      const st = tor.getStatus()
      const tpl = w.profile === 'tor' ? [
        { label: st.phase === 'ready' ? 'Mit Tor verbunden' : `Tor: ${st.message}`, enabled: false },
        { type: 'separator' },
        { label: 'Neue Identität (alles schließen, neue Tor-Kanäle)', enabled: st.phase === 'ready', click: () => state.torNewIdentity() },
        { label: 'Neue Tor-Kanäle für neue Verbindungen', enabled: st.phase === 'ready', click: async () => { await tor.newnym().catch(() => {}); await state.sessionFor('tor').closeAllConnections() } },
        { label: 'Tor-Verbindung prüfen', enabled: st.phase === 'ready', click: () => w.createTab('https://check.torproject.org/') },
        { label: st.phase === 'error' || st.phase === 'off' ? 'Tor starten' : 'Tor neu starten', click: () => { tor.stop(); tor.start().catch(() => {}) } },
        { type: 'separator' },
        { label: 'Was das Tor-Fenster schützt …', click: () => w.createTab('streifzug://tor/') }
      ] : [
        { label: 'Privates Fenster', enabled: false },
        { type: 'separator' },
        { label: 'Was ein privates Fenster schützt …', click: () => w.createTab('streifzug://privat/') },
        { label: 'Neues Tor-Fenster', click: () => state.openWindow(null, 'tor') }
      ]
      Menu.buildFromTemplate(tpl).popup({ window: w.win, x: Math.round(a[0]), y: Math.round(a[1]) })
      break
    }
    case 'pinExt': extensions.setPinned(a[0], !!a[1]); break
    case 'historyMenu': {
      if (!t) break
      const nh = t.wc.navigationHistory
      const entries = nh.getAllEntries(), cur = nh.getActiveIndex()
      const idx = []
      if (a[0] < 0) for (let i = cur - 1; i >= Math.max(0, cur - 15); i--) idx.push(i)
      else for (let i = cur + 1; i < Math.min(entries.length, cur + 16); i++) idx.push(i)
      if (!idx.length) break
      Menu.buildFromTemplate([
        ...idx.map(i => ({ label: (entries[i].title || entries[i].url).slice(0, 70), click: () => nh.goToIndex(i) })),
        { type: 'separator' }, { label: 'Gesamten Verlauf anzeigen', click: () => w.openInternal('verlauf') }
      ]).popup({ window: w.win, x: Math.round(a[1]), y: Math.round(a[2]) })
      break
    }
    case 'expand': w.setExpanded(a[0]); if (!a[0] && t) t.wc.focus(); break
    case 'focusPage': w.setExpanded(false); t && t.wc.focus(); break
    case 'find': if (t && a[0]) t.wc.findInPage(a[0], { forward: a[1] !== false, findNext: !a[2] }); break
    case 'findStop': t && t.wc.stopFindInPage('clearSelection'); break
    case 'closeFind': w.closeFind(); break
    case 'mute': { const x = w.tabById(a[0]); if (x) { x.wc.setAudioMuted(!x.wc.isAudioMuted()); w.pushState() } break }
    case 'switchTab': {
      for (const bw of BrowserWin.all) if (bw.win.id === a[1] && bw.tabById(a[0])) { bw.activate(a[0]); bw.win.focus() }
      break
    }
    case 'permissionResponse': {
      const p = pendingPerms.get(a[0]); if (!p) break
      pendingPerms.delete(a[0])
      if (a[2] && p.kind === 'normal') rememberPerm(p.origin, p.perm, !!a[1])
      p.cb(!!a[1])
      break
    }
    case 'saveApp': webapps.createApp(a[0]).catch(err => dialog.showErrorBox('Web-App konnte nicht gespeichert werden', err.message)); break
  }
})

ipcMain.handle('ui-invoke', async (e, cmd, ...a) => {
  const w = winFromUi(e)
  if (cmd === 'suggest') return suggest(a[0], w)
  if (cmd === 'extList') return extensions.list().filter(e => e.enabled).map(e => ({ id: e.id, name: e.name, pinned: e.pinned, options: e.options }))
  if (cmd === 'deleteHistory') { state.history.data.items = state.history.data.items.filter(h => h.url !== a[0]); state.history.save(); return true }
  return null
})

// ---------- IPC: interne Seiten ----------
ipcMain.handle('page', async (e, cmd, ...a) => {
  const url = (e.senderFrame && e.senderFrame.url) || ''
  if (!url.startsWith('streifzug://')) throw new Error('Nicht erlaubt')
  const w = BrowserWin.ownerOf(e.sender) || BrowserWin.lastFocused()
  const S = state.settings.data
  switch (cmd) {
    case 'settings.get': return { settings: S, engines: Object.fromEntries(Object.entries(state.SEARCH_ENGINES).map(([k, v]) => [k, v.name])), version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, platform: process.platform, downloadDir: S.downloadDir || app.getPath('downloads'), userData: app.getPath('userData') }
    case 'settings.set': {
      S[a[0]] = a[1]; state.settings.save()
      if (a[0] === 'theme') { nativeTheme.themeSource = a[1] }
      if (a[0] === 'adblock' || a[0] === 'torAdblock') adblock.set()
      if (/^(doh|proxy|webrtc)/.test(a[0])) netfilter.applyAll()
      state.refreshAll()
      return true
    }
    case 'settings.pickDownloadDir': {
      const r = await dialog.showOpenDialog(w && w.win, { properties: ['openDirectory', 'createDirectory'], defaultPath: S.downloadDir || app.getPath('downloads') })
      if (!r.canceled && r.filePaths[0]) { S.downloadDir = r.filePaths[0]; state.settings.save() }
      return S.downloadDir || app.getPath('downloads')
    }
    case 'open': {
      const target = util.normalizeInput(a[0], w && w.profile === 'tor' ? 'duckduckgo' : undefined); if (!target) return
      if (a[1] && a[1].newTab) { if (w) w.createTab(target, { background: !!a[1].background }); else state.openTab(target) }
      else e.sender.loadURL(target)
      return true
    }
    case 'newtab.data': return {
      bookmarks: state.bookmarks.data.items.slice(0, 24),
      apps: webapps.list(),
      engine: (state.SEARCH_ENGINES[S.searchEngine] || state.SEARCH_ENGINES.google).name,
      accent: S.accent
    }
    case 'bookmarks.list': return state.bookmarks.data.items
    case 'bookmarks.add': {
      const target = util.normalizeInput(a[0].url); if (!target) return false
      state.bookmarks.data.items.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), url: target, title: a[0].title || target, added: Date.now() })
      state.bookmarks.save(); state.refreshAll(); util.broadcastPages('bookmarks-changed'); return true
    }
    case 'bookmarks.update': {
      const b = state.bookmarks.data.items.find(x => x.id === a[0]); if (!b) return false
      if (a[1].title !== undefined) b.title = a[1].title
      if (a[1].url !== undefined) b.url = util.normalizeInput(a[1].url) || b.url
      state.bookmarks.save(); state.refreshAll(); util.broadcastPages('bookmarks-changed'); return true
    }
    case 'bookmarks.remove': {
      state.bookmarks.data.items = state.bookmarks.data.items.filter(x => x.id !== a[0])
      state.bookmarks.save(); state.refreshAll(); util.broadcastPages('bookmarks-changed'); return true
    }
    case 'bookmarks.move': {
      const items = state.bookmarks.data.items
      const i = items.findIndex(x => x.id === a[0]); const j = Math.max(0, Math.min(items.length - 1, a[1]))
      if (i < 0) return false
      const [b] = items.splice(i, 1); items.splice(j, 0, b)
      state.bookmarks.save(); util.broadcastPages('bookmarks-changed'); return true
    }
    case 'bookmarks.export': {
      const r = await dialog.showSaveDialog(w && w.win, { defaultPath: path.join(app.getPath('documents'), 'Streifzug-Lesezeichen.html'), filters: [{ name: 'HTML', extensions: ['html'] }] })
      if (r.canceled) return false
      const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
      const html = '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n' +
        state.bookmarks.data.items.map(b => `<DT><A HREF="${esc(b.url)}" ADD_DATE="${Math.round((b.added || Date.now()) / 1000)}">${esc(b.title)}</A>`).join('\n') + '\n</DL><p>\n'
      fs.writeFileSync(r.filePath, html); return true
    }
    case 'bookmarks.import': {
      const r = await dialog.showOpenDialog(w && w.win, { filters: [{ name: 'Lesezeichen (HTML)', extensions: ['html', 'htm'] }], properties: ['openFile'] })
      if (r.canceled || !r.filePaths[0]) return 0
      const html = fs.readFileSync(r.filePaths[0], 'utf8')
      let n = 0
      const re = /<A\s+[^>]*HREF="([^"]+)"[^>]*>([\s\S]*?)<\/A>/gi
      let m
      const have = new Set(state.bookmarks.data.items.map(b => b.url))
      const dec = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      while ((m = re.exec(html))) {
        const u = dec(m[1]); if (!/^https?:/.test(u) || have.has(u)) continue
        have.add(u)
        state.bookmarks.data.items.push({ id: Date.now().toString(36) + (n++).toString(36) + Math.random().toString(36).slice(2, 5), url: u, title: dec(m[2].replace(/<[^>]+>/g, '')).trim() || u, added: Date.now() })
      }
      state.bookmarks.save(); state.refreshAll(); util.broadcastPages('bookmarks-changed'); return n
    }
    case 'history.list': {
      const qq = (a[0] || '').toLowerCase()
      const res = []
      const items = state.history.data.items
      for (let i = items.length - 1; i >= 0 && res.length < 600; i--) {
        const h = items[i]
        if (!qq || (h.title || '').toLowerCase().includes(qq) || h.url.toLowerCase().includes(qq)) res.push(h)
      }
      return res
    }
    case 'history.delete': {
      state.history.data.items = state.history.data.items.filter(h => !(h.url === a[0] && (a[1] === undefined || h.time === a[1])))
      state.history.save(); return true
    }
    case 'history.clear': {
      const since = a[0] ? Date.now() - a[0] : 0
      state.history.data.items = since ? state.history.data.items.filter(h => h.time < since) : []
      state.history.save(); return true
    }
    case 'data.clear': {
      const o = a[0] || {}
      if (o.history) { state.history.data.items = []; state.history.save() }
      if (o.cache) await state.ses.clearCache()
      if (o.cookies) await state.ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage', 'websql', 'filesystem', 'shadercache'] })
      if (o.downloads) { state.downloadStore.data.items = state.downloadStore.data.items.filter(d => d.state === 'progressing'); state.downloadStore.save() }
      return true
    }
    case 'downloads.list': return state.downloadStore.data.items.slice(0, 300)
    case 'downloads.open': { const d = state.downloadStore.data.items.find(x => x.id === a[0]); if (d && d.path) { const err = await shell.openPath(d.path); return !err } return false }
    case 'downloads.show': { const d = state.downloadStore.data.items.find(x => x.id === a[0]); if (d && d.path) shell.showItemInFolder(d.path); return true }
    case 'downloads.cancel': { const it = dlItems.get(a[0]); if (it) it.cancel(); return true }
    case 'downloads.pause': { const it = dlItems.get(a[0]); if (it) { it.isPaused() ? it.resume() : it.pause(); pushDownloads() } return true }
    case 'downloads.retry': { const d = state.downloadStore.data.items.find(x => x.id === a[0]); if (d) state.sessionFor(d.profile || 'normal').downloadURL(d.url); return true }
    case 'downloads.remove': { state.downloadStore.data.items = state.downloadStore.data.items.filter(x => x.id !== a[0]); state.downloadStore.save(); pushDownloads(); return true }
    case 'downloads.clear': { state.downloadStore.data.items = state.downloadStore.data.items.filter(x => x.state === 'progressing' || x.state === 'paused'); state.downloadStore.save(); pushDownloads(); return true }
    case 'downloads.openFolder': shell.openPath(S.downloadDir || app.getPath('downloads')); return true
    case 'ext.list': return extensions.list()
    case 'ext.remove': return extensions.remove(a[0])
    case 'ext.pin': extensions.setPinned(a[0], !!a[1]); return true
    case 'ext.enable': return extensions.setEnabled(a[0], a[1])
    case 'ext.options': { const u = extensions.optionsUrl(a[0]); if (u) state.openTab(u, { focus: true }); return !!u }
    case 'ext.installFile': {
      const r = await dialog.showOpenDialog(w && w.win, { title: 'Erweiterung auswählen', filters: [{ name: 'Erweiterungen', extensions: ['crx', 'xpi', 'zip'] }], properties: ['openFile'] })
      if (r.canceled || !r.filePaths[0]) return null
      return extensions.installFromPath(r.filePaths[0])
    }
    case 'ext.installFolder': {
      const r = await dialog.showOpenDialog(w && w.win, { title: 'Entpackten Erweiterungsordner wählen (mit manifest.json)', properties: ['openDirectory'] })
      if (r.canceled || !r.filePaths[0]) return null
      return extensions.installFromPath(r.filePaths[0])
    }
    case 'ext.installAmo': return extensions.installFromAmo(a[0])
    case 'ext.installCws': return extensions.installFromChromeStoreId(a[0])
    case 'apps.list': return webapps.list()
    case 'apps.launch': webapps.launchApp(a[0]); return true
    case 'apps.remove': return webapps.removeApp(a[0])
    case 'apps.update': return webapps.updateApp(a[0], a[1])
    case 'privacy.get': return {
      settings: S, doh: Object.fromEntries(Object.entries(netfilter.DOH).map(([k, v]) => [k, v.name])), tor: tor.getStatus(),
      platform: process.platform, adblock: S.adblock, extensions: extensions.list().length
    }
    case 'privacy.setList': {
      // Listen aus Textfeldern: eine Domain pro Zeile oder durch Komma getrennt
      const list = String(a[1] || '').split(/[\s,;]+/).map(x => x.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean)
      if (['allowHttpHosts', 'cookieExceptions', 'cookieKeep', 'popupAllow', 'fpExceptions'].includes(a[0])) { S[a[0]] = [...new Set(list)]; state.settings.save() }
      return S[a[0]]
    }
    case 'allowHttp': {
      let host = ''
      try { host = new URL(a[0]).hostname } catch {}
      if (!host) return false
      const kind = netfilter.kindOf(e.sender.session) || 'normal'
      if (kind === 'normal') { if (!S.allowHttpHosts.includes(host)) { S.allowHttpHosts.push(host); state.settings.save() } }
      else netfilter.allowHttpTemp(kind, host) // privat/Tor: nur im Speicher, nie auf der Festplatte
      return true
    }
    case 'cookies.clearNow': await clearCookiesExcept(S.cookieKeep); return true
    case 'update.status': return updater.getStatus()
    case 'update.check': updater.check(true); return true
    case 'update.install': updater.installNow(); return true
    case 'tor.status': return tor.getStatus()
    case 'tor.start': tor.start().catch(() => {}); return true
    case 'tor.stop': tor.stop(); return true
    case 'tor.newIdentity': await state.torNewIdentity(); return true
    case 'tor.pickPath': {
      const r = await dialog.showOpenDialog(w && w.win, { title: 'tor.exe auswählen (z. B. aus dem Tor Browser: Browser\\TorBrowser\\Tor\\tor.exe)', properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'tor.exe', extensions: ['exe'] }] : [] })
      if (!r.canceled && r.filePaths[0]) { S.torPath = r.filePaths[0]; state.settings.save() }
      return tor.getStatus()
    }
    case 'tor.resetPath': S.torPath = ''; state.settings.save(); return tor.getStatus()
    case 'window.open': state.openWindow(a[1] || null, a[0]); return true
    case 'perms.list': return { sites: state.permissions.data.sites, names: PERM_NAMES }
    case 'perms.set': rememberPerm(a[0], a[1], a[2]); return true
    case 'closedTabs': return state.closedTabs.slice(-10).reverse()
  }
  throw new Error('Unbekannter Befehl: ' + cmd)
})

// ---------- Start ----------
function parseArgs(argv) {
  const appArg = argv.find(x => x.startsWith('--streifzug-app='))
  const urls = argv.slice(1).filter(x => !x.startsWith('-') && (/^(https?|file):/i.test(x) || /\.(html?|pdf|svg|xhtml)$/i.test(x)))
    .map(x => /^[a-z]+:/i.test(x) && !/^[a-z]:\\/i.test(x) ? x : pathToFileURL(path.resolve(x)).toString())
  return { appId: appArg ? appArg.split('=')[1] : null, urls }
}

function openStartWindows() {
  const s = state.session.data.windows
  if (state.settings.data.restoreSession && s && s.length) {
    for (const ws of s) new BrowserWin({ bounds: ws.bounds, maximized: ws.maximized, urls: ws.urls, activeIndex: ws.activeIndex })
  } else {
    state.openWindow()
  }
}

function handleArgs(argv, second) {
  const { appId, urls } = parseArgs(argv)
  if (appId) {
    if (!webapps.launchApp(appId)) {
      dialog.showErrorBox('Web-App nicht gefunden', 'Diese Web-App wurde gelöscht. Die Verknüpfung kann entfernt werden.')
      if (!second && !BaseWindow.getAllWindows().length) app.quit()
    }
    return
  }
  if (urls.length) {
    const restore = state.settings.data.restoreSession && (state.session.data.windows || []).length
    if (!BrowserWin.all.size && !(restore && !second)) { new BrowserWin({ urls }); return }
    if (!BrowserWin.all.size) openStartWindows()
    for (const u of urls) state.openTab(u, { focus: true })
    return
  }
  if (second) {
    if (BrowserWin.all.size) { const w = BrowserWin.lastFocused(); state.openWindow() }
    else openStartWindows()
  } else openStartWindows()
}

app.on('second-instance', (e, argv, cwd, extra) => {
  handleArgs((extra && extra.argv) || argv, true)
})

app.whenReady().then(async () => {
  state.init()
  nativeTheme.themeSource = state.settings.data.theme || 'system'
  // Abgebrochene Downloads vom letzten Mal markieren
  for (const d of state.downloadStore.data.items) if (d.state === 'progressing' || d.state === 'paused') d.state = 'interrupted'

  const ses = session.fromPartition('persist:main')
  state.ses = ses
  // Ohne "Electron/…" im User-Agent funktionieren Google-Anmeldung und Web Store zuverlässiger
  app.userAgentFallback = ses.getUserAgent().replace(/\s(Electron|Streifzug|streifzug)\/\S+/gi, '')
  setupSession(ses, 'normal')
  netfilter.applyAll()
  nativeTheme.on('updated', () => { for (const w of BrowserWin.all) w.applyTheme() })

  await extensions.init()
  adblock.init()
  webapps.migrateShortcuts()
  handleArgs(process.argv, false)
  updater.init()
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('activate', () => { if (!BrowserWin.all.size) openStartWindows() })
let cleanedUp = false
app.on('before-quit', (e) => {
  if (!state.quitting && BrowserWin.all.size) state.saveSession()
  state.quitting = true
  Store.flushAll()
  tor.stop()
  if (cleanedUp || !state.settings || !state.settings.data.clearCookiesOnExit) return
  // Cookies beim Beenden löschen – außer für die Ausnahmen
  e.preventDefault()
  cleanedUp = true
  clearCookiesExcept(state.settings.data.cookieKeep).finally(() => { Store.flushAll(); app.quit() })
})
async function clearCookiesExcept(keep) {
  const list = (keep || []).map(k => String(k).trim().toLowerCase().replace(/^\*?\./, '')).filter(Boolean)
  const all = await state.ses.cookies.get({})
  await Promise.all(all.map(c => {
    const d = (c.domain || '').replace(/^\./, '').toLowerCase()
    if (list.some(k => d === k || d.endsWith('.' + k))) return null
    const url = (c.secure ? 'https://' : 'http://') + d + (c.path || '/')
    return state.ses.cookies.remove(url, c.name).catch(() => {})
  }))
  try { await state.ses.cookies.flushStore() } catch {}
}
app.on('web-contents-created', (e, wc) => {
  netfilter.applyWebrtc(wc)
  wc.once('did-start-loading', () => netfilter.applyWebrtc(wc))
  // Externe Protokolle (mailto:, tel:, zoommtg: …) ans System geben
  wc.on('will-navigate', (ev, url) => {
    if (/^(mailto|tel|sms|zoommtg|msteams|spotify|steam|discord|magnet|webcal|ms-[\w-]+):/i.test(url)) { ev.preventDefault(); shell.openExternal(url) }
  })
})
