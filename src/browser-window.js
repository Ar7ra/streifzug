// Browserfenster: eine Zeile mit Navigation, Adressleiste und Tabs; darunter die Seite
const path = require('path')
const { BaseWindow, WebContentsView, Menu, nativeTheme, screen, shell, clipboard, dialog } = require('electron')
const state = require('./state')
const { normalizeInput, displayUrl, realUrl, isBookmarked, addHistory, updateHistoryTitle, originOf } = require('./util')
const { buildContextMenu } = require('./context-menu')
const { keyAction } = require('./keys')

const BAR = 40 // Höhe der einen Leiste
const FINDBAR = 40 // Höhe der Suchleiste (Strg+F)
const isMac = process.platform === 'darwin'

const tabOwner = new Map() // webContents.id → BrowserWin
const moving = new Set() // Tabs, die gerade das Fenster wechseln

function themeColors(profile = 'normal') {
  const dark = nativeTheme.shouldUseDarkColors
  if (profile === 'private') return dark
    ? { color: '#2a2238', symbolColor: '#ece6f7', bg: '#2a2238', page: '#202124' }
    : { color: '#e7e0f3', symbolColor: '#2a2238', bg: '#e7e0f3', page: '#ffffff' }
  if (profile === 'tor') return dark
    ? { color: '#2b1835', symbolColor: '#f1e7f7', bg: '#2b1835', page: '#202124' }
    : { color: '#ead9f1', symbolColor: '#2b1835', bg: '#ead9f1', page: '#ffffff' }
  return dark
    ? { color: '#1d1e21', symbolColor: '#e8eaed', bg: '#1d1e21', page: '#202124' }
    : { color: '#e8eaee', symbolColor: '#1f2328', bg: '#e8eaee', page: '#ffffff' }
}

function overlayOpts(profile) {
  if (isMac) return undefined
  const c = themeColors(profile)
  return { color: c.color, symbolColor: c.symbolColor, height: BAR }
}

class BrowserWin {
  constructor({ bounds, maximized, urls, activeIndex, emptyStart, profile = 'normal' } = {}) {
    this.profile = profile
    this.ses = state.sessionFor(profile)
    const c = themeColors(profile)
    const wa = screen.getPrimaryDisplay().workArea
    const last = BrowserWin.lastFocused()
    const titles = { normal: 'Streifzug', private: 'Streifzug – Privat', tor: 'Streifzug – Tor' }
    let b = bounds
    if (!b) {
      const w = Math.min(1360, wa.width - 60), h = Math.min(880, wa.height - 60)
      b = { width: w, height: h, x: Math.round(wa.x + (wa.width - w) / 2), y: Math.round(wa.y + (wa.height - h) / 2) }
      if (last) { const lb = last.win.getBounds(); b.x = lb.x + 30; b.y = lb.y + 30 }
    }
    this.win = new BaseWindow({
      ...b,
      minWidth: 480,
      minHeight: 260,
      show: false,
      title: titles[profile],
      backgroundColor: c.bg,
      titleBarStyle: 'hidden',
      ...(isMac ? { trafficLightPosition: { x: 12, y: 13 } } : { titleBarOverlay: overlayOpts(profile) }),
      icon: path.join(__dirname, '..', 'build', 'icon.png')
    })
    this.tabs = []
    this.activeId = null
    this.findOpen = false
    this.expanded = false
    this.htmlFullscreen = false
    this.attachedView = null

    this.ui = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'preload-ui.js'),
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false
      }
    })
    this.ui.setBackgroundColor('#00000000')
    this.win.contentView.addChildView(this.ui)
    BrowserWin.byUi.set(this.ui.webContents.id, this)
    this.ui.webContents.loadFile(path.join(__dirname, 'ui', 'index.html'), { query: { platform: process.platform, profile } })
    this.ui.webContents.on('before-input-event', (e, input) => this.onKey(e, input, null))
    this.ui.webContents.once('did-finish-load', () => {
      this.pushState()
      if (maximized) this.win.maximize()
      this.win.show()
      if (!this.tabs.length || emptyStart) setTimeout(() => this.focusUrl(), 60)
    })

    this.win.on('resize', () => this.layout())
    this.win.on('maximize', () => this.layout())
    this.win.on('unmaximize', () => this.layout())
    this.win.on('enter-full-screen', () => { this.sendUi('fullscreen', true); this.layout() })
    this.win.on('leave-full-screen', () => { this.sendUi('fullscreen', false); this.layout() })
    this.win.on('focus', () => {
      BrowserWin.focusOrder = [this, ...BrowserWin.focusOrder.filter(w => w !== this)]
      const t = this.active()
      if (t && !this.expanded && !this.ui.webContents.isFocused()) t.wc.focus()
    })
    this.win.on('close', () => {
      const normals = [...BrowserWin.all].filter(w => w.profile === 'normal')
      if (!state.quitting && this.profile === 'normal' && normals.length === 1) state.saveSession && state.saveSession()
    })
    this.win.on('closed', () => {
      BrowserWin.all.delete(this)
      BrowserWin.focusOrder = BrowserWin.focusOrder.filter(w => w !== this)
      BrowserWin.byUi.delete(this.ui.webContents.id)
      for (const t of this.tabs) this.destroyTab(t)
      this.tabs = []
      try { this.ui.webContents.close() } catch {}
      state.profileClosed && state.profileClosed(this.profile)
    })

    BrowserWin.all.add(this)
    BrowserWin.focusOrder.unshift(this)

    if (urls && urls.length) {
      urls.forEach((u, i) => this.createTab(u, { background: i !== (activeIndex || 0), lazy: i !== (activeIndex || 0) }))
    }
    this.layout()
  }

  // ---------- Hilfen ----------
  static lastFocused(profile) { return BrowserWin.focusOrder.find(w => !w.win.isDestroyed() && (!profile || w.profile === profile)) || null }
  newtabUrl() { return this.profile === 'tor' ? 'streifzug://tor/' : this.profile === 'private' ? 'streifzug://privat/' : state.NEWTAB }
  extOk() { return this.profile === 'normal' && state.extensions }
  static fromWin(win) { for (const w of BrowserWin.all) if (w.win === win) return w; return null }
  static ownerOf(wc) { return tabOwner.get(wc.id) || null }
  active() { return this.tabs.find(t => t.id === this.activeId) || null }
  tabById(id) { return this.tabs.find(t => t.id === id) || null }
  sendUi(ch, ...args) { if (!this.ui.webContents.isDestroyed()) this.ui.webContents.send(ch, ...args) }
  focusUrl(prefix) { this.urlFocusUntil = Date.now() + 800; this.ui.webContents.focus(); this.sendUi('focus-url', prefix) }

  layout() {
    if (this.win.isDestroyed()) return
    const [w, h] = this.win.getContentSize()
    const top = this.htmlFullscreen ? 0 : BAR + (this.findOpen ? FINDBAR : 0)
    const t = this.active()
    if (t) t.view.setBounds({ x: 0, y: top, width: w, height: Math.max(0, h - top) })
    this.ui.setBounds({ x: 0, y: 0, width: w, height: this.htmlFullscreen ? 0 : (this.expanded ? h : top) })
  }

  setExpanded(on) {
    this.expanded = !!on
    this.layout()
    if (on) this.ui.webContents.focus()
  }

  // ---------- Tabs ----------
  createTab(url, { background = false, index, opener, lazy = false, existing } = {}) {
    let tab = existing
    if (!tab) {
      const view = new WebContentsView({
        webPreferences: {
          session: this.ses,
          preload: path.join(__dirname, 'preload-tab.js'),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          spellcheck: this.profile !== 'tor',
          nodeIntegrationInSubFrames: true, // nur damit der Pop-up-Blocker auch in iFrames sitzt (kein Node!)
          scrollBounce: true,
          plugins: true // eingebauter PDF-Betrachter
        }
      })
      view.setBackgroundColor(themeColors(this.profile).page)
      tab = {
        id: view.webContents.id,
        view,
        wc: view.webContents,
        title: 'Neuer Tab',
        favicon: null,
        loading: false,
        audible: false,
        crashed: false,
        blocked: 0,
        pendingUrl: url || this.newtabUrl(),
        lazy
      }
      tab.title = lazy ? (url || 'Neuer Tab') : 'Neuer Tab'
      setupTabContents(tab)
    }
    tabOwner.set(tab.id, this)

    let i = this.tabs.length
    if (typeof index === 'number') i = Math.max(0, Math.min(index, this.tabs.length))
    else if (opener) {
      // Wie Chrome: neben dem öffnenden Tab einsortieren
      const oi = this.tabs.findIndex(t => t.wc === opener)
      if (oi >= 0) { i = oi + 1; while (i < this.tabs.length && this.tabs[i].openerId === opener.id) i++ }
      tab.openerId = opener.id
    }
    this.tabs.splice(i, 0, tab)
    if (this.extOk()) {
      state.suppressSelect = tab.id
      try { state.extensions.addTab(tab.wc, this.win) } finally { state.suppressSelect = null }
      // Der Bibliothek wieder den wirklich aktiven Tab mitteilen
      const cur = this.active()
      if (background && cur && cur !== tab) { try { state.extensions.selectTab(cur.wc) } catch {} }
    }

    if (!existing && !lazy) tab.wc.loadURL(tab.pendingUrl).catch(() => {})
    if (!background || !this.activeId) this.activate(tab.id)
    else this.pushState()
    return tab
  }

  activate(id) {
    const t = this.tabById(id)
    if (!t) return
    const prev = this.active()
    if (prev && prev !== t && prev.view === this.attachedView) {
      this.win.contentView.removeChildView(prev.view)
      this.attachedView = null
    }
    this.activeId = id
    if (t.lazy) {
      t.lazy = false
      t.wc.loadURL(t.pendingUrl).catch(() => {})
    }
    if (this.attachedView !== t.view) {
      this.win.contentView.addChildView(t.view, 0) // unter der Leiste
      this.attachedView = t.view
    }
    this.layout()
    if (!this.expanded) t.wc.focus()
    this.extOk() && state.extensions.selectTab(t.wc)
    if (this.findOpen) this.closeFind()
    this.pushState()
  }

  closeTab(id, { keepWindow = false } = {}) {
    const i = this.tabs.findIndex(t => t.id === id)
    if (i < 0) return
    const t = this.tabs[i]
    const url = realUrl(t.wc.isDestroyed() ? t.pendingUrl : (t.wc.getURL() || t.pendingUrl))
    if (url && !url.startsWith(state.NEWTAB)) {
      state.closedTabs.push({ url, title: t.title, profile: this.profile })
      if (state.closedTabs.length > 30) state.closedTabs.shift()
    }
    this.tabs.splice(i, 1)
    if (this.activeId === id) {
      // Wie Chrome: zum Öffner zurück, sonst rechts, sonst links
      const opener = this.tabs.find(x => x.id === t.openerId)
      const next = opener || this.tabs[i] || this.tabs[i - 1]
      this.activeId = null
      if (this.attachedView === t.view) { this.win.contentView.removeChildView(t.view); this.attachedView = null }
      if (next) this.activate(next.id)
    }
    this.destroyTab(t)
    if (!this.tabs.length && !keepWindow) this.win.close()
    else this.pushState()
  }

  destroyTab(t) {
    tabOwner.delete(t.id)
    try { this.extOk() && state.extensions.removeTab(t.wc) } catch {}
    try { if (!t.wc.isDestroyed()) t.wc.close() } catch {}
  }

  // Tab ohne Zerstören herausnehmen (zum Verschieben in ein anderes Fenster)
  takeTab(id) {
    const i = this.tabs.findIndex(t => t.id === id)
    if (i < 0) return null
    const t = this.tabs[i]
    moving.add(t.id)
    try { this.extOk() && state.extensions.removeTab(t.wc) } catch {}
    moving.delete(t.id)
    this.tabs.splice(i, 1)
    if (this.attachedView === t.view) { this.win.contentView.removeChildView(t.view); this.attachedView = null }
    if (this.activeId === id) {
      this.activeId = null
      const next = this.tabs[i] || this.tabs[i - 1]
      if (next) this.activate(next.id)
    }
    if (!this.tabs.length) setImmediate(() => this.win.close())
    else this.pushState()
    return t
  }

  reorder(id, newIndex) {
    const i = this.tabs.findIndex(t => t.id === id)
    if (i < 0) return
    const [t] = this.tabs.splice(i, 1)
    this.tabs.splice(Math.max(0, Math.min(newIndex, this.tabs.length)), 0, t)
    t.openerId = null
    this.pushState()
  }

  // Tab aus der Leiste gezogen: in anderes Fenster einsortieren oder neues Fenster öffnen
  detach(id, sx, sy) {
    const t = this.tabById(id)
    if (!t) return
    // Über der Tableiste eines anderen Fensters losgelassen?
    for (const other of BrowserWin.all) {
      if (other === this || other.profile !== this.profile || other.win.isMinimized()) continue
      const cb = other.win.getContentBounds()
      if (sx >= cb.x && sx <= cb.x + cb.width && sy >= cb.y - 6 && sy <= cb.y + BAR + 14) {
        const taken = this.takeTab(id)
        if (!taken) return
        other.createTab(null, { existing: taken, background: false })
        other.win.focus()
        return
      }
    }
    if (this.tabs.length === 1) {
      // Einziger Tab: einfach das Fenster mitnehmen
      const b = this.win.getBounds()
      this.win.setBounds({ x: Math.round(sx - 160), y: Math.round(sy - 18), width: b.width, height: b.height })
      return
    }
    const b = this.win.getBounds()
    const taken = this.takeTab(id)
    if (!taken) return
    const nw = new BrowserWin({ profile: this.profile, bounds: { x: Math.round(sx - 160), y: Math.round(sy - 18), width: b.width, height: b.height } })
    nw.createTab(null, { existing: taken })
  }

  // ---------- Navigation ----------
  navigate(text, { newTab = false } = {}) {
    const url = normalizeInput(text, this.profile === 'tor' ? 'duckduckgo' : undefined)
    if (!url) return
    if (newTab) return this.createTab(url)
    const t = this.active()
    if (!t) return this.createTab(url)
    t.lazy = false
    t.wc.loadURL(url).catch(() => {})
    t.wc.focus()
  }

  reload(hard = false) {
    const t = this.active(); if (!t) return
    const url = t.wc.getURL()
    if (url.startsWith('streifzug://fehler') || t.crashed) { t.crashed = false; t.wc.loadURL(realUrl(url) || t.pendingUrl); return }
    hard ? t.wc.reloadIgnoringCache() : t.wc.reload()
  }

  zoom(dir) {
    const t = this.active(); if (!t) return
    const steps = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]
    const cur = t.wc.getZoomFactor()
    let f = 1
    if (dir > 0) f = steps.find(s => s > cur + 0.001) || 5
    else if (dir < 0) f = [...steps].reverse().find(s => s < cur - 0.001) || 0.25
    t.wc.setZoomFactor(f)
    this.pushState()
  }

  toggleBookmark() {
    const t = this.active(); if (!t) return
    const url = realUrl(t.wc.getURL())
    if (!url || url.startsWith('streifzug://neuer-tab')) return
    const items = state.bookmarks.data.items
    const i = items.findIndex(b => b.url === url)
    if (i >= 0) items.splice(i, 1)
    else items.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), url, title: t.title || url, favicon: t.favicon, added: Date.now() })
    state.bookmarks.save()
    state.refreshAll()
    require('./util').broadcastPages('bookmarks-changed')
  }

  openFind() {
    this.findOpen = true
    this.layout()
    this.sendUi('find-open')
    this.pushState()
  }
  closeFind() {
    if (!this.findOpen) return
    this.findOpen = false
    const t = this.active()
    if (t) { try { t.wc.stopFindInPage('keepSelection') } catch {} }
    this.layout()
    this.sendUi('find-close')
    this.pushState()
    if (t) t.wc.focus()
  }

  // ---------- Menüs ----------
  showMainMenu(x, y) {
    const t = this.active()
    const bm = state.bookmarks.data.items
    const apps = state.webapps.data.items
    const zoomPct = t ? Math.round(t.wc.getZoomFactor() * 100) : 100
    const up = require('./updater').getStatus()
    const tpl = [
      ...(up.phase === 'ready' ? [{ label: `Neu starten und auf ${up.version} aktualisieren`, click: () => require('./updater').installNow() }, { type: 'separator' }] : []),
      { label: 'Neuer Tab', accelerator: 'CmdOrCtrl+T', click: () => this.createTab() },
      { label: 'Neues Fenster', accelerator: 'CmdOrCtrl+N', click: () => state.openWindow() },
      { label: 'Neues privates Fenster', accelerator: 'CmdOrCtrl+Shift+N', click: () => state.openWindow(null, 'private') },
      { label: 'Neues Tor-Fenster', accelerator: 'Alt+Shift+N', click: () => state.openWindow(null, 'tor') },
      ...(this.profile === 'tor' ? [{ label: 'Neue Identität (alles schließen, neue Tor-Kanäle)', click: () => state.torNewIdentity() }] : []),
      { label: 'Geschlossenen Tab wiederherstellen', accelerator: 'CmdOrCtrl+Shift+T', enabled: state.closedTabs.some(c => c.profile === this.profile), click: () => this.reopenClosed() },
      { type: 'separator' },
      {
        label: 'Lesezeichen', submenu: [
          { label: isBookmarked(t && t.wc.getURL()) ? 'Lesezeichen entfernen' : 'Diese Seite als Lesezeichen', accelerator: 'CmdOrCtrl+D', click: () => this.toggleBookmark() },
          { label: 'Lesezeichen verwalten', accelerator: 'CmdOrCtrl+Shift+O', click: () => this.openInternal('lesezeichen') },
          ...(bm.length ? [{ type: 'separator' }] : []),
          ...bm.slice(-25).reverse().map(b => ({ label: (b.title || b.url).slice(0, 60), click: () => this.navigate(b.url) }))
        ]
      },
      {
        label: 'Web-Apps', submenu: [
          { label: 'Diese Seite als App in der Taskleiste speichern…', enabled: !!(t && this.profile === 'normal' && /^https?:/.test(t.wc.getURL())), click: () => t && state.saveAsApp(t.wc) },
          { label: 'Web-Apps verwalten', click: () => this.openInternal('apps') },
          ...(apps.length ? [{ type: 'separator' }] : []),
          ...apps.map(a => ({ label: a.name, click: () => state.launchApp(a.id) }))
        ]
      },
      { label: 'Verlauf', accelerator: 'CmdOrCtrl+H', click: () => this.openInternal('verlauf') },
      { label: 'Downloads', accelerator: 'CmdOrCtrl+J', click: () => this.openInternal('downloads') },
      { label: 'Erweiterungen', click: () => this.openInternal('erweiterungen') },
      { type: 'separator' },
      {
        label: `Zoom (${zoomPct} %)`, submenu: [
          { label: 'Vergrößern', accelerator: 'CmdOrCtrl+Plus', click: () => this.zoom(1) },
          { label: 'Verkleinern', accelerator: 'CmdOrCtrl+-', click: () => this.zoom(-1) },
          { label: 'Zurücksetzen (100 %)', accelerator: 'CmdOrCtrl+0', click: () => this.zoom(0) },
          { type: 'separator' },
          { label: 'Vollbild', accelerator: 'F11', click: () => this.win.setFullScreen(!this.win.isFullScreen()) }
        ]
      },
      ...(this.profile !== 'tor' && t && /^https?:/.test(t.wc.getURL()) ? (() => {
        let host = ''
        try { host = new URL(t.wc.getURL()).hostname.replace(/^www\./, '') } catch {}
        const S = state.settings.data
        const off = S.fingerprintProtect === false || (S.fpExceptions || []).some(d => host === d || host.endsWith('.' + d))
        return [{
          label: `Fingerprint-Schutz auf ${host}`, type: 'checkbox', checked: !off, enabled: S.fingerprintProtect !== false,
          click: () => {
            S.fpExceptions = off ? S.fpExceptions.filter(d => !(host === d || host.endsWith('.' + d))) : [...(S.fpExceptions || []), host]
            state.settings.save(); t.wc.reload()
          }
        }]
      })() : []),
      { label: 'Auf Seite suchen…', accelerator: 'CmdOrCtrl+F', click: () => this.openFind() },
      { label: 'Drucken…', accelerator: 'CmdOrCtrl+P', enabled: !!t, click: () => t && t.wc.print() },
      { label: 'Seite speichern unter…', accelerator: 'CmdOrCtrl+S', enabled: !!t, click: () => state.savePage(t.wc, this.win) },
      {
        label: 'Weitere Tools', submenu: [
          { label: 'Entwicklertools', accelerator: 'F12', enabled: !!t, click: () => t && t.wc.toggleDevTools() },
          { label: 'Seitenquelltext', accelerator: 'CmdOrCtrl+U', enabled: !!t, click: () => t && this.createTab('view-source:' + realUrl(t.wc.getURL()), { opener: t.wc }) },
          { label: 'Task-Manager (Prozesse neu laden)', click: () => this.tabs.forEach(x => x.crashed && x.wc.reload()) },
          { type: 'separator' },
          { label: 'Browserdaten löschen…', click: () => this.openInternal('einstellungen', 'daten') }
        ]
      },
      { type: 'separator' },
      { label: 'Datenschutz & Sicherheit', click: () => this.openInternal('datenschutz') },
      { label: 'Einstellungen', click: () => this.openInternal('einstellungen') },
      { label: 'Beenden', accelerator: 'CmdOrCtrl+Shift+Q', click: () => require('electron').app.quit() }
    ]
    Menu.buildFromTemplate(tpl).popup({ window: this.win, x: Math.round(x), y: Math.round(y) })
  }

  showTabMenu(id, x, y) {
    const t = this.tabById(id); if (!t) return
    const i = this.tabs.indexOf(t)
    const tpl = [
      { label: 'Neuer Tab rechts', click: () => this.createTab(null, { index: i + 1 }) },
      { type: 'separator' },
      { label: 'Neu laden', click: () => { this.activate(id); this.reload() } },
      { label: 'Duplizieren', click: () => this.createTab(realUrl(t.wc.getURL()), { index: i + 1 }) },
      { label: t.wc.isAudioMuted() ? 'Ton für Tab einschalten' : 'Tab stummschalten', click: () => { t.wc.setAudioMuted(!t.wc.isAudioMuted()); this.pushState() } },
      { label: 'Adresse kopieren', click: () => clipboard.writeText(realUrl(t.wc.getURL())) },
      { label: 'In neues Fenster verschieben', enabled: this.tabs.length > 1, click: () => { const tk = this.takeTab(id); const nw = new BrowserWin({ profile: this.profile }); nw.createTab(null, { existing: tk }) } },
      { label: 'Als App in der Taskleiste speichern…', enabled: this.profile === 'normal' && /^https?:/.test(t.wc.getURL()), click: () => state.saveAsApp(t.wc) },
      { type: 'separator' },
      { label: 'Tab schließen', accelerator: 'CmdOrCtrl+W', click: () => this.closeTab(id) },
      { label: 'Andere Tabs schließen', enabled: this.tabs.length > 1, click: () => this.tabs.filter(x => x.id !== id).forEach(x => this.closeTab(x.id)) },
      { label: 'Tabs rechts davon schließen', enabled: i < this.tabs.length - 1, click: () => this.tabs.slice(i + 1).forEach(x => this.closeTab(x.id)) }
    ]
    Menu.buildFromTemplate(tpl).popup({ window: this.win, x: Math.round(x), y: Math.round(y) })
  }

  showExtMenu(id, x, y) {
    const ext = require('./extensions')
    const info = ext.list().find(e => e.id === id)
    if (!info) return
    const pinned = (state.settings.data.pinnedExtensions || []).includes(id)
    Menu.buildFromTemplate([
      { label: info.name, enabled: false },
      { type: 'separator' },
      { label: pinned ? 'In die Ablage verschieben' : 'An die Leiste anheften', click: () => ext.setPinned(id, !pinned) },
      { label: 'Optionen', enabled: !!info.options, click: () => { const u = ext.optionsUrl(id); if (u) this.createTab(u) } },
      { label: 'Erweiterung entfernen…', click: async () => {
        const r = await dialog.showMessageBox(this.win, { type: 'question', buttons: ['Entfernen', 'Abbrechen'], defaultId: 1, cancelId: 1, message: `„${info.name}“ entfernen?` })
        if (r.response === 0) { await ext.remove(id); this.pushState() }
      } },
      { type: 'separator' },
      { label: 'Erweiterungen verwalten', click: () => this.openInternal('erweiterungen') }
    ]).popup({ window: this.win, x: Math.round(x), y: Math.round(y) })
  }

  openInternal(page, hash) {
    const url = `streifzug://${page}/` + (hash ? '#' + hash : '')
    // Vorhandenen Tab wiederverwenden
    const ex = this.tabs.find(t => !t.wc.isDestroyed() && t.wc.getURL().startsWith(`streifzug://${page}/`))
    if (ex) { this.activate(ex.id); if (hash) ex.wc.loadURL(url); return }
    const a = this.active()
    if (a && (a.wc.getURL() === state.NEWTAB || a.wc.getURL() === '')) a.wc.loadURL(url)
    else this.createTab(url)
  }

  reopenClosed() {
    // Nur Tabs aus demselben Fenstertyp – nie einen Tor-Tab im normalen Fenster wieder öffnen
    for (let i = state.closedTabs.length - 1; i >= 0; i--) {
      if (state.closedTabs[i].profile === this.profile) { const [c] = state.closedTabs.splice(i, 1); this.createTab(c.url); return }
    }
  }

  // ---------- Tasten ----------
  onKey(e, input, tab) {
    const a = keyAction(input)
    if (!a) return
    if (a === 'escape') {
      if (this.findOpen) { this.closeFind(); e.preventDefault() }
      else if (tab && tab.loading) tab.wc.stop()
      return
    }
    // Strg+F/Strg+L usw. nicht abfangen, wenn die Leiste selbst ein Eingabefeld hat? Doch – sie gehören dem Browser.
    e.preventDefault()
    this.runAction(a)
  }

  runAction(a) {
    const t = this.active()
    switch (a) {
      case 'newtab': this.createTab(); this.focusUrl(); break
      case 'newwindow': state.openWindow(); break
      case 'newprivate': state.openWindow(null, 'private'); break
      case 'newtor': state.openWindow(null, 'tor'); break
      case 'close': if (t) this.closeTab(t.id); break
      case 'reopen': this.reopenClosed(); break
      case 'next': case 'prev': {
        if (this.tabs.length < 2 || !t) break
        const i = this.tabs.indexOf(t)
        const n = (i + (a === 'next' ? 1 : -1) + this.tabs.length) % this.tabs.length
        this.activate(this.tabs[n].id); break
      }
      case 'focusurl': this.focusUrl(); break
      case 'focussearch': this.focusUrl('?'); break
      case 'reload': this.reload(); break
      case 'hardreload': this.reload(true); break
      case 'back': t && t.wc.navigationHistory.canGoBack() && t.wc.navigationHistory.goBack(); break
      case 'forward': t && t.wc.navigationHistory.canGoForward() && t.wc.navigationHistory.goForward(); break
      case 'home': this.navigate(this.profile === 'normal' ? (state.settings.data.homepage || state.NEWTAB) : this.newtabUrl()); break
      case 'find': this.openFind(); break
      case 'findnext': case 'findprev': if (this.findOpen) this.sendUi('find-step', a === 'findnext' ? 1 : -1); else this.openFind(); break
      case 'bookmark': this.toggleBookmark(); break
      case 'history': this.openInternal('verlauf'); break
      case 'downloads': this.openInternal('downloads'); break
      case 'bookmarks': this.openInternal('lesezeichen'); break
      case 'searchtabs': this.focusUrl('%'); break
      case 'zoomin': this.zoom(1); break
      case 'zoomout': this.zoom(-1); break
      case 'zoomreset': this.zoom(0); break
      case 'fullscreen': this.win.setFullScreen(!this.win.isFullScreen()); break
      case 'devtools': t && t.wc.toggleDevTools(); break
      case 'print': t && t.wc.print(); break
      case 'source': t && this.createTab('view-source:' + realUrl(t.wc.getURL()), { opener: t.wc }); break
      case 'savepage': t && state.savePage(t.wc, this.win); break
      default:
        if (a.startsWith('tab')) {
          const n = +a.slice(3)
          const target = n === 9 ? this.tabs[this.tabs.length - 1] : this.tabs[n - 1]
          if (target) this.activate(target.id)
        }
    }
  }

  // ---------- Zustand an die Leiste ----------
  pushState() {
    if (this._pending) return
    this._pending = setImmediate(() => {
      this._pending = null
      if (this.win.isDestroyed()) return
      const t = this.active()
      const url = t && !t.wc.isDestroyed() ? (t.lazy ? t.pendingUrl : t.wc.getURL()) : ''
      const shown = displayUrl(url || (t && t.pendingUrl) || '')
      this.sendUi('state', {
        tabs: this.tabs.map(x => ({
          id: x.id, title: x.title, favicon: x.favicon, loading: x.loading,
          audible: x.audible, muted: !x.wc.isDestroyed() && x.wc.isAudioMuted(), crashed: x.crashed
        })),
        activeId: this.activeId,
        url: shown,
        secure: url.startsWith('https://'),
        internal: url.startsWith('streifzug://') && !url.startsWith('streifzug://fehler'),
        canBack: !!(t && !t.wc.isDestroyed() && t.wc.navigationHistory.canGoBack()),
        canForward: !!(t && !t.wc.isDestroyed() && t.wc.navigationHistory.canGoForward()),
        loading: !!(t && t.loading),
        bookmarked: isBookmarked(url),
        canInstall: this.profile === 'normal' && /^https?:/.test(url || ''),
        profile: this.profile,
        tor: this.profile === 'tor' ? require('./tor').getStatus() : null,
        zoom: t && !t.wc.isDestroyed() ? Math.round(t.wc.getZoomFactor() * 100) : 100,
        blocked: t ? t.blocked : 0,
        popups: t && t.popups ? t.popups.length : 0,
        findOpen: this.findOpen,
        homeButton: state.settings.data.homeButton,
        urlWidth: state.settings.data.urlWidth,
        accent: state.settings.data.accent,
        pinnedExt: state.settings.data.pinnedExtensions || [],
        updateReady: require('./updater').getStatus().phase === 'ready',
        downloads: state.downloadSummary ? state.downloadSummary() : null
      })
      if (t) this.win.setTitle((t.title || 'Neuer Tab') + { normal: ' – Streifzug', private: ' – Streifzug (privat)', tor: ' – Streifzug (Tor)' }[this.profile])
    })
  }

  applyTheme() {
    if (!isMac) { try { this.win.setTitleBarOverlay(overlayOpts(this.profile)) } catch {} }
    this.win.setBackgroundColor(themeColors(this.profile).bg)
  }

  serialize() {
    return {
      bounds: this.win.isMaximized() || this.win.isFullScreen() ? (this.win.getNormalBounds ? this.win.getNormalBounds() : this.win.getBounds()) : this.win.getBounds(),
      maximized: this.win.isMaximized(),
      urls: this.tabs.map(t => realUrl(t.lazy || t.wc.isDestroyed() ? t.pendingUrl : (t.wc.getURL() || t.pendingUrl))).filter(Boolean),
      activeIndex: Math.max(0, this.tabs.findIndex(t => t.id === this.activeId))
    }
  }
}
BrowserWin.all = new Set()
BrowserWin.focusOrder = []
BrowserWin.byUi = new Map()

// ---------- Ereignisse einer Tab-Seite ----------
function setupTabContents(tab) {
  const wc = tab.wc
  const owner = () => tabOwner.get(tab.id)
  const update = () => { const o = owner(); if (o) o.pushState() }

  setupPageCommon(wc, {
    getWin: () => owner() && owner().win,
    openTab: (url, opts) => { const o = owner(); if (o) o.createTab(url, { ...opts, opener: wc }) },
    profile: () => (owner() ? owner().profile : 'normal')
  })

  const normal = () => { const o = owner(); return o && o.profile === 'normal' }
  wc.on('page-title-updated', (e, title) => {
    tab.title = title
    if (normal()) updateHistoryTitle(wc.getURL(), title)
    update()
  })
  // Symbol über die Sitzung des Tabs laden (Proxy/Tor!) und als data-URL weitergeben – die Leiste lädt nichts aus dem Netz
  wc.on('page-favicon-updated', async (e, favs) => {
    const src = favs && favs[0]
    if (!src) return
    const data = await fetchFavicon(wc.session, src)
    if (!wc.isDestroyed()) { tab.favicon = data; update() }
  })
  wc.on('did-start-loading', () => { tab.loading = true; update() })
  wc.on('did-stop-loading', () => { tab.loading = false; update() })
  wc.on('did-start-navigation', (d) => {
    if (d.isMainFrame && !d.isSameDocument) { tab.blocked = 0; tab.popups = []; if (!d.url.startsWith('streifzug://fehler')) tab.favicon = null; tab.pendingUrl = d.url }
  })
  wc.on('did-navigate', (e, url) => {
    tab.crashed = false
    tab.pendingUrl = realUrl(url)
    if (url.startsWith('streifzug://')) {
      const host = url.slice(12).split(/[/?#]/)[0]
      tab.title = { 'neuer-tab': 'Neuer Tab', privat: 'Privater Tab', tor: 'Tor', datenschutz: 'Datenschutz & Sicherheit', einstellungen: 'Einstellungen', lesezeichen: 'Lesezeichen', verlauf: 'Verlauf', downloads: 'Downloads', erweiterungen: 'Erweiterungen', apps: 'Web-Apps', fehler: 'Seite nicht erreichbar' }[host] || tab.title
    }
    if (normal()) addHistory(url, tab.title)
    update()
  })
  wc.on('did-navigate-in-page', (e, url, isMain) => { if (isMain) { tab.pendingUrl = url; if (normal()) addHistory(url, tab.title); update() } })
  wc.on('audio-state-changed', (e) => { tab.audible = e.audible; update() })
  wc.on('zoom-changed', (e, dir) => { const o = owner(); if (o && o.active() === tab) o.zoom(dir === 'in' ? 1 : -1) })
  wc.on('enter-html-full-screen', () => { const o = owner(); if (o) { o.htmlFullscreen = true; o.layout() } })
  wc.on('leave-html-full-screen', () => { const o = owner(); if (o) { o.htmlFullscreen = false; o.layout() } })
  wc.on('found-in-page', (e, r) => { const o = owner(); if (o) o.sendUi('find-result', r) })
  wc.on('render-process-gone', (e, d) => {
    if (d.reason === 'clean-exit') return
    tab.crashed = true; tab.loading = false
    tab.title = 'Absturz: ' + (tab.title || '')
    update()
  })
  wc.on('before-input-event', (e, input) => { const o = owner(); if (o) o.onKey(e, input, tab) })
  wc.on('context-menu', (e, params) => { const o = owner(); if (o) buildContextMenu(wc, params, { win: o.win }) })
  wc.on('focus', () => {
    const o = owner(); if (!o) return
    // Frisch geladene Seiten sollen der Adressleiste den Fokus nicht wegnehmen
    if (o.urlFocusUntil > Date.now() && o.active() === tab) { o.ui.webContents.focus(); return }
    if (o.expanded) o.sendUi('page-focused')
  })
  wc.on('destroyed', () => {
    const o = owner()
    if (o && !moving.has(tab.id) && o.tabs.includes(tab)) { o.tabs.splice(o.tabs.indexOf(tab), 1); if (o.activeId === tab.id) { o.activeId = null; const n = o.tabs[0]; if (n) o.activate(n.id) } o.pushState() }
  })
}

// Gemeinsam für Tabs und Web-App-Fenster: Popups, Fehlerseiten, Downloads von Links
function setupPageCommon(wc, { getWin, openTab, profile = () => 'normal' }) {
  wc.setWindowOpenHandler((d) => {
    const url = d.url
    if (url.startsWith('devtools://')) return { action: 'allow' }
    // Echte Popups (z. B. Anmeldung mit Google) als kleines Fenster mit window.opener
    if (d.disposition === 'new-window' && d.features && /(width|height|popup)/i.test(d.features)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          backgroundColor: themeColors().page,
          webPreferences: { sandbox: true, contextIsolation: true }
        }
      }
    }
    // Pop-up-Blocker: bekannte Werbe-/Tracker-Adressen nie öffnen
    if (popupBlockedFor(wc) && require('./adblock').isAdUrl(url, wc.getURL())) {
      notePopup(wc, url)
      return { action: 'deny' }
    }
    const background = d.disposition === 'background-tab'
    if (d.disposition === 'new-window' && d.features === '') { state.openWindow(url, profile()); return { action: 'deny' } }
    openTab(url, { background })
    return { action: 'deny' }
  })
  wc.on('did-create-window', (child) => {
    child.webContents.on('context-menu', (e, params) => buildContextMenu(child.webContents, params, { win: child, isApp: true }))
    setupPageCommon(child.webContents, { getWin: () => child, openTab: (u, o) => state.openTab(u, o) })
  })
  wc.on('did-fail-load', (e, code, desc, url, isMain) => {
    if (!isMain || code === -3 || code === 0) return // -3 = abgebrochen
    if (url.startsWith('streifzug://')) return
    // Von HTTP auf HTTPS hochgestuft und gescheitert? Dann auf der Fehlerseite „unsicher öffnen“ anbieten
    const { upgraded } = require('./netfilter')
    let insecure = ''
    const orig = upgraded.get(wc.id)
    try { if (orig && new URL(orig).hostname === new URL(url).hostname && url.startsWith('https:')) insecure = '&insecure=' + encodeURIComponent(orig) } catch {}
    const err = `streifzug://fehler/?code=${code}&desc=${encodeURIComponent(desc)}&url=${encodeURIComponent(url)}${insecure}&profile=${profile()}`
    wc.loadURL(err).catch(() => {})
  })
  wc.on('will-prevent-unload', (e) => {
    const win = getWin()
    const r = dialog.showMessageBoxSync(win, {
      type: 'question', buttons: ['Verlassen', 'Bleiben'], defaultId: 1, cancelId: 1,
      title: 'Seite verlassen?', message: 'Diese Seite verlassen?', detail: 'Möglicherweise werden deine Änderungen nicht gespeichert.'
    })
    if (r === 0) e.preventDefault()
  })
}

function popupBlockedFor(wc) {
  const s = state.settings.data
  if (s.popupBlock === false) return false
  let host = ''
  try { host = new URL(wc.getURL()).hostname } catch {}
  return !(s.popupAllow || []).some(d => host === d || host.endsWith('.' + d))
}
function notePopup(wc, url) {
  const w = tabOwner.get(wc.id)
  if (!w) return
  const t = w.tabById(wc.id)
  if (!t) return
  t.popups = t.popups || []
  if (url && !t.popups.includes(url)) t.popups.push(url)
  if (t.popups.length > 15) t.popups.shift()
  if (!url && !t.popups.length) t.popups.push('')
  w.pushState()
}

const favCache = new Map()
async function fetchFavicon(ses, src) {
  if (!src) return null
  if (src.startsWith('data:')) return src.length < 200000 ? src : null
  const key = (require('./netfilter').kindOf(ses) || '') + '|' + src
  if (favCache.has(key)) return favCache.get(key)
  let out = null
  try {
    const ctrl = new AbortController()
    const tm = setTimeout(() => ctrl.abort(), 6000)
    const r = await ses.fetch(src, { signal: ctrl.signal })
    clearTimeout(tm)
    if (r.ok) {
      const buf = Buffer.from(await r.arrayBuffer())
      let type = (r.headers.get('content-type') || '').split(';')[0]
      if (!type.startsWith('image/')) type = /\.svg/i.test(src) ? 'image/svg+xml' : /\.ico/i.test(src) ? 'image/x-icon' : 'image/png'
      if (buf.length && buf.length < 150000) out = `data:${type};base64,${buf.toString('base64')}`
    }
  } catch {}
  if (favCache.size > 500) favCache.clear()
  favCache.set(key, out)
  return out
}

module.exports = { popupBlockedFor, notePopup, fetchFavicon, BrowserWin, setupPageCommon, themeColors, BAR, tabOwner, moving }
