'use strict';
/* Journal de diagnostic (sans aucun secret) : %APPDATA%\COVO Pro\covo-desktop.log */
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const mem = [];
function file() { return path.join(app.getPath('userData'), 'covo-desktop.log'); }
function log(...a) {
    const line = new Date().toISOString().replace('T', ' ').slice(0, 19) + '  ' + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ')
        .replace(/(GOCSPX-)[\w-]+/g, '$1•••').replace(/("?(client_secret|refresh_token|access_token|code)"?[=:]\s*"?)[^"&\s,}]+/gi, '$1•••');
    mem.push(line); if (mem.length > 300) mem.shift();
    try { const f = file(); if (fs.existsSync(f) && fs.statSync(f).size > 300 * 1024) fs.renameSync(f, f + '.old'); fs.appendFileSync(f, line + '\n'); } catch (e) {}
}
function recent(n) { return mem.slice(-(n || 80)).join('\n'); }
module.exports = { log, recent, file };
