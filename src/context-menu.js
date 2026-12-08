// Rechtsklick-Menü für Webseiten (Tabs und Web-App-Fenster)
const { Menu, clipboard, nativeImage } = require('electron')
const state = require('./state')

function buildContextMenu(wc, params, { win, isApp = false } = {}) {
  const t = []
  const sep = () => { if (t.length && t[t.length - 1].type !== 'separator') t.push({ type: 'separator' }) }

  // Rechtschreibung
  if (params.misspelledWord) {
    for (const s of params.dictionarySuggestions.slice(0, 5)) t.push({ label: s, click: () => wc.replaceMisspelling(s) })
    if (!params.dictionarySuggestions.length) t.push({ label: 'Keine Vorschläge', enabled: false })
    t.push({ label: 'Zum Wörterbuch hinzufügen', click: () => wc.session.addWordToSpellCheckerDictionary(params.misspelledWord) })
    sep()
  }

  if (params.linkURL) {
    t.push({ label: 'Link in neuem Tab öffnen', click: () => state.openTab(params.linkURL, { background: true, opener: wc }) })
    const prof = (() => { try { const bw = require('./browser-window').BrowserWin.fromWin(win); return bw ? bw.profile : 'normal' } catch { return 'normal' } })()
    if (!isApp) t.push({ label: 'Link in neuem Fenster öffnen', click: () => state.openWindow(params.linkURL, prof) })
    if (!isApp && prof !== 'private') t.push({ label: 'Link in privatem Fenster öffnen', click: () => state.openWindow(params.linkURL, 'private') })
    if (!isApp && prof !== 'tor') t.push({ label: 'Link in Tor-Fenster öffnen', click: () => state.openWindow(params.linkURL, 'tor') })
    else t.push({ label: 'Link im Browser öffnen', click: () => state.openTab(params.linkURL, { background: false }) })
    t.push({ label: 'Link speichern unter…', click: () => wc.downloadURL(params.linkURL) })
    t.push({ label: 'Linkadresse kopieren', click: () => clipboard.writeText(params.linkURL) })
    sep()
  }

  if (params.mediaType === 'image' && params.srcURL) {
    t.push({ label: 'Bild in neuem Tab öffnen', click: () => state.openTab(params.srcURL, { background: true, opener: wc }) })
    t.push({ label: 'Bild speichern unter…', click: () => wc.downloadURL(params.srcURL) })
    t.push({ label: 'Bild kopieren', click: () => wc.copyImageAt(params.x, params.y) })
    t.push({ label: 'Bildadresse kopieren', click: () => clipboard.writeText(params.srcURL) })
    sep()
  } else if ((params.mediaType === 'video' || params.mediaType === 'audio') && params.srcURL && !params.srcURL.startsWith('blob:')) {
    t.push({ label: 'Medium in neuem Tab öffnen', click: () => state.openTab(params.srcURL, { background: true }) })
    t.push({ label: 'Medium speichern unter…', click: () => wc.downloadURL(params.srcURL) })
    sep()
  }

  if (params.isEditable) {
    const f = params.editFlags
    t.push({ label: 'Rückgängig', accelerator: 'CmdOrCtrl+Z', enabled: f.canUndo, click: () => wc.undo() })
    t.push({ label: 'Wiederholen', accelerator: 'CmdOrCtrl+Y', enabled: f.canRedo, click: () => wc.redo() })
    sep()
    t.push({ label: 'Ausschneiden', accelerator: 'CmdOrCtrl+X', enabled: f.canCut, click: () => wc.cut() })
    t.push({ label: 'Kopieren', accelerator: 'CmdOrCtrl+C', enabled: f.canCopy, click: () => wc.copy() })
    t.push({ label: 'Einfügen', accelerator: 'CmdOrCtrl+V', enabled: f.canPaste, click: () => wc.paste() })
    t.push({ label: 'Als reinen Text einfügen', accelerator: 'CmdOrCtrl+Shift+V', enabled: f.canPaste, click: () => wc.pasteAndMatchStyle() })
    t.push({ label: 'Alles auswählen', accelerator: 'CmdOrCtrl+A', click: () => wc.selectAll() })
    sep()
  } else if (params.selectionText && params.selectionText.trim()) {
    const sel = params.selectionText.trim()
    const short = sel.length > 24 ? sel.slice(0, 24) + '…' : sel
    t.push({ label: 'Kopieren', accelerator: 'CmdOrCtrl+C', click: () => wc.copy() })
    const eng = state.SEARCH_ENGINES[state.settings.data.searchEngine] || state.SEARCH_ENGINES.google
    t.push({ label: `Mit ${eng.name} nach „${short}“ suchen`, click: () => state.openTab(state.searchUrl(sel), { background: false }) })
    sep()
  }

  if (!params.linkURL && params.mediaType === 'none' && !params.isEditable && !params.selectionText) {
    t.push({ label: 'Zurück', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() })
    t.push({ label: 'Vorwärts', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() })
    t.push({ label: 'Neu laden', click: () => wc.reload() })
    sep()
    if (!isApp && !(require('./browser-window').BrowserWin.fromWin(win) || {}).profile?.match(/private|tor/)) t.push({ label: 'Seite als App in der Taskleiste speichern…', click: () => state.saveAsApp && state.saveAsApp(wc) })
    else t.push({ label: 'Diese Seite im Browser öffnen', click: () => state.openTab(wc.getURL(), { focus: true }) })
    t.push({ label: 'Drucken…', click: () => wc.print() })
    t.push({ label: 'Seitenquelltext anzeigen', click: () => state.openTab('view-source:' + wc.getURL(), { background: false }) })
    sep()
  }

  // Einträge von Erweiterungen (chrome.contextMenus)
  try {
    const extItems = state.extensions ? state.extensions.getContextMenuItems(wc, params) : []
    if (extItems.length) { sep(); for (const it of extItems) t.push(it); sep() }
  } catch {}

  t.push({ label: 'Untersuchen', click: () => { wc.inspectElement(params.x, params.y); if (wc.isDevToolsOpened()) wc.devToolsWebContents?.focus() } })

  const menu = Menu.buildFromTemplate(t.filter((x, i, a) => !(x.type === 'separator' && (i === 0 || i === a.length - 1))))
  menu.popup({ window: win })
}

module.exports = { buildContextMenu }
