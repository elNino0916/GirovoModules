// Days, months and amounts as the tile and the form write them, in Girovo's
// language (host.ts Look), and an amount as a person types it.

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

/** yyyy-mm as the language writes a month: "Oktober 2025", "October 2025". */
export function fmtMonth(month: string, look: Look): string {
  const at = /^\d{4}-\d{2}$/.test(month) ? Date.parse(`${month}-01T12:00:00Z`) : NaN;
  if (Number.isNaN(at)) return month;
  return new Intl.DateTimeFormat(look.locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(at);
}

/** "€", "$", "CHF": the mark an amount in `currency` is written with. */
export function currencyMark(currency: string, look: Look): string {
  if (currency === 'EUR') return '€';
  try {
    const part = new Intl.NumberFormat(look.locale, { style: 'currency', currency }).formatToParts(0).find((p) => p.type === 'currency');
    return part?.value ?? currency;
  } catch {
    return currency;
  }
}

/** Whole cents as an amount with its currency, whatever the look hides: "1.234,56 €", "€1,234.56". */
export function fmtMoney(cents: number, currency: string, look: Look): string {
  const value = Math.abs(cents) / 100;
  let abs: string;
  try {
    abs = new Intl.NumberFormat(look.locale, { style: 'currency', currency }).format(value);
  } catch {
    abs = `${new Intl.NumberFormat(look.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)}${NBSP}${currency}`;
  }
  return (cents < 0 ? MINUS : '') + abs;
}

/** The dots in place of an amount, the currency where the language puts it. No figure goes into them. */
export function maskedMoney(currency: string, look: Look): string {
  const mark = currencyMark(currency, look);
  return look.lang === 'en' ? `${mark}${MASK}` : `${MASK}${NBSP}${mark}`;
}

// ---------------------------------------------------------------------------
// Amounts as people type them
// ---------------------------------------------------------------------------

/** The locale a typed amount is written back in: the language's own, so it reads back through parseAmount. */
const INPUT_LOCALES: Record<string, string> = { de: 'de-DE', en: 'en-GB' };

/** An amount for a field to show back: "1.000,00" in German, "1,000.00" in English. No currency. */
export function fmtAmountInput(cents: number, lang: string): string {
  if (!Number.isFinite(cents)) return '';
  return new Intl.NumberFormat(INPUT_LOCALES[lang] ?? INPUT_LOCALES.de, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100);
}

/** Whether separators in an integer part sit exactly every three digits. */
function validGrouping(intPart: string, sep: string): boolean {
  if (!intPart.includes(sep)) return /^\d+$/.test(intPart);
  const groups = intPart.split(sep);
  return /^\d{1,3}$/.test(groups[0]) && groups.slice(1).every((g) => /^\d{3}$/.test(g));
}

/**
 * An amount as a person types it, or null when it is not one. The same
 * reading as Girovo's own fields: "1.000,50", "12,99 €", a pasted "1000.5"
 * or "1,000.50". The last separator followed by one or two digits is the
 * decimal point. A single separator with exactly three digits behind it is a
 * thousands separator in the language's way of writing ("1.000" in German,
 * "1,000" in English), and the other one is refused instead of guessed.
 */
export function parseAmount(input: string, lang: string): number | null {
  let s = String(input ?? '')
    .replace(/[\s\u00a0\u202f]+/g, '')
    .replace(/€|EUR/gi, '');
  if (!s) return null;

  let sign = 1;
  const lead = /^[+\-\u2212\u2013]/.exec(s);
  if (lead) {
    if (lead[0] !== '+') sign = -1;
    s = s.slice(1);
  } else if (/[\-\u2212\u2013]$/.test(s)) {
    // "49,90-": the trailing minus of printed statements.
    sign = -1;
    s = s.slice(0, -1);
  }
  if (!/^[\d.,]*\d[\d.,]*$/.test(s)) return null;

  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let intPart = s;
  let fraction = '';

  if (lastDot >= 0 && lastComma >= 0) {
    // Both present: the later one is the decimal separator.
    const dec = lastDot > lastComma ? '.' : ',';
    const group = dec === '.' ? ',' : '.';
    const at = s.lastIndexOf(dec);
    intPart = s.slice(0, at);
    fraction = s.slice(at + 1);
    if (intPart.includes(dec) || !validGrouping(intPart, group)) return null;
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? '.' : ',';
    const pieces = s.split(sep);
    const tail = pieces[pieces.length - 1];
    if (pieces.length > 2) {
      // "1.000.000": only grouping can repeat.
      if (!validGrouping(s, sep)) return null;
      intPart = s;
    } else if (sep === (lang === 'en' ? ',' : '.') && tail.length === 3 && /^[1-9]\d{0,2}$/.test(pieces[0])) {
      // "1.000" is a German thousands dot, "1,000" an English thousands comma.
      intPart = s;
    } else {
      intPart = pieces[0];
      fraction = tail;
    }
  }

  if (fraction.length > 2) return null;
  const digits = intPart.replace(/[.,]/g, '');
  const value = Number(`${digits || '0'}.${fraction || '0'}`);
  if (!Number.isFinite(value)) return null;
  return (sign * Math.round(value * 100)) / 100 || 0;
}

export type FieldError = 'format' | 'notPositive' | 'tooLarge';

/** What a typed budget reads as: cents, nothing (an empty field), or why it is no budget. */
export type BudgetInput = { cents: number | null; error: null } | { cents: null; error: FieldError };

/** A budget as the user typed it. Empty is no budget at all. `max`: the largest budget, whole cents. */
export function parseBudgetInput(text: string, lang: string, max: number): BudgetInput {
  if (!String(text ?? '').trim()) return { cents: null, error: null };
  const n = parseAmount(text, lang);
  if (n == null) return { cents: null, error: 'format' };
  const cents = Math.round(n * 100);
  if (cents <= 0) return { cents: null, error: 'notPositive' };
  if (cents > max) return { cents: null, error: 'tooLarge' };
  return { cents, error: null };
}
