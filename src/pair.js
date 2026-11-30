'use strict';
/* Appairage avec Google Chrome : la page desktop-pair.html (publiée sur le site, ouverte dans Chrome)
   envoie au logiciel, sur ce PC uniquement (127.0.0.1), votre compte Google et vos données COVO déjà présentes dans Chrome. */
const http = require('http');
const crypto = require('crypto');
const browser = require('./browser');
const MAX = 80 * 1024 * 1024;
function page(ok, msg) {
    return '<!doctype html><meta charset="utf-8"><title>COVO Pro</title><body style="font-family:system-ui;background:#0b0f17;color:#e2e8f0;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center"><div><div style="font-size:3rem">' + (ok ? '✅' : '⚠️') + '</div><h2>' + msg + '</h2><p style="color:#94a3b8">Vous pouvez fermer cet onglet et revenir dans COVO Pro.</p></div>';
}
let cancelFn = null;
function cancel() { if (cancelFn) cancelFn(); }
function start(base) {
    return new Promise((resolve, reject) => {
        const nonce = crypto.randomBytes(18).toString('hex');
        let done = false;
        cancelFn = () => { if (!done) { done = true; clearTimeout(to); srv.close(); reject(new Error('annulé')); } };
        const srv = http.createServer((req, res) => {
            const u = new URL(req.url, 'http://127.0.0.1');
            if (req.method !== 'POST' || u.pathname !== '/pair') { res.writeHead(404); return res.end(); }
            let body = '', size = 0;
            req.setEncoding('utf8');
            req.on('data', (c) => { size += c.length; if (size > MAX) { req.destroy(); } else body += c; });
            req.on('end', () => {
                const f = new URLSearchParams(body);
                if (f.get('n') !== nonce) { res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(page(false, 'Lien d’appairage expiré')); }
                let data; try { data = JSON.parse(f.get('data') || '{}'); } catch (e) { data = null; }
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
                res.end(page(!!data, data ? 'COVO Pro Windows est associé à Google Chrome' : 'Données illisibles'));
                if (done) return; done = true; clearTimeout(to); srv.close();
                data ? resolve(data) : reject(new Error('données illisibles'));
            });
        });
        const to = setTimeout(() => { if (!done) { done = true; srv.close(); reject(new Error('délai dépassé')); } }, 10 * 60 * 1000);
        srv.listen(0, '127.0.0.1', () => {
            const url = new URL('desktop-pair.html', base); url.hash = 'p=' + srv.address().port + '&n=' + nonce;
            browser.open(url.href);
        });
    });
}
module.exports = { start, cancel };
