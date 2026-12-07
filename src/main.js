/* COVO Pro — version Windows (prototype)
   • Le contenu (COVO Pro + satellites) est servi depuis le disque, SOUS LA VRAIE ADRESSE du site
     (ex. https://aliand0810.github.io/Covo-pro/) : mêmes données partagées entre fenêtres, même
     synchronisation instantanée (évènements storage / BroadcastChannel), Firebase et Drive inchangés.
   • Toutes les autres adresses passent normalement par le réseau.
   • Google Drive : connexion via le navigateur de Windows (non bloquée par Google) + jeton
     d'actualisation chiffré → sauvegardes automatiques sans fenêtre de reconnexion.
   • Mises à jour : seuls les fichiers modifiés sont téléchargés (contenu) ; le logiciel lui-même
     se met à jour en différentiel (electron-updater). */
'use strict';
const { app, BrowserWindow, protocol, net, shell, ipcMain, Menu, nativeTheme, dialog, screen, session, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const cfgMod = require('./config');
const google = require('./google');
const content = require('./content');
const site = require('./site');
const pair = require('./pair');
const browser = require('./browser');
const { log, recent, file: logFile } = require('./log');
const nfcMod = require('./nfc');

if (process.env.COVO_USERDATA) app.setPath('userData', process.env.COVO_USERDATA);   // tests
const CFG = cfgMod.load();
const AUTOSTART = process.argv.includes('--autostart');            // lancé par Windows à l'ouverture de session → plein écran
site.set([CFG.base, ...(CFG.aliases || [])]);     // adresse actuelle du site + anciennes adresses
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
const GIS_SHIM = fs.readFileSync(path.join(__dirname, 'gis-shim.js'), 'utf8');
const SAT_PROTO = { caisse: 'caisse', fidelite: 'fidelite', gestion: 'gestion', appro: 'appro', finances: 'finances', historique: 'historique', clotures: 'clotures', projets: 'projets', admin: 'admin' };

app.setAppUserModelId('fr.covo.pro');
if (!app.requestSingleInstanceLock()) { app.quit(); return; }
protocol.registerSchemesAsPrivileged([]);   // https reste un schéma standard : rien à déclarer

const wins = new Set();

/* ── Taille d'affichage (zoom) ──
   « auto » : adaptée à l'écran de l'ordinateur (largeur/hauteur utiles, mise à l'échelle Windows comprise),
   recalculée si la fenêtre change d'écran. Sinon : valeur choisie (Ctrl + / Ctrl − / Ctrl+molette), mémorisée. */
const ZSTEPS = [0.5, 0.55, 0.6, 0.67, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.1, 1.25, 1.5];
let zoomPref = CFG.zoom == null ? 'auto' : CFG.zoom;
function autoZoom(win) {
    let wa; try { wa = screen.getDisplayMatching(win.getBounds()).workAreaSize; } catch (e) { wa = screen.getPrimaryDisplay().workAreaSize; }
    const z = Math.min(1, wa.width / 1700, wa.height / 900);
    return Math.max(0.6, Math.floor(z * 20) / 20);      // par pas de 5 %
}
function zoomFor(win) { return zoomPref === 'auto' ? autoZoom(win) : Math.min(1.5, Math.max(0.5, +zoomPref || 1)); }
function applyZoom(win, notify) {
    if (!win || win.isDestroyed()) return; const z = zoomFor(win);
    if (Math.abs(win.webContents.getZoomFactor() - z) > 0.001) win.webContents.setZoomFactor(z);
    if (notify) win.webContents.send('covo:zoom', { z, auto: zoomPref === 'auto', first: notify === 'first' });
}
function setZoom(v, from) {
    zoomPref = v; cfgMod.saveUser({ zoom: v });
    for (const w of wins) applyZoom(w, w === from ? true : false);
}
function stepZoom(win, dir) {
    const cur = win.webContents.getZoomFactor();
    const next = dir > 0 ? (ZSTEPS.find(z => z > cur + 0.001) || ZSTEPS[ZSTEPS.length - 1]) : ([...ZSTEPS].reverse().find(z => z < cur - 0.001) || ZSTEPS[0]);
    setZoom(next, win);
}
function inBase(u) { return !!site.match(u); }
function relOf(u) { return site.rel(u); }

/* ── Service du contenu local sous l'adresse du site ── */
function serve() {
    protocol.handle('https', async (req) => {
        if (inBase(req.url) && (req.method === 'GET' || req.method === 'HEAD')) {
            const rel = relOf(req.url);
            if (rel === site.MIG) return new Response('<!doctype html><title>COVO</title>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
            if (/(^|\/)sw\.js$/.test(rel)) return new Response('', { status: 404 });          // pas de service worker : le logiciel gère ses mises à jour
            const f = content.file(rel);
            if (f) {
                const ext = path.extname(f).toLowerCase();
                return new Response(req.method === 'HEAD' ? null : fs.readFileSync(f), { status: 200, headers: { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': 'no-cache' } });
            }
        }
        if (/^https:\/\/accounts\.google\.com\/gsi\/client/.test(req.url)) return new Response(GIS_SHIM, { status: 200, headers: { 'content-type': 'text/javascript; charset=utf-8' } });   // connexion Google gérée par le logiciel
        return net.fetch(req, { bypassCustomProtocolHandlers: true });
    });
}

/* ── Fenêtres ── */
function iconPath() { const p = path.join(__dirname, '..', 'build', 'icon.png'); return fs.existsSync(p) ? p : undefined; }
function winOpts(extra) {
    return Object.assign({
        width: 1280, height: 820, minWidth: 360, minHeight: 480, show: false, autoHideMenuBar: true,
        backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0f17' : '#0b0f17', icon: iconPath(),
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false, backgroundThrottling: false, spellcheck: false }
    }, extra || {});
}
let firstZoomShown = false;
function wc0(w) { return w.webContents; }
function decorate(win) {
    // 💡 Bande LED (Web Bluetooth) : Electron n'a pas de fenêtre de choix d'appareil → on choisit la bande LED_BLE… (ou on propose la liste)
    win.webContents.on('select-bluetooth-device', (event, devices, callback) => {
        event.preventDefault();
        const led = devices.find(d => /^LED/i.test(d.deviceName || ''));
        if (led) { clearTimeout(win._btT); win._btT = 0; return callback(led.deviceId); }
        if (win._btAuto) { if (!win._btT) win._btT = setTimeout(() => { win._btT = 0; win._btAuto = false; callback(''); }, 10000); return; }   // connexion automatique : bande introuvable → abandon discret
        if (!win._btT) win._btT = setTimeout(() => {           // aucune bande trouvée en 8 s : choix manuel parmi les appareils vus
            win._btT = 0; const L = (win._btList || []).filter(d => d.deviceName);
            if (!L.length) return callback('');
            const r = dialog.showMessageBoxSync(win, { type: 'question', title: 'Bande LED', message: 'Choisissez la bande LED', buttons: L.slice(0, 8).map(d => d.deviceName).concat(['Annuler']), cancelId: Math.min(L.length, 8) });
            callback(r < Math.min(L.length, 8) ? L[r].deviceId : '');
        }, 8000);
        win._btList = devices;
    });
    wins.add(win);
    win.on('closed', () => wins.delete(win));
    wc0(win).on('did-finish-load', () => applyZoom(win, CFG.zoom == null && !firstZoomShown ? (firstZoomShown = true, 'first') : false));
    wc0(win).on('zoom-changed', (e, dir) => stepZoom(win, dir === 'in' ? 1 : -1));       // Ctrl + molette
    let mvT = 0; win.on('move', () => { if (zoomPref !== 'auto') return; clearTimeout(mvT); mvT = setTimeout(() => applyZoom(win, false), 400); });   // changement d'écran
    win.once('ready-to-show', () => { if (CFG.display === 'fullscreen' || AUTOSTART) win.setFullScreen(true); else if (CFG.display !== 'normal') win.maximize(); win.show(); });
    const wc = win.webContents;
    wc.setWindowOpenHandler(({ url, frameName }) => {
        if (!url || url === 'about:blank' || url.startsWith('about:')) return { action: 'allow', overrideBrowserWindowOptions: { width: 900, height: 900, autoHideMenuBar: true, icon: iconPath() } };   // tickets, impressions
        const proto = url.match(/^web\+covos([a-z]+):/);
        if (proto) { openApp(SAT_PROTO[proto[1]] || proto[1]); return { action: 'deny' }; }
        if (inBase(url)) return { action: 'allow', overrideBrowserWindowOptions: winOpts() };    // satellite : vraie fenêtre d'application
        shell.openExternal(url).catch(() => {});                                                  // WhatsApp, SumUp, mailto, sms… → applis de Windows
        return { action: 'deny' };
    });
    wc.on('did-create-window', (child) => decorate(child));
    // La page demande « quitter quand même ? » (panier en cours…) : Electron l'ignorerait en silence → vraie question
    wc.on('will-prevent-unload', (e) => {
        if (win._covoReloading) { win._covoReloading = false; e.preventDefault(); return; }       // actualisation : le panier est déjà mis de côté
        const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Rester', 'Fermer quand même'], defaultId: 0, cancelId: 0, title: 'COVO Pro', message: 'Une opération est en cours (par exemple un panier non validé).', detail: 'Si vous fermez maintenant, elle sera perdue.' });
        if (r === 1) e.preventDefault();
    });
    wc.on('did-finish-load', () => { const st = content.staged(); if (st) wc.send('covo:update-ready', Object.assign({ ready: true }, st)); });   // fenêtre ouverte après coup : elle voit aussi la mise à jour prête
    wc.on('will-navigate', (e, url) => {
        const proto = url.match(/^web\+covos([a-z]+):/);
        if (proto) { e.preventDefault(); openApp(SAT_PROTO[proto[1]] || proto[1]); return; }
        if (!inBase(url) && !/^https:\/\/(accounts\.google\.com|[a-z0-9-]+\.googleapis\.com)\//.test(url)) { e.preventDefault(); shell.openExternal(url).catch(() => {}); }
    });
    wc.on('before-input-event', (e, inp) => {
        if (inp.type !== 'keyDown') return;
        if (inp.control && !inp.alt && (inp.key === '+' || inp.key === '=' || inp.code === 'NumpadAdd')) { stepZoom(win, 1); e.preventDefault(); return; }
        if (inp.control && !inp.alt && (inp.key === '-' || inp.code === 'NumpadSubtract')) { stepZoom(win, -1); e.preventDefault(); return; }
        if (inp.control && !inp.alt && (inp.key === '0' || inp.code === 'Numpad0')) { setZoom('auto', win); e.preventDefault(); return; }
        if (inp.control && inp.shift && inp.key.toLowerCase() === 'g') { google.openSetup(); e.preventDefault(); return; }   // fenêtre Google / réinitialisation
        if (inp.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
        else if ((inp.control && inp.key.toLowerCase() === 'r') || inp.key === 'F5') { saveCartThenReload(win); e.preventDefault(); }
        else if (inp.key === 'F12' && CFG.devtools) { wc.toggleDevTools(); e.preventDefault(); }
    });
    // Fermeture de COVO Pro : dernière sauvegarde Drive (si connecté) avant de quitter
    let closing = false;
    win.on('close', (e) => {
        if (closing || !/\/app\//.test(wc.getURL())) return;
        e.preventDefault(); closing = true;
        const t = setTimeout(() => win.destroy(), 8000);
        wc.executeJavaScript("(async()=>{try{const s=window._gdGetState&&window._gdGetState();if(s&&s.connected&&typeof window.gdriveSaveNow==='function')await window.gdriveSaveNow();}catch(e){}})()", true)
            .catch(() => {}).finally(() => { clearTimeout(t); win.destroy(); });
    });
}
function openApp(folder) {
    const target = new URL((folder || CFG.home).replace(/^\/|\/$/g, '') + '/', site.current()).href;
    for (const w of wins) { try { if (w.webContents.getURL().startsWith(target)) { if (w.isMinimized()) w.restore(); w.focus(); return w; } } catch (e) {} }
    const w = new BrowserWindow(winOpts()); decorate(w); w.loadURL(target); return w;
}
function saveCartThenReload(win) {
    win._covoReloading = true;
    win.webContents.executeJavaScript("try{if(typeof cart!=='undefined'&&cart&&cart.length)sessionStorage.setItem('covo_reload_cart',JSON.stringify(cart))}catch(e){}", true).catch(() => {}).finally(() => win.webContents.reload());
}
function broadcast(ch, data) { for (const w of wins) { try { w.webContents.send(ch, data); } catch (e) {} } }

/* ── Échanges avec les pages ── */
ipcMain.handle('covo:token', (e, o) => google.token(o || {}, BrowserWindow.fromWebContents(e.sender)));
ipcMain.handle('covo:revoke', () => google.revoke());
ipcMain.handle('covo:google-setup', async (e, o) => {
    const r = await google.setup(o);
    // connexion réussie : COVO Pro et les satellites ouverts se reconnectent tout seuls (sans nouvelle fenêtre Google)
    if (r && r.access_token) for (const w of wins) w.webContents.executeJavaScript("try{localStorage.setItem('gdrive_connected','1');if(typeof gdriveConnect==='function')gdriveConnect()}catch(e){}", true).catch(() => {});
    return r && r.access_token ? Object.assign({ ok: true }, google.status()) : r;
});
ipcMain.handle('covo:google-open-setup', () => { google.openSetup(); return true; });
async function applyImport(d, from) {
    if (d.email || (d.ls && d.ls.gdrive_client_id)) google.setHint(d.email, d.ls && d.ls.gdrive_client_id);
    const ls = d.ls || {}, n = Object.keys(ls).length;
    log('appairage: reçu de Chrome', (d.origin || '?'), n + ' clés', d.email ? 'compte ' + d.email : 'sans compte');
    if (!n) return { ok: true, email: d.email || '', imported: 0 };
    let cur = {}; try { cur = await site.readStorage(site.current().href); } catch (x) {}
    const has = (() => { try { return (JSON.parse(cur.covo_products || '[]') || []).length; } catch (x) { return 0; } })();
    let cnt = 0; try { cnt = (JSON.parse(ls.covo_products || '[]') || []).length; } catch (x) {}
    if (has) {
        const r = dialog.showMessageBoxSync(from, { type: 'question', buttons: ['Garder les données du logiciel', 'Remplacer par celles de Chrome'], defaultId: 0, cancelId: 0, title: 'COVO Pro', message: 'Ce logiciel contient déjà des données (' + has + ' produits).', detail: 'Chrome contient ' + cnt + ' produits. Remplacer les données du logiciel par celles de Chrome ?' });
        if (r !== 1) return { ok: true, email: d.email || '', imported: 0, kept: true };
    }
    const keepGoogle = { gdrive_client_id: 'covo-desktop' };       // la connexion Drive du logiciel reste la sienne
    // fenêtres fermées d'abord : sinon une page ouverte pourrait réécrire ses anciennes données par-dessus l'import
    const reopen = [...wins].map(w => { try { return w.webContents.getURL(); } catch (x) { return null; } }).filter(Boolean);
    for (const w of [...wins]) { try { w.destroy(); } catch (x) {} }
    await site.writeStorage(site.current().href, Object.assign({}, ls, keepGoogle), { replace: true });
    const homeUrl = new URL(CFG.home.replace(/^\/|\/$/g, '') + '/', site.current()).href;
    (reopen.length ? reopen : [homeUrl]).forEach(u => { const w = new BrowserWindow(winOpts()); decorate(w); w.loadURL(inBase(u) ? u : homeUrl); });
    log('appairage: import terminé', cnt + ' produits');
    return { ok: true, email: d.email || '', imported: n, products: cnt };
}
ipcMain.handle('covo:pair', async (e) => {
    const from = BrowserWindow.fromWebContents(e.sender);
    log('appairage: ouverture de Chrome sur', new URL('desktop-pair.html', site.current()).href);
    let d; try { d = await pair.start(site.current().href); } catch (err) { log('appairage: échec', err.message); return { error: String(err.message || err) }; }
    if (from && !from.isDestroyed()) { if (from.isMinimized()) from.restore(); from.focus(); }
    return applyImport(d, from);
});
ipcMain.handle('covo:pair-cancel', () => { pair.cancel(); return true; });
// Secours : le code d'appairage copié dans Chrome est collé ici (aucun échange réseau)
ipcMain.handle('covo:pair-paste', async (e) => {
    const t = (clipboard.readText() || '').trim();
    let d = null; try { const m = t.match(/^COVO-PAIR:(.+)$/s); d = m ? JSON.parse(Buffer.from(m[1], 'base64').toString('utf8')) : null; } catch (x) { d = null; }
    if (!d) { log('appairage: presse-papiers sans code COVO'); return { error: 'Aucun code COVO dans le presse-papiers : dans Chrome, cliquez « Copier le code pour COVO Windows ».' }; }
    return applyImport(d, BrowserWindow.fromWebContents(e.sender));
});
ipcMain.handle('covo:google-cancel', () => { google.cancel(); return true; });
ipcMain.handle('covo:google-inject', (e, o) => google.inject(o));
ipcMain.handle('covo:diag', async () => {
    const i = { version: app.getVersion(), maj: content.maj(), site: site.current().href, anciennes: site.all().slice(1), navigateur: browser.name(), chrome: browser.chromePath() || 'introuvable', google: google.status(), windows: process.getSystemVersion ? process.getSystemVersion() : '' };
    let joignable = '?'; try { const r = await net.fetch(new URL('desktop-pair.html', site.current()).href, { bypassCustomProtocolHandlers: true, cache: 'no-store' }); joignable = r.status; } catch (x) { joignable = 'hors ligne'; }
    i.pageAppairage = joignable;
    return 'COVO Pro Windows — diagnostic\n' + JSON.stringify(i, null, 1).replace(/[{}"]/g, '') + '\n--- journal ---\n' + recent(60) + '\n(journal complet : ' + logFile() + ')';
});
ipcMain.handle('covo:diag-copy', (e, t) => { clipboard.writeText(String(t || '')); return true; });
/* Réinitialisation : « google » = identifiants Google de ce PC · « all » = tout le logiciel (données locales comprises) */
ipcMain.handle('covo:reset', async (e, kind) => {
    const from = BrowserWindow.fromWebContents(e.sender);
    if (kind === 'google') {
        const r = dialog.showMessageBoxSync(from, { type: 'warning', buttons: ['Annuler', 'Réinitialiser la connexion Google'], defaultId: 0, cancelId: 0, title: 'COVO Pro', message: 'Effacer les identifiants Google de ce PC ?', detail: 'L’ID client, le code secret et l’accès mémorisé seront effacés. Vos données COVO ne sont pas touchées. Vous pourrez recommencer la connexion aussitôt.' });
        if (r !== 1) return { cancelled: true };
        await google.resetGoogle();
        for (const w of wins) w.webContents.executeJavaScript("try{localStorage.removeItem('gdrive_connected')}catch(e){}", true).catch(() => {});
        return { ok: true };
    }
    const r = dialog.showMessageBoxSync(from, { type: 'warning', buttons: ['Annuler', 'Tout réinitialiser et redémarrer'], defaultId: 0, cancelId: 0, title: 'COVO Pro', message: 'Réinitialiser complètement COVO Pro Windows ?', detail: 'Efface sur ce PC : identifiants Google, réglages, mises à jour téléchargées ET les données COVO du logiciel (produits, ventes…).\n\nVos données restent dans Google Chrome et dans vos sauvegardes Google Drive : vous les récupérerez avec « Associer avec Google Chrome ».' });
    if (r !== 1) return { cancelled: true };
    log('réinitialisation complète demandée');
    for (const w of [...wins]) { try { w.destroy(); } catch (x) {} }
    await google.resetGoogle();
    try { await session.defaultSession.clearStorageData(); await session.defaultSession.clearCache(); } catch (x) {}
    for (const f of ['content', 'update-stage', 'config.json', 'google.json']) { try { fs.rmSync(path.join(app.getPath('userData'), f), { recursive: true, force: true }); } catch (x) {} }
    app.relaunch(); app.exit(0);
    return { ok: true };
});
ipcMain.handle('covo:zoom', (e, o) => {
    const win = BrowserWindow.fromWebContents(e.sender); o = o || {};
    if (o.step) stepZoom(win, o.step); else if (o.set != null) setZoom(o.set === 'auto' ? 'auto' : +o.set, win);
    return { z: win.webContents.getZoomFactor(), auto: zoomPref === 'auto' };
});
ipcMain.handle('covo:info', () => ({ version: app.getVersion(), maj: content.maj(), base: site.current().href, browser: browser.name(), google: google.status(), staged: content.staged() }));
ipcMain.handle('covo:apply-update', async () => { const r = content.applyStaged(); for (const w of wins) saveCartThenReload(w); return r; });
ipcMain.handle('covo:open-app', (e, folder) => { openApp(folder); return true; });
// 💡 Bande LED : connexion automatique au démarrage (Bluetooth exige un « geste » : le logiciel le fournit lui-même)
ipcMain.handle('covo:led-auto', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender); if (!win) return false;
    win._btAuto = true; setTimeout(() => { win._btAuto = false; }, 20000);
    e.sender.executeJavaScript("window.covoLed && window.covoLed.connect({ auto: true })", true).catch(() => {});
    return true;
});
// 🚀 Lancement automatique au démarrage de Windows (version portable : chemin réel de l'exécutable)
function exePath() { return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath; }
function autostartState() { try { const s = app.getLoginItemSettings({ path: exePath(), args: ['--autostart'] }); return { on: !!s.openAtLogin, packaged: app.isPackaged, portable: !!process.env.PORTABLE_EXECUTABLE_FILE }; } catch (x) { return { on: false }; } }
function setAutostart(on) { try { app.setLoginItemSettings({ openAtLogin: !!on, path: exePath(), args: ['--autostart'], name: 'COVO Pro' }); cfgMod.saveUser({ autostart: !!on }); } catch (x) {} return autostartState(); }
ipcMain.handle('covo:autostart', (e, o) => (o && typeof o.on === 'boolean') ? setAutostart(o.on) : autostartState());

/* ── Lecteur de badges NFC USB (ACR122U…) ── */
let nfc = null;
function nfcInit() {
    if (nfc || process.platform !== 'win32' || CFG.nfc === false) return;
    nfc = nfcMod.create({ dir: app.getPath('userData'), log: (m) => { try { log(m); } catch (e) {} }, send: (m) => broadcast('covo:nfc', m), cfg: { beep: CFG.nfcBeep !== false } });
    nfc.start();
}
ipcMain.handle('covo:nfc', (e, o) => {
    if (!nfc) return { available: false };
    if (o && typeof o.beep === 'boolean') { cfgMod.saveUser({ nfcBeep: o.beep }); return nfc.setBeep(o.beep); }
    return nfc.state();
});
app.on('before-quit', () => { if (nfc) nfc.stop(); });

/* ── 📥 MAJ-109 : téléchargements automatiques (ticket de caisse, sauvegarde) enregistrés en silence ──
   Plus aucune fenêtre « Enregistrer sous » après un encaissement : les fichiers ticket_AAAA-MM-JJ_….html
   et covo_backup_….json vont directement dans Documents\COVO Pro\Tickets et …\Sauvegardes
   (dossier modifiable depuis le panneau d'administration). Les autres téléchargements restent inchangés. */
const AUTO_DL = [[/^ticket_\d{4}-\d\d-\d\d_.*\.html?$/i, 'Tickets'], [/^covo_backup_.*\.json(\.gz)?$/i, 'Sauvegardes']];
function dlRoot() { return CFG.dlDir || cfgMod.load().dlDir || path.join(app.getPath('documents'), 'COVO Pro'); }
function uniq(f) { if (!fs.existsSync(f)) return f; const e = path.extname(f), b = f.slice(0, -e.length || undefined); for (let i = 2; i < 999; i++) { const n = b + ' (' + i + ')' + e; if (!fs.existsSync(n)) return n; } return f; }
function dlInit(ses) {
    ses.on('will-download', (e, item) => {
        const name = item.getFilename(); const m = AUTO_DL.find(r => r[0].test(name)); if (!m) return;
        try {
            const dir = path.join(dlRoot(), m[1]); fs.mkdirSync(dir, { recursive: true });
            const dest = uniq(path.join(dir, name)); item.setSavePath(dest);
            item.once('done', (ev, st) => { log('[dl] ' + st + ' ' + dest); if (st === 'completed') broadcast('covo:dl', { name, path: dest, kind: m[1] }); });
        } catch (x) { log('[dl] ' + x.message); }
    });
}
ipcMain.handle('covo:dl-dir', async (e, o) => {
    if (o && o.pick) {
        const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Dossier des tickets et sauvegardes COVO', defaultPath: dlRoot(), properties: ['openDirectory', 'createDirectory'] });
        if (!r.canceled && r.filePaths[0]) { CFG.dlDir = r.filePaths[0]; cfgMod.saveUser({ dlDir: CFG.dlDir }); }
    }
    if (o && o.reset) { CFG.dlDir = ''; cfgMod.saveUser({ dlDir: '' }); }
    if (o && o.open) { const d = dlRoot(); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); }
    return { dir: dlRoot(), custom: !!CFG.dlDir };
});

/* ── Démarrage ── */
app.on('second-instance', () => { const w = [...wins][0]; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } else openApp(); });
app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    dlInit(session.defaultSession);
    content.init(app.isPackaged ? path.join(process.resourcesPath, 'content') : path.join(__dirname, '..', 'content'));
    content.applyStaged();                       // mise à jour téléchargée la dernière fois : appliquée avant d'ouvrir les fenêtres
    serve();
    // Même adresse que le site : s'il a déménagé (nouveau domaine), on suit et on emporte les données
    const moved = await site.follow();
    if (moved) { site.adopt(moved.to, moved.from); await site.migrate(moved.from, moved.to); }
    if (app.isPackaged && CFG.autostart !== false && !autostartState().on) setAutostart(true);   // activé d'office (désactivable dans la boîte à outils)
    openApp(process.env.COVO_OPEN || CFG.home);
    nfcInit();
    // Contenu : vérification au démarrage puis toutes les 20 min — seuls les fichiers modifiés sont téléchargés
    const check = () => content.check(CFG.updateUrl || site.current().href).then(r => { if (r && r.ready) broadcast('covo:update-ready', r); }).catch(() => {});
    setTimeout(check, +process.env.COVO_CHECK_DELAY || 8000); setInterval(check, 20 * 60 * 1000);
    // Logiciel : mise à jour différentielle via les versions publiées (installateur NSIS + blockmap)
    if (app.isPackaged) {
        try {
            const { autoUpdater } = require('electron-updater');
            autoUpdater.autoDownload = true; autoUpdater.autoInstallOnAppQuit = true;
            autoUpdater.on('update-downloaded', (i) => broadcast('covo:shell-update', { version: i.version }));
            autoUpdater.checkForUpdates().catch(() => {});
            setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 6 * 3600 * 1000);
            ipcMain.handle('covo:restart', () => autoUpdater.quitAndInstall());
        } catch (e) {}
    }
});
app.on('window-all-closed', () => app.quit());
