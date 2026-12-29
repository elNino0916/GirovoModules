// Girovo's own CSV, written for the German Excel.
//
// German Excel opens a .csv by double-click only on its own terms: ";" as
// the separator (the comma is the decimal mark), a UTF-8 byte order mark or
// the umlauts come out wrong, dd.mm.yyyy dates, amounts with a decimal comma
// and no grouping, CRLF line ends.
//
// The caller says what each cell is (bookings-files.ts Cell). How it is
// written so that a spreadsheet reads it right, and runs nothing in it, is
// decided here.

import type { Cell } from './bookings-files.ts';

const SEPARATOR = ';';
const EOL = '\r\n';
const BOM = '\uFEFF';

/**
 * One text cell.
 *
 * Formula guard first: a cell starting with = + - @ (or a tab / CR) is run as
 * a formula when Excel opens the file, and a counterparty's name or
 * Verwendungszweck is text anyone who sends you money can choose. A leading
 * apostrophe makes Excel show it as plain text (OWASP's recommendation).
 * Then RFC 4180: a cell containing the separator, a quote or a line break is
 * quoted, and its quotes doubled. Line breaks inside a cell are written as a
 * bare LF, which Excel shows as a line break within the cell.
 */
export function textCell(value: unknown): string {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  s = s.replace(/\r\n?/g, '\n');
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** What Excel would read as a number, a date or a time rather than as text. */
const NUMBER_SHAPED = /^\d[\d .,:\/+\-eE%]*$/;

/**
 * One identifier cell: an IBAN or account number, a BIC or BLZ, a
 * Gläubiger-ID, a Mandats- or End-to-End-Referenz.
 *
 * Excel turns a cell that looks like a number into one: the Mandatsreferenz
 * "000123456789" loses its zeros, a 20-digit End-to-End-Referenz is cut to 15
 * significant digits. Such a cell is written as the text formula
 * ="000123456789", which Excel shows as exactly that text. The formula can
 * carry nothing else: it is written only for a value that starts with a digit
 * and holds nothing but digits, spaces and . , : / + - e E %, so no quote can
 * close the string and nothing in it can be a reference or a function.
 * Everything else is an ordinary text cell, formula guard included.
 */
export function idCell(value: unknown): string {
  const s = value == null ? '' : String(value);
  return NUMBER_SHAPED.test(s) ? `"=""${s}"""` : textCell(s);
}

/**
 * One amount cell: "-1234,50". A plain ASCII minus, a decimal comma, no
 * thousands separator, and never guarded or quoted: it has to stay a number
 * Excel can sum. Built from whole cents so binary floating point never shows.
 */
export function amountCell(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  const cents = Math.round(value * 100);
  if (cents === 0) return '0,00';
  const abs = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

/** yyyy-mm-dd as dd.mm.yyyy; anything else leaves the cell empty. */
export function dayCell(value: unknown): string {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof value === 'string' ? value : '');
  return day ? `${day[3]}.${day[2]}.${day[1]}` : '';
}

/** One cell by its kind. A kind this version does not know is written as guarded text: never as a number or a formula. */
export function cell(given: Cell | unknown): string {
  const [kind, value] = Array.isArray(given) ? given : ['text', ''];
  if (kind === 'id') return idCell(value);
  if (kind === 'amount') return amountCell(value);
  if (kind === 'day') return dayCell(value);
  return textCell(value);
}

/** The file's whole text, byte order mark included. A column title is text like any other: guarded. */
export function writeCsv(header: readonly unknown[], rows: readonly (readonly unknown[])[]): string {
  const lines = [header.map(textCell).join(SEPARATOR), ...rows.map((row) => row.map(cell).join(SEPARATOR))];
  return BOM + lines.join(EOL) + EOL;
}
