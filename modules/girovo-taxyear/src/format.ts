// Days and amounts as the page and the sheet write them, in Girovo's
// language (host.ts Look).

import type { Look } from './host.ts';

const MINUS = '\u2212';
const NBSP = '\u00a0';
const MASK = '\u2022\u2022\u2022\u2022\u2022';

/** yyyy-mm-dd as the language writes a day: "31.12.2025", "31/12/2025". */
export function fmtDay(day: string, look: Look): string {
  const at = Date.parse(`${day}T12:00:00Z`);
  if (Number.isNaN(at)) return day;
  return new Intl.DateTimeFormat(look.locale, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(at);
}

/**
 * An amount in euros with its sign written out: a real minus, a plus for
 * money in. With amounts hidden it is dots, and the figure is nowhere on the
 * page.
 */
export function fmtMoney(value: number, look: Look): string {
  if (look.veiled) return look.lang === 'en' ? `€${MASK}` : `${MASK}${NBSP}€`;
  const cents = Math.round(value * 100);
  const abs = new Intl.NumberFormat(look.locale, { style: 'currency', currency: 'EUR' }).format(Math.abs(cents) / 100);
  return (cents < 0 ? MINUS : cents > 0 ? '+' : '') + abs;
}

/** A booking's amount on paper: "+3.184,27", "−1.090,00". */
export function fmtMovement(value: number, look: Look): string {
  const cents = Math.round(value * 100);
  const abs = new Intl.NumberFormat(look.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(cents) / 100);
  return (cents < 0 ? MINUS : cents > 0 ? '+' : '') + abs;
}
