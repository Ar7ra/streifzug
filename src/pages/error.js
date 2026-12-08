const p = new URLSearchParams(location.search)
const url = p.get('url') || ''
const code = +p.get('code')
const desc = p.get('desc') || ''
let host = url
try { host = new URL(url).hostname } catch {}
const texts = {
  '-105': ['Server nicht gefunden', `Die Adresse von ${host} konnte nicht aufgelöst werden. Stimmt die Schreibweise?`],
  '-106': ['Keine Internetverbindung', 'Prüfe WLAN oder Netzwerkkabel und versuche es erneut.'],
  '-102': ['Verbindung abgelehnt', `${host} hat die Verbindung abgelehnt. Läuft der Dienst?`],
  '-118': ['Zeitüberschreitung', `${host} hat zu lange nicht geantwortet.`],
  '-137': ['Server nicht gefunden', `Die Adresse von ${host} konnte nicht aufgelöst werden.`],
  '-200': ['Zertifikatsfehler', `Das Sicherheitszertifikat von ${host} ist ungültig. Die Seite wurde zu deinem Schutz nicht geladen.`],
  '-201': ['Zertifikat abgelaufen', `Das Sicherheitszertifikat von ${host} ist abgelaufen oder die Uhrzeit deines Rechners stimmt nicht.`],
  '-202': ['Zertifikat nicht vertrauenswürdig', `Das Zertifikat von ${host} stammt von keiner bekannten Stelle.`]
}
texts['-130'] = p.get('profile') === 'tor'
  ? ['Tor ist noch nicht verbunden', 'Solange keine Verbindung zum Tor-Netzwerk besteht, lässt das Tor-Fenster absichtlich gar nichts ins Netz. Den Status siehst du links oben am Tor-Knopf.']
  : ['Proxy nicht erreichbar', 'Der unter Datenschutz & Sicherheit eingestellte Proxy bzw. das VPN antwortet nicht.']
const t = texts[String(code)] || ['Diese Seite ist nicht erreichbar', `${host} konnte nicht geladen werden.`]
document.title = t[0]
document.getElementById('t').textContent = t[0]
document.getElementById('d').textContent = t[1]
document.getElementById('c').textContent = `${desc} (${code})`
document.getElementById('retry').onclick = () => { location.href = url }
document.getElementById('back').onclick = () => history.go(-2)

const insecure = p.get('insecure')
if (insecure && p.get('profile') !== 'tor') {
  document.getElementById('t').textContent = 'Keine sichere Verbindung möglich'
  document.getElementById('d').textContent = `${host} bietet anscheinend kein HTTPS an. Streifzug hat die Seite deshalb nicht geladen. Unverschlüsselt kann dein Provider (oder jeder im WLAN) mitlesen und Inhalte verändern.`
  const b = document.getElementById('insecure')
  b.hidden = false
  b.onclick = async () => { await sz.invoke('allowHttp', insecure); location.href = insecure }
}
