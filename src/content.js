'use strict';
/* Contenu COVO (HTML/JS) installé sur le PC + mises à jour fichier par fichier.
   desktop-manifest.json (publié avec chaque MAJ) = { maj, files: { "app/index.html": "<sha256>", … } }
   → on ne télécharge que les fichiers dont l'empreinte a changé, on vérifie chaque fichier,
     puis on les installe d'un seul coup (au prochain démarrage ou sur « Appliquer »). */
const { app, net } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let BUNDLED = null;
const LIVE = () => path.join(app.getPath('userData'), 'content');
const STAGE = () => path.join(app.getPath('userData'), 'update-stage');
const MF = 'desktop-manifest.json';
function readJSON(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; } }
function sha(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function safeJoin(root, rel) { const p = path.normalize(path.join(root, rel)); return p.startsWith(path.normalize(root + path.sep)) ? p : null; }
function copyDir(src, dst) {
    fs.mkdirSync(dst, { recursive: true });
    for (const e of fs.readdirSync(src, { withFileTypes: true })) {
        const s = path.join(src, e.name), d = path.join(dst, e.name);
        if (e.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
    }
}
function init(bundled) {
    BUNDLED = bundled;
    const live = readJSON(path.join(LIVE(), MF)), pack = readJSON(path.join(bundled, MF));
    // premier lancement, ou nouvelle version du logiciel livrée avec un contenu plus récent
    if (!live || (pack && (pack.maj || 0) > (live.maj || 0))) { if (fs.existsSync(bundled)) copyDir(bundled, LIVE()); }
}
function file(rel) {
    for (const root of [LIVE(), BUNDLED]) {
        if (!root) continue;
        const p = safeJoin(root, rel);
        if (p && fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    }
    return null;
}
function maj() { const m = readJSON(path.join(LIVE(), MF)) || readJSON(path.join(BUNDLED || '', MF)); return m ? m.maj : null; }
function staged() { return readJSON(path.join(STAGE(), 'ready.json')); }

let busy = false;
async function check(base) {
    if (busy) return null; busy = true;
    try {
        const r = await net.fetch(new URL(MF + '?t=' + Date.now(), base).href, { bypassCustomProtocolHandlers: true, cache: 'no-store' });
        if (!r.ok) return null;
        const remote = await r.json(); if (!remote || !remote.files) return null;
        const local = readJSON(path.join(LIVE(), MF)) || { files: {} };
        if ((remote.maj || 0) < (local.maj || 0)) return null;          // jamais de retour à une version plus ancienne
        const st = staged(); if (st && st.maj === remote.maj) return Object.assign({ ready: true }, st);
        const changed = Object.keys(remote.files).filter(k => local.files[k] !== remote.files[k]);
        if (!changed.length) return null;
        fs.rmSync(STAGE(), { recursive: true, force: true }); fs.mkdirSync(STAGE(), { recursive: true });
        let bytes = 0, i = 0;
        const worker = async () => {
            while (i < changed.length) {
                const rel = changed[i++];
                const res = await net.fetch(new URL(rel.split('/').map(encodeURIComponent).join('/') + '?h=' + remote.files[rel].slice(0, 10), base).href, { bypassCustomProtocolHandlers: true, cache: 'no-store' });
                if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + rel);
                const buf = Buffer.from(await res.arrayBuffer());
                if (sha(buf) !== remote.files[rel]) throw new Error('empreinte différente : ' + rel);   // fichier incomplet ou modifié en route : on n'installe rien
                const out = safeJoin(path.join(STAGE(), 'files'), rel); if (!out) continue;
                fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, buf); bytes += buf.length;
            }
        };
        await Promise.all([worker(), worker(), worker(), worker()]);
        fs.writeFileSync(path.join(STAGE(), MF), JSON.stringify(remote));
        const info = { maj: remote.maj, count: changed.length, bytes, from: local.maj || null };
        fs.writeFileSync(path.join(STAGE(), 'ready.json'), JSON.stringify(info));
        return Object.assign({ ready: true }, info);
    } catch (e) {
        fs.rmSync(STAGE(), { recursive: true, force: true });
        return null;
    } finally { busy = false; }
}
function applyStaged() {
    const st = staged(); if (!st) return null;
    const src = path.join(STAGE(), 'files');
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const s = path.join(d, e.name); if (e.isDirectory()) walk(s); else { const rel = path.relative(src, s); const dst = safeJoin(LIVE(), rel); if (dst) { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(s, dst); } } } };
    if (fs.existsSync(src)) walk(src);
    fs.copyFileSync(path.join(STAGE(), MF), path.join(LIVE(), MF));
    fs.rmSync(STAGE(), { recursive: true, force: true });
    return st;
}
module.exports = { init, file, maj, check, staged, applyStaged };
