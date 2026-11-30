# COVO Pro — version Windows (prototype)

COVO Pro et ses satellites dans un vrai logiciel Windows : une fenêtre par application, démarrage instantané, fonctionnement hors connexion, mises à jour qui ne téléchargent que ce qui a changé.

## 1. Tester tout de suite (version portable)

1. Décompressez `COVO-Pro-Windows-portable.zip`.
2. Lancez `COVO Pro.exe`. Windows peut afficher « Windows a protégé votre ordinateur » : cliquez sur **Informations complémentaires → Exécuter quand même** (le logiciel n'est pas encore signé).
3. Au premier lancement, faites l'appairage avec Google Chrome (étape 2) : vos données COVO de Chrome sont récupérées.

## 2. Google — appairage et sauvegardes (une seule fois par PC)

Fenêtre « COVO Pro Windows × Google » : elle s'ouvre au premier lancement, et à tout moment avec **Ctrl + Maj + G** ou le bouton **☁️** de la boîte à outils (ligne « Affichage »).

**Étape 1 — Associer avec Google Chrome** : cliquez le bouton, Chrome s'ouvre sur la page COVO ; cliquez **« Associer avec mes données »**. Si rien ne se passe, cliquez dans Chrome **« 📋 Copier le code pour COVO Windows »**, puis dans le logiciel **« 📋 Coller le code copié dans Chrome »**.

**Étape 2 — Connexion Google Drive** (console.cloud.google.com, projet de COVO Pro) :
1. **API et services → Identifiants → + Créer des identifiants → ID client OAuth**.
2. Type : **Application de bureau** (pas « Application Web » : celui-là reste pour COVO dans Chrome) → **Créer** → **Télécharger JSON**.
3. **Écran de consentement OAuth** (ou « Audience ») → **Publier l'application** (« En production »), ou ajoutez votre Gmail dans **Utilisateurs test**.
4. Dans le logiciel : **📄 Importer le fichier JSON** → **🔐 Se connecter avec Google Chrome** → dans Chrome, choisissez votre compte → **Continuer / Autoriser**. Si Google affiche « Google n'a pas validé cette application » : **Paramètres avancés → Accéder à COVO (non sécurisé)** (c'est votre propre application).

Le logiciel vérifie le fichier avant d'ouvrir Chrome et explique chaque erreur (client Web, code secret faux, accès bloqué…). La liste « Chrome affiche une erreur Google ? » donne la solution des erreurs affichées par Google.

**Dépannage** : **🩺 Diagnostic** / **📋 Copier le diagnostic** (aucun secret dedans) ; **♻️ Réinitialiser la connexion Google** (efface seulement les identifiants Google de ce PC) ; **🧨 Tout réinitialiser** (efface aussi les données du logiciel — elles restent dans Chrome et sur Drive — puis redémarre).

## Adresse du site

Le logiciel utilise **la même adresse que le site**. Au démarrage, il vérifie l'adresse connue : si le site a déménagé (nouveau nom de domaine, GitHub Pages redirige l'ancienne adresse), il adopte automatiquement la nouvelle adresse et y recopie ses données. Les anciennes adresses restent reconnues.

## 3. Mises à jour

- **COVO Pro et satellites (HTML/JS)** : publiez le site comme d'habitude. Chaque MAJ contient désormais `desktop-manifest.json` (empreinte de chaque fichier). Le logiciel vérifie au démarrage puis toutes les 20 min, télécharge **uniquement les fichiers modifiés**, vérifie chacun, puis propose « Appliquer maintenant » (panier en cours conservé) ou l'applique au prochain démarrage.
- **Le logiciel lui-même** (moteur, rarement) : installateur publié dans les « Releases » GitHub ; les PC installés le récupèrent en différentiel et l'installent à la fermeture.

## 4. Publier sur GitHub (installateur + version portable automatiques)

Ne déposez **pas** le zip portable dans un dépôt (GitHub refuse les fichiers de plus de 100 Mo) : c'est GitHub qui fabrique lui-même l'installateur **COVO-Pro-Setup.exe** et la version **COVO-Pro-Portable.exe**, puis les publie dans « Releases ».

1. github.com → **New repository** → nom **`covo-pro-desktop`** → **Public** (indispensable pour que vos clients puissent télécharger) → Create.
2. **Add file → Upload files** : glissez le contenu du dossier `covo-pro-desktop` (dossiers `src`, `build`, `content` et les fichiers `package.json`, `package-lock.json`, `config.default.json`, `LISEZMOI.md`, `.gitignore`) → **Commit changes**.
3. Le dossier caché `.github` ne se glisse pas toujours : **Add file → Create new file**, nom **`.github/workflows/windows.yml`**, collez le contenu du fichier `windows.yml` du projet → **Commit**.
4. **Settings → Actions → General → Workflow permissions → Read and write permissions** → Save.
5. **Actions → Installateur Windows → Run workflow**. Après ~10 min, **Releases** contient `COVO-Pro-Setup.exe` et `COVO-Pro-Portable.exe`.
6. Dès lors, COVO Pro ouvert dans un navigateur sous Windows propose « 💻 Télécharger et installer » (et le bouton « 💻 COVO Windows » de la boîte à outils).

Nouvelle version du logiciel : changez `"version"` dans `package.json` (ex. 1.4.1) puis relancez le workflow : les PC installés se mettent à jour tout seuls. Les mises à jour de COVO (MAJ du site) n'ont pas besoin de nouvelle version du logiciel.

## Identifiant Google envoyé par Licence Pro

Dans **Licence Pro → Configuration des logiciels → COVO Pro → 💻 Version Windows**, importez le fichier JSON du client « Application de bureau » puis **Envoyer aux logiciels Windows**. Tous les COVO Pro Windows le reçoivent à leur ouverture : vos clients n'ont plus qu'à cliquer « Se connecter » et choisir leur compte dans Chrome. Un identifiant saisi à la main sur un PC reste prioritaire.

## 5. Raccourcis

- **Taille d'affichage** : adaptée automatiquement à votre écran au premier lancement. **Ctrl −** / **Ctrl +** (ou Ctrl + molette) pour réduire / agrandir, **Ctrl 0** pour revenir à l'adaptation automatique. Aussi dans la boîte à outils : « 🖥️ Affichage − + Auto ». Le réglage est mémorisé et s'applique à toutes les fenêtres (COVO Pro et satellites).
- **F11** : plein écran · **Ctrl+R / F5** : actualiser (panier conservé)
- Fermer COVO Pro déclenche une dernière sauvegarde Drive si elle est connectée.
- Liens WhatsApp, SumUp, e-mail… : ouverts dans les applications de Windows.

## Réglages (facultatif)

`%APPDATA%\COVO Pro\config.json` :

```json
{ "base": "https://aliand0810.github.io/Covo-pro/", "display": "maximized", "zoom": "auto", "browser": "chrome", "chromeProfile": "Default" }
```

`base` : adresse du site (suivie automatiquement) · `display` : `maximized`, `fullscreen` ou `normal` · `zoom` : `auto` ou une valeur (ex. `0.85` = 85 %) · `browser` : `chrome` ou `default` · `chromeProfile` : profil Chrome à utiliser (facultatif, sinon le dernier utilisé).
