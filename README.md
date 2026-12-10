# Claude Compteur

Un petit panneau VS Code qui suit la consommation de **Claude Code dans VS Code, sur cet ordinateur seulement**, et estime ce qu'elle représente sur les limites de votre abonnement (5 heures et semaine).

- Lit uniquement les journaux locaux `~/.claude/projects/`, sous-agents compris.
- **Aucun appel réseau, aucune télémétrie, aucune lecture du jeton de connexion.**
- Panneau déplaçable dans n'importe quel groupe d'éditeurs, qu'on peut épingler.

## Installation

```bash
npm ci
npm run package
code --install-extension claude-compteur-0.1.0.vsix
```

Puis rechargez la fenêtre VS Code et lancez la commande **Claude Compteur : ouvrir le panneau** (ou cliquez sur « Claude » dans la barre d'état).

Pour le mettre en haut à droite : glissez l'onglet vers le haut du groupe de droite, puis clic droit sur l'onglet → **Épingler**, et menu `…` du groupe → **Verrouiller le groupe**.

## Calibration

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
