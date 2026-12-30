// Days and amounts as the page writes them, in Girovo's language (host.ts
// Look). With amounts hidden a figure is dots, and the figure itself is
// nowhere in the drawing.

import type { Look } from './host.ts';

const MINUS = '\u2212';
const NBSP = '\u00a0';
const MASK = '\u2022\u2022\u2022\u2022\u2022';

const at = (day: string): number => Date.parse(`${day}T12:00:00Z`);
const pad2 = (n: number) => String(n).padStart(2, '0');

/** yyyy-mm-dd as the language writes a day: "31.12.2025", "31/12/2025". */
export function fmtDay(day: string, look: Look): string {
  const time = at(day);
  if (Number.isNaN(time)) return day;
  return new Intl.DateTimeFormat(look.locale, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(time);
}

/** A day without its year: "28.09.", "28 Sept". */
export function fmtDayShort(day: string, look: Look): string {
  const time = at(day);
  if (Number.isNaN(time)) return day;
  if (look.lang === 'en') return new Intl.DateTimeFormat(look.locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(time);
  const d = new Date(time);
  return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}.`;
}

/** Two days as one stretch, the year said once where they share it: "01.01.\u201331.12.2025", "1 Jan \u2013 31 Dec 2025". */
export function fmtRange(from: string, to: string, look: Look): string {
  const a = at(from);
  const b = at(to);
  if (Number.isNaN(a) || Number.isNaN(b)) return '';
  if (look.lang === 'en') {
    const f = new Intl.DateTimeFormat(look.locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    return from === to ? f.format(a) : f.formatRange(a, b);
  }
  const dm = (time: number) => `${pad2(new Date(time).getUTCDate())}.${pad2(new Date(time).getUTCMonth() + 1)}.`;
  const year = (time: number) => new Date(time).getUTCFullYear();
  if (from === to) return `${dm(a)}${year(a)}`;
  if (year(a) === year(b)) return `${dm(a)}\u2013${dm(b)}${year(b)}`;
  return `${dm(a)}${year(a)}\u2013${dm(b)}${year(b)}`;
}

/** The month a day lies in: "Oktober 2026". */
export function fmtMonth(day: string, look: Look): string {
  const m = /^(\d{4})-(\d{2})/.exec(day);
  if (!m) return '';
  return new Intl.DateTimeFormat(look.locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(+m[1], +m[2] - 1, 1, 12));
}

/** Whole days from `today` to `day`, negative for a day that has passed. Null where either is no day. */
export function daysFrom(today: string, day: string): number | null {
  const a = at(today);
  const b = at(day);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

/** Whether a text is a day at all: "2026-02-30" is none. */
export function isDay(day: string): boolean {
  // The years Girovo takes for a day (1900 to 2199).
  if (!/^(19|20|21)\d{2}-\d{2}-\d{2}$/.test(day)) return false;
  const time = at(day);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === day;
}

/** Names as the language lists them: "Giro, Visa und Tagesgeld". */
export function namesList(names: readonly string[], look: Look): string {
  const given = names.filter((n) => n.trim());
  try {
    return new Intl.ListFormat(look.locale, { style: 'long', type: 'conjunction' }).format(given);
  } catch {
    return given.join(', ');
  }
}

/** The mark an amount in `currency` is written with: "\u20ac", "$", "CHF". */
function currencyMark(currency: string, look: Look): string {
  if (currency === 'EUR') return '\u20ac';
  try {
    return new Intl.NumberFormat(look.locale, { style: 'currency', currency }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? currency;
  } catch {
    return currency;
  }
}

/** The dots in place of an amount, the currency where the language puts it. */
export const maskedMoney = (currency: string, look: Look): string =>
  look.lang === 'en' ? `${currencyMark(currency, look)}${MASK}` : `${MASK}${NBSP}${currencyMark(currency, look)}`;

/** An amount to the cent, a real minus before a negative one and, where `signed`, a plus before money in. */
export function fmtMoney(value: number, currency: string, look: Look, signed = false): string {
  if (look.veiled) return maskedMoney(currency, look);
  const cents = Math.round(value * 100);
  let abs: string;
  try {
    abs = new Intl.NumberFormat(look.locale, { style: 'currency', currency }).format(Math.abs(cents) / 100);
  } catch {
    abs = `${new Intl.NumberFormat(look.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(cents) / 100)}${NBSP}${currency}`;
  }
  return (cents < 0 ? MINUS : cents > 0 && signed ? '+' : '') + abs;
}

/** An estimate in whole units: cents would claim a precision it does not have. */
export function fmtRound(value: number, currency: string, look: Look, signed = false): string {
  if (look.veiled) return maskedMoney(currency, look);
  const whole = Math.round(Math.abs(value));
  let text: string;
  try {
    text = new Intl.NumberFormat(look.locale, { style: 'currency', currency, maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(whole);
  } catch {
    text = `${whole.toLocaleString(look.locale)}${NBSP}${currency}`;
  }
  return (whole === 0 ? '' : value < 0 ? MINUS : signed ? '+' : '') + text;
}
