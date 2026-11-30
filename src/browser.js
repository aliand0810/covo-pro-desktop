'use strict';
/* Ouverture des pages Google dans GOOGLE CHROME (profil par défaut, où votre compte Google est déjà connecté) :
   choix du compte en un clic, aucune saisie de mot de passe. Repli : navigateur par défaut de Windows. */
const { shell, net } = require('electron');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const cfgMod = require('./config');
let cached;
function chromePath() {
    if (cached !== undefined) return cached;
    cached = null;
    if (process.platform === 'win32') {
        const roots = [process.env.LOCALAPPDATA, process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.ProgramW6432].filter(Boolean);
        for (const r of roots) { const p = path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'); if (fs.existsSync(p)) return (cached = p); }
        for (const hive of ['HKCU', 'HKLM']) {
            try {
                const out = execFileSync('reg', ['query', hive + '\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe', '/ve'], { encoding: 'utf8', windowsHide: true });
                const m = out.match(/REG_SZ\s+(.+chrome\.exe)/i); if (m && fs.existsSync(m[1].trim())) return (cached = m[1].trim());
            } catch (e) {}
        }
    } else if (process.platform === 'darwin') {
        const p = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'; if (fs.existsSync(p)) cached = p;
    } else {
        for (const p of ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable']) if (fs.existsSync(p)) { cached = p; break; }
    }
    return cached;
}
function name() { const c = cfgMod.load(); return c.browser !== 'default' && chromePath() ? 'Google Chrome' : 'navigateur par défaut'; }
function open(url) {
    if (process.env.COVO_TEST_BROWSER_LOG) { require('fs').appendFileSync(process.env.COVO_TEST_BROWSER_LOG, url + '\n'); return 'test'; }   // tests
    const c = cfgMod.load(), p = c.browser !== 'default' ? chromePath() : null;
    if (p) {
        const args = []; if (c.chromeProfile) args.push('--profile-directory=' + c.chromeProfile);
        args.push(url);
        try { spawn(p, args, { detached: true, stdio: 'ignore', windowsHide: false }).unref(); return 'chrome'; } catch (e) {}
    }
    shell.openExternal(url).catch(() => {}); return 'default';
}
module.exports = { open, name, chromePath };
