'use strict';
/* Pont entre les pages COVO et le logiciel Windows (isolé : les pages n'accèdent qu'à ces fonctions). */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('covoDesktop', {
    isDesktop: true,
    token: (o) => ipcRenderer.invoke('covo:token', o),
    revoke: () => ipcRenderer.invoke('covo:revoke'),
    info: () => ipcRenderer.invoke('covo:info'),
    openApp: (folder) => ipcRenderer.invoke('covo:open-app', folder),
    googleSetup: () => ipcRenderer.invoke('covo:google-open-setup'),
    injectGoogle: (o) => ipcRenderer.invoke('covo:google-inject', o),        // appelé par licence_check.js (Licence Pro)
    applyUpdate: () => ipcRenderer.invoke('covo:apply-update'),
    ledAuto: () => ipcRenderer.invoke('covo:led-auto'),               // bande LED : connexion automatique (sans clic)
    autostart: (o) => ipcRenderer.invoke('covo:autostart', o || {}),   // { on: true|false } · {} = lire
    zoom: (o) => ipcRenderer.invoke('covo:zoom', o || {}),            // { step: 1 | -1 } · { set: 0.8 | 'auto' } · {} = lire
    nfc: (o) => ipcRenderer.invoke('covo:nfc', o || {}),             // lecteur de badges USB : {} = état · { beep: true|false }
    onNfc: (cb) => { ipcRenderer.on('covo:nfc', (e, m) => { try { cb(m); } catch (x) {} }); },
    dlDir: (o) => ipcRenderer.invoke('covo:dl-dir', o || {}),        // dossier des tickets/sauvegardes : {} = lire · { pick } · { open } · { reset }
    onDl: (cb) => { ipcRenderer.on('covo:dl', (e, m) => { try { cb(m); } catch (x) {} }); },
    onZoom: (cb) => { ipcRenderer.on('covo:zoom', (e, r) => { try { cb(r); } catch (x) {} }); }
});

/* ── Pastille « Affichage » : apparaît quand la taille change (Ctrl + / Ctrl − / molette / boîte à outils) ── */
let zT = 0;
function zoomPill(r) {
    const show = () => {
        let b = document.getElementById('cvd-zoom');
        if (!b) {
            const st = document.createElement('style');
            st.textContent = '#cvd-zoom{position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:2147483646;display:flex;align-items:center;gap:6px;padding:7px 8px 7px 14px;border-radius:999px;background:rgba(15,23,42,.94);color:#e2e8f0;box-shadow:0 12px 34px rgba(0,0,0,.35);font:700 13px system-ui,"Segoe UI",sans-serif;transition:opacity .25s}#cvd-zoom.hide{opacity:0;pointer-events:none}'
                + '#cvd-zoom b{min-width:46px;text-align:center;color:#fff}#cvd-zoom small{color:#94a3b8;font-weight:600;margin-right:4px}#cvd-zoom button{border:none;border-radius:999px;height:30px;min-width:30px;padding:0 10px;font:800 14px system-ui,"Segoe UI",sans-serif;cursor:pointer;background:rgba(255,255,255,.12);color:#fff}#cvd-zoom button.on{background:#2563eb}';
            document.head.appendChild(st);
            b = document.createElement('div'); b.id = 'cvd-zoom'; b.setAttribute('role', 'status'); document.body.appendChild(b);
            b.addEventListener('mousedown', (e) => e.preventDefault());
            b.addEventListener('click', (e) => { const t = e.target.closest('button'); if (!t) return; const a = t.dataset.a; ipcRenderer.invoke('covo:zoom', a === 'auto' ? { set: 'auto' } : { step: a === 'in' ? 1 : -1 }); });
            b.addEventListener('mouseenter', () => clearTimeout(zT)); b.addEventListener('mouseleave', () => { zT = setTimeout(() => b.classList.add('hide'), 1500); });
        }
        b.innerHTML = '🖥️ Affichage <b>' + Math.round(r.z * 100) + ' %</b>' + (r.first ? '<small>adapté à votre écran</small>' : '') + '<button type="button" data-a="out" title="Réduire (Ctrl −)">−</button><button type="button" data-a="in" title="Agrandir (Ctrl +)">+</button><button type="button" data-a="auto" class="' + (r.auto ? 'on' : '') + '" title="Adapter automatiquement à l’écran (Ctrl 0)">Auto</button>';
        b.classList.remove('hide'); clearTimeout(zT); zT = setTimeout(() => b.classList.add('hide'), r.first ? 6000 : 2500);
    };
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
}
ipcRenderer.on('covo:zoom', (e, r) => { zoomPill(r); try { document.documentElement.setAttribute('data-covo-zoom', Math.round(r.z * 100) + (r.auto ? '|auto' : '')); } catch (x) {} window.dispatchEvent(new Event('covo-zoom')); });

// La version Windows a son propre stockage : le Client ID web n'est plus nécessaire pour lancer la connexion
try { if (!localStorage.getItem('gdrive_client_id')) localStorage.setItem('gdrive_client_id', 'covo-desktop'); } catch (e) {}

/* ── Bandeau de mise à jour (contenu ou logiciel) ── */
function banner(html, actions) {
    const show = () => {
        let b = document.getElementById('cvd-up');
        if (!b) {
            const st = document.createElement('style');
            st.textContent = '#cvd-up{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147483647;display:flex;align-items:center;gap:12px;max-width:calc(100vw - 24px);padding:12px 14px 12px 16px;border-radius:16px;background:#0f172a;color:#e2e8f0;box-shadow:0 18px 50px rgba(0,0,0,.4);font:600 14px/1.35 system-ui,"Segoe UI",sans-serif;animation:cvdIn .25s ease-out}@keyframes cvdIn{from{opacity:0;transform:translate(-50%,10px)}to{opacity:1;transform:translateX(-50%)}}'
                + '#cvd-up b{color:#fff}#cvd-up button{border:none;border-radius:10px;padding:9px 13px;font:800 13px system-ui,"Segoe UI",sans-serif;cursor:pointer}#cvd-up .go{background:linear-gradient(135deg,#10b981,#047857);color:#fff}#cvd-up .no{background:rgba(255,255,255,.1);color:#cbd5e1}';
            document.head.appendChild(st);
            b = document.createElement('div'); b.id = 'cvd-up'; b.setAttribute('role', 'status'); document.body.appendChild(b);
        }
        b.innerHTML = '<span>' + html + '</span>' + actions.map((a, i) => '<button type="button" class="' + (i ? 'no' : 'go') + '" data-i="' + i + '">' + a[0] + '</button>').join('');
        b.onclick = (e) => { const t = e.target.closest('button'); if (!t) return; const a = actions[+t.dataset.i]; b.remove(); if (a[1]) a[1](); };
    };
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
}
ipcRenderer.on('covo:update-ready', (e, r) => {
    const kb = r.bytes ? Math.max(1, Math.round(r.bytes / 1024)) + ' Ko' : '';
    banner('✨ <b>Mise à jour MAJ-' + r.maj + ' prête</b> — ' + r.count + ' fichier' + (r.count > 1 ? 's' : '') + ' modifié' + (r.count > 1 ? 's' : '') + (kb ? ' (' + kb + ')' : '') + '. Le panier en cours est conservé.',
        [['Appliquer maintenant', () => ipcRenderer.invoke('covo:apply-update')], ['Plus tard (au prochain démarrage)']]);
});
ipcRenderer.on('covo:shell-update', (e, r) => {
    banner('🛠️ <b>Nouvelle version du logiciel (' + r.version + ')</b> téléchargée. Elle s’installera à la fermeture.', [['Redémarrer maintenant', () => ipcRenderer.invoke('covo:restart')], ['Plus tard']]);
});
