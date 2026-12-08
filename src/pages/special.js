const isTor = location.hostname === 'tor'
const $ = (s) => document.querySelector(s)
document.body.classList.add(isTor ? 'tor' : 'private')
const li = (arr) => arr.map(x => `<li>${x}</li>`).join('')

if (isTor) {
  document.title = 'Tor'
  $('#ic').innerHTML = '<circle cx="12" cy="13" r="8"/><circle cx="12" cy="13" r="5"/><circle cx="12" cy="13" r="2"/><path d="M12 5c0-2 1-3 3-3"/>'
  $('#h').textContent = 'Tor-Fenster'
  $('#sub').textContent = 'Alles in diesem Fenster läuft über das Tor-Netzwerk. Gesucht wird mit DuckDuckGo.'
  $('#q').placeholder = 'Mit DuckDuckGo über Tor suchen oder Adresse (auch .onion) eingeben'
  $('#yes-h').textContent = 'Das schützt das Tor-Fenster'
  $('#yes').innerHTML = li([
    'Dein Provider sieht nur, <b>dass</b> du Tor nutzt – nicht, welche Seiten du besuchst.',
    'Webseiten sehen nicht deine IP-Adresse, sondern die eines Tor-Ausgangsknotens.',
    '.onion-Adressen funktionieren.',
    'Cookies, Verlauf und Cache bleiben nur im Speicher und sind nach dem Schließen weg.',
    'Kein WebRTC-Leck, keine Kamera/Mikrofon/Standort, keine Erweiterungen, nur HTTPS.',
    'Eingebauter Werbe- und Trackerblocker (abschaltbar unter Datenschutz & Sicherheit).',
    'Fingerprint-Schutz: Canvas/WebGL/Audio verrauscht, Grafikkarte, Kerne, Speicher und Bildschirmgröße vereinheitlicht.'
  ])
  $('#no-h').textContent = 'Das schützt es NICHT'
  $('#no').innerHTML = li([
    'Es ist <b>nicht</b> so anonym wie der offizielle Tor Browser: Trotz Fingerprint-Schutz sieht Streifzug aus wie ein Chromium und nicht wie alle anderen Tor-Nutzer.',
    'Wenn du dich irgendwo anmeldest, weiß die Seite natürlich, wer du bist.',
    'Downloads, die du außerhalb öffnest (PDF, Office …), können am Tor vorbei ins Netz gehen.',
    'Für Dinge, bei denen Anonymität wirklich wichtig ist: den Tor Browser von torproject.org nutzen.'
  ])
  $('#status').hidden = false
  $('#toracts').hidden = false
  const render = (s) => {
    $('#dot').className = 'dot ' + s.phase
    $('#st').textContent = { off: 'Tor ist aus', downloading: 'Tor wird eingerichtet', verifying: 'Signatur wird geprüft', connecting: 'Verbinde mit Tor …', ready: 'Verbunden mit dem Tor-Netzwerk', error: 'Problem mit Tor' }[s.phase] || s.phase
    $('#bar').style.width = (s.phase === 'ready' ? 100 : s.progress || 0) + '%'
    $('#msg').textContent = s.phase === 'ready' ? `Tor ${s.version ? '(Expert Bundle ' + s.version + ') ' : ''}läuft${s.source && s.source !== 'mitgeliefert' ? ' – ' + s.source : ''}.` : s.message
    $('#retry').hidden = !(s.phase === 'error' || s.phase === 'off')
    $('#q').disabled = s.phase !== 'ready'
    $('#check').disabled = $('#newid').disabled = s.phase !== 'ready'
  }
  sz.on('tor-status', render)
  sz.invoke('tor.status').then(s => { render(s); if (s.phase === 'off' || s.phase === 'error') sz.invoke('tor.start') })
  $('#retry').onclick = () => sz.invoke('tor.start')
  $('#check').onclick = () => sz.invoke('open', 'https://check.torproject.org/')
  $('#newid').onclick = () => sz.invoke('tor.newIdentity')
  $('#pick').onclick = async () => { const s = await sz.invoke('tor.pickPath'); if (s.found) { await sz.invoke('tor.stop'); sz.invoke('tor.start') } }
} else {
  document.title = 'Privater Tab'
  $('#ic').innerHTML = '<path d="M3 11c2-4 16-4 18 0"/><path d="M5 11l1.5-5h11L19 11"/><circle cx="7.5" cy="15.5" r="3"/><circle cx="16.5" cy="15.5" r="3"/><path d="M10.5 15.5h3"/>'
  $('#h').textContent = 'Privates Fenster'
  $('#sub').textContent = 'Was du hier tust, landet nicht im Verlauf. Beim Schließen des letzten privaten Fensters wird alles gelöscht.'
  $('#q').placeholder = 'Suchen oder Adresse eingeben'
  $('#yes-h').textContent = 'Das schützt ein privates Fenster'
  $('#yes').innerHTML = li([
    'Kein Verlauf, keine Suchvorschläge aus dem Netz.',
    'Cookies, Anmeldungen und Cache nur im Speicher – nach dem Schließen weg.',
    'Getrennt vom normalen Fenster: Seiten erkennen dich nicht über bestehende Cookies wieder.',
    'Berechtigungen (Kamera usw.) werden nicht gespeichert.'
  ])
  $('#no-h').textContent = 'Das schützt es NICHT'
  $('#no').innerHTML = li([
    'Deine IP-Adresse bleibt sichtbar – für Webseiten und deinen Provider.',
    'Dein Arbeitgeber oder Netzwerkbetreiber kann weiterhin sehen, welche Seiten du aufrufst.',
    'Downloads und Lesezeichen bleiben gespeichert.',
    'Für mehr Schutz: <a href="#" id="totor">Tor-Fenster öffnen</a>.'
  ])
  setTimeout(() => { const a = document.getElementById('totor'); if (a) a.onclick = (e) => { e.preventDefault(); sz.invoke('window.open', 'tor') } }, 0)
}

$('#f').addEventListener('submit', (e) => {
  e.preventDefault()
  const v = $('#q').value.trim()
  if (v) sz.invoke('open', v)
})
