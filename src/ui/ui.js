// Streifzug – Browserleiste
const $ = (s) => document.querySelector(s)
const I = {
  back: '<svg viewBox="0 0 24 24"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
  forward: '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  reload: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  home: '<svg viewBox="0 0 24 24"><path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  menu: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="m12 3.5 2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.9l-5.3 2.7 1-5.8-4.2-4.1 5.9-.9z"/></svg>',
  install: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 8v6M9 11l3 3 3-3"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>',
  globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/></svg>',
  page: '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  tabs: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M8 6V4h8v2"/></svg>',
  logo: '<svg viewBox="0 0 24 24"><path d="M4 18c4-1 6-4 8-8s4-6 8-6"/><circle cx="20" cy="4" r="1.5"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7 7 17"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
  sound: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/></svg>',
  muted: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="m17 9 5 6M22 9l-5 6"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  shield: '<svg viewBox="0 0 24 24"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z"/></svg>',
  puzzle: '<svg viewBox="0 0 24 24"><path d="M9 4a2 2 0 1 1 4 0v2h4v4h-2a2 2 0 1 0 0 4h2v4h-4v-2a2 2 0 1 0-4 0v2H5v-4h2a2 2 0 1 0 0-4H5V6h4z"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg>',
  crash: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg>'
}

const platform = new URLSearchParams(location.search).get('platform') || sz.platform
const profile = new URLSearchParams(location.search).get('profile') || 'normal'
document.body.classList.add(platform, 'profile-' + profile)

for (const [id, icon] of [['back', 'back'], ['forward', 'forward'], ['reload', 'reload'], ['home', 'home'], ['newtab', 'plus'], ['menu', 'menu'], ['star', 'star'], ['install', 'install'], ['findprev', 'up'], ['findnext', 'down'], ['findclose', 'close']]) {
  $('#' + id).innerHTML = I[icon]
}
$('#dl').insertAdjacentHTML('afterbegin', I.download)

let S = { tabs: [], activeId: null, url: '' }
let editing = false
let lastActive = null
const want = new Set() // Gründe, warum die Leiste das ganze Fenster braucht
function setWant(reason, on) {
  const before = want.size > 0
  on ? want.add(reason) : want.delete(reason)
  const after = want.size > 0
  if (before !== after) sz.send('expand', after)
  $('#backdrop').hidden = !(want.has('suggest') || want.has('modal') || want.has('perm') || want.has('extpanel'))
  $('#backdrop').classList.toggle('dim', want.has('modal'))
}

// ---------- Zustand anzeigen ----------
sz.on('state', (s) => {
  S = s
  if (S.activeId !== lastActive) {
    lastActive = S.activeId
    // Tabwechsel: angefangene Eingabe verwerfen – außer bei einem frischen, leeren Tab
    if (!(S.url === '' && document.activeElement === $('#url'))) {
      editing = false
      if (document.activeElement === $('#url')) $('#url').blur()
      if (want.has('suggest')) hideSuggest()
    }
  }
  render()
})
sz.on('fullscreen', (on) => document.body.classList.toggle('fullscreen', on))

function esc(s) { return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])) }

const ONION = '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><circle cx="12" cy="13" r="5"/><circle cx="12" cy="13" r="2"/><path d="M12 5c0-2 1-3 3-3"/></svg>'
const MASK = '<svg viewBox="0 0 24 24"><path d="M3 11c2-4 16-4 18 0"/><path d="M5 11l1.5-5h11L19 11"/><circle cx="7.5" cy="15.5" r="3"/><circle cx="16.5" cy="15.5" r="3"/><path d="M10.5 15.5h3"/></svg>'
function renderProfile() {
  const b = $('#profile')
  if (profile === 'normal') { b.hidden = true; return }
  b.hidden = false
  if (profile === 'private') { b.innerHTML = MASK + 'Privat'; b.title = 'Privates Fenster'; return }
  const t = S.tor || { phase: 'off', progress: 0, message: '' }
  const label = t.phase === 'ready' ? 'Tor' : t.phase === 'error' ? 'Tor: Fehler' : t.phase === 'off' ? 'Tor: aus' : `Tor ${t.progress || 0} %`
  b.innerHTML = ONION + `<span class="pdot ${t.phase}"></span>${label}`
  b.title = t.message || 'Tor'
}
$('#profile').onclick = () => { const r = $('#profile').getBoundingClientRect(); sz.send('profileMenu', r.left, r.bottom + 2) }
sz.on('tor-status', (t) => { S.tor = t; renderProfile() })

function render() {
  if (profile === 'normal') document.documentElement.style.setProperty('--accent', S.accent || '#5b8def')
  renderProfile()
  document.documentElement.style.setProperty('--urlw', S.urlWidth || 32)
  $('#back').disabled = !S.canBack
  $('#forward').disabled = !S.canForward
  $('#reload').innerHTML = S.loading ? I.stop : I.reload
  $('#reload').title = S.loading ? 'Laden abbrechen (Esc)' : 'Neu laden (F5)'
  $('#home').hidden = !S.homeButton
  if (!editing) $('#url').value = S.url || ''
  const sec = $('#sec')
  sec.className = ''
  if (S.internal || !S.url) { sec.innerHTML = profile === 'tor' ? ONION : profile === 'private' ? MASK : I.logo; sec.title = 'Streifzug' }
  else if (/^http:\/\/[^/]+\.onion/.test(S.url)) { sec.innerHTML = ONION; sec.title = '.onion-Adresse: Ende-zu-Ende über Tor verschlüsselt' }
  else if (S.secure) { sec.innerHTML = I.lock; sec.title = 'Verbindung ist sicher (HTTPS)' }
  else { sec.innerHTML = I.info; sec.title = 'Verbindung ist nicht verschlüsselt'; if (/^http:/.test(S.url)) sec.className = 'warn' }
  $('#star').classList.toggle('on', !!S.bookmarked)
  $('#star').hidden = !S.url || S.internal
  $('#install').hidden = !S.canInstall
  $('#zoom').hidden = S.zoom === 100
  $('#zoom').textContent = S.zoom + ' %'
  $('#blocked').hidden = !S.blocked
  $('#blocked').innerHTML = I.shield.replace('<svg', '<svg') + S.blocked
  $('#popups').hidden = !S.popups
  $('#popups').innerHTML = '<svg viewBox="0 0 24 24" style="width:11px;height:11px;fill:none;stroke:currentColor;stroke-width:2.2"><rect x="3" y="7" width="12" height="12" rx="2"/><path d="M9 3h12v12M3 3l18 18"/></svg>' + S.popups
  $('#progress').classList.toggle('on', !!S.loading)
  document.body.classList.toggle('findopen', !!S.findOpen)
  if (S.activeId != null && $('#actions')) $('#actions').setAttribute('tab', String(S.activeId))
  applyPins()
  $('#menu').classList.toggle('update', !!S.updateReady)
  $('#menu').title = S.updateReady ? 'Menü – Update bereit' : 'Menü'
  renderDownloads()
  renderTabs()
}

// ---------- Tabs ----------
const tabEls = new Map()
function renderTabs() {
  const box = $('#tabs')
  const ids = new Set(S.tabs.map(t => t.id))
  for (const [id, el] of tabEls) if (!ids.has(id)) { el.remove(); tabEls.delete(id) }
  for (const t of S.tabs) {
    let el = tabEls.get(t.id)
    if (!el) {
      el = document.createElement('div')
      el.className = 'tab'
      el.dataset.id = t.id
      el.innerHTML = '<span class="fav"></span><span class="title"></span><button class="audio" hidden></button><button class="close" title="Tab schließen (Strg+W)">' + I.close + '</button>'
      bindTab(el)
      tabEls.set(t.id, el)
      resizeObs.observe(el)
    }
    el.classList.toggle('active', t.id === S.activeId)
    el.classList.toggle('crashed', !!t.crashed)
    el.title = t.title || ''
    const title = el.querySelector('.title')
    if (title.textContent !== (t.title || 'Neuer Tab')) title.textContent = t.title || 'Neuer Tab'
    const fav = el.querySelector('.fav')
    const favKey = t.crashed ? 'crash' : t.loading ? 'load' : (t.favicon || 'none')
    if (fav.dataset.k !== favKey) {
      fav.dataset.k = favKey
      if (t.crashed) fav.innerHTML = I.crash
      else if (t.loading) fav.innerHTML = '<div class="spinner"></div>'
      else if (t.favicon) {
        fav.innerHTML = ''
        const img = new Image()
        img.src = t.favicon
        img.onerror = () => { fav.innerHTML = I.globe }
        fav.appendChild(img)
      } else fav.innerHTML = I.globe
    }
    const audio = el.querySelector('.audio')
    audio.hidden = !(t.audible || t.muted)
    audio.innerHTML = t.muted ? I.muted : I.sound
    audio.title = t.muted ? 'Ton einschalten' : 'Tab stummschalten'
  }
  if (!drag) {
    // DOM-Reihenfolge angleichen
    S.tabs.forEach((t, i) => { const el = tabEls.get(t.id); if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null) })
    const a = tabEls.get(S.activeId)
    if (a) {
      const br = box.getBoundingClientRect(), ar = a.getBoundingClientRect()
      if (ar.left < br.left) box.scrollLeft -= br.left - ar.left + 8
      else if (ar.right > br.right) box.scrollLeft += ar.right - br.right + 8
    }
  }
}
const resizeObs = new ResizeObserver((entries) => {
  for (const e of entries) e.target.classList.toggle('narrow', e.contentRect.width < 64)
})
$('#tabs').addEventListener('wheel', (e) => { $('#tabs').scrollLeft += e.deltaY || e.deltaX; e.preventDefault() }, { passive: false })

// ---------- Tabs verschieben (Drag & Drop) ----------
let drag = null
function bindTab(el) {
  const id = () => +el.dataset.id
  el.addEventListener('pointerdown', (e) => {
    if (e.button === 1) { e.preventDefault(); sz.send('closeTab', id()); return }
    if (e.button !== 0) return
    if (e.target.closest('.close, .audio')) return
    sz.send('activate', id())
    const els = [...$('#tabs').children]
    drag = {
      id: id(), el, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY,
      started: false, detaching: false,
      index: els.indexOf(el), newIndex: els.indexOf(el),
      rects: els.map(x => x.getBoundingClientRect()), els,
      scroll0: $('#tabs').scrollLeft
    }
    try { el.setPointerCapture(e.pointerId) } catch {}
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', end, true)
    window.addEventListener('pointercancel', end, true)
    window.addEventListener('blur', abort)
  })
  const abort = () => end({ type: 'abort' })
  const onMove = (e) => {
    if (!drag || drag.el !== el) return
    const dx = e.clientX - drag.startX, dy = e.clientY - drag.startY
    if (!drag.started) {
      if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return
      drag.started = true
      el.classList.add('dragging')
      drag.els.forEach(x => { if (x !== el) x.classList.add('shifting') })
      setWant('drag', true)
    }
    const detach = Math.abs(dy) > 46 || e.clientY < -4
    if (detach !== drag.detaching) {
      drag.detaching = detach
      el.classList.toggle('detaching', detach)
      const g = $('#ghost')
      g.hidden = !detach
      if (detach) {
        const t = S.tabs.find(x => x.id === drag.id)
        g.querySelector('span').textContent = t ? t.title : ''
        const img = g.querySelector('img')
        img.hidden = !(t && t.favicon)
        if (t && t.favicon) img.src = t.favicon
      }
    }
    if (detach) {
      const g = $('#ghost')
      g.style.left = (e.clientX - 40) + 'px'
      g.style.top = (e.clientY - 15) + 'px'
      drag.els.forEach(x => { if (x !== el) x.style.transform = '' })
      drag.newIndex = drag.index
      return
    }
    // Innerhalb der Leiste verschieben
    const r0 = drag.rects[drag.index]
    const minDx = drag.rects[0].left - r0.left
    const maxDx = drag.rects[drag.rects.length - 1].right - r0.right
    const cdx = Math.max(minDx, Math.min(maxDx, dx))
    el.style.transform = `translateX(${cdx}px)`
    const center = r0.left + r0.width / 2 + cdx
    let ni = drag.index
    drag.rects.forEach((r, i) => {
      if (i < drag.index && center < r.left + r.width / 2) ni = Math.min(ni, i)
      if (i > drag.index && center > r.left + r.width / 2) ni = Math.max(ni, i)
    })
    drag.newIndex = ni
    const w = r0.width + 2
    drag.els.forEach((x, i) => {
      if (x === el) return
      let shift = 0
      if (ni > drag.index && i > drag.index && i <= ni) shift = -w
      if (ni < drag.index && i < drag.index && i >= ni) shift = w
      x.style.transform = shift ? `translateX(${shift}px)` : ''
    })
  }
  const end = (e) => {
    if (!drag || drag.el !== el) return
    if (e.type === 'pointercancel' && drag.started) return // z. B. beim Vergrößern der Leiste – weiterziehen
    const d = drag
    drag = null
    window.removeEventListener('pointermove', onMove, true)
    window.removeEventListener('pointerup', end, true)
    window.removeEventListener('pointercancel', end, true)
    window.removeEventListener('blur', abort)
    try { el.releasePointerCapture(d.pointerId) } catch {}
    d.els.forEach(x => { x.style.transform = ''; x.classList.remove('shifting') })
    el.classList.remove('dragging', 'detaching')
    $('#ghost').hidden = true
    setWant('drag', false)
    if (!d.started) return
    if (d.detaching && e.type === 'pointerup') {
      sz.send('detach', d.id, e.screenX, e.screenY)
    } else if (d.newIndex !== d.index) {
      // Sofort lokal umsortieren, dann dem Hauptprozess Bescheid geben
      const box = $('#tabs')
      const rest = d.els.filter(x => x !== el)
      rest.splice(d.newIndex, 0, el)
      rest.forEach(x => box.appendChild(x))
      sz.send('reorder', d.id, d.newIndex)
    }
    renderTabs()
  }
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); sz.send('tabMenu', id(), e.clientX, e.clientY) })
  el.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) e.stopPropagation() })
  el.querySelector('.close').addEventListener('click', (e) => { e.stopPropagation(); sz.send('closeTab', id()) })
  el.querySelector('.audio').addEventListener('click', (e) => { e.stopPropagation(); sz.send('mute', id()) })
}

// Doppelklick auf freie Leiste: neuer Tab (nur im Tab-Bereich selbst, nicht im Ziehbereich)
$('#tabs').addEventListener('dblclick', (e) => { if (e.target === $('#tabs')) sz.send('newTab') })

// ---------- Knöpfe ----------
$('#back').onclick = () => sz.send('back')
$('#forward').onclick = () => sz.send('forward')
$('#reload').onclick = (e) => sz.send(S.loading ? 'stop' : 'reload', e.shiftKey || e.ctrlKey)
$('#home').onclick = () => sz.send('home')
$('#newtab').onclick = () => { sz.send('newTab') }
$('#star').onclick = () => sz.send('bookmark')
$('#install').onclick = () => sz.send('install')
$('#zoom').onclick = () => sz.send('zoomReset')
$('#blocked').onclick = () => sz.send('openInternal', 'datenschutz')
$('#popups').onclick = () => { const r = $('#popups').getBoundingClientRect(); sz.send('popupMenu', r.left, r.bottom + 4) }
$('#dl').onclick = () => sz.send('openInternal', 'downloads')
$('#menu').onclick = () => { const r = $('#menu').getBoundingClientRect(); sz.send('menu', r.right - 260, r.bottom + 2) }
for (const b of ['#back', '#forward']) {
  $(b).addEventListener('contextmenu', (e) => { e.preventDefault(); sz.send('historyMenu', b === '#back' ? -1 : 1, e.clientX, e.clientY) })
  $(b).addEventListener('auxclick', (e) => { if (e.button === 1) sz.send(b === '#back' ? 'back' : 'forward', true) })
}

// ---------- Adressleiste + Vorschläge ----------
const url = $('#url')
let sugg = [], selIdx = -1, suggTimer = null, typed = ''
url.addEventListener('focus', () => {
  editing = true
  $('#urlbox').classList.add('focus')
  setTimeout(() => url.select(), 0)
})
url.addEventListener('blur', () => {
  setTimeout(() => {
    if (document.activeElement === url) return
    editing = false
    $('#urlbox').classList.remove('focus')
    hideSuggest()
    url.value = S.url || ''
    url.scrollLeft = 0
  }, 120)
})
url.addEventListener('input', () => {
  typed = url.value
  clearTimeout(suggTimer)
  suggTimer = setTimeout(updateSuggest, 60)
})
url.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!sugg.length) return
    e.preventDefault()
    const n = sugg.length
    selIdx = e.key === 'ArrowDown' ? (selIdx + 1 >= n ? -1 : selIdx + 1) : (selIdx - 1 < -1 ? n - 1 : selIdx - 1)
    paintSuggest()
    url.value = selIdx >= 0 ? (sugg[selIdx].type === 'search' ? sugg[selIdx].title : sugg[selIdx].url) : typed
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const s = selIdx >= 0 ? sugg[selIdx] : null
    go(s, e.altKey || e.ctrlKey && e.shiftKey)
  } else if (e.key === 'Escape') {
    if (want.has('suggest')) { hideSuggest(); url.value = S.url || ''; url.select() }
    else { url.value = S.url || ''; sz.send('focusPage') }
  } else if (e.key === 'Delete' && e.shiftKey && selIdx >= 0 && sugg[selIdx].type === 'history') {
    e.preventDefault()
    sz.invoke('deleteHistory', sugg[selIdx].url).then(updateSuggest)
  }
})
function go(s, newTab) {
  hideSuggest()
  if (s && s.type === 'tab') sz.send('switchTab', s.tabId, s.winId)
  else if (s) sz.send('navigate', s.type === 'search' ? s.title : s.url, newTab)
  else if (url.value.trim()) sz.send('navigate', url.value, newTab)
  editing = false
  url.blur()
}
async function updateSuggest() {
  const q = url.value
  if (!q.trim()) { hideSuggest(); return }
  const res = await sz.invoke('suggest', q)
  if (url.value !== q) return
  sugg = res || []
  selIdx = sugg.length && sugg[0].autoSelect ? 0 : -1
  if (!sugg.length) { hideSuggest(); return }
  paintSuggest()
}
function paintSuggest() {
  const box = $('#suggest')
  const r = $('#urlbox').getBoundingClientRect()
  box.style.left = Math.max(4, r.left - 2) + 'px'
  box.style.width = Math.max(r.width + 4, 520) + 'px'
  const q = typed.trim().toLowerCase()
  const hl = (s) => {
    const t = esc(s); if (!q) return t
    const i = s.toLowerCase().indexOf(q)
    return i < 0 ? t : esc(s.slice(0, i)) + '<b>' + esc(s.slice(i, i + q.length)) + '</b>' + esc(s.slice(i + q.length))
  }
  box.innerHTML = sugg.map((s, i) => {
    const icon = s.favicon ? `<img src="${esc(s.favicon)}">`
      : s.type === 'search' ? I.search : s.type === 'history' ? I.clock : s.type === 'bookmark' ? I.star : s.type === 'tab' ? I.tabs : I.globe
    const kind = { search: '', history: '', bookmark: 'Lesezeichen', tab: 'Zum Tab wechseln', url: '' }[s.type] || ''
    const sub = s.type === 'search' ? '' : `<span class="su">${hl(s.url.replace(/^https?:\/\/(www\.)?/, ''))}</span>`
    return `<div class="sg${i === selIdx ? ' sel' : ''}" data-i="${i}"><span class="si">${icon}</span><span class="st">${hl(s.title)}</span>${sub}<span class="sk">${kind}</span></div>`
  }).join('')
  box.querySelectorAll('img').forEach(i => { i.onerror = () => { i.parentElement.innerHTML = I.globe } })
  box.hidden = false
  setWant('suggest', true)
}
function hideSuggest() {
  $('#suggest').hidden = true
  sugg = []; selIdx = -1
  setWant('suggest', false)
}
$('#suggest').addEventListener('mousedown', (e) => {
  const row = e.target.closest('.sg'); if (!row) return
  e.preventDefault()
  go(sugg[+row.dataset.i], e.button === 1 || e.ctrlKey)
})
$('#backdrop').addEventListener('mousedown', () => {
  if (want.has('suggest')) { hideSuggest(); editing = false; url.blur(); sz.send('focusPage') }
  if (want.has('perm')) permAnswer(false, false)
})
sz.on('focus-url', (prefix) => {
  editing = true
  url.focus()
  if (prefix) { url.value = prefix + ' '; typed = url.value; url.setSelectionRange(url.value.length, url.value.length) }
  else url.select()
})
sz.on('page-focused', () => { if (want.has('suggest')) { hideSuggest(); editing = false; url.value = S.url || '' } })

// ---------- Suche auf der Seite ----------
const fi = $('#findinput')
sz.on('find-open', () => { $('#findbar').hidden = false; fi.focus(); fi.select(); if (fi.value) sz.send('find', fi.value, true, false) })
sz.on('find-close', () => { $('#findbar').hidden = true; $('#findcount').textContent = '' })
sz.on('find-step', (dir) => { if (fi.value) sz.send('find', fi.value, dir > 0, true) })
sz.on('find-result', (r) => {
  if (!r.finalUpdate && r.matches === undefined) return
  $('#findcount').textContent = fi.value ? (r.matches ? `${r.activeMatchOrdinal} von ${r.matches}` : 'Keine Treffer') : ''
  fi.classList.toggle('nomatch', !!fi.value && r.matches === 0)
})
fi.addEventListener('input', () => { if (fi.value) sz.send('find', fi.value, true, false); else { sz.send('findStop'); $('#findcount').textContent = ''; fi.classList.remove('nomatch') } })
fi.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); if (fi.value) sz.send('find', fi.value, !e.shiftKey, true) }
  if (e.key === 'Escape') sz.send('closeFind')
})
$('#findnext').onclick = () => fi.value && sz.send('find', fi.value, true, true)
$('#findprev').onclick = () => fi.value && sz.send('find', fi.value, false, true)
$('#findclose').onclick = () => sz.send('closeFind')

// ---------- Downloads ----------
function renderDownloads() {
  const d = S.downloads
  const b = $('#dl')
  if (!d || (!d.active && !d.recent)) { b.hidden = true; return }
  b.hidden = false
  const c = b.querySelector('circle')
  const frac = d.active ? (d.total ? d.received / d.total : 0.15) : 1
  c.style.strokeDashoffset = String(94.25 * (1 - frac))
  c.style.opacity = d.active ? 1 : 0
  b.classList.toggle('done', !d.active)
  b.title = d.active ? `${d.active} Download(s) laufen – ${Math.round(frac * 100)} %` : 'Downloads (Strg+J)'
}

// ---------- Berechtigungen ----------
let permReq = null
sz.on('permission', (req) => {
  permReq = req
  const p = $('#perm')
  p.querySelector('.ptitle').textContent = req.origin
  p.querySelector('.ptext').textContent = 'möchte ' + req.label
  const r = $('#urlbox').getBoundingClientRect()
  p.style.left = Math.max(6, r.left) + 'px'
  p.hidden = false
  setWant('perm', true)
})
function permAnswer(allow, remember) {
  if (!permReq) return
  sz.send('permissionResponse', permReq.id, allow, remember)
  permReq = null
  $('#perm').hidden = true
  setWant('perm', false)
}
$('#perm').addEventListener('click', (e) => {
  const a = e.target.closest('[data-a]'); if (!a) return
  permAnswer(a.dataset.a === 'allow', $('#perm input').checked)
})

// ---------- „Als App speichern“-Dialog ----------
let appReq = null, iconMode = 'site', siteImg = null, customImg = null
const cv = $('#appicon'), cx = cv.getContext('2d')
function loadImg(src) { return new Promise((res) => { if (!src) return res(null); const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src }) }
function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath() }
function drawIcon() {
  const N = 256
  cx.clearRect(0, 0, N, N)
  const img = iconMode === 'custom' ? customImg : iconMode === 'site' ? siteImg : null
  if (img) {
    const big = Math.max(img.naturalWidth, img.naturalHeight) >= 120
    if (big && iconMode !== 'site') {
      cx.imageSmoothingQuality = 'high'
      const s = Math.min(N / img.naturalWidth, N / img.naturalHeight)
      cx.drawImage(img, (N - img.naturalWidth * s) / 2, (N - img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s)
    } else if (big) {
      cx.imageSmoothingQuality = 'high'
      const pad = 12
      cx.drawImage(img, pad, pad, N - 2 * pad, N - 2 * pad)
    } else {
      // Kleines Favicon auf hellem Rundquadrat, scharf hochskaliert
      roundRect(cx, 8, 8, N - 16, N - 16, 52)
      cx.fillStyle = '#ffffff'; cx.fill()
      cx.lineWidth = 3; cx.strokeStyle = 'rgba(0,0,0,.12)'; cx.stroke()
      const s = Math.max(1, Math.floor(144 / Math.max(img.naturalWidth, img.naturalHeight)))
      const w = img.naturalWidth * s, h = img.naturalHeight * s
      cx.imageSmoothingEnabled = img.naturalWidth > 48
      cx.drawImage(img, (N - w) / 2, (N - h) / 2, w, h)
      cx.imageSmoothingEnabled = true
    }
  } else {
    roundRect(cx, 8, 8, N - 16, N - 16, 52)
    cx.fillStyle = $('#lettercolor').value; cx.fill()
    const name = ($('#appname').value || '?').trim()
    cx.fillStyle = '#fff'
    cx.font = '600 140px "Segoe UI", system-ui, sans-serif'
    cx.textAlign = 'center'; cx.textBaseline = 'middle'
    cx.fillText((name[0] || '?').toUpperCase(), N / 2, N / 2 + 8)
  }
}
sz.on('app-dialog', async (req) => {
  appReq = req
  $('#appname').value = req.name || ''
  $('#appurl').value = req.url || ''
  $('#lettercolor').value = req.color || '#5b8def'
  $('#apphint').textContent = platform === 'win32'
    ? 'Die App öffnet sich danach in einem eigenen Fenster mit eigenem Taskleisten-Knopf. Zum dauerhaften Anheften: Rechtsklick auf das Symbol in der Taskleiste → „An Taskleiste anheften“.'
    : platform === 'linux'
      ? 'Es wird ein Starter im Anwendungsmenü angelegt. Von dort kannst du die App an die Kontrollleiste bzw. das Dock anheften.'
      : 'Die App öffnet sich in einem eigenen Fenster.'
  $('#appstart').parentElement.lastChild.textContent = platform === 'linux' ? ' Eintrag im Anwendungsmenü' : ' Eintrag im Startmenü'
  customImg = null
  siteImg = await loadImg(req.icon)
  iconMode = siteImg ? 'site' : 'letter'
  drawIcon()
  $('#appdlg').hidden = false
  setWant('modal', true)
  setTimeout(() => { $('#appname').focus(); $('#appname').select() }, 30)
})
$('#appname').addEventListener('input', () => { if (iconMode === 'letter') drawIcon() })
$('#lettercolor').addEventListener('input', () => { iconMode = 'letter'; drawIcon() })
document.querySelectorAll('[data-icon]').forEach(b => b.onclick = () => { iconMode = b.dataset.icon === 'site' && siteImg ? 'site' : 'letter'; drawIcon() })
$('#iconfile').addEventListener('change', async () => {
  const f = $('#iconfile').files[0]; if (!f) return
  const fr = new FileReader()
  fr.onload = async () => { customImg = await loadImg(fr.result); if (customImg) { iconMode = 'custom'; drawIcon() } }
  fr.readAsDataURL(f)
  $('#iconfile').value = ''
})
function closeAppDlg() { $('#appdlg').hidden = true; setWant('modal', false); appReq = null }
$('#appcancel').onclick = closeAppDlg
$('#appdlg').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAppDlg(); if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !e.target.type) $('#appsave').click() })
$('#appsave').onclick = () => {
  if (!appReq) return
  const sizes = [256, 128, 64, 48, 32, 24, 16]
  const pngs = sizes.map(n => {
    const c = document.createElement('canvas'); c.width = c.height = n
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cv, 0, 0, n, n)
    return { size: n, data: c.toDataURL('image/png') }
  })
  sz.send('saveApp', {
    reqId: appReq.reqId,
    name: $('#appname').value.trim() || 'Web-App',
    url: $('#appurl').value.trim(),
    pngs,
    desktop: $('#appdesktop').checked,
    startmenu: $('#appstart').checked
  })
  closeAppDlg()
}

// ---------- Erweiterungen: Leiste + Ablage ----------
$('#extbtn').innerHTML = I.puzzle
const actionsEl = $('#actions')
// Erweiterungen gibt es nur in normalen Fenstern
if (profile !== 'normal') actionsEl.remove()
function actionIds() {
  const root = actionsEl.shadowRoot
  return root ? [...root.querySelectorAll('.action')].map(n => n.id) : []
}
function applyPins() {
  const root = actionsEl.shadowRoot
  if (!root) return
  const pinned = new Set(S.pinnedExt || [])
  const nodes = [...root.querySelectorAll('.action')]
  for (const n of nodes) n.style.display = pinned.has(n.id) ? '' : 'none'
  $('#extbtn').hidden = nodes.length === 0
}
// Die Liste baut ihre Knöpfe selbst neu – danach jedes Mal filtern
const waitShadow = setInterval(() => {
  if (!actionsEl.shadowRoot) return
  clearInterval(waitShadow)
  new MutationObserver(applyPins).observe(actionsEl.shadowRoot, { childList: true })
  applyPins()
}, 100)

// Rechtsklick auf ein Symbol in der Leiste: eigenes Menü (Ablage, Optionen, Entfernen)
actionsEl.addEventListener('contextmenu', (e) => {
  const node = e.composedPath().find(n => n.classList && n.classList.contains('action'))
  if (!node) return
  e.preventDefault(); e.stopPropagation()
  sz.send('extMenu', node.id, e.clientX, e.clientY)
}, true)

async function openExtPanel() {
  const list = await sz.invoke('extList') || []
  const ids = actionIds()
  const byId = new Map(list.map(x => [x.id, x]))
  // Reihenfolge: angeheftete zuerst, dann alphabetisch
  const items = ids.map(id => byId.get(id) || { id, name: (window.browserAction?.getAction(id)?.title) || id, pinned: (S.pinnedExt || []).includes(id) })
    .sort((a, b) => (b.pinned - a.pinned) || a.name.localeCompare(b.name, 'de'))
  const box = $('#extrows')
  box.innerHTML = ''
  if (!items.length) box.innerHTML = '<div class="epempty">Keine Erweiterungen mit Knopf installiert.</div>'
  for (const it of items) {
    const row = document.createElement('div')
    row.className = 'extrow'
    const act = document.createElement('button', { is: 'browser-action' })
    act.className = 'act'
    act.setAttribute('partition', 'persist:main')
    act.setAttribute('alignment', 'bottom left')
    if (S.activeId != null) act.setAttribute('tab', String(S.activeId))
    act.id = it.id
    act.addEventListener('click', () => setTimeout(closeExtPanel, 50))
    const nm = document.createElement('span')
    nm.className = 'nm'; nm.textContent = it.name; nm.title = it.name
    nm.onclick = () => act.click()
    const pin = document.createElement('button')
    pin.className = 'ib small pin' + (it.pinned ? ' on' : '')
    pin.innerHTML = I.pin
    pin.title = it.pinned ? 'Von der Leiste lösen (in die Ablage)' : 'An die Leiste anheften'
    pin.onclick = () => { it.pinned = !it.pinned; sz.send('pinExt', it.id, it.pinned); pin.classList.toggle('on', it.pinned); pin.title = it.pinned ? 'Von der Leiste lösen (in die Ablage)' : 'An die Leiste anheften' }
    const more = document.createElement('button')
    more.className = 'ib small'
    more.innerHTML = I.dots
    more.title = 'Weitere Optionen'
    more.onclick = (e) => { const r = more.getBoundingClientRect(); sz.send('extMenu', it.id, r.left, r.bottom) }
    row.append(act, nm, pin, more)
    row.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); sz.send('extMenu', it.id, e.clientX, e.clientY) }, true)
    box.appendChild(row)
  }
  const r = $('#extbtn').getBoundingClientRect()
  const p = $('#extpanel')
  p.style.left = Math.max(6, Math.min(window.innerWidth - 326, r.right - 320)) + 'px'
  p.hidden = false
  setWant('extpanel', true)
}
function closeExtPanel() {
  $('#extpanel').hidden = true
  setWant('extpanel', false)
}
$('#extbtn').onclick = () => { if ($('#extpanel').hidden) openExtPanel(); else closeExtPanel() }
$('#extmanage').onclick = () => { closeExtPanel(); sz.send('openInternal', 'erweiterungen') }
$('#backdrop').addEventListener('mousedown', () => { if (want.has('extpanel')) closeExtPanel() })
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && want.has('extpanel')) closeExtPanel() })
