/** Top of the panel: the figures that matter, in both manual and automatic mode. */
import type { AutoView, WindowView } from '../auto';
import type { HoverCardData, RollingSnapshot } from './hoverCard';
import { countdownFormat, relativeTime, shortTokens } from './formatters';

export function shareText(w: WindowView): string {
  return `${w.exact ? '≈' : '≤'} ${Math.round(w.vscode)} %`;
}

function box(title: string, value: string, sub: string, percent: number | undefined): string {
  const level = percent === undefined ? '' : percent >= 100 ? ' over' : percent >= 80 ? ' warn' : '';
  return `<div class="gauge${level}">
    <div class="gauge-title">${title}</div>
    <div class="gauge-value">${value}</div>
    <div class="gauge-sub">${sub}</div>
  </div>`;
}

function resetText(reset: number | undefined, now: number): string {
  return reset === undefined ? '' : `remise à zéro dans ${countdownFormat(reset - now)}`;
}

function manualGauge(title: string, s: RollingSnapshot, now: number): string {
  if (s.referenceSource !== 'configured' || s.reference <= 0) {
    return box(title, shortTokens(s.used), 'tokens éq. ici', undefined);
  }
  const percent = Math.round((s.used / s.reference) * 100);
  return box(title, `${percent} %`, resetText(s.nextResetAt, now), percent);
}

function row(label: string, value: string): string {
  return `<div class="panel-row"><span class="label">${label}</span><span class="value">${value}</span></div>`;
}

function link(command: string, label: string): string {
  return `<a class="button" href="command:claudeCompteur.${command}">${label}</a>`;
}

function accountRows(auto: AutoView): string {
  const week = auto.week;
  const rows: string[] = [];
  if (week !== undefined) {
    rows.push(row('Compte entier, semaine', `${week.account} %`));
    const elsewhere = Math.round(week.account - week.vscode);
    if (week.exact) rows.push(row('dont hors de ce VS Code', `≈ ${elsewhere} %`));
    else if (elsewhere > 0) rows.push(row('dont hors de ce VS Code', `au moins ${elsewhere} %`));
    if (auto.fable !== undefined) rows.push(row('Limite Fable (compte)', `${auto.fable} %`));
  }
  return rows.join('\n');
}

function measureHtml(auto: AutoView): string {
  if (auto.week === undefined) return '';
  if (auto.measuring !== undefined) {
    return [
      `<div class="note">Mesure propre en cours : +${auto.measuring} points (visez 10). N'utilisez le compte que dans ce VS Code.</div>`,
      link('measureStop', 'Terminer la mesure'),
      '<div class="note"><a href="command:claudeCompteur.measureCancel">annuler la mesure</a></div>',
    ].join('\n');
  }
  if (auto.week.exact) {
    return '<div class="note">Part mesurée : l\'usage ailleurs ne la gonfle pas. <a href="command:claudeCompteur.measureStart">remesurer</a></div>';
  }
  return [
    '<div class="note">Pour l\'instant, c\'est un maximum. Une mesure propre, une seule fois, le rend précis.</div>',
    link('measureStart', 'Lancer une mesure propre'),
  ].join('\n');
}

export function gaugesHtml(data: HoverCardData): string {
  const { session, weekly, nowMs, auto } = data;
  const live = auto?.enabled === true;
  const figure = (title: string, w: WindowView | undefined, s: RollingSnapshot): string =>
    live && w !== undefined
      ? box(title, shareText(w), resetText(w.reset, nowMs), w.account)
      : manualGauge(title, s, nowMs);

  const parts = [
    `<div class="gauges">${figure('5 heures', auto?.session, session)}${figure('Semaine', auto?.week, weekly)}</div>`,
    '<div class="panel-row muted">VS Code sur ce PC</div>',
  ];
  if (auto !== undefined && !live) {
    parts.push(
      '<a class="button" href="command:claudeCompteur.activate">Activer le suivi automatique</a>',
      '<div class="note">Lance la commande officielle /usage toutes les quelques minutes (sans consommer de quota) et repart de zéro à chaque remise à zéro.</div>',
    );
  }
  if (auto !== undefined && live) {
    parts.push(accountRows(auto), measureHtml(auto));
    const age = auto.takenAt === undefined ? 'lecture en cours…' : `lu ${relativeTime(nowMs, auto.takenAt)}`;
    parts.push(
      `<div class="panel-row muted"><span class="label">${age}</span><span class="value"><a href="command:claudeCompteur.refresh">actualiser</a> · <a href="command:claudeCompteur.deactivate">désactiver</a></span></div>`,
    );
    if (auto.error !== undefined) {
      const safe = auto.error.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      parts.push(`<div class="note error">${safe}</div>`);
    }
  }
  return parts.join('\n');
}
