const COLORS = ['#5b8def', '#e8710a', '#1e8e3e', '#d93025', '#9334e6', '#12a4af', '#c5221f', '#f29900']
function color(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return COLORS[Math.abs(h) % COLORS.length] }
function host(u) { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return u } }

async function load() {
  const d = await sz.invoke('newtab.data')
  document.documentElement.style.setProperty('--accent', d.accent || '#5b8def')
  document.getElementById('q').placeholder = `Mit ${d.engine} suchen oder Adresse eingeben`

  const apps = document.querySelector('#apps .grid')
  apps.innerHTML = ''
  document.getElementById('apps').hidden = !d.apps.length
  for (const a of d.apps) {
    const b = document.createElement('button')
    b.className = 'tile'
    b.title = a.url
    b.innerHTML = '<div class="ic"></div><span></span>'
    b.querySelector('span').textContent = a.name
    if (a.icon) { const i = new Image(); i.src = a.icon; i.className = 'full'; b.querySelector('.ic').appendChild(i) }
    else b.querySelector('.ic').innerHTML = `<div class="l" style="background:${color(a.name)}">${(a.name[0] || '?').toUpperCase()}</div>`
    b.onclick = () => sz.invoke('apps.launch', a.id)
    apps.appendChild(b)
  }

  const bm = document.querySelector('#bm .grid')
  bm.innerHTML = ''
  document.getElementById('bm').hidden = !d.bookmarks.length
  for (const x of d.bookmarks) {
    const a = document.createElement('a')
    a.className = 'tile'
    a.href = x.url
    a.title = x.title + '\n' + x.url
    a.innerHTML = '<div class="ic"></div><span></span>'
    a.querySelector('span').textContent = x.title || host(x.url)
    const ic = a.querySelector('.ic')
    const letter = () => { ic.innerHTML = `<div class="l" style="background:${color(host(x.url))}">${(host(x.url)[0] || '?').toUpperCase()}</div>` }
    if (x.favicon) { const i = new Image(); i.src = x.favicon; i.onerror = letter; ic.appendChild(i) } else letter()
    bm.appendChild(a)
  }
}
document.getElementById('f').addEventListener('submit', (e) => {
  e.preventDefault()
  const v = document.getElementById('q').value.trim()
  if (v) sz.invoke('open', v)
})
sz.on('bookmarks-changed', load)
sz.on('apps-changed', load)
load()
