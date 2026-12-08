// Netzwerk-Zentrale: alle Anfragen einer Sitzung laufen hier durch.
// HTTPS-Only, Tracking-Parameter, Drittanbieter-Cookies, GPC – und der Werbeblocker.
// (Electron erlaubt pro Sitzung nur EINEN webRequest-Listener je Ereignis, daher alles an einer Stelle.)
const { app, session } = require('electron')
const state = require('./state')

const contexts = new Map() // Session → { kind, blocker }
const upgraded = new Map() // webContentsId → ursprüngliche http-Adresse
const tempHttp = { private: new Set(), tor: new Set() } // HTTP-Ausnahmen nur für diese Sitzung

// ---------- Hilfen ----------
const TRACK_PARAMS = new Set([
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id', 'utm_name', 'utm_cid', 'utm_reader',
  'utm_viz_id', 'utm_pubreferrer', 'utm_swu', 'utm_brand', 'utm_social', 'utm_social-type',
  'fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'mc_eid', 'mc_cid', 'igshid', 'igsh', 'yclid',
  '_hsenc', '_hsmi', '__hssc', '__hstc', '__hsfp', 'hsctatracking', 'mkt_tok', 'oly_anon_id', 'oly_enc_id',
  'vero_id', 'vero_conv', 'wickedid', '_openstat', 'ga_source', 'ga_medium', 'ga_campaign', 'ga_content', 'ga_term',
  'twclid', 'ttclid', 'li_fat_id', 's_cid', 'srsltid', 'ref_src', 'ref_url', 'epik', 'rb_clickid', 'sc_cid', 'irclickid'
])
const SI_HOSTS = /(^|\.)(youtube\.com|youtu\.be|spotify\.com|music\.youtube\.com)$/i

function stripTracking(u) {
  let changed = false
  for (const k of [...u.searchParams.keys()]) {
    const lk = k.toLowerCase()
    if (TRACK_PARAMS.has(lk) || lk.startsWith('utm_') || (lk === 'si' && SI_HOSTS.test(u.hostname))) {
      u.searchParams.delete(k); changed = true
    }
  }
  return changed
}

function isLocalHost(h) {
  h = (h || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (!h.includes('.') || h === 'localhost' || h.endsWith('.localhost')) return true
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(':')) return true // IP-Adressen
  return /\.(local|lan|home|internal|home\.arpa|ts\.net|onion|test|example|invalid|fritz\.box|box)$/.test(h)
}

const MULTI = new Set(['co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'com.au', 'net.au', 'org.au', 'co.jp', 'ne.jp', 'or.jp',
  'com.br', 'com.cn', 'co.nz', 'co.za', 'com.tr', 'co.in', 'co.at', 'or.at', 'com.mx', 'com.ar', 'co.kr', 'com.sg', 'com.hk',
  'github.io', 'gitlab.io', 'blogspot.com', 'herokuapp.com', 'vercel.app', 'netlify.app', 'pages.dev', 'workers.dev', 'web.app', 'firebaseapp.com', 'azurewebsites.net', 'cloudfront.net', 'ts.net'])
function siteOf(host) {
  host = (host || '').toLowerCase().replace(/\.$/, '')
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return host
  const p = host.split('.')
  if (p.length <= 2) return host
  const last2 = p.slice(-2).join('.')
  return MULTI.has(last2) ? p.slice(-3).join('.') : last2
}
function hostOf(url) { try { return new URL(url).hostname } catch { return '' } }

function settings() { return state.settings.data }
function httpsOnlyFor(ctx) { return ctx.kind === 'tor' || settings().httpsOnly }
function block3pFor(ctx) { return ctx.kind === 'tor' || settings().block3pCookies }
function domainMatches(host, list) {
  host = (host || '').toLowerCase()
  return (list || []).some(d => { d = String(d).trim().toLowerCase().replace(/^\*?\./, ''); return d && (host === d || host.endsWith('.' + d)) })
}

function isThirdParty(d) {
  if (d.resourceType === 'mainFrame') return false
  let top = ''
  try { top = d.webContents ? d.webContents.getURL() : '' } catch {}
  if (!top || !/^https?:/.test(top)) return false
  const topHost = hostOf(top)
  if (domainMatches(topHost, settings().cookieExceptions)) return false
  return siteOf(hostOf(d.url)) !== siteOf(topHost)
}

// ---------- Die drei Listener ----------
function onBeforeRequest(ses, d, cb) {
  const ctx = contexts.get(ses)
  if (!ctx) return cb({})
  if (d.resourceType === 'mainFrame' && /^https?:/.test(d.url)) {
    let u
    try { u = new URL(d.url) } catch { return cb({}) }
    let changed = false
    if (settings().stripTracking || ctx.kind === 'tor') changed = stripTracking(u) || changed
    if (u.protocol === 'http:' && httpsOnlyFor(ctx) && !u.port && !isLocalHost(u.hostname) && !domainMatches(u.hostname, ctx.kind === 'normal' ? settings().allowHttpHosts : [...(tempHttp[ctx.kind] || [])])) {
      upgraded.set(d.webContentsId, d.url)
      u.protocol = 'https:'
      changed = true
    }
    return cb(changed ? { redirectURL: u.toString() } : {})
  }
  if (ctx.blocker) return ctx.blocker.onBeforeRequest(d, cb)
  cb({})
}

function onBeforeSendHeaders(ses, d, cb) {
  const ctx = contexts.get(ses)
  const h = d.requestHeaders
  if (ctx) {
    if (settings().gpc || ctx.kind === 'tor') { h['Sec-GPC'] = '1' }
    if (block3pFor(ctx) && isThirdParty(d)) { delete h.Cookie; delete h.cookie }
  }
  cb({ requestHeaders: h })
}

function onHeadersReceived(ses, d, cb) {
  const ctx = contexts.get(ses)
  if (!ctx) return cb({})
  let headers = d.responseHeaders || {}
  let modified = false
  if (block3pFor(ctx) && isThirdParty(d)) {
    for (const k of Object.keys(headers)) if (k.toLowerCase() === 'set-cookie') { delete headers[k]; modified = true }
  }
  if (ctx.blocker) {
    return ctx.blocker.onHeadersReceived({ ...d, responseHeaders: headers }, (res) => {
      if (res && res.responseHeaders) cb({ responseHeaders: res.responseHeaders, statusLine: d.statusLine })
      else cb(modified ? { responseHeaders: headers, statusLine: d.statusLine } : {})
    })
  }
  cb(modified ? { responseHeaders: headers, statusLine: d.statusLine } : {})
}

function register(ses) {
  const f = { urls: ['<all_urls>'] }
  ses.webRequest.onBeforeRequest(f, (d, cb) => onBeforeRequest(ses, d, cb))
  ses.webRequest.onBeforeSendHeaders(f, (d, cb) => onBeforeSendHeaders(ses, d, cb))
  ses.webRequest.onHeadersReceived(f, (d, cb) => onHeadersReceived(ses, d, cb))
}

function install(ses, kind) {
  contexts.set(ses, { kind, blocker: null })
  register(ses)
}

// Werbeblocker an-/abschalten. Er bringt eigene Listener mit – die überschreiben wir gleich wieder mit unseren.
function setBlocker(ses, blocker, on) {
  const ctx = contexts.get(ses)
  if (!ctx) return
  try {
    if (on && !blocker.isBlockingEnabled(ses)) blocker.enableBlockingInSession(ses)
    if (!on && blocker.isBlockingEnabled(ses)) blocker.disableBlockingInSession(ses)
  } catch (e) {
    // Der Blocker registriert globale IPC-Handler – bei der zweiten Sitzung sind die schon da (gewollt)
    if (!/second handler/.test(e.message)) console.error(e)
  }
  ctx.blocker = on ? blocker : null
  register(ses)
  // Beim Abschalten entfernt der Blocker seine globalen IPC-Handler – für die anderen Sitzungen wieder anlegen
  if (!on && [...contexts.values()].some(c => c.blocker)) {
    const { ipcMain } = require('electron')
    for (const [ch, fn] of [
      ['@ghostery/adblocker/inject-cosmetic-filters', (e, url, msg) => blocker.onInjectCosmeticFilters(e, url, msg)],
      ['@ghostery/adblocker/is-mutation-observer-enabled', (e) => blocker.onIsMutationObserverEnabled(e)]
    ]) { try { ipcMain.removeHandler(ch); ipcMain.handle(ch, fn) } catch {} }
  }
}

function kindOf(ses) { const c = contexts.get(ses); return c ? c.kind : null }

// ---------- DNS über HTTPS ----------
const DOH = {
  quad9: { name: 'Quad9 (Schweiz, blockt Schadseiten)', url: 'https://dns.quad9.net/dns-query' },
  mullvad: { name: 'Mullvad (Schweden, ohne Filter)', url: 'https://dns.mullvad.net/dns-query' },
  'mullvad-adblock': { name: 'Mullvad mit Werbe- und Trackerfilter', url: 'https://adblock.dns.mullvad.net/dns-query' },
  'cloudflare-security': { name: 'Cloudflare (blockt Schadseiten)', url: 'https://security.cloudflare-dns.com/dns-query' },
  cloudflare: { name: 'Cloudflare (ohne Filter)', url: 'https://cloudflare-dns.com/dns-query' },
  google: { name: 'Google', url: 'https://dns.google/dns-query' }
}
function applyDns() {
  const s = settings()
  try {
    if (s.dohProvider === 'off') { app.configureHostResolver({ secureDnsMode: 'off' }); return }
    const url = s.dohProvider === 'custom' ? s.dohCustom : (DOH[s.dohProvider] || DOH.quad9).url
    if (!/^https:\/\//.test(url || '')) { app.configureHostResolver({ secureDnsMode: 'off' }); return }
    app.configureHostResolver({ enableBuiltInResolver: true, secureDnsMode: s.dohStrict ? 'secure' : 'automatic', secureDnsServers: [url] })
  } catch (e) { console.error('DNS-Einstellung fehlgeschlagen', e) }
}

// ---------- Proxy / VPN ----------
function proxyConfig() {
  const s = settings()
  if (s.proxyMode === 'system') return { mode: 'system' }
  if ((s.proxyMode === 'socks5' || s.proxyMode === 'http') && s.proxyHost && s.proxyPort) {
    return { proxyRules: `${s.proxyMode}://${s.proxyHost}:${s.proxyPort}`, proxyBypassRules: '<local>' }
  }
  return { mode: 'direct' }
}
async function applyProxy() {
  const cfg = proxyConfig()
  for (const [ses, ctx] of contexts) if (ctx.kind !== 'tor') { try { await ses.setProxy(cfg) } catch (e) { console.error(e) } }
  try { await session.defaultSession.setProxy(cfg) } catch {}
  applyWebrtcAll()
}

// ---------- WebRTC ----------
function webrtcPolicyFor(ses) {
  const kind = kindOf(ses)
  const s = settings()
  if (kind === 'tor') return 'disable_non_proxied_udp'
  if (s.proxyMode === 'socks5' || s.proxyMode === 'http') return 'disable_non_proxied_udp'
  return s.webrtcProtect ? 'default_public_interface_only' : 'default'
}
function applyWebrtc(wc) {
  try { if (!wc.isDestroyed()) wc.setWebRTCIPHandlingPolicy(webrtcPolicyFor(wc.session)) } catch {}
}
function applyWebrtcAll() {
  for (const wc of require('electron').webContents.getAllWebContents()) applyWebrtc(wc)
}

function applyAll() { applyDns(); applyProxy() }

function allowHttpTemp(kind, host) { if (tempHttp[kind]) tempHttp[kind].add(host) }
function clearHttpTemp(kind) { if (tempHttp[kind]) tempHttp[kind].clear() }

module.exports = { allowHttpTemp, clearHttpTemp, install, setBlocker, kindOf, applyDns, applyProxy, applyWebrtc, applyWebrtcAll, applyAll, proxyConfig, upgraded, isLocalHost, siteOf, stripTracking, DOH, contexts }
