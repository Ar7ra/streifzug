// Automatische Updates über GitHub-Releases (electron-updater).
// Lädt im Hintergrund nur die geänderten Teile (Blockmap) und installiert beim Beenden.
const fs = require('fs')
const path = require('path')
const { app } = require('electron')
const state = require('./state')
const util = require('./util')

const status = { phase: 'idle', version: null, progress: 0, message: '', lastCheck: null, supported: false }
let updater = null

function supported() {
  if (!app.isPackaged) return 'Entwicklungsmodus'
  if (process.platform === 'win32') {
    // Nur die installierte Version (NSIS) kann sich selbst ersetzen – nicht die ZIP-Fassung
    const dir = path.dirname(process.execPath)
    if (!fs.readdirSync(dir).some(f => /^Uninstall .*\.exe$/i.test(f))) return 'zip'
    return true
  }
  if (process.platform === 'linux') return process.env.APPIMAGE ? true : 'paket'
  return 'system'
}

function set(patch) {
  Object.assign(status, patch)
  util.broadcastPages('update-status', { ...status })
  state.refreshAll && state.refreshAll()
}

function init() {
  const sup = supported()
  status.supported = sup === true
  if (sup !== true) {
    set({ phase: 'unsupported', message: {
      Entwicklungsmodus: 'Im Entwicklungsmodus gibt es keine Updates.',
      zip: 'Die ZIP-Version kann sich nicht selbst aktualisieren. Installiere Streifzug einmal mit dem Installer – danach geht alles automatisch.',
      paket: 'Diese Linux-Fassung wird über den Paketmanager aktualisiert.',
      system: 'Auf diesem System gibt es keine automatischen Updates.'
    }[sup] })
    return
  }
  try {
    updater = require('electron-updater').autoUpdater
  } catch (e) { set({ phase: 'error', message: e.message }); return }
  updater.autoDownload = true
  updater.autoInstallOnAppQuit = true
  updater.allowPrerelease = false
  updater.logger = { info: () => {}, warn: (m) => console.warn('[update]', m), error: (m) => console.error('[update]', m), debug: () => {} }
  updater.on('checking-for-update', () => set({ phase: 'checking', message: 'Suche nach Updates …', lastCheck: Date.now() }))
  updater.on('update-not-available', () => set({ phase: 'current', message: `Streifzug ${app.getVersion()} ist aktuell.` }))
  updater.on('update-available', (i) => set({ phase: 'downloading', version: i.version, progress: 0, message: `Version ${i.version} wird geladen …` }))
  updater.on('download-progress', (p) => set({ progress: Math.round(p.percent || 0), message: `Version ${status.version} wird geladen … ${Math.round(p.percent || 0)} %` }))
  updater.on('update-downloaded', (i) => set({ phase: 'ready', version: i.version, progress: 100, message: `Version ${i.version} ist bereit und wird beim nächsten Schließen installiert.` }))
  updater.on('error', (e) => set({ phase: 'error', message: 'Update fehlgeschlagen: ' + (e && e.message ? e.message.split('\n')[0] : e) }))
  setTimeout(check, 8000)
  setInterval(check, 4 * 60 * 60 * 1000)
}

function check(force = false) {
  if (!updater || (!force && !state.settings.data.autoUpdate)) return
  if (status.phase === 'downloading' || status.phase === 'ready') return
  updater.checkForUpdates().catch(() => {})
}

function installNow() {
  if (updater && status.phase === 'ready') {
    state.quitting = true
    state.saveSession && state.saveSession()
    updater.quitAndInstall(true, true) // leise installieren, danach neu starten
  }
}

function getStatus() { return { ...status, current: app.getVersion(), chrome: process.versions.chrome, auto: state.settings.data.autoUpdate } }

module.exports = { init, check, installNow, getStatus }
