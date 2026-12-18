# Journal des modifications

tramway suit le versionnage sémantique.

## 2.1.0 — 2026-12-18

### Ajouté

- **Terminal local.** PowerShell, cmd, Git Bash ou une distribution WSL
  s'ouvrent dans un onglet tramway (`Ctrl+Maj+T`, bouton `>_`, ou la section
  « Terminaux locaux » de la palette), sur ConPTY comme Windows Terminal. Les
  shells sont détectés sur le poste ; celui par défaut se choisit dans les
  réglages.
- **Écran partagé.** `Ctrl+Maj+D` (à droite) et `Ctrl+Maj+B` (en dessous)
  divisent le terminal courant ; volets redimensionnables, navigation par
  `Alt+Maj+flèches`, détachement d'un volet dans son propre onglet.
- **Fenêtre de déconnexion.** Une session fermée sans action de votre part
  voile son volet et dit pourquoi (« fermée par l'équipement » ou « connexion
  perdue ») et à quelle heure. `Entrée` reconnecte dans le même volet en
  gardant le contenu affiché ; un onglet en arrière-plan affiche
  « déconnecté » et une notification avec bouton « Reconnecter ».
- **Ordre des sites** par glisser-déposer dans la barre latérale.
- **Seize couleurs de site**, plus une couleur libre.

### Corrigé

- Fermer un onglet coupait l'affichage de tous les autres : leur sortie
  n'arrivait plus à l'écran. Chaque onglet se désabonne désormais seul.
- La palette proposait les équipements déjà utilisés même quand ils ne
  correspondaient pas à la recherche, et `Entrée` pouvait ouvrir le mauvais.
- Un nouveau site créé après une suppression pouvait prendre le rang d'un site
  existant.
- La taille réelle du terminal est transmise à l'équipement dès l'ouverture,
  et non plus seulement au premier redimensionnement de la fenêtre.

## 2.0.0 — 2026-09-25

### Changé

- **L'application s'appelle désormais tramway** (anciennement Termify, nom
  déjà porté par un autre logiciel). L'exécutable devient `tramway.exe`.
- **Nouvelle icône** : un tram de face, dessiné aux huit tailles du fichier
  `.ico` plutôt que réduit depuis une seule image. En dessous de 32 px le
  dessin change — moins de détails, plus gros — pour rester reconnaissable
  dans la barre des tâches. Régénérable avec `python3 build/icon.py`.

### Migration

- Le profil est repris automatiquement au premier lancement : carnet,
  historique, clés d'hôte connues et réglages passent de
  `%APPDATA%\Termify` à `%APPDATA%\tramway`. **L'ancien dossier n'est pas
  supprimé** — il reste en filet de sécurité, et ses journaux de session y
  restent aussi.
- Les carnets exportés avec l'ancien nom (`termify.carnet`) s'importent
  toujours.
- En mode portable, un `termify.json` posé à côté de l'exécutable est encore
  reconnu et repris.

## 1.3.0 — 2026-09-25

### Ajouté

- **Connexion rapide sans créer d'entrée.** Tapez une adresse ou
  `utilisateur@adresse[:port]` dans la palette (`Ctrl+K`) et connectez-vous
  directement. La proposition apparaît dès que la saisie ressemble à un hôte,
  plus seulement quand aucun équipement ne correspond.
- **Bouton « Enregistrer l'équipement »** dans la barre d'outils, visible
  uniquement pendant une session non enregistrée (`Ctrl+Maj+E`). La fiche
  s'ouvre pré-remplie avec les paramètres de la connexion en cours ; une fois
  enregistrée, l'onglet est rattaché à la nouvelle entrée — son nom, sa couleur
  de site et son historique local suivent aussitôt, sans rouvrir la session.

### Corrigé

- Une réponse du backend sans réglages ne peut plus faire retomber l'interface
  sur l'écran de démarrage en fermant les onglets ouverts.

## 1.2.0 — 2026-09-17

### Ajouté

- **Import / export du carnet** (bouton « Carnet » dans la barre latérale).
  L'export écrit les sites et les équipements dans un fichier JSON lisible,
  avec l'historique des commandes en option.
  L'import affiche d'abord ce que contient le fichier, puis laisse choisir
  entre fusionner et remplacer.
  - *Fusionner* n'écrase jamais rien : un site est reconnu par son
    identifiant puis par son nom, un équipement par son identifiant puis par
    le triplet adresse/port/utilisateur. Ce qui existe déjà est conservé tel
    quel, ce qui manque est ajouté. Les identifiants sont réattribués en cas
    de collision entre deux machines.
  - *Remplacer* vide le carnet avant d'importer, sans toucher aux réglages ni
    aux clés d'hôte.
  - **Ne sont jamais exportés ni importés** : les réglages (ils décrivent le
    poste, pas les équipements) et les clés d'hôte connues (une confiance
    établie sur une machine ne doit pas être transplantée sur une autre). La
    date de dernière connexion est remise à zéro à l'import, étant propre à
    chaque poste.
  - Un fichier étranger, corrompu ou issu d'une version plus récente est
    refusé avec un message explicite avant toute écriture.

## 1.1.1 — 2026-09-17

### Corrigé

- **Fenêtre délavée après un changement de thème.** Le fond de l'application
  était trop transparent (42 % d'opacité) : par-dessus un backdrop Mica de
  l'autre thème, le bureau et la barre des tâches transparaissaient et le
  texte devenait illisible. Les fonds passent à 90-96 % — l'effet de
  translucidité reste perceptible en bordure, sans compromettre la lisibilité.
- **Backdrop Windows désynchronisé.** La fenêtre conservait la variante Mica du
  thème précédent. tramway appelle désormais `WindowSetDarkTheme` /
  `WindowSetLightTheme` à chaque bascule, de sorte que le backdrop et la barre
  de titre suivent le thème choisi dans l'application.

## 1.1.0 — 2026-09-17

### Corrigé

- **Fenêtre vide au premier lancement.** Un carnet d'équipements vide était
  sérialisé en `null` plutôt qu'en tableau vide (une tranche Go nulle donne
  `null` en JSON), ce qui faisait échouer l'interface avant le moindre rendu.
  Toutes les collections traversant le pont sont désormais garanties non nulles,
  avec test de non-régression.
- **Page jamais exécutée dans WebView2.** Vite ajoutait `crossorigin` au script
  et à la feuille de style ; WebView2 appliquait alors un contrôle CORS sur le
  schéma interne de Wails et rejetait les deux fichiers. Un plugin Vite retire
  l'attribut, un test le vérifie sur la page compilée.
- **Compilation sans les tags Wails.** `build.sh` passe `desktop,production` ;
  sans eux, le binaire n'était qu'un stub affichant un dialogue d'erreur.
- **Listes déroulantes illisibles en thème sombre.** Le popup d'un `<select>`
  natif est dessiné par Windows et ignore le thème de la page. Remplacé par un
  composant maison, rendu dans un portail, avec navigation au clavier.
- **Bascule de thème sur le terminal.** Le terminal lisait le thème dans le DOM,
  or les effets enfants s'exécutent avant ceux du parent : il récupérait donc
  toujours l'ancienne valeur et restait grisâtre. Le thème résolu descend
  maintenant par props.
- **Fenêtre grisée en thème clair.** Le fond de secours appliqué à `html`
  restait sombre sous la fenêtre translucide.
- **Premières lignes perdues.** La bannière de l'équipement arrivait avant que
  l'onglet ne soit monté. La sortie est tamponnée jusqu'à l'attachement du
  terminal.

### Ajouté

- Écran de diagnostic : en cas d'échec au démarrage, l'application affiche
  l'erreur et l'état du pont Wails au lieu d'une fenêtre muette.
- Frontière d'erreur React et garde-fou de démarrage dans la page.
- `F12` ouvre les outils de développement WebView2.
- Échappatoire `localStorage["tramway.disableWebgl"]` pour les pilotes
  graphiques anciens.

## 1.0.0 — 2026-09-17

Version initiale : connexions SSH par site, palette `Ctrl+K`, onglets,
journalisation de session, collage au clic droit, historique local par
équipement, mode legacy pour les équipements anciens, clés d'hôte en confiance
à la première connexion.
