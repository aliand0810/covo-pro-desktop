'use strict';
/* Réglages : valeurs par défaut (config.default.json, fourni avec le logiciel)
   complétées par %APPDATA%/COVO Pro/config.json (propre à ce PC, jamais publié). */
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
function read(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return {}; } }
function userFile() { return path.join(app.getPath('userData'), 'config.json'); }
function load() {
    const def = read(path.join(__dirname, '..', 'config.default.json'));
    const usr = read(userFile());
    const c = Object.assign({ base: 'https://aliand0810.github.io/Covo-pro/', home: 'app', display: 'maximized', devtools: false }, def, usr);
    c.google = Object.assign({}, def.google || {}, usr.google || {});
    if (process.env.COVO_BASE) c.base = process.env.COVO_BASE;
    if (process.env.COVO_UPDATE_URL) c.updateUrl = process.env.COVO_UPDATE_URL;
    return c;
}
function saveUser(patch) {
    const cur = read(userFile());
    const next = Object.assign(cur, patch, { google: patch.google === null ? {} : Object.assign({}, cur.google || {}, patch.google || {}) });
    fs.mkdirSync(path.dirname(userFile()), { recursive: true });
    fs.writeFileSync(userFile(), JSON.stringify(next, null, 2));
    return next;
}
module.exports = { load, saveUser };
