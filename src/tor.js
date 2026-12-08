// Tor: Programm besorgen (mit Signaturprüfung), starten, Verbindungsstatus, neue Identität
const fs = require('fs')
const path = require('path')
const os = require('os')
const netNode = require('net')
const { spawn, execFileSync } = require('child_process')
const { app, net } = require('electron')
const state = require('./state')
const util = require('./util')

// Signaturschlüssel der Tor-Browser-Entwickler (siehe https://support.torproject.org/tbb/how-to-verify-signature/)
const TOR_SIGNING_FPR = 'EF6E286DDA85EA2A4BA7DE684E2C6E8793298290'
const FALLBACK_VERSION = '16.0.4'

const status = { phase: 'off', progress: 0, message: 'Tor ist aus.', version: null, source: null }
let proc = null
let socksPort = null
let controlPort = null
let startPromise = null
let readyWaiters = []
let generation = 0 // jeder Start/Stopp zählt hoch; alte Ereignisse werden ignoriert

function root() { return path.join(app.getPath('userData'), 'tor') }
function exeName() { return process.platform === 'win32' ? 'tor.exe' : 'tor' }
function bundledExe() { return path.join(root(), 'bundle', 'tor', exeName()) }
function platformTag() {
  if (process.platform === 'win32') return 'windows-x86_64'
  if (process.platform === 'linux') return 'linux-x86_64'
  return null
}

function candidates() {
  const c = []
  if (state.settings.data.torPath) c.push(state.settings.data.torPath)
  c.push(bundledExe())
  if (process.platform === 'win32') {
    const home = os.homedir()
    for (const base of [path.join(home, 'Desktop'), path.join(home, 'OneDrive', 'Desktop'), path.join(home, 'OneDrive', 'Desktop'), process.env.LOCALAPPDATA || '', process.env.ProgramFiles || '']) {
      if (base) c.push(path.join(base, 'Tor Browser', 'Browser', 'TorBrowser', 'Tor', 'tor.exe'))
    }
  } else {
    c.push('/usr/bin/tor', '/usr/local/bin/tor', '/usr/sbin/tor')
  }
  return c
}
function findTor() { return candidates().find(p => { try { return p && fs.statSync(p).isFile() } catch { return false } }) || null }

function setStatus(patch) {
  Object.assign(status, patch)
  const { BrowserWin } = require('./browser-window')
  for (const w of BrowserWin.all) if (w.profile === 'tor') { w.sendUi('tor-status', { ...status }); w.pushState() }
  util.broadcastPages('tor-status', { ...status })
}

// Solange Tor nicht bereit ist, zeigt der Proxy ins Leere: nichts geht am Tor vorbei ins Netz.
function proxyConfig() {
  if (status.phase === 'ready' && socksPort) return { proxyRules: `socks5://127.0.0.1:${socksPort}`, proxyBypassRules: '<-loopback>' }
  return { proxyRules: 'socks5://127.0.0.1:9', proxyBypassRules: '<-loopback>' }
}
async function applyProxy() {
  try {
    const ses = state.sessionFor('tor')
    await ses.setProxy(proxyConfig())
    await ses.closeAllConnections()
  } catch (e) { console.error(e) }
}

// ---------- Herunterladen und prüfen ----------
async function fetchBuffer(url, onProgress) {
  const r = await net.fetch(url)
  if (!r.ok) throw new Error(`${r.status} bei ${url}`)
  const total = +r.headers.get('content-length') || 0
  if (!r.body || !onProgress) return Buffer.from(await r.arrayBuffer())
  const reader = r.body.getReader()
  const chunks = []
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(Buffer.from(value)); got += value.length
    onProgress(got, total)
  }
  return Buffer.concat(chunks)
}

async function latestVersion(tag) {
  try {
    const r = await net.fetch(`https://aus1.torproject.org/torbrowser/update_3/release/download-${tag}.json`)
    if (r.ok) { const j = await r.json(); if (j.version && /^[\d.]+$/.test(j.version)) return j.version }
  } catch {}
  return FALLBACK_VERSION
}

async function signingKey() {
  const openpgp = require('openpgp')
  const sources = [
    `https://keys.openpgp.org/vks/v1/by-fingerprint/${TOR_SIGNING_FPR}`,
    `https://keyserver.ubuntu.com/pks/lookup?op=get&options=mr&search=0x${TOR_SIGNING_FPR}`
  ]
  for (const src of sources) {
    try {
      const txt = (await fetchBuffer(src)).toString('utf8')
      const key = await openpgp.readKey({ armoredKey: txt })
      // Nur der fest eingetragene Schlüssel zählt – egal, was der Schlüsselserver liefert
      if (key.getFingerprint().toUpperCase() === TOR_SIGNING_FPR) return key
    } catch (e) { console.warn('Schlüsselquelle fehlgeschlagen', src, e.message) }
  }
  throw new Error('Der Signaturschlüssel des Tor-Projekts konnte nicht geladen werden.')
}

async function verifySignature(data, armoredSignature) {
  const openpgp = require('openpgp')
  const key = await signingKey()
  const signature = await openpgp.readSignature({ armoredSignature })
  const message = await openpgp.createMessage({ binary: data })
  const res = await openpgp.verify({ message, signature, verificationKeys: key, format: 'binary', expectSigned: true })
  await res.signatures[0].verified // wirft, wenn die Signatur nicht stimmt
  return true
}

async function download() {
  const tag = platformTag()
  if (!tag) throw new Error('Für dieses System kann Streifzug Tor nicht automatisch laden. Bitte Tor installieren und den Pfad in den Einstellungen angeben.')
  setStatus({ phase: 'downloading', progress: 0, message: 'Tor wird heruntergeladen …' })
  const v = await latestVersion(tag)
  const file = `tor-expert-bundle-${tag}-${v}.tar.gz`
  const bases = [`https://dist.torproject.org/torbrowser/${v}/`, `https://archive.torproject.org/tor-package-archive/torbrowser/${v}/`]
  let data = null, asc = null, lastErr = null
  for (const base of bases) {
    try {
      data = await fetchBuffer(base + file, (got, total) => setStatus({ progress: total ? Math.round(got / total * 100) : 0, message: `Tor wird heruntergeladen … ${(got / 1048576).toFixed(1).replace('.', ',')} MB` }))
      asc = (await fetchBuffer(base + file + '.asc')).toString('utf8')
      break
    } catch (e) { lastErr = e; data = null }
  }
  if (!data) throw new Error('Download fehlgeschlagen: ' + (lastErr && lastErr.message))
  setStatus({ phase: 'verifying', progress: 100, message: 'Signatur des Tor-Projekts wird geprüft …' })
  try { await verifySignature(data, asc) } catch (e) {
    throw new Error('Die Signatur von Tor ist ungültig – die Datei wurde verworfen. (' + e.message + ')')
  }
  // Entpacken
  const dest = path.join(root(), 'bundle')
  fs.rmSync(dest, { recursive: true, force: true })
  fs.mkdirSync(dest, { recursive: true })
  const tmp = path.join(os.tmpdir(), file)
  fs.writeFileSync(tmp, data)
  await require('tar').x({ file: tmp, cwd: dest })
  fs.unlinkSync(tmp)
  if (process.platform !== 'win32') try { fs.chmodSync(bundledExe(), 0o755) } catch {}
  fs.writeFileSync(path.join(dest, 'VERSION'), v)
  setStatus({ version: v })
}

// ---------- Starten ----------
function freePort() {
  return new Promise((res, rej) => {
    const s = netNode.createServer()
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)) })
    s.on('error', rej)
  })
}

const STEP_DE = {
  starting: 'Tor startet', conn_pt: 'Verbindung wird aufgebaut', conn: 'Verbinde mit einem Tor-Knoten', conn_done: 'Mit Tor-Knoten verbunden',
  handshake: 'Verbindung wird abgesichert', handshake_done: 'Verbindung abgesichert', onehop_create: 'Verzeichnis wird angefragt',
  requesting_status: 'Netzwerkstatus wird geladen', loading_status: 'Netzwerkstatus wird geladen', loading_keys: 'Schlüssel werden geladen',
  requesting_descriptors: 'Knoteninformationen werden geladen', loading_descriptors: 'Knoteninformationen werden geladen',
  enough_dirinfo: 'Genug Netzwerkinformationen', ap_conn: 'Verbindung für Daten wird aufgebaut', ap_conn_done: 'Datenverbindung steht',
  ap_handshake: 'Datenverbindung wird abgesichert', ap_handshake_done: 'Datenverbindung abgesichert', circuit_create: 'Tor-Kanal wird aufgebaut', done: 'Verbunden'
}

function start() {
  if (startPromise && (status.phase === 'ready' || status.phase === 'connecting' || status.phase === 'downloading' || status.phase === 'verifying')) return startPromise
  const gen = ++generation
  startPromise = (async () => {
    let exe = findTor()
    if (!exe) { await download(); exe = findTor() }
    if (!exe) throw new Error('Tor wurde nicht gefunden.')
    setStatus({ phase: 'connecting', progress: 0, message: 'Tor startet …', source: exe === bundledExe() ? 'mitgeliefert' : exe })
    try { const vf = path.join(root(), 'bundle', 'VERSION'); if (fs.existsSync(vf)) status.version = fs.readFileSync(vf, 'utf8').trim() } catch {}
    socksPort = await freePort()
    controlPort = await freePort()
    const dataDir = path.join(root(), 'data')
    fs.mkdirSync(dataDir, { recursive: true })
    const exeDir = path.dirname(exe)
    const args = [
      '-f', path.join(root(), 'kein-torrc'), '--ignore-missing-torrc',
      '--SocksPort', `127.0.0.1:${socksPort}`,
      '--ControlPort', `127.0.0.1:${controlPort}`,
      '--CookieAuthentication', '1',
      '--DataDirectory', dataDir,
      '--ClientOnly', '1',
      '--AvoidDiskWrites', '1',
      '--Log', 'notice stdout'
    ]
    for (const [opt, f] of [['--GeoIPFile', 'geoip'], ['--GeoIPv6File', 'geoip6']]) {
      const p = path.join(exeDir, '..', 'data', f)
      if (fs.existsSync(p)) args.push(opt, p)
    }
    const env = { ...process.env }
    if (process.platform === 'linux') env.LD_LIBRARY_PATH = exeDir + (env.LD_LIBRARY_PATH ? ':' + env.LD_LIBRARY_PATH : '')
    proc = spawn(exe, args, { cwd: exeDir, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let buf = ''
    const onData = (d) => {
      buf += d.toString()
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1)
        const m = line.match(/Bootstrapped (\d+)%(?: \((\w+)\))?: (.*)/)
        if (m) {
          const pct = +m[1]
          setStatus({ progress: pct, message: STEP_DE[m[2]] || m[3] })
          if (pct >= 100) {
            setStatus({ phase: 'ready', message: 'Verbunden mit dem Tor-Netzwerk' })
            applyProxy().then(() => { readyWaiters.forEach(w => w.res()); readyWaiters = [] })
          }
        } else if (/Problem bootstrapping\. Stuck at (\d+)%/.test(line)) {
          const pct = +line.match(/Stuck at (\d+)%/)[1]
          setStatus({ progress: pct, message: `Tor kommt bei ${pct} % nicht weiter – das Netzwerk blockiert die Verbindung zu Tor-Knoten. Tor versucht es weiter …` })
        } else if (/\[(err|warn)\]/.test(line) && !/running Tor as root|Fixing permissions/.test(line)) console.warn('[tor]', line)
      }
    }
    proc.stdout.on('data', onData)
    proc.stderr.on('data', d => console.warn('[tor]', d.toString().trim()))
    proc.on('error', (e) => { setStatus({ phase: 'error', message: 'Tor konnte nicht starten: ' + e.message }); readyWaiters.forEach(w => w.rej(e)); readyWaiters = [] })
    const myProc = proc
    proc.on('exit', (code) => {
      if (gen !== generation) return
      if (proc === myProc) proc = null
      if (status.phase !== 'off') setStatus({ phase: 'error', progress: 0, message: `Tor wurde beendet (Code ${code}).` })
      applyProxy()
      readyWaiters.forEach(w => w.rej(new Error('Tor beendet'))); readyWaiters = []
    })
    await new Promise((res, rej) => {
      readyWaiters.push({ res, rej })
      setTimeout(() => rej(new Error('Zeitüberschreitung beim Verbinden mit Tor')), 4 * 60 * 1000)
    })
  })()
  startPromise.catch(e => { if (gen === generation && status.phase !== 'ready' && status.phase !== 'off') setStatus({ phase: 'error', message: e.message }) })
  return startPromise
}

function stop() {
  generation++
  readyWaiters.forEach(w => w.rej(new Error('Tor gestoppt'))); readyWaiters = []
  if (proc) { try { proc.kill() } catch {} proc = null }
  startPromise = null
  if (status.phase !== 'off') {
    status.phase = 'off'; status.progress = 0; status.message = 'Tor ist aus.'
    try { applyProxy() } catch {}
    try { setStatus({}) } catch {}
  }
}

// ---------- Neue Identität: neue Tor-Kanäle ----------
function newnym() {
  return new Promise((res, rej) => {
    if (!controlPort || !proc) return res(false)
    let cookie
    try { cookie = fs.readFileSync(path.join(root(), 'data', 'control_auth_cookie')).toString('hex') } catch (e) { return rej(e) }
    const s = netNode.connect(controlPort, '127.0.0.1')
    let out = ''
    s.on('data', d => { out += d.toString(); if (/250 closing connection/i.test(out) || /^5\d\d/m.test(out)) s.end() })
    s.on('end', () => res(/250 OK[\s\S]*250 OK/.test(out)))
    s.on('error', rej)
    s.write(`AUTHENTICATE ${cookie}\r\nSIGNAL NEWNYM\r\nQUIT\r\n`)
    setTimeout(() => { s.destroy(); res(false) }, 4000)
  })
}

function getStatus() { return { ...status, found: findTor(), platform: process.platform } }

module.exports = { start, stop, newnym, proxyConfig, getStatus, findTor, verifySignature, TOR_SIGNING_FPR }
