// Tastenkürzel → Aktion
const isMac = process.platform === 'darwin'

function keyAction(i) {
  if (i.type !== 'keyDown') return null
  const ctrl = isMac ? i.meta : i.control
  const k = (i.key || '').toLowerCase()
  const code = i.code || ''

  if (ctrl && i.shift && k === 't') return 'reopen'
  if (ctrl && !i.shift && k === 't') return 'newtab'
  if (ctrl && i.shift && (k === 'n' || k === 'p')) return 'newprivate'
  if (i.alt && i.shift && !ctrl && k === 'n') return 'newtor'
  if (ctrl && !i.shift && k === 'n') return 'newwindow'
  if (ctrl && (k === 'w' || k === 'f4')) return 'close'
  if (ctrl && k === 'tab') return i.shift ? 'prev' : 'next'
  if (ctrl && k === 'pagedown') return 'next'
  if (ctrl && k === 'pageup') return 'prev'
  if (ctrl && !i.alt && /^Digit[1-9]$/.test(code)) return 'tab' + code.slice(5)
  if ((ctrl && k === 'l') || k === 'f6' || (i.alt && !ctrl && k === 'd')) return 'focusurl'
  if (ctrl && k === 'k') return 'focussearch'
  if (k === 'f5' || (ctrl && k === 'r')) return (i.shift || (ctrl && k === 'f5')) ? 'hardreload' : 'reload'
  if (i.alt && !ctrl && k === 'arrowleft') return 'back'
  if (i.alt && !ctrl && k === 'arrowright') return 'forward'
  if (k === 'browserback') return 'back'
  if (k === 'browserforward') return 'forward'
  if (i.alt && !ctrl && k === 'home') return 'home'
  if (ctrl && !i.shift && k === 'f') return 'find'
  if (k === 'f3') return i.shift ? 'findprev' : 'findnext'
  if (ctrl && k === 'g') return i.shift ? 'findprev' : 'findnext'
  if (ctrl && !i.shift && k === 'd') return 'bookmark'
  if (ctrl && k === 'h') return 'history'
  if (ctrl && k === 'j') return 'downloads'
  if (ctrl && i.shift && k === 'o') return 'bookmarks'
  if (ctrl && i.shift && k === 'a') return 'searchtabs'
  if (ctrl && (k === '+' || k === '=' || code === 'NumpadAdd')) return 'zoomin'
  if (ctrl && (k === '-' || code === 'NumpadSubtract' || code === 'Minus')) return 'zoomout'
  if (ctrl && (code === 'Digit0' || code === 'Numpad0')) return 'zoomreset'
  if (k === 'f11') return 'fullscreen'
  if (k === 'f12' || (ctrl && i.shift && (k === 'i' || k === 'j'))) return 'devtools'
  if (ctrl && !i.shift && k === 'p') return 'print'
  if (ctrl && !i.shift && k === 'u') return 'source'
  if (ctrl && !i.shift && k === 's') return 'savepage'
  if (k === 'escape') return 'escape'
  return null
}

module.exports = { keyAction }
