const state = require('./state')
const { webContents } = require('electron')

const KNOWN_SCHEMES = /^(https?|file|streifzug|chrome-extension|chrome|about|data|view-source|mailto|blob):/i

function normalizeInput(text, engine) {
  text = (text || '').trim()
  if (!text) return null
  if (KNOWN_SCHEMES.test(text)) return text
  if (/\s/.test(text)) return state.searchUrl(text, engine)
  const local = /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\]|[\w-]+\.(local|lan|home|internal|ts\.net))(:\d+)?(\/.*)?$/i
  if (local.test(text) || /^[\w.-]+:\d{2,5}(\/.*)?$/.test(text)) return 'http://' + text
  if (/^[^\s/?#]+\.[a-z¡-￿]{2,}(:\d+)?([/?#].*)?$/i.test(text)) return 'https://' + text
  return state.searchUrl(text, engine)
}

function displayUrl(url) {
  if (!url) return ''
  if (url.startsWith(state.NEWTAB) || url === 'streifzug://neuer-tab' || /^streifzug:\/\/(privat|tor)\/?$/.test(url)) return ''
  if (url.startsWith('streifzug://fehler')) {
    try { return new URL(url).searchParams.get('url') || url } catch { return url }
  }
  return url
}

function realUrl(url) {
  // Bei Fehlerseiten die ursprüngliche Adresse liefern
  if (url && url.startsWith('streifzug://fehler')) {
    try { return new URL(url).searchParams.get('url') || url } catch {}
  }
  return url
}

function isBookmarked(url) {
  url = realUrl(url)
  return state.bookmarks.data.items.some(b => b.url === url)
}

function addHistory(url, title) {
  if (!url || !/^(https?|file):/.test(url)) return
  const items = state.history.data.items
  const last = items[items.length - 1]
  if (last && last.url === url) {
    last.title = title || last.title
    last.time = Date.now()
  } else {
    items.push({ url, title: title || url, time: Date.now() })
    if (items.length > 20000) items.splice(0, items.length - 20000)
  }
  state.history.save()
}

function updateHistoryTitle(url, title) {
  const items = state.history.data.items
  for (let i = items.length - 1; i >= Math.max(0, items.length - 30); i--) {
    if (items[i].url === url) { items[i].title = title; state.history.save(); return }
  }
}

// Ereignis an alle offenen internen Seiten (streifzug://…) senden
function broadcastPages(name, data) {
  for (const wc of webContents.getAllWebContents()) {
    try {
      if (!wc.isDestroyed() && wc.getURL().startsWith('streifzug://')) wc.send('page-event', name, data)
    } catch {}
  }
}

function originOf(url) {
  try { return new URL(url).origin } catch { return url }
}

function slug(s) {
  return (s || 'app').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'app'
}

// Dateiname nur mit sicheren Zeichen (für Verknüpfungen)
function safeFileName(s) {
  return (s || 'App').replace(/[<>:"/\\|?*\u0000-\u001f&#']/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'App'
}

module.exports = { normalizeInput, displayUrl, realUrl, isBookmarked, addHistory, updateHistoryTitle, broadcastPages, originOf, slug, safeFileName }
