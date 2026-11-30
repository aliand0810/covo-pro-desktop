'use strict';
/* Adresse(s) du site COVO.
   Le logiciel utilise TOUJOURS la même adresse que le site publié :
   • au démarrage, il interroge l'adresse connue ; si le site a déménagé (redirection GitHub Pages vers
     un nouveau nom de domaine), il adopte automatiquement la nouvelle adresse ;
   • les données du logiciel suivent : elles sont recopiées de l'ancienne adresse vers la nouvelle ;
   • les anciennes adresses restent reconnues (liens, raccourcis). */
const { net, BrowserWindow } = require('electron');
const cfgMod = require('./config');

let bases = [];
const MIG = '__covo_migrate__.html';
function norm(u) { const x = new URL(u); if (!x.pathname.endsWith('/')) x.pathname += '/'; x.search = ''; x.hash = ''; return x.href; }
function set(list) { bases = [...new Set(list.filter(Boolean).map(norm))].map(u => new URL(u)); }
function current() { return bases[0]; }
function all() { return bases.map(b => b.href); }
function match(u) {
    let x; try { x = new URL(u); } catch (e) { return null; }
    for (const b of bases) if (x.origin === b.origin && (x.pathname + '/').startsWith(b.pathname)) return { b, x };
    return null;
}
function rel(u) { const m = match(u); if (!m) return null; let r = decodeURIComponent(m.x.pathname.slice(m.b.pathname.length)); if (!r || r.endsWith('/')) r += 'index.html'; return r; }

// Le site a-t-il déménagé ? (GitHub Pages redirige l'ancienne adresse vers le nouveau domaine)
async function follow() {
    const cur = current();
    const probe = process.env.COVO_TEST_PROBE || new URL('desktop-manifest.json', cur).href;
    try {
        const loc = await new Promise((resolve) => {
            let done = false; const fin = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
            const t = setTimeout(() => { try { req.abort(); } catch (e) {} fin(null); }, 4000);
            const req = net.request({ url: probe, redirect: 'manual', bypassCustomProtocolHandlers: true, cache: 'no-cache' });
            req.on('redirect', (status, method, url) => { try { req.abort(); } catch (e) {} fin([301, 302, 307, 308].includes(status) ? url : null); });
            req.on('response', (r) => { r.on('data', () => {}); r.on('end', () => {}); fin(null); });
            req.on('error', () => fin(null));
            req.end();
        });
        if (!loc) return null;
        const to = new URL(loc, probe); if (to.protocol !== 'https:') return null;
        to.pathname = to.pathname.replace(/desktop-manifest\.json$/, '');
        const nb = norm(to.href); if (nb === cur.href) return null;
        return { from: cur.href, to: nb };
    } catch (e) { return null; }      // hors connexion : on garde l'adresse connue
}
function adopt(to, from) {
    const c = cfgMod.load();
    const aliases = [...new Set([from, ...(c.aliases || [])].filter(u => u && norm(u) !== norm(to)))];
    cfgMod.saveUser({ base: to, aliases });
    set([to, ...aliases]);
}
// Recopie le stockage du logiciel d'une adresse à l'autre (une fenêtre invisible, page vide servie localement)
function hidden() { return new BrowserWindow({ show: false, width: 200, height: 200, webPreferences: { contextIsolation: true, backgroundThrottling: false } }); }
function shut(w) { return new Promise((res) => { if (!w || w.isDestroyed()) return res(); w.once('closed', res); setImmediate(() => { try { w.close(); } catch (e) { res(); } }); }); }
async function readStorage(base, w0) {
    const w = w0 || hidden();
    try { await w.loadURL(new URL(MIG, base).href); return JSON.parse(await w.webContents.executeJavaScript('JSON.stringify(Object.assign({}, localStorage))', true)); }
    finally { if (!w0) await shut(w); }
}
async function writeStorage(base, data, opts, w0) {
    const w = w0 || hidden();
    try {
        await w.loadURL(new URL(MIG, base).href);
        return await w.webContents.executeJavaScript('(function(d,o){var n=0;if(o.onlyIfEmpty&&localStorage.getItem("covo_products"))return -1;if(o.replace)localStorage.clear();for(var k in d){try{localStorage.setItem(k,d[k]);n++}catch(e){}}return n})(' + JSON.stringify(data) + ',' + JSON.stringify(opts || {}) + ')', true);
    } finally { if (!w0) await shut(w); }
}
async function migrate(from, to) {
    const w = hidden();
    try { const d = await readStorage(from, w); if (!Object.keys(d).length) return 0; return await writeStorage(to, d, { onlyIfEmpty: true }, w); }
    catch (e) { return 0; } finally { await shut(w); }
}
module.exports = { set, current, all, match, rel, follow, adopt, migrate, readStorage, writeStorage, MIG };
