/** Top of the panel: the figures that matter, in both manual and automatic mode. */
import type { AutoView, WindowView } from '../auto';
import type { HoverCardData, RollingSnapshot } from './hoverCard';
import { countdownFormat, relativeTime, shortTokens } from './formatters';

export function shareText(w: WindowView): string {
  return `${w.exact ? '≈' : '≤'} ${Math.round(w.vscode)} %`;
}

const BASIS: Record<WindowView['basis'], string> = {
  clean: 'votre mesure propre',
  manual: 'votre calibration',
  reference: 'mesures publiées',
  bound: 'maximum observé',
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
  if (week === undefined) return '';
  const rows: string[] = [];
  const elsewhere = Math.round(week.account - week.vscode);
  if (week.exact) rows.push(row('Hors de ce VS Code', `≈ ${elsewhere} %`));
  else if (elsewhere > 0) rows.push(row('Hors de ce VS Code', `au moins ${elsewhere} %`));
  if (Math.round(week.high) > Math.round(week.low)) {
    rows.push(row('Fourchette VS Code', `${Math.round(week.low)} à ${Math.round(week.high)} %`));
  }
  if (auto.fable !== undefined) rows.push(row('Limite Fable (compte)', `${auto.fable} %`));
  rows.push(row('Calculé avec', BASIS[week.basis]));
  return rows.join('\n');
}

function measureHtml(auto: AutoView): string {
  if (auto.measuring === undefined) return '';
  return [
    `<div class="note">Mesure propre en cours : +${auto.measuring} points (visez 10). N'utilisez le compte que dans ce VS Code.</div>`,
    link('measureStop', 'Terminer la mesure'),
    '<div class="note"><a href="command:claudeCompteur.measureCancel">annuler la mesure</a></div>',
  ].join('\n');
}

export function gaugesHtml(data: HoverCardData): string {
  const { session, weekly, nowMs, auto } = data;
  const live = auto?.enabled === true;
  const week = live ? auto.week : undefined;
  // Once /usage has answered, show the account next to VS Code. The 5-hour
  // window only appears for accounts that still have one.
  const boxes =
    week === undefined
      ? [manualGauge('5 heures', session, nowMs), manualGauge('Semaine', weekly, nowMs)]
      : [
          box('VS Code (ce PC)', shareText(week), 'de la semaine', undefined),
          box('Compte entier', `${week.account} %`, resetText(week.reset, nowMs), week.account),
          ...(auto?.session
            ? [box('5 heures', shareText(auto.session), resetText(auto.session.reset, nowMs), auto.session.account)]
            : []),
        ];

  const parts = [`<div class="gauges">${boxes.join('')}</div>`];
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
