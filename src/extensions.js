// Erweiterungen: Chrome Web Store, .crx/.zip/.xpi-Dateien, entpackte Ordner, Firefox-Add-ons
const fs = require('fs')
const path = require('path')
const os = require('os')
const { app, session, dialog, net, shell } = require('electron')
const AdmZip = require('adm-zip')
const { ElectronChromeExtensions } = require('electron-chrome-extensions')
const { installChromeWebStore, uninstallExtension } = require('electron-chrome-web-store')
const state = require('./state')
const { slug, broadcastPages } = require('./util')

const POLYFILL_NAME = 'streifzug-browser-polyfill.js'

function api() { return state.ses.extensions || state.ses }
function userExtDir() { return path.join(app.getPath('userData'), 'UserExtensions') }
function webStoreDir() { return path.join(app.getPath('userData'), 'Extensions') }

async function init() {
  const { BrowserWin, moving } = require('./browser-window')
  const ses = state.ses
  ElectronChromeExtensions.handleCRXProtocol(session.defaultSession) // Symbole in der Leiste

  state.extensions = new ElectronChromeExtensions({
    session: ses,
    async createTab(details) {
      let w = details.windowId ? [...BrowserWin.all].find(b => b.win.id === details.windowId) : null
      w = w || BrowserWin.lastFocused() || new BrowserWin()
      const t = w.createTab(details.url || state.NEWTAB, { background: details.active === false })
      if (details.active !== false) w.win.focus()
      return [t.wc, w.win]
    },
    selectTab(wc) {
      // Wird von der Bibliothek auch beim bloßen Anlegen eines Tabs aufgerufen – dann ignorieren
      if (state.suppressSelect === wc.id) return
      const w = BrowserWin.ownerOf(wc)
      if (w && w.activeId !== wc.id) w.activate(wc.id)
    },
    removeTab(wc) {
      const w = BrowserWin.ownerOf(wc)
      if (w && !moving.has(wc.id) && w.tabById(wc.id)) w.closeTab(wc.id)
    },
    async createWindow(details) {
      const urls = Array.isArray(details.url) ? details.url : details.url ? [details.url] : [state.NEWTAB]
      const bounds = details.width && details.height ? { x: details.left ?? undefined, y: details.top ?? undefined, width: details.width, height: details.height } : undefined
      const bw = new BrowserWin({ urls, bounds })
      return bw.win
    },
    removeWindow(win) {
      const w = BrowserWin.fromWin(win)
      if (w) w.win.close()
    }
  })

  try {
    await installChromeWebStore({
      session: ses,
      extensionsPath: webStoreDir(),
      autoUpdate: true,
      async beforeInstall(d) {
        const parent = (BrowserWin.lastFocused() || {}).win
        const perms = [...(d.manifest.permissions || []), ...(d.manifest.host_permissions || [])].filter(p => typeof p === 'string')
        const r = await dialog.showMessageBox(parent, {
          type: 'question',
          buttons: ['Erweiterung hinzufügen', 'Abbrechen'],
          defaultId: 0, cancelId: 1,
          title: 'Erweiterung hinzufügen',
          message: `„${d.localizedName}“ hinzufügen?`,
          detail: perms.length ? 'Berechtigungen: ' + perms.slice(0, 12).join(', ') + (perms.length > 12 ? ' …' : '') : '',
          icon: d.icon && !d.icon.isEmpty() ? d.icon : undefined
        })
        if (r.response === 0) setTimeout(() => broadcastPages('extensions-changed'), 1500)
        return { action: r.response === 0 ? 'allow' : 'deny' }
      }
    })
  } catch (e) {
    console.error('Chrome Web Store konnte nicht eingerichtet werden', e)
  }

  // Selbst installierte Erweiterungen laden
  for (const it of state.userExtensions.data.items) {
    if (it.disabled) continue
    try {
      const ext = await load(it.dir)
      it.id = ext.id; it.error = null
    } catch (e) {
      it.error = e.message
      console.error('Erweiterung nicht geladen', it.dir, e.message)
    }
  }
  state.userExtensions.save()

  // Erster Start mit Ablage: bisher sichtbare Erweiterungen bleiben in der Leiste
  if (!Array.isArray(state.settings.data.pinnedExtensions)) {
    state.settings.data.pinnedExtensions = api().getAllExtensions().map(e => e.id)
    state.settings.save()
  }
  const known = new Set(api().getAllExtensions().map(e => e.id))
  state.knownExtensions = known
  const onLoaded = (e, ext) => {
    if (state.knownExtensions.has(ext.id)) return
    state.knownExtensions.add(ext.id)
    if (state.settings.data.newExtensionsPinned) setPinned(ext.id, true)
    else state.refreshAll && state.refreshAll()
  }
  ;(ses.extensions || ses).on('extension-loaded', onLoaded)
}

function setPinned(id, on) {
  const list = state.settings.data.pinnedExtensions || []
  const next = list.filter(x => x !== id)
  if (on) next.push(id)
  state.settings.data.pinnedExtensions = next
  state.settings.save()
  state.refreshAll && state.refreshAll()
  broadcastPages('extensions-changed')
}

async function load(dir) {
  try {
    return await api().loadExtension(dir, { allowFileAccess: true })
  } catch (e) {
    // MV2: webRequest braucht in Chromium eine dauerhafte Hintergrundseite
    if (/cannot be used with event pages/i.test(e.message)) {
      const f = path.join(dir, 'manifest.json')
      const m = readManifest(dir)
      if (m.background) { m.background.persistent = true; fs.writeFileSync(f, JSON.stringify(m, null, 2)) }
      return api().loadExtension(dir, { allowFileAccess: true })
    }
    throw e
  }
}

// ---------- Installation aus Datei / Ordner ----------
function stripCrx(buf) {
  if (buf.slice(0, 4).toString('latin1') !== 'Cr24') return buf
  const version = buf.readUInt32LE(4)
  if (version === 3) return buf.slice(12 + buf.readUInt32LE(8))
  if (version === 2) return buf.slice(16 + buf.readUInt32LE(8) + buf.readUInt32LE(12))
  throw new Error('Unbekanntes CRX-Format')
}

function findManifestRoot(dir) {
  if (fs.existsSync(path.join(dir, 'manifest.json'))) return dir
  const subs = fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory())
  for (const s of subs) if (fs.existsSync(path.join(dir, s.name, 'manifest.json'))) return path.join(dir, s.name)
  throw new Error('Keine manifest.json gefunden – ist das wirklich eine Erweiterung?')
}

function readManifest(root) {
  let txt = fs.readFileSync(path.join(root, 'manifest.json'), 'utf8').replace(/^﻿/, '')
  try { return JSON.parse(txt) } catch {
    // Manche Manifeste enthalten Kommentare
    txt = txt.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
    return JSON.parse(txt)
  }
}

function walk(dir, out = []) {
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name)
    if (d.isDirectory()) walk(p, out); else out.push(p)
  }
  return out
}

function injectPolyfillIntoHtml(file) {
  let html = fs.readFileSync(file, 'utf8')
  if (html.includes(POLYFILL_NAME)) return
  const tag = `<script src="/${POLYFILL_NAME}"></script>`
  if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, m => m + tag)
  else if (/<html[^>]*>/i.test(html)) html = html.replace(/<html[^>]*>/i, m => m + tag)
  else html = tag + html
  fs.writeFileSync(file, html)
}

// Firefox-Add-on so umbauen, dass Chromium es lädt
function convertFirefox(root, m, notes) {
  const poly = fs.readFileSync(path.join(__dirname, 'vendor', 'browser-polyfill.min.js'), 'utf8')
  const post = `
;(function () {
  try {
    var b = globalThis.browser, c = globalThis.chrome
    if (!b || !c) return
    // APIs, die Streifzug erst nachträglich bereitstellt, direkt durchreichen
    ;['contextMenus', 'action', 'browserAction', 'pageAction', 'notifications', 'webNavigation', 'windows', 'cookies', 'commands', 'scripting', 'alarms'].forEach(function (k) {
      var has; try { has = b[k] !== undefined } catch (e) { has = false }
      if (!has) Object.defineProperty(b, k, { configurable: true, enumerable: true, get: function () { return c[k] } })
    })
    // Firefox nennt Kontextmenüs "menus"
    if (!b.menus) Object.defineProperty(b, 'menus', { configurable: true, enumerable: true, get: function () { return b.contextMenus } })
    // Übersetzungsschlüssel wie in fixLocaleKeys umschreiben (a.b → a_b)
    if (c.i18n && c.i18n.getMessage) {
      var orig = c.i18n.getMessage.bind(c.i18n)
      var gm = function (name, subs) { return orig(String(name).replace(/[^A-Za-z0-9_]/g, '_'), subs) }
      var i18n = Object.create(c.i18n); i18n.getMessage = gm
      try { Object.defineProperty(b, 'i18n', { configurable: true, enumerable: true, value: i18n }) } catch (e) {}
      try { c.i18n.getMessage = gm } catch (e) {}
    }
  } catch (e) {}
})();
`
  fs.writeFileSync(path.join(root, POLYFILL_NAME), poly + post)

  const ff = m.browser_specific_settings || m.applications
  if (ff && ff.gecko && ff.gecko.id) notes.push(`Firefox-ID: ${ff.gecko.id}`)
  delete m.browser_specific_settings
  delete m.applications
  delete m.developer

  // Firefox-MV3 mit Hintergrund-Skripten → als MV2 laden (Chromium-MV3 kennt nur Service Worker)
  if (m.manifest_version === 3 && m.background && m.background.scripts && !m.background.service_worker) {
    m.manifest_version = 2
    if (m.action) { m.browser_action = m.action; delete m.action }
    if (m.host_permissions) { m.permissions = [...(m.permissions || []), ...m.host_permissions]; delete m.host_permissions }
    if (m.optional_host_permissions) { m.optional_permissions = [...(m.optional_permissions || []), ...m.optional_host_permissions]; delete m.optional_host_permissions }
    if (Array.isArray(m.web_accessible_resources) && typeof m.web_accessible_resources[0] === 'object') {
      m.web_accessible_resources = [...new Set(m.web_accessible_resources.flatMap(w => w.resources || []))]
    }
    if (m.content_security_policy && typeof m.content_security_policy === 'object') {
      m.content_security_policy = m.content_security_policy.extension_pages || undefined
    }
    m.background = { scripts: m.background.scripts, persistent: false }
    notes.push('Firefox-MV3-Add-on wurde für Chromium als MV2 eingerichtet.')
  }

  if (m.background) {
    if (m.background.scripts) m.background.scripts = [POLYFILL_NAME, ...m.background.scripts.filter(s => s !== POLYFILL_NAME)]
    if (m.background.service_worker && m.background.type !== 'module') {
      const sw = 'streifzug-sw.js'
      fs.writeFileSync(path.join(root, sw), `importScripts(${JSON.stringify(POLYFILL_NAME)}, ${JSON.stringify(m.background.service_worker)});\n`)
      m.background.service_worker = sw
    }
    delete m.background.preferred_environment
    const perms = [...(m.permissions || []), ...(m.optional_permissions || [])]
    if (m.manifest_version === 2 && m.background.scripts && perms.some(p => typeof p === 'string' && p.startsWith('webRequest'))) {
      m.background.persistent = true
    }
  }
  for (const cs of m.content_scripts || []) if (cs.js) cs.js = [POLYFILL_NAME, ...cs.js.filter(s => s !== POLYFILL_NAME)]
  for (const f of walk(root)) if (/\.html?$/i.test(f)) injectPolyfillIntoHtml(f)
  fixLocaleKeys(root, m, notes)
  // Firefox-eigene Techniken, die es in Chromium nicht gibt → ehrlich warnen
  try {
    const firefoxOnly = walk(root).filter(f => f.endsWith('.js') && !f.endsWith(POLYFILL_NAME))
      .some(f => /\b(exportFunction|cloneInto)\s*\(|\.wrappedJSObject\b/.test(fs.readFileSync(f, 'utf8')))
    if (firefoxOnly) notes.push('⚠ Nutzt Firefox-Sonderfunktionen (exportFunction/wrappedJSObject), die es in Chromium nicht gibt – das Add-on lädt, wird aber vermutlich nicht oder nur teilweise funktionieren.')
  } catch {}

  // Nur-Firefox-Funktionen
  if (m.page_action && !m.browser_action && !m.action) {
    if (m.manifest_version === 3) m.action = m.page_action; else m.browser_action = m.page_action
    delete m.page_action
  } else if (m.page_action) {
    // Chromium erlaubt nur EINEN Knopf pro Erweiterung – der Haupt-Knopf bleibt
    delete m.page_action
    notes.push('Zweiter Knopf in der Adressleiste (page_action) entfällt – Chromium erlaubt nur einen.')
  }
  // Weitere Nur-Firefox-Schlüssel, an denen Chromium scheitert
  delete m.theme
  delete m.theme_experiment
  delete m.experiment_apis
  delete m.user_scripts
  if (m.commands) for (const k of Object.keys(m.commands)) if (/_execute_(sidebar_action|page_action)/.test(k)) delete m.commands[k]
  for (const key of ['browser_action', 'action', 'options_ui']) if (m[key]) { delete m[key].browser_style; delete m[key].theme_icons; delete m[key].default_area }
  if (m.sidebar_action) { notes.push('Seitenleisten (sidebar_action) gibt es in Chromium nicht – dieser Teil fehlt.'); delete m.sidebar_action }
  if (m.permissions) m.permissions = m.permissions.map(p => p === 'menus' ? 'contextMenus' : p).filter(p => !['menus.overrideContext', 'theme', 'find', 'browserSettings', 'pkcs11', 'captivePortal', 'dns', 'geckoProfiler', 'proxy', 'userScripts'].includes(p))
  if (m.optional_permissions) m.optional_permissions = m.optional_permissions.map(p => p === 'menus' ? 'contextMenus' : p)
  if (m.chrome_settings_overrides) delete m.chrome_settings_overrides.search_provider
  fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(m, null, 2))
}

// Firefox erlaubt in Übersetzungsschlüsseln z. B. Punkte, Chromium nur [A-Za-z0-9_]
const badKey = (k) => /[^A-Za-z0-9_]/.test(k)
const fixKey = (k) => k.replace(/[^A-Za-z0-9_]/g, '_')
function fixLocaleKeys(root, m, notes) {
  const dir = path.join(root, '_locales')
  if (!fs.existsSync(dir)) return
  let changed = 0
  for (const loc of fs.readdirSync(dir)) {
    const f = path.join(dir, loc, 'messages.json')
    if (!fs.existsSync(f)) continue
    let j
    try { j = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')) } catch { continue }
    if (!Object.keys(j).some(badKey)) continue
    const out = {}
    for (const [k, v] of Object.entries(j)) { const nk = badKey(k) ? fixKey(k) : k; if (nk !== k) changed++; if (!(nk in out)) out[nk] = v }
    fs.writeFileSync(f, JSON.stringify(out, null, 1))
  }
  if (!changed) return
  // __MSG_a.b__ in Manifest, HTML und CSS anpassen
  const fixRefs = (s) => s.replace(/__MSG_([^_][^]*?)__/g, (all, k) => badKey(k) ? `__MSG_${fixKey(k)}__` : all)
  const ms = fixRefs(JSON.stringify(m))
  Object.keys(m).forEach(k => delete m[k]); Object.assign(m, JSON.parse(ms))
  for (const f of walk(root)) if (/\.(html?|css)$/i.test(f)) { const s = fs.readFileSync(f, 'utf8'); const t = fixRefs(s); if (t !== s) fs.writeFileSync(f, t) }
  notes.push(`${changed} Übersetzungsschlüssel für Chromium umbenannt.`)
}

async function installFromPath(file) {
  const stat = fs.statSync(file)
  const ext = stat.isDirectory() ? '' : path.extname(file).toLowerCase()
  fs.mkdirSync(userExtDir(), { recursive: true })
  const dest = path.join(userExtDir(), slug(path.basename(file, ext)) + '-' + Date.now().toString(36))
  if (stat.isDirectory()) fs.cpSync(file, dest, { recursive: true })
  else {
    const buf = stripCrx(fs.readFileSync(file))
    new AdmZip(buf).extractAllTo(dest, true)
  }
  let root
  try {
    root = findManifestRoot(dest)
    const m = readManifest(root)
    const notes = []
    const looksFirefox = ext === '.xpi' || !!(m.browser_specific_settings || m.applications)
    if (looksFirefox) convertFirefox(root, m, notes)
    const loaded = await load(root)
    const items = state.userExtensions.data.items
    // Gleiche Erweiterung schon da? Alte Version ersetzen
    for (const old of items.filter(i => i.name === loaded.name && i.dir !== root)) {
      try { api().removeExtension(old.id) } catch {}
      try { fs.rmSync(old.dir, { recursive: true, force: true }) } catch {}
    }
    state.userExtensions.data.items = items.filter(i => i.name !== loaded.name)
    state.userExtensions.data.items.push({ id: loaded.id, name: loaded.name, version: loaded.version, dir: root, source: looksFirefox ? 'firefox' : ext === '.crx' ? 'crx' : stat.isDirectory() ? 'ordner' : 'zip', installed: Date.now(), notes })
    state.userExtensions.save()
    broadcastPages('extensions-changed')
    return { ok: true, name: loaded.name, notes }
  } catch (e) {
    try { fs.rmSync(dest, { recursive: true, force: true }) } catch {}
    return { ok: false, error: e.message }
  }
}

// Firefox-Add-on per Link von addons.mozilla.org
async function installFromAmo(input) {
  input = (input || '').trim()
  let slugOrId = input
  const m = input.match(/addons\.mozilla\.org\/[^/]+\/firefox\/addon\/([^/?#]+)/i) || input.match(/addon\/([^/?#]+)/i)
  if (m) slugOrId = decodeURIComponent(m[1])
  if (!slugOrId) return { ok: false, error: 'Bitte einen Link von addons.mozilla.org angeben.' }
  try {
    const r = await net.fetch(`https://addons.mozilla.org/api/v5/addons/addon/${encodeURIComponent(slugOrId)}/`)
    if (!r.ok) throw new Error('Add-on nicht gefunden (' + r.status + ')')
    const info = await r.json()
    const fileUrl = info.current_version && info.current_version.file && info.current_version.file.url
    if (!fileUrl) throw new Error('Keine Download-Datei gefunden')
    const x = await net.fetch(fileUrl)
    if (!x.ok) throw new Error('Download fehlgeschlagen (' + x.status + ')')
    const tmp = path.join(os.tmpdir(), 'streifzug-' + Date.now() + '.xpi')
    fs.writeFileSync(tmp, Buffer.from(await x.arrayBuffer()))
    const res = await installFromPath(tmp)
    try { fs.unlinkSync(tmp) } catch {}
    return res
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

async function installFromChromeStoreId(input) {
  const m = (input || '').match(/[a-p]{32}/)
  if (!m) return { ok: false, error: 'Keine gültige Erweiterungs-ID gefunden.' }
  try {
    const { installExtension } = require('electron-chrome-web-store')
    await installExtension(m[0], { session: state.ses, extensionsPath: webStoreDir() })
    broadcastPages('extensions-changed')
    return { ok: true }
  } catch (e) { return { ok: false, error: e.message } }
}

// Heruntergeladene .crx/.xpi anbieten
async function offerInstall(file, parentWin) {
  const r = await dialog.showMessageBox(parentWin, {
    type: 'question', buttons: ['Installieren', 'Abbrechen'], defaultId: 0, cancelId: 1,
    title: 'Erweiterung installieren', message: `Erweiterung „${path.basename(file).replace(/^sz-\d+-/, '')}“ installieren?`,
    detail: 'Installiere nur Erweiterungen aus Quellen, denen du vertraust.'
  })
  if (r.response !== 0) return
  const res = await installFromPath(file)
  try { fs.unlinkSync(file) } catch {}
  dialog.showMessageBox(parentWin, res.ok
    ? { type: 'info', message: `„${res.name}“ wurde installiert.`, detail: (res.notes || []).join('\n') }
    : { type: 'error', message: 'Installation fehlgeschlagen', detail: res.error })
}

function iconDataUrl(ext) {
  try {
    const icons = ext.manifest.icons || {}
    const best = Object.keys(icons).map(Number).sort((a, b) => b - a).find(s => s <= 128) || Object.keys(icons)[0]
    if (!best) return null
    const p = path.join(ext.path, icons[best])
    const mime = p.endsWith('.svg') ? 'image/svg+xml' : 'image/png'
    return `data:${mime};base64,` + fs.readFileSync(p).toString('base64')
  } catch { return null }
}

function list() {
  const user = state.userExtensions.data.items
  const loaded = api().getAllExtensions()
  const res = loaded.map(e => {
    const u = user.find(i => i.id === e.id)
    const isStore = e.path.startsWith(webStoreDir())
    return {
      id: e.id, name: e.name, version: e.version, description: e.manifest.description || '',
      source: u ? u.source : isStore ? 'chrome-web-store' : 'sonstige',
      icon: iconDataUrl(e), notes: u ? u.notes || [] : [],
      options: !!(e.manifest.options_ui || e.manifest.options_page),
      mv: e.manifest.manifest_version, enabled: true,
      pinned: (state.settings.data.pinnedExtensions || []).includes(e.id)
    }
  })
  for (const u of user) if (!loaded.find(e => e.id === u.id)) {
    res.push({ id: u.id, name: u.name, version: u.version, source: u.source, enabled: false, error: u.error || (u.disabled ? null : 'Nicht geladen'), notes: u.notes || [], disabled: !!u.disabled })
  }
  return res
}

async function remove(id) {
  const user = state.userExtensions.data.items
  const u = user.find(i => i.id === id)
  try { api().removeExtension(id) } catch {}
  if (u) {
    try { fs.rmSync(u.dir, { recursive: true, force: true }) } catch {}
    state.userExtensions.data.items = user.filter(i => i !== u)
    state.userExtensions.save()
  } else {
    try { await uninstallExtension(id, { session: state.ses, extensionsPath: webStoreDir() }) } catch (e) { console.error(e) }
  }
  broadcastPages('extensions-changed')
  return true
}

async function setEnabled(id, on) {
  const u = state.userExtensions.data.items.find(i => i.id === id)
  if (!u) return false
  if (on) { u.disabled = false; try { const e = await load(u.dir); u.id = e.id; u.error = null } catch (err) { u.error = err.message } }
  else { u.disabled = true; try { api().removeExtension(id) } catch {} }
  state.userExtensions.save()
  broadcastPages('extensions-changed')
  return true
}

function optionsUrl(id) {
  const e = api().getExtension(id)
  if (!e) return null
  const p = (e.manifest.options_ui && e.manifest.options_ui.page) || e.manifest.options_page
  return p ? `chrome-extension://${id}/${p.replace(/^\//, '')}` : null
}

module.exports = { setPinned, init, installFromPath, installFromAmo, installFromChromeStoreId, offerInstall, list, remove, setEnabled, optionsUrl }
