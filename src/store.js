// Einfache JSON-Ablage im Benutzerordner (…/Streifzug/*.json)
const fs = require('fs')
const path = require('path')
const { app } = require('electron')

const all = new Set()

class Store {
  constructor(name, defaults, { serialize } = {}) {
    this.serialize = serialize
    this.file = path.join(app.getPath('userData'), name + '.json')
    this.data = structuredClone(defaults)
    try {
      const loaded = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      if (Array.isArray(defaults)) this.data = Array.isArray(loaded) ? loaded : this.data
      else this.data = Object.assign(this.data, loaded)
    } catch {}
    this._timer = null
    all.add(this)
  }
  save() {
    clearTimeout(this._timer)
    this._timer = setTimeout(() => this.flush(), 400)
  }
  flush() {
    clearTimeout(this._timer)
    this._timer = null
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.serialize ? this.serialize(this.data) : this.data, null, 1))
      fs.renameSync(this.file + '.tmp', this.file)
    } catch (e) {
      console.error('Speichern fehlgeschlagen', this.file, e)
    }
  }
  static flushAll() {
    for (const s of all) if (s._timer) s.flush()
  }
}

module.exports = { Store }
