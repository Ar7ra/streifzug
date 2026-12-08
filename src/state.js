// Gemeinsamer Zustand: Einstellungen, Lesezeichen, Verlauf usw.
const { Store } = require('./store')

const SEARCH_ENGINES = {
  google: { name: 'Google', url: 'https://www.google.com/search?q=%s', suggest: 'https://suggestqueries.google.com/complete/search?client=firefox&hl=de&q=%s' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s', suggest: 'https://duckduckgo.com/ac/?type=list&q=%s' },
  ecosia: { name: 'Ecosia', url: 'https://www.ecosia.org/search?q=%s', suggest: 'https://ac.ecosia.org/autocomplete?type=list&q=%s' },
  startpage: { name: 'Startpage', url: 'https://www.startpage.com/sp/search?query=%s', suggest: null },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=%s', suggest: 'https://api.bing.com/osjson.aspx?query=%s' }
}

const state = {
  SEARCH_ENGINES,
  NEWTAB: 'streifzug://neuer-tab/',
  ses: null, // Browser-Session (persist:main)
  extensions: null, // ElectronChromeExtensions
  quitting: false,
  closedTabs: [], // für Strg+Umschalt+T
  init() {
    this.settings = new Store('einstellungen', {
      searchEngine: 'google',
      searchSuggestions: true,
      adblock: true,
      restoreSession: true,
      askDownload: false,
      theme: 'system',
      accent: '#5b8def',
      urlWidth: 32,
      pinnedExtensions: null, // IDs der Erweiterungen, die direkt in der Leiste stehen
      newExtensionsPinned: false,
      homeButton: false,
      homepage: 'streifzug://neuer-tab/',
      // Datenschutz & Sicherheit
      dohProvider: 'quad9',
      dohStrict: false,
      dohCustom: '',
      httpsOnly: true,
      allowHttpHosts: [],
      block3pCookies: true,
      cookieExceptions: [],
      stripTracking: true,
      gpc: true,
      webrtcProtect: true,
      proxyMode: 'off',
      proxyHost: '127.0.0.1',
      proxyPort: 1080,
      clearCookiesOnExit: false,
      cookieKeep: [],
      torPath: '',
      torAdblock: true,
      autoUpdate: true,
      popupBlock: true,
      popupAllow: [],
      fingerprintProtect: true,
      fpExceptions: []
    })
    this.bookmarks = new Store('lesezeichen', { items: [] })
    this.history = new Store('verlauf', { items: [] })
    this.webapps = new Store('webapps', { items: [] })
    this.session = new Store('sitzung', { windows: [] })
    this.permissions = new Store('berechtigungen', { sites: {} })
    this.userExtensions = new Store('erweiterungen', { items: [] })
    this.downloadStore = new Store('downloads', { items: [] }, { serialize: d => ({ items: d.items.filter(i => !i.ephemeral) }) })
  },
  searchUrl(q, engine) {
    const eng = SEARCH_ENGINES[engine || this.settings.data.searchEngine] || SEARCH_ENGINES.google
    return eng.url.replace('%s', encodeURIComponent(q))
  }
}

module.exports = state
