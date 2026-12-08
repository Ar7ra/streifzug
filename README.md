# Streifzug

Ein schlanker Browser auf Chromium-Basis (Electron) mit:

- **Tabs und Adressleiste in einer einzigen Zeile**
- **verschiebbaren Tabs**: Ziehen zum Umsortieren, nach unten aus der Leiste ziehen ergibt ein neues Fenster, auf die Tableiste eines anderen Fensters ziehen verschiebt den Tab dorthin
- **Web-Apps in der Taskleiste**: Jede Seite lässt sich als eigene App speichern, mit eigenem Fenster, eigenem Symbol, eigenem Taskleisten-Knopf und Verknüpfungen auf dem Desktop und im Startmenü
- **Chrome- und Firefox-Add-ons**: direkt aus dem Chrome Web Store, per Link von addons.mozilla.org oder aus einer `.crx`-, `.xpi`- oder `.zip`-Datei bzw. einem entpackten Ordner
- Lesezeichen (mit Import/Export im HTML-Format), Verlauf, Downloads, eingebautem Werbe- und Trackerblocker, Suche auf der Seite, Zoom, Sitzungswiederherstellung, Hell- und Dunkelmodus, Akzentfarbe, Rechtschreibprüfung, PDF-Betrachter, Berechtigungsabfragen (Kamera, Mikrofon, Standort …) und den üblichen Tastenkürzeln

## Automatische Updates

Streifzug holt sich neue Versionen von den GitHub-Releases unter `github.com/Ar7ra/streifzug`. Das Update lädt im Hintergrund, und zwar nur die geänderten Teile. Installiert wird beim Schließen, beim nächsten Start läuft die neue Version. Ist ein Update bereit, zeigt der Menüknopf ⋮ einen grünen Punkt.

Zwei GitHub-Abläufe (Ordner `.github/workflows`) erledigen die Arbeit:

- **Release**: baut den Windows-Installer und das Linux-AppImage und veröffentlicht sie. Starten lässt sich der Ablauf von Hand (Actions → Release → Run workflow) oder durch einen Tag `v…`.
- **Chromium-Update**: läuft jeden Montag. Er holt die neueste Electron-/Chromium-Version der aktuellen Hauptversion und die Sicherheitsupdates der Bibliotheken. Wenn sich etwas geändert hat, erhöht er die Versionsnummer und baut automatisch ein neues Release.
- **Dependabot** meldet neue *Hauptversionen*, z. B. Electron 46, als Pull Request. Die prüfst du kurz und übernimmst sie, weil sie gelegentlich etwas verändern.

Selbst aktualisieren kann sich nur die **installierte** Version, nicht die ZIP-Fassung.

## Starten (Windows)

**Fertige Version:** `Streifzug-1.0.0-win.zip` entpacken, zum Beispiel nach `C:\Users\<du>\Programme\Streifzug`, und `Streifzug.exe` starten.
Da die App nicht signiert ist, zeigt Windows SmartScreen beim ersten Start „Unbekannter Herausgeber“ an. Dann auf **Weitere Informationen → Trotzdem ausführen** klicken.

> Wichtig: Den Ordner nach dem Anlegen von Web-Apps nicht mehr verschieben, denn die Verknüpfungen zeigen auf `Streifzug.exe`. Falls du ihn doch verschiebst: Unter `streifzug://apps` bei jeder App den Haken „Desktop“ bzw. „Startmenü“ einmal aus- und wieder einschalten. Danach sind die Verknüpfungen neu geschrieben.

**Aus dem Quellcode** (dafür muss Node.js 20 oder neuer installiert sein):

```powershell
cd streifzug
npm install
npm start              # direkt starten
npm run dist:win       # Installer (NSIS) + ZIP bauen → Ordner dist\
```

## Starten (Linux / EndeavourOS)

```bash
cd streifzug
npm install
npm start
npm run dist:linux     # AppImage + pacman-Paket → dist/
```

## Datenschutz & Sicherheit

Unter `streifzug://datenschutz` (Menü ⋮ → Datenschutz & Sicherheit) gibt es eine Übersicht, was gerade aktiv ist, und alle Schalter dazu.

- **DNS über HTTPS** (Standard: Quad9, das zusätzlich Phishing- und Schadseiten blockt). Damit sieht dein Provider deine DNS-Anfragen nicht mehr, und **Encrypted Client Hello** verschlüsselt den Namen der Seite überall dort, wo die Seite ECH anbietet. Der „strenge Modus“ fällt nie auf das DNS des Providers zurück, kann aber Namen aus dem Heimnetz oder aus Tailscale stören.
- **Nur HTTPS**: Aus http:// wird automatisch https://. Bietet eine Seite kein HTTPS an, kann man sie auf der Fehlerseite bewusst unsicher öffnen. Adressen aus dem Heimnetz sind ausgenommen.
- **Drittanbieter-Cookies** werden blockiert (Ausnahmen sind möglich), **Tracking-Parameter** wie utm_…, fbclid oder gclid fliegen aus Links, **GPC** („nicht verkaufen/teilen“) wird mitgeschickt, und der **WebRTC-Schutz** verhindert IP-Lecks.
- **Proxy/VPN**: SOCKS5 oder HTTP für normale und private Fenster. WebRTC wird dann durch den Proxy gezwungen.
- **Cookies beim Beenden löschen**, mit einer Liste „angemeldet bleiben auf …“.
- Heruntergeladene Dateien bekommen unter Windows die Markierung „aus dem Internet“, damit SmartScreen und Defender sie prüfen.

## Private Fenster und Tor-Fenster

- **Privates Fenster** (Strg+Umschalt+N): Kein Verlauf, keine Suchvorschläge, alles bleibt nur im Arbeitsspeicher und ist nach dem Schließen weg.
- **Tor-Fenster** (Alt+Umschalt+N): Alles in diesem Fenster läuft über das Tor-Netzwerk, auch .onion-Adressen funktionieren.
  - Beim ersten Mal lädt Streifzug das offizielle *Tor Expert Bundle* von torproject.org. Bevor es gestartet wird, prüft Streifzug die **digitale Signatur des Tor-Projekts**. Der Schlüssel (`EF6E 286D DA85 EA2A 4BA7 DE68 4E2C 6E87 9329 8290`) ist fest eingetragen.
  - Statt des Downloads kannst du auch ein eigenes tor.exe angeben, z. B. aus einem installierten Tor Browser.
  - Solange Tor nicht verbunden ist, lässt das Fenster gar nichts ins Netz.
  - Im Tor-Fenster gibt es keine Erweiterungen, keine Kamera, kein Mikrofon und keinen Standort, kein WebRTC und nur HTTPS. Gesucht wird mit DuckDuckGo. Der eingebaute Werbe- und Trackerblocker ist aktiv (abschaltbar).
  - „Neue Identität“ schließt alle Tor-Tabs, löscht die Daten und holt neue Tor-Kanäle.
  - **Grenze:** Das Tor-Fenster ist nicht so anonym wie der Tor Browser, weil Streifzug wie ein normaler Chromium aussieht und sich per Fingerprinting leichter wiedererkennen lässt. Wenn Anonymität wirklich zählt, nimm den Tor Browser.

## Web-Apps in der Taskleiste

1. Seite öffnen. Dann entweder das Bildschirm-Symbol in der Adressleiste anklicken oder per Rechtsklick „Seite als App in der Taskleiste speichern…“ wählen.
2. Name, Adresse und Symbol festlegen. Als Symbol kommt das Seitensymbol infrage (Streifzug sucht automatisch das größte, das die Seite anbietet), ein Buchstabe in einer Farbe deiner Wahl oder ein eigenes Bild.
3. **Speichern und öffnen**: Die App startet in ihrem eigenen Fenster.
4. **Windows:** Rechtsklick auf das Symbol der App in der Taskleiste → **An Taskleiste anheften**. Ab dann startet der Knopf direkt die App. Alternativ geht das über den Startmenü-Eintrag (Rechtsklick → An Taskleiste anheften).

Web-Apps teilen sich die Anmeldungen mit dem Browser. Wenn du also im Browser bei WhatsApp Web angemeldet bist, bist du es auch in der App. Links zu fremden Seiten öffnet die App im Browser.
Verwalten (umbenennen, Adresse ändern, Verknüpfungen, löschen) kannst du die Apps unter `streifzug://apps`.

## Erweiterungen

Unter `streifzug://erweiterungen` (Menü ⋮ → Erweiterungen):

- **Chrome Web Store**: Store öffnen und bei einer Erweiterung auf „Hinzufügen“ klicken. Erweiterungen aus dem Store aktualisieren sich automatisch.
- **Firefox-Add-ons**: Link von addons.mozilla.org einfügen und auf **Installieren** klicken. Streifzug lädt die `.xpi` und baut sie für Chromium um: Es fügt den `browser.*`-Polyfill ein, wandelt `menus` in `contextMenus` um und setzt Firefox-MV3-Hintergrundskripte auf MV2.
- **Datei/Ordner**: `.crx`, `.xpi`, `.zip` oder ein entpackter Ordner mit `manifest.json`. Wenn du auf einer Seite eine `.crx`/`.xpi` herunterlädst, bietet Streifzug die Installation direkt an.

Die Symbole der Erweiterungen erscheinen rechts in der Leiste, mit Popup und Badge.

## Tastenkürzel

| Kürzel | Funktion |
|---|---|
| Strg+T / Strg+N | Neuer Tab / neues Fenster |
| Strg+W | Tab schließen |
| Strg+Umschalt+T | Geschlossenen Tab wiederherstellen |
| Strg+Tab, Strg+1…9 | Tab wechseln |
| Strg+L, F6, Alt+D | Adressleiste |
| `%` + Text in der Adressleiste (oder Strg+Umschalt+A) | In offenen Tabs suchen |
| Alt+Enter in der Adressleiste | In neuem Tab öffnen |
| Strg+F, F3 | Auf Seite suchen |
| Strg+D | Lesezeichen |
| Strg+H / Strg+J / Strg+Umschalt+O | Verlauf / Downloads / Lesezeichen |
| Strg + / − / 0 | Zoom |
| F5, Strg+R (mit Umschalt: ohne Cache) | Neu laden |
| F11 / F12 | Vollbild / Entwicklertools |
| Mittlere Maustaste auf einem Tab | Tab schließen |
| Rechtsklick auf Zurück/Vorwärts | Verlaufsliste |

## Grenzen (ehrlich gesagt)

- **Kein DRM (Widevine)**: Netflix, Disney+, Amazon Prime Video und andere Seiten mit Kopierschutz spielen in Electron-Browsern keine Videos ab. YouTube, Twitch und Ähnliches funktionieren.
- **Keine Chrome-Synchronisierung** und kein eingebauter Passwortmanager. Am einfachsten installierst du dafür z. B. Bitwarden aus dem Chrome Web Store.
- **Erweiterungen**: Die gängigen Schnittstellen funktionieren (Tabs, Popups, Kontextmenüs, Speicher, Nachrichten, Werbeblocker-Regeln …). Sehr spezielle Dinge wie Seitenleisten, Proxy-Steuerung oder Firefox-Designs fehlen.
- **Linux**: Web-Apps bekommen einen eigenen Starter im Anwendungsmenü. In der Kontrollleiste werden ihre Fenster aber zusammen mit dem Browser gruppiert, weil alle Fenster zu einem Prozess gehören.
- **Updates**: Streifzug aktualisiert sich nicht selbst. Für eine neuere Chromium-Version `npm update electron` ausführen und neu bauen.

## Daten

Alle Einstellungen, Lesezeichen, der Verlauf, die Web-Apps und die Erweiterungen liegen in

- Windows: `%APPDATA%\Streifzug`
- Linux: `~/.config/Streifzug`

## Aufbau des Codes

```
src/main.js            Start, interne Seiten (streifzug://), IPC, Downloads, Berechtigungen, Vorschläge
src/browser-window.js  Fenster mit Leiste, Tabs (WebContentsView), Tastenkürzel, Menüs, Tab-Verschieben
src/webapps.js         Web-Apps: Symbolsuche, ICO-Erzeugung, Verknüpfungen, App-Fenster
src/extensions.js      Chrome-Web-Store, CRX/XPI/ZIP-Installation, Firefox-Umbau
src/adblock.js         Werbeblocker (@ghostery/adblocker-electron)
src/ui/                Die eine Leiste (HTML/CSS/JS)
src/pages/             Neuer Tab, Einstellungen, Lesezeichen, Verlauf, Downloads, Erweiterungen, Web-Apps, Fehlerseite
```
