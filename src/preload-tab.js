// Preload für Webseiten. Interne Seiten (streifzug://…) bekommen eine Schnittstelle,
// normale Seiten bekommen den Pop-up-Blocker.
const { contextBridge, ipcRenderer } = require('electron')

if (location.protocol === 'streifzug:') {
  contextBridge.exposeInMainWorld('sz', {
    invoke: (cmd, ...args) => ipcRenderer.invoke('page', cmd, ...args),
    on: (name, fn) => ipcRenderer.on('page-event', (e, n, data) => { if (n === name) fn(data) })
  })
} else if (/^https?:$/.test(location.protocol)) {
  // Darf diese Seite Pop-ups öffnen? (Einstellung + Ausnahmeliste, entschieden im Hauptprozess)
  let allowed = true
  try { allowed = ipcRenderer.sendSync('sz-popup-policy') } catch {}
  if (!allowed) {
    // Meldungen aus der Seite (Hauptwelt) kommen per DOM-Ereignis herüber
    window.addEventListener('__sz_popup_blocked', (e) => {
      try { ipcRenderer.send('sz-popup-blocked', String(e.detail || ''), location.href) } catch {}
    })
    try {
      contextBridge.executeInMainWorld({
        func: () => {
          const orig = window.open
          let site = ''
          try { site = location.hostname.split('.').slice(-2).join('.') } catch {}
          const crossFrame = (() => { try { return window !== window.top && !window.top.location.href } catch { return window !== window.top } })()
          const report = (url) => { try { window.dispatchEvent(new CustomEvent('__sz_popup_blocked', { detail: String(url || '') })) } catch {} }
          const wrapped = function (url, target, features) {
            const active = !navigator.userActivation || navigator.userActivation.isActive
            let targetSite = site
            try { targetSite = new URL(String(url || ''), location.href).hostname.split('.').slice(-2).join('.') } catch {}
            // Ohne Klick/Taste des Nutzers: blockieren (wie Chrome).
            // Aus fremden eingebetteten Rahmen (Werbe-iFrames) zu fremden Seiten: blockieren.
            if (!active || (crossFrame && targetSite !== site)) { report(url); return null }
            return orig.apply(this, arguments)
          }
          try { Object.defineProperty(wrapped, 'toString', { value: () => 'function open() { [native code] }' }) } catch {}
          window.open = wrapped
          // Links mit target=_blank, die per Skript (ohne Klick) „angeklickt“ werden
          const origClick = HTMLAnchorElement.prototype.click
          HTMLAnchorElement.prototype.click = function () {
            if (this.target && this.target !== '_self' && this.target !== '_top' && this.target !== '_parent' && navigator.userActivation && !navigator.userActivation.isActive) { report(this.href); return }
            return origClick.apply(this, arguments)
          }
        }
      })
    } catch (e) { /* ältere Electron-Versionen: kein Blocker in diesem Rahmen */ }
  }
}
