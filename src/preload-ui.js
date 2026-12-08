// Preload für die Browserleiste (lokale, vertrauenswürdige Oberfläche)
const { contextBridge, ipcRenderer } = require('electron')

try {
  const { injectBrowserAction } = require('electron-chrome-extensions/browser-action')
  injectBrowserAction() // stellt <browser-action-list> für Erweiterungs-Symbole bereit
} catch (e) {
  console.error('Erweiterungsleiste nicht verfügbar', e)
}

contextBridge.exposeInMainWorld('sz', {
  send: (cmd, ...args) => ipcRenderer.send('ui', cmd, ...args),
  invoke: (cmd, ...args) => ipcRenderer.invoke('ui-invoke', cmd, ...args),
  on: (channel, fn) => ipcRenderer.on(channel, (e, ...args) => fn(...args)),
  platform: process.platform
})
