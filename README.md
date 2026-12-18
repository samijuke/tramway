# tramway


Client SSH pour équipements réseau — successeur de PuTTY, en un seul `.exe`.

Go + Wails v2 (WebView2) + xterm.js. Pas de cgo, pas d'installeur, pas de runtime
à déployer : ~5,8 Mo, ~70 Mo de RAM.

## Utilisation

Lancez `tramway.exe`. Aucune installation.

| Action | Raccourci |
|---|---|
| Palette de connexion | `Ctrl+K` |
| Terminal local (PowerShell, cmd, WSL…) | `Ctrl+Maj+T` |
| Diviser à droite / en dessous | `Ctrl+Maj+D` / `Ctrl+Maj+B` |
| Passer d'un volet à l'autre | `Alt+Maj+←→↑↓` |
| Coller | **clic droit** ou `Ctrl+Maj+V` |
| Copier | sélection à la souris (auto) ou `Ctrl+Maj+C` |
| Historique local de l'équipement | `Alt+↑` / `Alt+↓` |
| Rechercher dans le tampon | `Ctrl+F` |
| Journaliser la session | `Ctrl+Maj+L` |
| Enregistrer le contenu du terminal | `Ctrl+Maj+S` |
| Reconnecter (ou Entrée dans une session fermée) | `Ctrl+Maj+R` |
| Enregistrer l'équipement en cours | `Ctrl+Maj+E` |
| Fermer le terminal (volet) | `Ctrl+W` |
| Changer d'onglet | `Ctrl+Tab`, `Ctrl+1…9` |

## Connexion rapide

Dans la palette, tapez directement une adresse — `10.10.0.2`,
`admin@10.10.0.2` ou `admin@10.10.0.2:2222` — pour ouvrir une session sans rien
créer dans le carnet.

Si la session mérite d'être gardée, le bouton **Enregistrer l'équipement**
(`Ctrl+Maj+E`) apparaît dans la barre d'outils tant que la connexion n'est pas
enregistrée. La fiche s'ouvre pré-remplie ; à l'enregistrement, l'onglet en
cours est rattaché à la nouvelle entrée, sans interruption de la session.

## Terminal local

`Ctrl+Maj+T`, le bouton `>_` de la barre d'onglets ou la section
**Terminaux locaux** de la palette ouvrent un shell du poste dans un onglet,
comme dans Windows Terminal : PowerShell 7 s'il est installé, Windows
PowerShell, l'invite de commandes, Git Bash et chaque distribution WSL sont
détectés automatiquement. Le shell ouvert par `Ctrl+Maj+T` se choisit dans
les **Réglages**.

tramway utilise ConPTY, la console virtuelle de Windows sur laquelle repose
Windows Terminal (Windows 10 1809 ou plus récent). Copier, coller, rechercher,
journaliser et enregistrer le contenu fonctionnent comme pour une session SSH.
L'historique `Alt+↑` / `Alt+↓` est laissé au shell, qui a le sien.

## Écran partagé

`Ctrl+Maj+D` divise le terminal courant à droite, `Ctrl+Maj+B` en dessous :
la palette s'ouvre pour choisir ce qui va dans le nouveau volet (un
équipement ou un shell local). Les volets se divisent à volonté, se
redimensionnent en glissant leur séparation (double-clic pour égaliser) et
se parcourent avec `Alt+Maj+flèches` ou à la souris. La barre d'outils agit
sur le volet actif ; le bouton « détacher » le déplace dans un onglet à lui.

## Déconnexions

Quand une session se termine sans que vous l'ayez fermée, le volet se voile
et une fenêtre indique ce qui s'est passé et quand :

- **fermée par l'équipement** : le switch a mis fin au shell — délai
  d'inactivité (`exec-timeout` sur IOS, `idle-timeout` sur ProCurve), `exit`
  ou redémarrage ;
- **connexion perdue** : le lien est tombé ou l'équipement ne répond plus
  au keepalive.

`Entrée` reconnecte **dans le même volet**, sans perdre le contenu affiché ;
`Échap` range la fenêtre pour relire le terminal, en laissant un bandeau
rouge. L'onglet porte la mention « déconnecté », et une notification avec un
bouton « Reconnecter » apparaît si le volet n'est pas à l'écran.

## Sites

Glissez un site par son en-tête dans la barre latérale pour changer l'ordre
des sites. Seize couleurs sont proposées, plus une couleur libre (bouton
« + » du nuancier).

### Historique : deux mécanismes distincts

Les flèches `↑` / `↓` nues sont transmises à l'équipement — c'est son propre
historique (IOS, ProCurve, bash) qui répond, exactement comme avec PuTTY.

`Alt+↑` / `Alt+↓` parcourt l'historique **local** tenu par tramway, par
équipement, conservé entre les sessions (500 dernières commandes, dans
`history.json`). tramway envoie `Ctrl+E` `Ctrl+U` pour vider la ligne courante
puis réinjecte la commande.

### Équipements anciens

Un IOS 12.x ou un ProCurve ne négocie que `diffie-hellman-group1-sha1`,
`ssh-rsa`, `aes128-cbc`, `hmac-sha1`, que les piles SSH modernes désactivent.
Cochez **Mode legacy** dans la fiche de l'équipement : tramway élargit alors les
jeux d'algorithmes sans pour autant déclasser les équipements capables — les
algorithmes forts restent prioritaires dans la négociation. L'échec typique
sans ce réglage est `no common algorithm`.

### Clés d'hôte

Confiance à la première connexion : l'empreinte SHA-256 est enregistrée dans
`known_hosts.json`. Si elle change, la connexion est refusée avec les deux
empreintes affichées ; le bouton « Oublier la clé connue » permet de repartir
proprement après un remplacement ou un reset d'équipement.

### Mots de passe

Aucun mot de passe n'est stocké, nulle part. Il est demandé à chaque connexion
et ne vit qu'en mémoire le temps de la poignée de main. Pour éviter la saisie :
clé privée OpenSSH, ou l'agent SSH de Windows (service *OpenSSH Authentication
Agent* + `ssh-add`).

## Import / export du carnet

Le bouton **Carnet** de la barre latérale déplace sites et équipements d'un
poste à l'autre, dans un fichier JSON lisible et modifiable à la main.

L'import propose de **fusionner** (rien de ce qui existe n'est écrasé ; un
équipement est reconnu par adresse/port/utilisateur, un site par son nom) ou de
**remplacer** le carnet. L'historique des commandes suit en option.

Ne franchissent jamais la frontière : les **réglages**, qui décrivent le poste
et non les équipements, et les **clés d'hôte connues** — une confiance établie
sur une machine ne doit pas être transplantée ailleurs.

## Fichiers

Par défaut dans `%APPDATA%\tramway\` :

- `tramway.json` — sites, équipements, réglages
- `history.json` — historique local par équipement
- `known_hosts.json` — empreintes des clés d'hôte
- `logs\` — journaux de session

Une installation existante sous l'ancien nom est reprise automatiquement au
premier lancement (carnet, historique, clés d'hôte, réglages) ; l'ancien
dossier `%APPDATA%\Termify` est conservé intact.

**Mode portable** : placez un fichier `tramway.json` (même vide : `{}`) à côté
de `tramway.exe` et tout est lu/écrit dans ce dossier — pratique depuis une clé
USB en salle serveur.

## Compilation

```bash
./build.sh          # → dist/tramway.exe
```

Go ≥ 1.22 et Node ≥ 18 suffisent. La compilation croisée depuis Linux ou macOS
fonctionne : le backend Windows de Wails v2 est du Go pur.

## Tests

```bash
go test -race ./...
```

La suite monte un vrai serveur SSH en mémoire et couvre la connexion, l'écho,
le refus de mot de passe, la négociation legacy, la détection de changement de
clé d'hôte, la journalisation, le nettoyage ANSI et la persistance.

## Dépannage

`F12` ouvre les outils de développement WebView2 (onglet Console) : c'est le
premier réflexe si l'interface se comporte mal. Si la fenêtre s'ouvre sans
interface, tramway affiche lui-même l'erreur de démarrage à l'écran.


Affichage du terminal vide sur une machine à vieux pilote graphique : le rendu
WebGL peut échouer. Ouvrez la console WebView2 (ou créez la clé) et posez
`localStorage.setItem("tramway.disableWebgl", "1")` pour repasser sur le rendu
DOM.
