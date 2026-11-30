'use strict';
/* Connexion Google Drive pour la version Windows.
   Google refuse les connexions faites DANS un logiciel (fenêtre intégrée) : on passe donc par le
   navigateur de Windows (Chrome / Edge), méthode officielle des applications de bureau
   (client OAuth « Application de bureau », PKCE, adresse de retour 127.0.0.1).
   Une seule connexion suffit : le jeton d'actualisation est chiffré (DPAPI Windows) et permet
   ensuite d'obtenir de nouveaux accès en silence → sauvegardes automatiques sans interruption. */
const { app, net, shell, safeStorage, BrowserWindow } = require('electron');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const cfgMod = require('./config');
const browser = require('./browser');
const { log } = require('./log');

const STORE = () => path.join(app.getPath('userData'), 'google.json');
const AUTH = process.env.COVO_TEST_AUTH || 'https://accounts.google.com/o/oauth2/v2/auth';     // adresses de test uniquement
const TOKEN = process.env.COVO_TEST_TOKEN || 'https://oauth2.googleapis.com/token';
const openBrowser = process.env.COVO_TEST_AUTH ? (u) => net.fetch(u).catch(() => {}) : (u) => browser.open(u);   // Google Chrome, où le compte Google est déjà connecté
const DEF_SCOPE = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email';
let cache = null;          // { access_token, exp, scope }
let pending = null;        // une seule demande à la fois
let askedThisSession = false;

function cfg() { return cfgMod.load().google || {}; }
function enc(s) { try { if (safeStorage.isEncryptionAvailable()) return { v: safeStorage.encryptString(s).toString('base64'), m: 'dpapi' }; } catch (e) {} return { v: Buffer.from(s).toString('base64'), m: 'b64' }; }
function dec(o) { try { const b = Buffer.from(o.v, 'base64'); return o.m === 'dpapi' ? safeStorage.decryptString(b) : b.toString(); } catch (e) { return null; } }
function readStore() { try { return JSON.parse(fs.readFileSync(STORE(), 'utf8')); } catch (e) { return {}; } }
function writeStore(s) { fs.mkdirSync(path.dirname(STORE()), { recursive: true }); fs.writeFileSync(STORE(), JSON.stringify(s)); }
function refreshToken() { const s = readStore(); return s.rt ? dec(s.rt) : null; }
function status() { const c = cfg(), s = readStore(); return { configured: !!(c.clientId && c.clientSecret), fromLicence: c.from === 'licence', clientId: c.clientId ? c.clientId.slice(0, 14) + '…' : '', connected: !!s.rt, email: s.email || '', hint: s.hint || '' }; }

async function post(url, params) {
    const r = await net.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString(), bypassCustomProtocolHandlers: true });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error_description || j.error || ('HTTP ' + r.status)); e.code = j.error || ('http_' + r.status); throw e; }
    return j;
}
function keep(j, scope) {
    cache = { access_token: j.access_token, exp: Date.now() + (+j.expires_in || 3600) * 1000, scope: j.scope || scope };
    return { access_token: cache.access_token, expires_in: Math.floor((cache.exp - Date.now()) / 1000), scope: cache.scope, token_type: 'Bearer' };
}
async function refresh(scope) {
    const c = cfg(), rt = refreshToken(); if (!rt) return null;
    try { return keep(await post(TOKEN, { client_id: c.clientId, client_secret: c.clientSecret, refresh_token: rt, grant_type: 'refresh_token' }), scope); }
    catch (e) { if (e.code === 'invalid_grant') { const s = readStore(); delete s.rt; writeStore(s); } throw e; }
}
/* Erreurs Google expliquées simplement, avec la solution */
const EXPL = {
    not_configured: 'La connexion Google de la version Windows n’est pas encore configurée : importez le fichier JSON du client « Application de bureau ».',
    invalid_client: 'Google ne reconnaît pas cet identifiant ou ce code secret (client supprimé, ou secret mal copié). Re-téléchargez le fichier JSON du client « Application de bureau » et importez-le.',
    unauthorized_client: 'Ce client n’est pas autorisé pour un logiciel : créez un client de type « Application de bureau » (et non « Application Web »).',
    web_client: 'Vous avez utilisé le client « Application Web » de COVO Pro. Pour le logiciel Windows, il faut un autre client, de type « Application de bureau », dans le même projet.',
    access_denied: 'Accès refusé : soit vous avez cliqué sur « Annuler », soit Google bloque l’application. Dans la console Google → Écran de consentement OAuth : cliquez « Publier l’application » (En production), ou ajoutez votre adresse Gmail dans « Utilisateurs test ».',
    invalid_grant: 'Autorisation expirée ou déjà utilisée : relancez la connexion.',
    timeout: 'Google n’a pas répondu au logiciel. Si Chrome affiche une erreur (« redirect_uri_mismatch », « Accès bloqué »…), voyez l’aide ci-dessous ; sinon relancez la connexion.',
    cancelled: 'Connexion annulée.',
    network: 'Impossible de joindre Google : vérifiez la connexion Internet.'
};
function explain(code, raw) { return { error: code, error_description: EXPL[code] || ('Erreur Google : ' + (raw || code)) }; }
let cancelFn = null;
function cancel() { if (cancelFn) cancelFn(); }
function b64url(b) { return b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function interactive(scope, hint, win) {
    const c = cfg();
    return new Promise((resolve, reject) => {
        const verifier = b64url(crypto.randomBytes(48)), challenge = b64url(crypto.createHash('sha256').update(verifier).digest()), state = b64url(crypto.randomBytes(16));
        let done = false;
        cancelFn = () => { if (!done) { done = true; clearTimeout(to); srv.close(); log('google: connexion annulée'); const e = new Error('annulé'); e.code = 'cancelled'; reject(e); } };
        const srv = http.createServer(async (req, res) => {
            const u = new URL(req.url, 'http://127.0.0.1');
            if (u.pathname !== '/') { res.writeHead(404); return res.end(); }
            const ok = u.searchParams.get('code') && u.searchParams.get('state') === state;
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<!doctype html><meta charset="utf-8"><title>COVO Pro</title><body style="font-family:system-ui;background:#0b0f17;color:#e2e8f0;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center"><div><div style="font-size:3rem">' + (ok ? '✅' : '⚠️') + '</div><h2>' + (ok ? 'Google Drive est connecté à COVO Pro' : 'Connexion annulée') + '</h2><p style="color:#94a3b8">Vous pouvez fermer cet onglet et revenir dans COVO Pro.</p></div>');
            if (done) return; done = true; clearTimeout(to); srv.close();
            if (!ok) { const er = u.searchParams.get('error') || 'access_denied'; log('google: retour Chrome avec erreur', er); const e = new Error(er); e.code = er; return reject(e); }
            log('google: code reçu de Chrome, échange du jeton…');
            try {
                const j = await post(TOKEN, { client_id: c.clientId, client_secret: c.clientSecret, code: u.searchParams.get('code'), code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirect });
                const s = readStore(); if (j.refresh_token) s.rt = enc(j.refresh_token);
                const out = keep(j, scope);
                try { const info = await (await net.fetch(process.env.COVO_TEST_USERINFO || 'https://www.googleapis.com/oauth2/v2/userinfo', { headers: { Authorization: 'Bearer ' + j.access_token }, bypassCustomProtocolHandlers: true })).json(); if (info.email) s.email = info.email; } catch (e) {}
                writeStore(s);
                if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); }
                log('google: connecté', s.email || ''); resolve(out);
            } catch (e) { log('google: échange refusé', e.code, e.message); reject(e); }
        });
        let redirect = '';
        const to = setTimeout(() => { if (!done) { done = true; srv.close(); log('google: aucune réponse après 4 min'); const e = new Error('délai dépassé'); e.code = 'timeout'; reject(e); } }, 4 * 60 * 1000);
        srv.listen(0, '127.0.0.1', () => {
            redirect = 'http://127.0.0.1:' + srv.address().port + '/';
            const q = new URLSearchParams({ client_id: c.clientId, redirect_uri: redirect, response_type: 'code', scope, code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent', state });
            const h = hint || readStore().email || readStore().hint; if (h) q.set('login_hint', h);   // compte pré-sélectionné
            const how = openBrowser(AUTH + '?' + q.toString()); log('google: page de connexion ouverte dans', how === 'chrome' ? 'Google Chrome' : how === 'default' ? 'le navigateur par défaut' : 'test', '— client', c.clientId.slice(0, 12) + '…', '— retour', redirect);
        });
    });
}
let setupWin = null;
function openSetup() {
    if (setupWin && !setupWin.isDestroyed()) { setupWin.focus(); return; }
    setupWin = new BrowserWindow({ width: 660, height: 900, autoHideMenuBar: true, title: 'COVO Pro — Google Drive', backgroundColor: '#0b0f17', webPreferences: { preload: path.join(__dirname, 'setup-preload.js'), contextIsolation: true } });
    setupWin.loadFile(path.join(__dirname, 'setup.html'));
}
async function checkClient(id, secret) {
    // Google répond « invalid_client » si l'identifiant ou le secret est faux, « invalid_grant » s'ils sont bons (le code d'essai est volontairement faux)
    try { await post(TOKEN, { client_id: id, client_secret: secret, code: 'covo-verification', grant_type: 'authorization_code', redirect_uri: 'http://127.0.0.1:9/' }); return null; }
    catch (e) { if (e.code === 'invalid_grant') return null; if (e.code === 'invalid_client' || e.code === 'unauthorized_client') return e.code; if (!e.code) return 'network'; return null; }   // pas de réponse du tout = réseau ; réponse inattendue = on tente quand même
}
async function setup(o) {
    o = o || {};
    if (o.clientId && o.clientSecret) {
        const id = String(o.clientId).trim(), sec = String(o.clientSecret).trim(), st = readStore();
        if (o.kind === 'web' || (st.webClientId && st.webClientId === id)) { log('google: client Web refusé'); return explain('web_client'); }
        const bad = await checkClient(id, sec); log('google: vérification du client', bad || 'ok');
        if (bad) return explain(bad);
        cfgMod.saveUser({ google: { clientId: id, clientSecret: sec, from: 'manuel' } });
    }
    if (o.connect) {
        if (!cfg().clientId) return explain('not_configured');
        askedThisSession = false; cache = null;
        const r = await token({ scope: DEF_SCOPE, interactive: true });
        return r && r.error ? explain(r.error === 'access_denied' && r.code ? r.code : r.error, r.error_description) : r;
    }
    return status();
}
async function token(o, win) {
    const scope = (o && o.scope) || DEF_SCOPE;
    if (cache && cache.exp - Date.now() > 120000) return { access_token: cache.access_token, expires_in: Math.floor((cache.exp - Date.now()) / 1000), scope: cache.scope, token_type: 'Bearer' };
    if (pending) return pending;
    pending = (async () => {
        const c = cfg();
        if (!c.clientId || !c.clientSecret) { if (o.interactive || !askedThisSession) { askedThisSession = true; openSetup(); } return { error: 'not_configured', error_description: 'Connexion Google de la version Windows à configurer' }; }
        try { const r = await refresh(scope); if (r) return r; } catch (e) { log('google: actualisation impossible', e.code); if (e.code === 'invalid_client') return explain('invalid_client'); if (e.code !== 'invalid_grant') return { error: 'network', error_description: String(e.message || e) }; }
        // pas encore connecté sur ce PC : une seule ouverture automatique du navigateur par session, ensuite seulement sur action de l'utilisateur
        if (!o.interactive && askedThisSession) return { error: 'interaction_required' };
        askedThisSession = true;
        try { return await interactive(scope, o.hint, win); } catch (e) { return { error: e.code || 'access_denied', error_description: String(e.message || e) }; }
    })();
    try { return await pending; } finally { pending = null; }
}
async function revoke() {
    const rt = refreshToken();
    if (rt) { try { await post('https://oauth2.googleapis.com/revoke', { token: rt }); } catch (e) {} }
    const s = readStore(); delete s.rt; writeStore(s); cache = null; return true;
}
/* Identifiant « Application de bureau » envoyé à distance par Licence Pro (licences.json → licence_check.js → ce logiciel).
   Le code secret arrive brouillé (« X1. ») pour ne pas apparaître en clair dans le fichier public. */
function unscramble(s) {
    if (typeof s !== 'string') return '';
    if (!s.startsWith('X1.')) return s;
    try { const k = 'covo-licence-pro'; const b = Buffer.from(s.slice(3), 'base64'); return Buffer.from(b.map((c, i) => c ^ k.charCodeAt(i % k.length))).toString('utf8'); } catch (e) { return ''; }
}
function inject(o) {
    o = o || {};
    const id = String(o.clientId || '').trim(), sec = unscramble(o.s || o.secret || '').trim();
    if (!/\.apps\.googleusercontent\.com$/.test(id) || !sec) return { ignored: 'format' };
    const c = cfg();
    if (c.clientId && c.from !== 'licence') return { ignored: 'manuel' };              // identifiant saisi à la main sur ce PC : prioritaire
    if (c.clientId === id && c.clientSecret === sec) return { same: true };
    const st = readStore();
    if (c.clientId && c.clientId !== id) { delete st.rt; writeStore(st); cache = null; askedThisSession = false; }   // nouveau client : nouvelle autorisation
    cfgMod.saveUser({ google: { clientId: id, clientSecret: sec, from: 'licence' } });
    log('google: identifiant reçu de Licence Pro', id.slice(0, 12) + '…');
    return { ok: true, changed: !!c.clientId };
}
function setHint(email, webClientId) { const s = readStore(); if (email) s.hint = email; if (webClientId && webClientId !== 'covo-desktop') s.webClientId = webClientId; writeStore(s); }
/* Réinitialisation des identifiants Google de ce PC (client, code secret, accès mémorisé) */
async function resetGoogle() {
    try { await revoke(); } catch (e) {}
    try { fs.unlinkSync(STORE()); } catch (e) {}
    cfgMod.saveUser({ google: null }); cache = null; askedThisSession = false; log('google: identifiants réinitialisés');
}
module.exports = { token, revoke, status, setup, openSetup, setHint, cancel, resetGoogle, explain, inject };
