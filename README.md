# Claude Compteur

Un petit panneau VS Code qui suit la consommation de **Claude Code dans VS Code, sur cet ordinateur seulement**, et estime ce qu'elle représente sur les limites de votre abonnement (5 heures et semaine).

- Lit uniquement les journaux locaux `~/.claude/projects/`, sous-agents compris.
- **Aucune télémétrie, aucune lecture du jeton de connexion** ; aucun accès réseau tant que le suivi automatique n'est pas activé.
- Panneau déplaçable dans n'importe quel groupe d'éditeurs, qu'on peut épingler.

## Installation

```bash
npm ci
npm run package
code --install-extension claude-compteur-0.4.0.vsix
```

Puis rechargez la fenêtre VS Code et lancez la commande **Claude Compteur : ouvrir le panneau** (ou cliquez sur « Claude » dans la barre d'état).

Pour le mettre en haut à droite : glissez l'onglet vers le haut du groupe de droite, puis clic droit sur l'onglet → **Épingler**, et menu `…` du groupe → **Verrouiller le groupe**.

## Suivi automatique (recommandé)

Cliquez sur **Activer le suivi automatique** dans le panneau. L'extension lance alors, toutes les quelques minutes, la commande officielle `claude -p "/usage"` : elle ne consomme pas de quota, c'est Claude Code qui s'authentifie (aucun jeton n'est lu ici), et c'est le seul accès réseau, fait par Claude Code lui-même. Le panneau affiche le pourcentage du compte entier, la part estimée de ce VS Code, et repart de zéro à chaque remise à zéro.

**Comment la part VS Code est calculée.** C'est la consommation locale de VS Code, convertie en dollars au tarif API, divisée par ce que vaut une semaine d'abonnement. Aucun test à faire.

Anthropic ne publie aucun chiffre. La valeur par défaut est la **médiane de mesures publiées par des tiers**, pour Max 20x (renommé *Ultra* le 30 octobre 2026) :

| Source | Période (2026) | Semaine, en $ API | Base |
|---|---|---|---|
| [Wokey](https://wokey.ai/claude-max-limits) | 30 nov. – 7 déc. | 1 590 | 115 comptes derrière leur passerelle |
| [FinOpsLLM](https://finopsllm.com/research/claude-max-20x-vs-5x-weekly-limit) | août, ramené au barème actuel | 1 860 | 1 utilisateur |
| [MulletIQ](https://mulletiq.com/blog/claude-max-20x-vs-5x) | 14 – 27 nov. | ≥ 2 270 (**retenu**) | 2 comptes |
| MulletIQ, même page | 27 sept. – 19 oct. | 2 494 | 1 compte, 485 intervalles |
| [SemiAnalysis, repris par XiaoHu](https://xiaohu.ai/en/article/anthropic-subscription-value/) | publié le 5 oct. | ≈ 2 700 | paliers contrôlés |

La fourchette affichée va de 1 590 à 2 700 $, resserrée par votre propre historique : si une de vos quatre dernières semaines a déjà tenu plus, le quota vaut au moins autant. Pour un autre abonnement, changez les réglages `claudeCompteur.reference.*`.

Les commandes **mesure propre** restent disponibles (facultatives) pour remplacer ces chiffres par une mesure de votre compte.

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
