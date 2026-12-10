# Claude Compteur

Un petit panneau VS Code qui suit la consommation de **Claude Code dans VS Code, sur cet ordinateur seulement**, et estime ce qu'elle représente sur les limites de votre abonnement (5 heures et semaine).

- Lit uniquement les journaux locaux `~/.claude/projects/`, sous-agents compris.
- **Aucune télémétrie, aucune lecture du jeton de connexion** ; aucun accès réseau tant que le suivi automatique n'est pas activé.
- Panneau déplaçable dans n'importe quel groupe d'éditeurs, qu'on peut épingler.

## Installation

```bash
npm ci
npm run package
code --install-extension claude-compteur-0.3.0.vsix
```

Puis rechargez la fenêtre VS Code et lancez la commande **Claude Compteur : ouvrir le panneau** (ou cliquez sur « Claude » dans la barre d'état).

Pour le mettre en haut à droite : glissez l'onglet vers le haut du groupe de droite, puis clic droit sur l'onglet → **Épingler**, et menu `…` du groupe → **Verrouiller le groupe**.

## Suivi automatique (recommandé)

Cliquez sur **Activer le suivi automatique** dans le panneau. L'extension lance alors, toutes les quelques minutes, la commande officielle `claude -p "/usage"` : elle ne consomme pas de quota, c'est Claude Code qui s'authentifie (aucun jeton n'est lu ici), et c'est le seul accès réseau, fait par Claude Code lui-même. Le panneau affiche le pourcentage du compte entier, la part estimée de ce VS Code, et repart de zéro à chaque remise à zéro.

**Comment la part VS Code est calculée.** C'est la consommation locale de VS Code divisée par ce que « vaut » 1 % du quota. Cette valeur dépend de l'abonnement, pas de la semaine : une fois mesurée, l'usage ailleurs ne change plus votre part.

- **Mesure propre** (précis, `≈`) : cliquez sur *Lancer une mesure propre*, utilisez Claude uniquement dans le VS Code de ce PC jusqu'à environ 10 points de plus, puis *Terminer*. À faire une fois.
- **Sans mesure propre** (`≤`) : l'extension retient l'intervalle où 1 % a valu le plus. Un usage ailleurs ne fait que le faire paraître moins cher, la part affichée est donc un maximum (si la pondération des modèles est juste).

## Calibration manuelle (sans suivi automatique)

Anthropic ne publie pas la taille des quotas : le pourcentage est une **estimation** que vous calibrez.

1. Dans Claude Code, tapez `/usage`.
2. Lancez **Claude Compteur : calibrer avec /usage**, choisissez la fenêtre, recopiez le pourcentage et la prochaine remise à zéro.

La calibration n'est juste que si, depuis la dernière remise à zéro, le compte n'a servi que dans ce VS Code. Sinon votre part sera surestimée. Au-dessus de 10 %, elle est nettement plus précise.

## Comment c'est compté

Chaque requête est convertie en **tokens équivalents** (1 unité = 1 token d'entrée d'Opus 5.5), selon les rapports de prix de l'API : la sortie, l'écriture et la lecture de cache et le modèle ne pèsent pas pareil. Rien ne dit qu'Anthropic compte les quotas exactement ainsi ; c'est la meilleure approximation disponible.

Les journaux supprimés par Claude Code et l'usage fait ailleurs (claude.ai, autre machine, terminal) ne sont pas comptés. Pour compter aussi le terminal, ajoutez `cli` au réglage `claudeCompteur.entrypoints`.

## Origine

Dérivé de [BRAINS Claude Usage Monitor](https://github.com/BRAINS-Certified/BRAINS-claude-usage-monitor) (licence MIT), merci à ses auteurs. Ce dépôt n'est ni affilié à eux ni à Anthropic.

Ajouts : lecture des journaux de sous-agents, dédoublonnage entre sessions reprises, filtre sur l'origine VS Code, pondération par modèle, fenêtres à heure de remise à zéro fixe, calibration, panneau d'éditeur, conseils, interface en français.

## Développement

```bash
npm test
npm run build
```

Licence [MIT](LICENSE).
