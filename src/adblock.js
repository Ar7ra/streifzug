// Werbe- und Trackerblocker (Ghostery-Engine mit EasyList & Co.)
const fs = require('fs')
const path = require('path')
const { app } = require('electron')
const state = require('./state')
const netfilter = require('./netfilter')

let blocker = null

async function init() {
  try {
    const { ElectronBlocker } = require('@ghostery/adblocker-electron')
    const fetch = require('cross-fetch')
    const cache = path.join(app.getPath('userData'), 'adblock-cache-full.bin')
    // Volle Liste: Werbung, Tracker, Cookie-Banner und andere Störer
    blocker = await ElectronBlocker.fromPrebuiltFull(fetch, {
      path: cache,
      read: fs.promises.readFile,
      write: fs.promises.writeFile
    })
    blocker.on('request-blocked', (req) => {
      const { tabOwner } = require('./browser-window')
      const id = req.tabId
      const w = tabOwner.get(id)
      if (!w) return
      const t = w.tabById(id)
      if (t) { t.blocked++; if (w.activeId === id) w.pushState() }
    })
    set()
  } catch (e) {
    console.error('Werbeblocker konnte nicht starten (offline?)', e.message)
  }
}

// Normale und private Fenster folgen „adblock“, das Tor-Fenster hat einen eigenen Schalter
function wanted(kind) {
  const s = state.settings.data
  return kind === 'tor' ? !!s.torAdblock : !!s.adblock
}
function set() {
  if (!blocker) return
  for (const [ses, ctx] of netfilter.contexts) netfilter.setBlocker(ses, blocker, wanted(ctx.kind))
}

function attach(ses) {
  const kind = netfilter.kindOf(ses)
  if (blocker && wanted(kind)) netfilter.setBlocker(ses, blocker, true)
}

// Ist eine Adresse als Werbung/Tracker bekannt? (für den Pop-up-Blocker)
function isAdUrl(url, sourceUrl) {
  if (!blocker) return false
  try {
    const { Request } = require('@ghostery/adblocker')
    return !!blocker.match(Request.fromRawDetails({ url, sourceUrl: sourceUrl || url, type: 'main_frame' })).match
  } catch { return false }
}

module.exports = { init, set, attach, isAdUrl }
