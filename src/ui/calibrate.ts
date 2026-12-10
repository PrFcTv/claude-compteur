import * as vscode from 'vscode';
import { calibrate, parseReset } from '../core/windows';
import type { HoverCardData } from './hoverCard';

/**
 * Ask for what /usage shows and store the matching budget and reset time.
 * `reload` recomputes the data after the reset time changed, so that the
 * usage is measured on the right window.
 */
export async function runCalibration(reload: () => Promise<HoverCardData>): Promise<void> {
  const choice = await vscode.window.showQuickPick(
    [
      { label: 'Fenêtre de 5 heures', key: 'session' as const },
      { label: 'Semaine (tous modèles)', key: 'weekly' as const },
    ],
    { title: 'Quelle limite calibrer ?' },
  );
  if (choice === undefined) return;

  const percentText = await vscode.window.showInputBox({
    title: `${choice.label} : pourcentage affiché par /usage`,
    prompt: "Juste seulement si, depuis la dernière remise à zéro, le compte n'a servi que dans ce VS Code.",
    placeHolder: 'ex. 23',
    ignoreFocusOut: true,
  });
  if (percentText === undefined) return;
  const percent = Number(percentText.replace(',', '.').replace('%', '').trim());

  const resetText = await vscode.window.showInputBox({
    title: `${choice.label} : prochaine remise à zéro`,
    prompt: 'Durée restante (3h12, 2j 4h), heure (14:30) ou date (2026-01-14 09:00).',
    ignoreFocusOut: true,
  });
  if (resetText === undefined) return;
  const reset = parseReset(resetText, Date.now());
  if (reset === undefined) {
    void vscode.window.showErrorMessage(`Claude Compteur : « ${resetText} » n'est pas une heure de remise à zéro future.`);
    return;
  }

  const cfg = vscode.workspace.getConfiguration('claudeCompteur');
  const target = vscode.ConfigurationTarget.Global;
  await cfg.update(`limits.${choice.key}ResetAt`, new Date(reset).toISOString(), target);

  const data = await reload();
  const budget = calibrate(data[choice.key].used, percent);
  if (budget === undefined) {
    void vscode.window.showErrorMessage(
      'Claude Compteur : calibration impossible. Il faut un pourcentage entre 1 et 100 et une consommation locale dans la fenêtre.',
    );
    return;
  }
  await cfg.update(`limits.${choice.key}Tokens`, budget, target);
  await reload();

  const rough = percent < 10 ? " Sous 10 %, l'arrondi de /usage rend l'estimation grossière : recalibrez plus tard." : '';
  void vscode.window.showInformationMessage(`Claude Compteur : ${choice.label.toLowerCase()} calibrée.${rough}`);
}
