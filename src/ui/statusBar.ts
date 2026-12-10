import * as vscode from 'vscode';
import type { HoverCardData, RollingSnapshot } from './hoverCard';
import { renderHoverMarkdown } from './hoverCard';
import { shareText } from './gauges';

// ---------------------------------------------------------------------------
// Public interfaces
// ---------------------------------------------------------------------------

export interface HoverDataGetter {
  (): HoverCardData;
}

// ---------------------------------------------------------------------------
// Private helpers (exported via _test for unit testing)
// ---------------------------------------------------------------------------

/** Format a token count: raw number below 10 000, "<n>k" (1 decimal) at 10 000+. */
function format(n: number): string {
  if (n >= 1000000) {
    return (n / 1000000).toFixed(1) + 'M';
  }
  if (n >= 10000) {
    return (n / 1000).toFixed(1) + 'k';
  }
  return String(n);
}

/** "5h 23 %", or undefined while the window is not calibrated. */
function share(label: string, s: RollingSnapshot): { text: string; ratio: number } | undefined {
  if (s.limit === null || s.limit <= 0) return undefined;
  const ratio = s.used / s.limit;
  return { text: `${label} ${Math.round(ratio * 100)} %`, ratio };
}

/** Apply text, color state, and tooltip to the status bar item. */
function update(item: vscode.StatusBarItem, data: HoverCardData): void {
  const parts = [share('5h', data.session), share('sem.', data.weekly)].filter((p) => p !== undefined);
  const week = data.auto?.enabled === true ? data.auto.week : undefined;
  if (week !== undefined) {
    item.text = `$(pulse) Claude VS Code ${shareText(week)} · compte ${week.account} %`;
    parts.splice(0, parts.length, { text: '', ratio: week.account / 100 });
  } else {
    item.text =
    parts.length > 0
      ? `$(pulse) Claude ${parts.map((p) => p.text).join(' · ')}`
      : `$(pulse) Claude ${format(data.session.used)} (${data.auto?.enabled === true ? 'lecture…' : 'à activer'})`;
  }

  const ratio = Math.max(0, ...parts.map((p) => p.ratio));
  if (ratio >= 1) {
    item.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
  } else if (ratio >= 0.8) {
    item.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
  } else {
    item.backgroundColor = undefined;
  }

  item.tooltip = renderHoverMarkdown(data);
}

// ---------------------------------------------------------------------------
// Public factory
// ---------------------------------------------------------------------------

export function createStatusBar(
  context: vscode.ExtensionContext,
  getHoverData: HoverDataGetter,
): { item: vscode.StatusBarItem; refresh: () => void } {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  item.text = '$(pulse) Claude —';
  item.command = 'claudeCompteur.openPanel';
  item.show();
  context.subscriptions.push(item);

  return { item, refresh: () => update(item, getHoverData()) };
}

// ---------------------------------------------------------------------------
// Test surface — only used by statusBar.test.ts
// ---------------------------------------------------------------------------

export const _test = { format, update };
