// Preload für Webseiten. Interne Seiten (streifzug://…) bekommen eine Schnittstelle,
// normale Seiten bekommen Pop-up-Blocker und Fingerprint-Schutz.
// (Sandbox-Preloads dürfen keine eigenen Dateien laden – deshalb steht alles in dieser Datei.)
const { contextBridge, ipcRenderer } = require('electron')

// Fingerprint-Schutz („Farbling“ wie bei Brave).
// Diese Funktion läuft in der Hauptwelt jeder Seite (und jedes iFrames), bevor deren Skripte starten.
// Canvas, WebGL und Audio liefern minimal veränderte Werte – pro Seite und Sitzung fest,
// damit wiederholtes Auslesen gleich bleibt (sonst wäre gerade das Rauschen auffällig).
// WICHTIG: Die Funktion wird als Text in die Seite übertragen – sie darf nichts von außen benutzen.
function fingerprintProtect(seed, opts) {
  'use strict'
  const W = window
  if (W.__szFp) return
  try { Object.defineProperty(W, '__szFp', { value: true }) } catch { return }

  // ---- kleine deterministische Zufallsfunktion ----
  const hash = (n) => {
    let h = (seed ^ Math.imul(n | 0, 0x9E3779B1)) >>> 0
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B) >>> 0
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35) >>> 0
    return (h ^ (h >>> 16)) >>> 0
  }

  // ---- Wrapper sollen wie eingebaute Funktionen aussehen ----
  const nativeNames = new WeakMap()
  const fnToString = Function.prototype.toString
  const patchedToString = function toString() {
    if (nativeNames.has(this)) return `function ${nativeNames.get(this)}() { [native code] }`
    return fnToString.call(this)
  }
  nativeNames.set(patchedToString, 'toString')
  const wrap = (proto, name, make) => {
    if (!proto) return
    const d = Object.getOwnPropertyDescriptor(proto, name)
    if (!d || typeof d.value !== 'function') return
    const orig = d.value
    const w = make(orig)
    nativeNames.set(w, name)
    try { Object.defineProperty(w, 'name', { value: name }) } catch {}
    try { Object.defineProperty(w, 'length', { value: orig.length }) } catch {}
    Object.defineProperty(proto, name, { ...d, value: w })
    return orig
  }
  const wrapGetter = (proto, name, make) => {
    if (!proto) return
    const d = Object.getOwnPropertyDescriptor(proto, name)
    if (!d || !d.get) return
    const g = make(d.get)
    nativeNames.set(g, 'get ' + name)
    Object.defineProperty(proto, name, { ...d, get: g })
  }

  function patchWindow(win) {
    try { if (win.__szFpDone) return; Object.defineProperty(win, '__szFpDone', { value: true }) } catch { return }
    try { win.Function.prototype.toString = patchedToString } catch {}

    // ---- Canvas: Pixel leicht verändern ----
    const noisePixels = (data, w, h) => {
      const n = w * h
      if (!n || n > 16e6) return
      for (let i = 0; i < n; i++) {
        const r = hash(i)
        if ((r & 0xff) < 6) { // ca. 2 % der Pixel, je ein Kanal um 1
          const ch = (r >>> 8) % 3
          const k = i * 4 + ch
          data[k] = data[k] ^ 1
        }
      }
    }
    const C2D = win.CanvasRenderingContext2D && win.CanvasRenderingContext2D.prototype
    const origGetImageData = C2D && C2D.getImageData
    wrap(C2D, 'getImageData', (orig) => function getImageData() {
      const img = orig.apply(this, arguments)
      try { noisePixels(img.data, img.width, img.height) } catch {}
      return img
    })
    // Kopie des Canvas mit Rauschen erzeugen (für toDataURL/toBlob)
    const noisyCopy = (canvas) => {
      const w = canvas.width, h = canvas.height
      if (!w || !h || w * h > 16e6) return null
      const doc = canvas.ownerDocument || win.document
      const c = doc.createElement('canvas')
      c.width = w; c.height = h
      const ctx = c.getContext('2d')
      ctx.drawImage(canvas, 0, 0)
      const img = origGetImageData.call(ctx, 0, 0, w, h) // wirft bei „tainted“ Canvas → Original nutzen
      noisePixels(img.data, w, h)
      ctx.putImageData(img, 0, 0)
      return c
    }
    const HC = win.HTMLCanvasElement && win.HTMLCanvasElement.prototype
    wrap(HC, 'toDataURL', (orig) => function toDataURL() {
      try { const c = noisyCopy(this); if (c) return orig.apply(c, arguments) } catch {}
      return orig.apply(this, arguments)
    })
    wrap(HC, 'toBlob', (orig) => function toBlob() {
      try { const c = noisyCopy(this); if (c) return orig.apply(c, arguments) } catch {}
      return orig.apply(this, arguments)
    })
    const OC = win.OffscreenCanvas && win.OffscreenCanvas.prototype
    wrap(OC, 'convertToBlob', (orig) => function convertToBlob() {
      try {
        const ctx = this.getContext && this.getContext('2d')
        if (ctx && origGetImageData) {
          const img = origGetImageData.call(ctx, 0, 0, this.width, this.height)
          noisePixels(img.data, this.width, this.height)
          const copy = new win.OffscreenCanvas(this.width, this.height)
          copy.getContext('2d').putImageData(img, 0, 0)
          return orig.apply(copy, arguments)
        }
      } catch {}
      return orig.apply(this, arguments)
    })

    // ---- WebGL: Pixel und Hardware-Namen ----
    for (const G of [win.WebGLRenderingContext, win.WebGL2RenderingContext]) {
      if (!G) continue
      const P = G.prototype
      wrap(P, 'readPixels', (orig) => function readPixels(x, y, w, h, format, type, pixels) {
        const r = orig.apply(this, arguments)
        try { if (pixels && pixels.length >= w * h * 4) noisePixels(pixels, w, h) } catch {}
        return r
      })
      wrap(P, 'getParameter', (orig) => function getParameter(p) {
        if (p === 0x9245) return 'Google Inc.' // UNMASKED_VENDOR_WEBGL
        if (p === 0x9246) return 'ANGLE (Generic GPU)' // UNMASKED_RENDERER_WEBGL
        return orig.apply(this, arguments)
      })
    }

    // ---- Audio: winziges Rauschen ----
    const touched = new WeakSet()
    const AB = win.AudioBuffer && win.AudioBuffer.prototype
    wrap(AB, 'getChannelData', (orig) => function getChannelData() {
      const d = orig.apply(this, arguments)
      try {
        if (!touched.has(d)) {
          touched.add(d)
          for (let i = 0; i < d.length; i += 97) d[i] = d[i] + ((hash(i) & 0xffff) / 0xffff - 0.5) * 2e-7
        }
      } catch {}
      return d
    })
    const AN = win.AnalyserNode && win.AnalyserNode.prototype
    wrap(AN, 'getFloatFrequencyData', (orig) => function getFloatFrequencyData(arr) {
      const r = orig.apply(this, arguments)
      try { for (let i = 0; i < arr.length; i += 7) arr[i] = arr[i] + ((hash(i + 7) & 0xff) / 0xff - 0.5) * 1e-4 } catch {}
      return r
    })

    // ---- Hardware-Angaben vereinheitlichen ----
    const NP = win.Navigator && win.Navigator.prototype
    const cores = opts.strict ? 4 : 2 + (hash(4242) % 7) // 2…8
    wrapGetter(NP, 'hardwareConcurrency', (orig) => function () { const real = orig.call(this); return Math.min(real || cores, cores) })
    if (opts.strict) {
      wrapGetter(NP, 'deviceMemory', () => function () { return 8 })
      const SP = win.Screen && win.Screen.prototype
      // Im Tor-Fenster: Bildschirm auf übliche Werte runden (wie der Tor Browser „Letterboxing“, nur einfacher)
      for (const [k, step] of [['width', 200], ['height', 100], ['availWidth', 200], ['availHeight', 100]]) {
        wrapGetter(SP, k, (orig) => function () { const v = orig.call(this); return Math.max(step, Math.floor(v / step) * step) })
      }
    }

    // ---- leere iFrames (about:blank) bekommen denselben Schutz ----
    const IF = win.HTMLIFrameElement && win.HTMLIFrameElement.prototype
    for (const prop of ['contentWindow', 'contentDocument']) {
      wrapGetter(IF, prop, (orig) => function () {
        const v = orig.call(this)
        try {
          const cw = prop === 'contentWindow' ? v : (v && v.defaultView)
          if (cw && cw !== win) patchWindow(cw)
        } catch {}
        return v
      })
    }
  }

  patchWindow(W)
}

// ---------- Pop-up-Blocker (läuft ebenfalls in der Hauptwelt) ----------
function popupBlock() {
  const orig = window.open
  let site = ''
  try { site = location.hostname.split('.').slice(-2).join('.') } catch {}
  const crossFrame = (() => { try { return window !== window.top && !window.top.location.href } catch { return window !== window.top } })()
  const report = (url) => { try { window.dispatchEvent(new CustomEvent('__sz_popup_blocked', { detail: String(url || '') })) } catch {} }
  const wrapped = function open(url, target, features) {
    const active = !navigator.userActivation || navigator.userActivation.isActive
    let targetSite = site
    try { targetSite = new URL(String(url || ''), location.href).hostname.split('.').slice(-2).join('.') } catch {}
    // Ohne Klick/Taste des Nutzers: blockieren (wie Chrome).
    // Aus fremden eingebetteten Rahmen (Werbe-iFrames) zu fremden Seiten: blockieren.
    if (!active || (crossFrame && targetSite !== site)) { report(url); return null }
    return orig.apply(this, arguments)
  }
  window.open = wrapped
  // Links mit target=_blank, die per Skript (ohne Klick) „angeklickt“ werden
  const origClick = HTMLAnchorElement.prototype.click
  HTMLAnchorElement.prototype.click = function click() {
    if (this.target && !/^_(self|top|parent)$/.test(this.target) && navigator.userActivation && !navigator.userActivation.isActive) { report(this.href); return }
    return origClick.apply(this, arguments)
  }
}

if (location.protocol === 'streifzug:') {
  contextBridge.exposeInMainWorld('sz', {
    invoke: (cmd, ...args) => ipcRenderer.invoke('page', cmd, ...args),
    on: (name, fn) => ipcRenderer.on('page-event', (e, n, data) => { if (n === name) fn(data) })
  })
} else if (/^https?:$/.test(location.protocol)) {
  // Regeln für diese Seite holen: { popups: erlaubt?, fp: { seed, strict } | null }
  let policy = { popups: true, fp: null }
  try { policy = ipcRenderer.sendSync('sz-page-policy') || policy } catch {}
  if (policy.fp) {
    try { contextBridge.executeInMainWorld({ func: fingerprintProtect, args: [policy.fp.seed, { strict: !!policy.fp.strict }] }) } catch (e) {}
  }
  if (!policy.popups) {
    window.addEventListener('__sz_popup_blocked', (e) => {
      try { ipcRenderer.send('sz-popup-blocked', String(e.detail || ''), location.href) } catch {}
    })
    try { contextBridge.executeInMainWorld({ func: popupBlock }) } catch (e) {}
  }
}
