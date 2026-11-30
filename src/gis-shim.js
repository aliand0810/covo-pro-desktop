/* Remplace la bibliothèque Google « gsi/client » dans la version Windows.
   Même interface (initTokenClient / requestAccessToken / callback / revoke) : le code COVO ne change pas,
   mais les jetons viennent du logiciel (connexion via le navigateur de Windows, actualisation silencieuse). */
(function () {
    if (!window.covoDesktop) return;
    var g = window.google = window.google || {}; g.accounts = g.accounts || {};
    g.accounts.oauth2 = {
        initTokenClient: function (cfg) {
            var tc = { callback: cfg.callback, error_callback: cfg.error_callback };
            tc.requestAccessToken = function (over) {
                over = over || {};
                var ua = !!(navigator.userActivation && navigator.userActivation.isActive);
                window.covoDesktop.token({ scope: over.scope || cfg.scope, hint: over.login_hint || cfg.login_hint || '', interactive: ua || over.prompt === 'consent' || over.prompt === 'select_account' })
                    .then(function (r) {
                        r = r || { error: 'unknown' };
                        if (r.error && r.error !== 'interaction_required' && typeof tc.error_callback === 'function') { try { tc.error_callback({ type: r.error === 'access_denied' ? 'popup_closed' : 'unknown', message: r.error_description || r.error }); } catch (e) {} }
                        if (typeof tc.callback === 'function') tc.callback(r);
                    });
            };
            return tc;
        },
        revoke: function (t, done) { window.covoDesktop.revoke().then(function () { if (typeof done === 'function') done({ successful: true }); }); },
        hasGrantedAllScopes: function () { return true; },
        hasGrantedAnyScope: function () { return true; }
    };
    g.accounts.id = g.accounts.id || { initialize: function () {}, prompt: function () {}, renderButton: function () {}, disableAutoSelect: function () {}, cancel: function () {} };
})();
