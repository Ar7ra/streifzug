// Preload für Webseiten. Nur interne Seiten (streifzug://…) bekommen eine Schnittstelle.
const { contextBridge, ipcRenderer } = require('electron')

if (location.protocol === 'streifzug:') {
  contextBridge.exposeInMainWorld('sz', {
    invoke: (cmd, ...args) => ipcRenderer.invoke('page', cmd, ...args),
    on: (name, fn) => ipcRenderer.on('page-event', (e, n, data) => { if (n === name) fn(data) })
  })
}
