// Web-Apps: Seiten als eigene Fenster mit eigenem Taskleisten-Knopf
const fs = require('fs')
const path = require('path')
const { app, BrowserWindow, shell, net } = require('electron')
const state = require('./state')
const { slug, safeFileName, broadcastPages } = require('./util')
const { buildContextMenu } = require('./context-menu')
const { keyAction } = require('./keys')

const openWins = new Map() // app-id → BrowserWindow
const pendingDialogs = new Map()
let reqCounter = 0

function appsDir() { return path.join(app.getPath('userData'), 'webapps') }
function aumid(id) { return ('de.clem.streifzug.app.' + id).slice(0, 120) }
function exePath() { return process.env.APPIMAGE || process.execPath }
function launchArgs(id) {
  const a = []
  if (!app.isPackaged) a.push(app.getAppPath())
  a.push('--streifzug-app=' + id)
  return a
}
const q = (s) => (/[\s"]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s)

// ---------- Symbol der Seite finden ----------
const COLLECT = `(async () => {
  const out = []
  for (const l of document.querySelectorAll('link[rel~="icon"],link[rel="apple-touch-icon"],link[rel="apple-touch-icon-precomposed"]')) {
    const s = (l.sizes && l.sizes.value) || ''
    const m = s.match(/(\\d+)x(\\d+)/)
    let size = m ? +m[1] : /apple-touch/.test(l.rel) ? 180 : s === 'any' ? 256 : 0
    out.push({ href: l.href, size, type: l.type || '' })
  }
  let manifest = null
  const ml = document.querySelector('link[rel="manifest"]')
  if (ml) {
    try {
      const r = await fetch(ml.href, { credentials: 'include' })
      const j = await r.json()
      manifest = { name: j.short_name || j.name || null, theme: j.theme_color || null }
      for (const i of (j.icons || [])) {
        const m = (i.sizes || '').match(/(\\d+)x/)
        out.push({ href: new URL(i.src, ml.href).href, size: m ? +m[1] : (i.sizes === 'any' ? 256 : 0), purpose: i.purpose || '', type: i.type || '' })
      }
    } catch (e) {}
  }
  const meta = document.querySelector('meta[name="application-name"],meta[name="apple-mobile-web-app-title"]')
  const theme = document.querySelector('meta[name="theme-color"]')
  return { icons: out, manifest, appName: meta && meta.content, theme: theme && theme.content }
})()`

async function fetchAsDataUrl(url) {
  if (!url) return null
  if (url.startsWith('data:')) return url
  try {
    const r = await state.ses.fetch(url)
    if (!r.ok) return null
    const buf = Buffer.from(await r.arrayBuffer())
    if (!buf.length || buf.length > 3 * 1024 * 1024) return null
    let type = (r.headers.get('content-type') || '').split(';')[0]
    if (!type || type === 'application/octet-stream' || type === 'text/plain') {
      type = /\.svg/i.test(url) ? 'image/svg+xml' : /\.ico/i.test(url) ? 'image/x-icon' : 'image/png'
    }
    if (!type.startsWith('image/')) return null
    return `data:${type};base64,${buf.toString('base64')}`
  } catch { return null }
}

function cleanTitle(t) {
  t = (t || '').replace(/^\(\d+\+?\)\s*/, '').trim()
  const parts = t.split(/\s+[-–—|·•]\s+/).map(s => s.trim()).filter(Boolean)
  if (parts.length > 1) {
    const last = parts[parts.length - 1]
    return last.length <= 24 ? last : parts[0]
  }
  return t || 'Web-App'
}

async function saveAsApp(wc) {
  const { BrowserWin } = require('./browser-window')
  const owner = BrowserWin.ownerOf(wc)
  if (!owner || !/^https?:/.test(wc.getURL())) return
  let info = { icons: [] }
  try {
    info = await Promise.race([wc.executeJavaScript(COLLECT, true), new Promise(r => setTimeout(() => r({ icons: [] }), 3500))]) || info
  } catch {}
  const tab = owner.tabById(wc.id)
  const cands = (info.icons || [])
    .filter(i => !/monochrome/.test(i.purpose || ''))
    .sort((a, b) => {
      const ma = /maskable/.test(a.purpose) && !/any/.test(a.purpose), mb = /maskable/.test(b.purpose) && !/any/.test(b.purpose)
      if (ma !== mb) return ma ? 1 : -1
      const sa = a.type.includes('svg') ? 300 : a.size, sb = b.type.includes('svg') ? 300 : b.size
      const score = s => s >= 128 && s <= 512 ? 1000 + s : s > 512 ? 900 : s
      return score(sb) - score(sa)
    })
    .map(i => i.href)
  if (tab && tab.favicon) cands.push(tab.favicon)
  try { cands.push(new URL('/favicon.ico', wc.getURL()).href) } catch {}
  let icon = null
  for (const c of [...new Set(cands)].slice(0, 8)) { icon = await fetchAsDataUrl(c); if (icon) break }

  const reqId = ++reqCounter
  pendingDialogs.set(reqId, { wc })
  owner.setExpanded(true)
  owner.sendUi('app-dialog', {
    reqId,
    name: (info.manifest && info.manifest.name) || info.appName || cleanTitle(wc.getTitle()),
    url: wc.getURL(),
    icon,
    color: (info.manifest && info.manifest.theme) || info.theme || state.settings.data.accent
  })
}

// ---------- ICO bauen (PNG-Einträge, ab Windows Vista unterstützt) ----------
function buildIco(entries) {
  const n = entries.length
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(n, 4)
  const dir = Buffer.alloc(16 * n)
  let offset = 6 + 16 * n
  entries.forEach((e, i) => {
    const o = i * 16
    dir.writeUInt8(e.size >= 256 ? 0 : e.size, o)
    dir.writeUInt8(e.size >= 256 ? 0 : e.size, o + 1)
    dir.writeUInt8(0, o + 2); dir.writeUInt8(0, o + 3)
    dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6)
    dir.writeUInt32LE(e.buf.length, o + 8); dir.writeUInt32LE(offset, o + 12)
    offset += e.buf.length
  })
  return Buffer.concat([header, dir, ...entries.map(e => e.buf)])
}

function iconPaths(id) {
  const d = path.join(appsDir(), id)
  return { dir: d, png: path.join(d, 'icon.png'), ico: path.join(d, 'icon.ico') }
}

async function createApp(data) {
  const pending = pendingDialogs.get(data.reqId)
  pendingDialogs.delete(data.reqId)
  let url = (data.url || '').trim()
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url
  const id = slug(data.name) + '-' + Math.random().toString(36).slice(2, 6)
  const p = iconPaths(id)
  fs.mkdirSync(p.dir, { recursive: true })
  const entries = (data.pngs || []).map(x => ({ size: x.size, buf: Buffer.from(x.data.split(',')[1], 'base64') }))
  const big = entries.find(e => e.size === 256) || entries[0]
  if (big) fs.writeFileSync(p.png, big.buf)
  fs.writeFileSync(p.ico, buildIco(entries.filter(e => [256, 64, 48, 32, 24, 16].includes(e.size))))
  // Kleine PNGs für interne Seiten
  const small = entries.find(e => e.size === 64)
  const rec = { exe: exePath(), id, name: data.name, url, created: Date.now(), desktop: !!data.desktop, startmenu: !!data.startmenu, bounds: null, icon64: small ? 'data:image/png;base64,' + small.buf.toString('base64') : null }
  state.webapps.data.items.push(rec)
  state.webapps.save()
  try { writeShortcuts(rec) } catch (e) { console.error('Verknüpfung fehlgeschlagen', e) }
  broadcastPages('apps-changed')
  state.refreshAll()
  launchApp(id)
  return rec
}

function shortcutFiles(rec) {
  const name = safeFileName(rec.name)
  if (process.platform === 'win32') {
    return {
      desktop: path.join(app.getPath('desktop'), name + '.lnk'),
      startmenu: path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', name + '.lnk')
    }
  }
  if (process.platform === 'linux') {
    const home = app.getPath('home')
    return {
      desktop: path.join(app.getPath('desktop'), 'streifzug-' + rec.id + '.desktop'),
      startmenu: path.join(process.env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'applications', 'streifzug-' + rec.id + '.desktop')
    }
  }
  return {}
}

function writeShortcuts(rec) {
  const f = shortcutFiles(rec)
  const p = iconPaths(rec.id)
  if (process.platform === 'win32') {
    const opts = {
      target: exePath(),
      args: launchArgs(rec.id).map(q).join(' '),
      cwd: path.dirname(exePath()),
      description: rec.name,
      icon: p.ico,
      iconIndex: 0,
      appUserModelId: aumid(rec.id)
    }
    for (const k of ['desktop', 'startmenu']) {
      if (rec[k]) { fs.mkdirSync(path.dirname(f[k]), { recursive: true }); shell.writeShortcutLink(f[k], fs.existsSync(f[k]) ? 'replace' : 'create', opts) }
    }
  } else if (process.platform === 'linux') {
    const entry = [
      '[Desktop Entry]',
      'Type=Application',
      'Version=1.0',
      `Name=${rec.name}`,
      `Comment=Web-App (${rec.url})`,
      `Exec=${[exePath(), ...launchArgs(rec.id)].map(q).join(' ')}`,
      `Icon=${p.png}`,
      'Terminal=false',
      'Categories=Network;',
      `StartupWMClass=streifzug`,
      ''
    ].join('\n')
    for (const k of ['desktop', 'startmenu']) {
      if (rec[k]) { fs.mkdirSync(path.dirname(f[k]), { recursive: true }); fs.writeFileSync(f[k], entry); fs.chmodSync(f[k], 0o755) }
    }
  }
}

function removeShortcuts(rec) {
  const f = shortcutFiles(rec)
  for (const k of Object.keys(f)) { try { fs.unlinkSync(f[k]) } catch {} }
}

function removeApp(id) {
  const items = state.webapps.data.items
  const rec = items.find(a => a.id === id)
  if (!rec) return false
  const w = openWins.get(id)
  if (w && !w.isDestroyed()) w.close()
  removeShortcuts(rec)
  try { fs.rmSync(iconPaths(id).dir, { recursive: true, force: true }) } catch {}
  state.webapps.data.items = items.filter(a => a !== rec)
  state.webapps.save()
  broadcastPages('apps-changed')
  return true
}

function updateApp(id, changes) {
  const rec = state.webapps.data.items.find(a => a.id === id)
  if (!rec) return false
  removeShortcuts(rec)
  Object.assign(rec, changes)
  try { writeShortcuts(rec) } catch (e) { console.error(e) }
  state.webapps.save()
  broadcastPages('apps-changed')
  return true
}

// ---------- App-Fenster ----------
function launchApp(id) {
  const rec = state.webapps.data.items.find(a => a.id === id)
  if (!rec) return null
  const ex = openWins.get(id)
  if (ex && !ex.isDestroyed()) { if (ex.isMinimized()) ex.restore(); ex.focus(); return ex }
  const { themeColors, setupPageCommon } = require('./browser-window')
  const p = iconPaths(id)
  const b = rec.bounds || { width: 1100, height: 780 }
  const win = new BrowserWindow({
    ...b,
    minWidth: 320, minHeight: 240,
    title: rec.name,
    icon: fs.existsSync(p.png) ? p.png : undefined,
    backgroundColor: themeColors().page,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      session: state.ses,
      preload: path.join(__dirname, 'preload-tab.js'),
      sandbox: true,
      contextIsolation: true,
      spellcheck: true,
      plugins: true
    }
  })
  win.removeMenu()
  if (rec.maximized) win.maximize()
  if (process.platform === 'win32') {
    win.setAppDetails({
      appId: aumid(id),
      appIconPath: p.ico,
      appIconIndex: 0,
      relaunchCommand: [exePath(), ...launchArgs(id)].map(q).join(' '),
      relaunchDisplayName: rec.name
    })
  }
  openWins.set(id, win)
  const wc = win.webContents
  setupPageCommon(wc, { getWin: () => win, openTab: (url, o) => { state.openTab(url, { ...o, focus: true }) } })
  wc.on('context-menu', (e, params) => buildContextMenu(wc, params, { win, isApp: true }))
  wc.on('page-title-updated', (e, t) => { e.preventDefault(); win.setTitle(t && !t.includes(rec.name) ? `${t} – ${rec.name}` : (t || rec.name)) })
  wc.on('zoom-changed', (e, dir) => wc.setZoomFactor(Math.max(0.3, Math.min(4, wc.getZoomFactor() + (dir === 'in' ? 0.1 : -0.1)))))
  wc.on('before-input-event', (e, input) => {
    const a = keyAction(input)
    if (!a) return
    const nh = wc.navigationHistory
    const acts = {
      reload: () => wc.reload(), hardreload: () => wc.reloadIgnoringCache(),
      back: () => nh.canGoBack() && nh.goBack(), forward: () => nh.canGoForward() && nh.goForward(),
      zoomin: () => wc.setZoomFactor(Math.min(4, wc.getZoomFactor() + 0.1)),
      zoomout: () => wc.setZoomFactor(Math.max(0.3, wc.getZoomFactor() - 0.1)),
      zoomreset: () => wc.setZoomFactor(1),
      devtools: () => wc.toggleDevTools(), print: () => wc.print(),
      fullscreen: () => win.setFullScreen(!win.isFullScreen()),
      close: () => win.close(),
      home: () => wc.loadURL(rec.url),
      newtab: () => state.openTab(state.NEWTAB, { focus: true }),
      newwindow: () => state.openWindow()
    }
    if (acts[a]) { e.preventDefault(); acts[a]() }
  })
  try { state.extensions && state.extensions.addTab(wc, win) } catch {}
  win.once('ready-to-show', () => win.show())
  setTimeout(() => { if (!win.isDestroyed() && !win.isVisible()) win.show() }, 2500)
  win.on('close', () => {
    rec.maximized = win.isMaximized()
    rec.bounds = win.isMaximized() ? win.getNormalBounds() : win.getBounds()
    state.webapps.save()
  })
  win.on('closed', () => {
    openWins.delete(id)
    try { state.extensions && state.extensions.removeTab(wc) } catch {}
  })
  wc.loadURL(rec.url).catch(() => {})
  return win
}

function list() {
  return state.webapps.data.items.map(a => ({ id: a.id, name: a.name, url: a.url, icon: a.icon64, desktop: a.desktop, startmenu: a.startmenu, created: a.created }))
}

// Liegt Streifzug jetzt woanders (z. B. ZIP → Installer)? Dann alle Verknüpfungen neu schreiben.
function migrateShortcuts() {
  const exe = exePath()
  let changed = false
  for (const rec of state.webapps.data.items) {
    if (rec.exe === exe) continue
    try { removeShortcuts(rec); writeShortcuts(rec); rec.exe = exe; changed = true } catch (e) { console.error(e) }
  }
  if (changed) state.webapps.save()
}

module.exports = { migrateShortcuts, saveAsApp, createApp, launchApp, removeApp, updateApp, list, writeShortcuts, pendingDialogs }
