// Days and amounts as the tile writes them, in Girovo's language (host.ts
// Look).

import type { Look } from './host.ts';

const MINUS = '\u2212';
const NBSP = '\u00a0';
const MASK = '\u2022\u2022\u2022\u2022\u2022';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Noon of a day, so no time zone turns it into its neighbour. */
const noon = (day: string): number => Date.parse(`${day}T12:00:00Z`);

/** "28.09." ("28 Sept") from yyyy-mm-dd: a day whose year the tile already names. */
export function fmtDayShort(day: string, look: Look): string {
  if (!DAY.test(day)) return day;
  if (look.lang === 'en') return new Intl.DateTimeFormat(look.locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(noon(day));
  return `${day.slice(8, 10)}.${day.slice(5, 7)}.`;
}

/** "Oktober" ("October"): the month of a day, or of this moment where Girovo names no day. */
export function monthName(day: string | null, look: Look): string {
  if (day && DAY.test(day)) return new Intl.DateTimeFormat(look.locale, { month: 'long', timeZone: 'UTC' }).format(noon(day));
  return new Intl.DateTimeFormat(look.locale, { month: 'long' }).format(new Date());
}

/** "€", "$", "CHF": the mark an amount in `currency` is written with. */
function mark(currency: string, look: Look): string {
  if (currency === 'EUR') return '€';
  try {
    return new Intl.NumberFormat(look.locale, { style: 'currency', currency }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? currency;
  } catch {
    return currency;
  }
}

/** The dots in place of an amount, the currency where the language puts it. */
const masked = (currency: string, look: Look): string => (look.lang === 'en' ? `${mark(currency, look)}${MASK}` : `${MASK}${NBSP}${mark(currency, look)}`);

/**
 * An estimate in whole euros: "1.316 €", "−84 €". With amounts hidden it is
 * dots, and the figure is nowhere on the page.
 */
export function fmtRound(value: number, currency: string, look: Look): string {
  if (look.veiled) return masked(currency, look);
  const whole = Math.round(Math.abs(value));
  let text: string;
  try {
    text = new Intl.NumberFormat(look.locale, { style: 'currency', currency, maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(whole);
  } catch {
    text = `${whole.toLocaleString(look.locale)}${NBSP}${currency}`;
  }
  return (whole === 0 ? '' : value < 0 ? MINUS : '') + text;
}

/** A payment to the cent with its sign written out: a real minus, a plus for money in. */
export function fmtMoney(value: number, currency: string, look: Look): string {
  if (look.veiled) return masked(currency, look);
  const cents = Math.round(value * 100);
  let abs: string;
  try {
    abs = new Intl.NumberFormat(look.locale, { style: 'currency', currency }).format(Math.abs(cents) / 100);
  } catch {
    abs = `${new Intl.NumberFormat(look.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(cents) / 100)}${NBSP}${currency}`;
  }
  return (cents < 0 ? MINUS : cents > 0 ? '+' : '') + abs;
}
