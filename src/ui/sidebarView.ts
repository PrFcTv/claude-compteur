import * as vscode from 'vscode';
import type { TranscriptWatcher } from '../transcripts/watcher';
import type { HoverCardData } from './hoverCard';
import {
  commaFormat,
  relativeTime,
  countdownFormat,
  rollingRowLabel,
  durationLabel,
  shortTokens,
} from './formatters';
import { formatModelMix } from './modelMix';
import type { RollingSnapshot } from './hoverCard';
import { renderSparklineSvg } from './svg';
import { renderUnconfiguredBar } from './barRenderer';

function escape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function burnRateHtml(snapshot: RollingSnapshot): string {
  const rate = snapshot.tokensPerMin;
  if (rate === undefined || rate <= 0) return '';
  const eta =
    snapshot.projectedExhaustMs !== undefined
      ? ` &middot; plein dans ${escape(durationLabel(snapshot.projectedExhaustMs))}`
      : '';
  return `<div class="panel-row muted"><span class="label">Rythme</span><span class="value">${escape(shortTokens(Math.round(rate)))} tok/min${eta}</span></div>`;
}

function modelMixHtml(snapshot: RollingSnapshot): string {
  const mix = snapshot.modelMix;
  if (mix === undefined || mix.length === 0) return '';
  return `<div class="panel-row muted"><span class="label">Modèles</span><span class="value">${escape(formatModelMix(mix))}</span></div>`;
}

function gauge(title: string, s: RollingSnapshot, nowMs: number): string {
  const calibrated = s.referenceSource === 'configured' && s.reference > 0;
  const percent = calibrated ? Math.round((s.used / s.reference) * 100) : undefined;
  const level = percent === undefined ? '' : percent >= 100 ? ' over' : percent >= 80 ? ' warn' : '';
  const reset =
    s.nextResetAt !== undefined ? `remise à zéro dans ${countdownFormat(s.nextResetAt - nowMs)}` : '';
  return `<div class="gauge${level}">
    <div class="gauge-title">${title}</div>
    <div class="gauge-value">${percent === undefined ? '—' : `${percent} %`}</div>
    <div class="gauge-sub">${percent === undefined ? 'à calibrer' : escape(reset)}</div>
  </div>`;
}

function tipsHtml(tips: string[] | undefined): string {
  if (tips === undefined || tips.length === 0) return '';
  return `<h4 class="panel-subtitle">Pour consommer moins</h4>
  <ul class="tips">${tips.map((t) => `<li>${escape(t)}</li>`).join('')}</ul>
  <hr>`;
}

/**
 * Produces HTML fragments for the usage panel, mirroring the hover card structure.
 * Exported for unit testing.
 */
export function renderUsagePanel(data: HoverCardData): string {
  const { session, weekly, thisWindow, allSessions, nowMs, barStyle } = data;

  const sessionResetStr =
    session.nextResetAt !== undefined
      ? `Remise à zéro dans ${countdownFormat(session.nextResetAt - nowMs)}`
      : 'Remise à zéro : inconnue';

  const weeklyResetStr =
    weekly.nextResetAt !== undefined
      ? `Remise à zéro dans ${countdownFormat(weekly.nextResetAt - nowMs)}`
      : 'Remise à zéro : inconnue';

  // Render at a wide native size so the sidebar CSS (`width: 100%; height: auto`)
  // only scales the SVG by a small factor. At the previous 220×14, a ~720px
  // sidebar blew every 1px stroke, dash, and tick up ~3.3× and the bar looked
  // rough. 640×18 keeps scaling near 1:1 in typical widths.
  const sessionBarSvg = renderUnconfiguredBar(session, barStyle, 640, 18);
  const weeklyBarSvg = renderUnconfiguredBar(weekly, barStyle, 640, 18);
  const sparklineSvg = data.sparkline !== undefined
    ? renderSparklineSvg(data.sparkline, 640, 40)
    : '';

  let thisWindowHtml: string;
  if (thisWindow !== undefined) {
    const idTail = thisWindow.sessionId.length > 8
      ? thisWindow.sessionId.slice(-8)
      : thisWindow.sessionId;
    const cacheDenom = thisWindow.cacheRead + thisWindow.cacheCreate;
    const cacheRatioStr =
      cacheDenom > 0 ? `${((thisWindow.cacheRead / cacheDenom) * 100).toFixed(1)}%` : 'n/a';
    const lastActivityStr = relativeTime(nowMs, thisWindow.lastModified.getTime());

    thisWindowHtml = `
      <div class="panel-row"><span class="label">Session</span><code>${escape(idTail)}</code></div>
      <div class="panel-row"><span class="label">Cumul</span><span class="value">${commaFormat(thisWindow.total)} tokens éq.</span></div>
      <div class="panel-row"><span class="label">Dernière entrée</span><span class="value">${commaFormat(thisWindow.lastTurnInput)}</span></div>
      <div class="panel-row"><span class="label">Dernière sortie</span><span class="value">${commaFormat(thisWindow.lastTurnOutput)}</span></div>
      <div class="panel-row"><span class="label">Cache relu</span><span class="value">${cacheRatioStr}</span></div>
      <div class="panel-row"><span class="label">Dernière activité</span><span class="value">${lastActivityStr}</span></div>
    `;
  } else {
    thisWindowHtml = `<div class="panel-row muted">Aucune session pour ce dossier</div>`;
  }

  const top5 = allSessions.slice(0, 5);
  const sessionListHtml = top5.length === 0
    ? `<div class="panel-row muted">Aucune session</div>`
    : top5.map((s) => {
        const idTail = s.sessionId.length > 8 ? s.sessionId.slice(-8) : s.sessionId;
        const activityStr = relativeTime(nowMs, s.lastActivityMs);
        return `<div class="panel-row session-item">
          <span class="label"><code>${escape(s.label)}</code> / <code>${escape(idTail)}</code></span>
          <span class="value">${commaFormat(s.total)} · ${activityStr}</span>
        </div>`;
      }).join('\n');

  return `
<div class="usage-panel">
  <h3 class="panel-title">Claude Compteur</h3>
  <div class="gauges">${gauge('5 heures', session, nowMs)}${gauge('Semaine', weekly, nowMs)}</div>
  <div class="panel-row muted">VS Code sur ce PC, estimation · <a href="command:claudeCompteur.calibrate">calibrer</a></div>
  <hr>
  ${tipsHtml(data.tips)}

  <div class="window-section">
    <div class="panel-row">
      <span class="label">${escape(session.windowLabel)}</span>
      <span class="value">${commaFormat(session.used)} tokens éq. &middot; ${escape(rollingRowLabel(session.used, session.reference, session.referenceSource))} &middot; ${sessionResetStr}</span>
    </div>
    <div class="progress-row">${sessionBarSvg}</div>
    ${burnRateHtml(session)}
    ${modelMixHtml(session)}
  </div>

  <div class="window-section">
    <div class="panel-row">
      <span class="label">${escape(weekly.windowLabel)}</span>
      <span class="value">${commaFormat(weekly.used)} tokens éq. &middot; ${escape(rollingRowLabel(weekly.used, weekly.reference, weekly.referenceSource))} &middot; ${weeklyResetStr}</span>
    </div>
    <div class="progress-row">${weeklyBarSvg}</div>
    ${burnRateHtml(weekly)}
  </div>

  ${sparklineSvg !== '' ? `<div class="window-section">
    <div class="panel-row"><span class="label">Dernière heure</span></div>
    <div class="progress-row">${sparklineSvg}</div>
  </div>` : ''}

  <hr>

  <h4 class="panel-subtitle">Ce dossier</h4>
  ${thisWindowHtml}

  <hr>

  <h4 class="panel-subtitle">Dernières sessions (5)</h4>
  ${sessionListHtml}
</div>
  `.trim();
}

// ---------------------------------------------------------------------------
// WebviewViewProvider
// ---------------------------------------------------------------------------

export class UsageSidebarProvider implements vscode.WebviewViewProvider {
  private _webview: vscode.WebviewView | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly watcher: TranscriptWatcher,
    private readonly getHoverData: () => HoverCardData,
  ) {}

  private _postPanel(): void {
    if (this._webview === undefined) return;
    void this._webview.webview.postMessage({
      type: 'panel',
      html: renderUsagePanel(this.getHoverData()),
    });
  }

  public refresh(): void {
    this._postPanel();
  }

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken,
  ): void {
    this._webview = webviewView;

    webviewView.webview.options = webviewOptions(this.extensionUri);

    webviewView.webview.html = shellHtml(webviewView.webview, this.extensionUri);

    const listener = (): void => {
      this._postPanel();
    };

    this.watcher.on('change', listener);
    webviewView.webview.onDidReceiveMessage?.(listener);

    webviewView.onDidDispose(() => {
      this._webview = undefined;
      this.watcher.off('change', listener);
    });
  }
}

function webviewOptions(extensionUri: vscode.Uri): vscode.WebviewOptions {
  return {
    enableScripts: true,
    enableCommandUris: ['claudeCompteur.calibrate'],
    localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'dist', 'webview')],
  };
}

function shellHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const styleUri = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, 'dist', 'webview', 'style.css'),
  );
  const scriptUri = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, 'dist', 'webview', 'main.js'),
  );

  // CSP: deny everything by default; allow only same-origin (webview) style and script.
  // SVG progress bars are inlined as <svg> markup, so no img-src is needed.
  // 'unsafe-inline' on style-src-attr permits VS Code's themed inline style
  // attributes that the sparkline/progress fragments use; it's scoped to
  // attributes, not <style> blocks.
  const csp = [
    `default-src 'none'`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `script-src ${webview.cspSource}`,
  ].join('; ');

  return /* html */ `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${styleUri}">
<title>Claude Compteur</title>
</head>
<body>
<div id="usage-root">
  <div class="usage-panel"><div class="panel-row muted">Chargement…</div></div>
</div>
<script src="${scriptUri}"></script>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Editor panel: a normal tab, so it can be moved to any editor group and pinned.
// ---------------------------------------------------------------------------

export const PANEL_TYPE = 'claudeCompteur.panel';

export class UsagePanel implements vscode.WebviewPanelSerializer {
  private _panel: vscode.WebviewPanel | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly getHoverData: () => HoverCardData,
  ) {}

  open(): void {
    if (this._panel !== undefined) {
      this._panel.reveal(undefined, true);
      return;
    }
    this._attach(
      vscode.window.createWebviewPanel(
        PANEL_TYPE,
        'Claude Compteur',
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
        webviewOptions(this.extensionUri),
      ),
    );
  }

  /** Called by VS Code to restore the tab after a window reload. */
  async deserializeWebviewPanel(panel: vscode.WebviewPanel): Promise<void> {
    panel.webview.options = webviewOptions(this.extensionUri);
    this._attach(panel);
  }

  refresh(): void {
    void this._panel?.webview.postMessage({ type: 'panel', html: renderUsagePanel(this.getHoverData()) });
  }

  private _attach(panel: vscode.WebviewPanel): void {
    this._panel = panel;
    panel.onDidDispose(() => {
      this._panel = undefined;
    });
    // The page is rebuilt when the tab is hidden then shown: send the data again.
    panel.onDidChangeViewState(() => this.refresh());
    panel.webview.onDidReceiveMessage(() => this.refresh());
    panel.webview.html = shellHtml(panel.webview, this.extensionUri);
    this.refresh();
  }
}
