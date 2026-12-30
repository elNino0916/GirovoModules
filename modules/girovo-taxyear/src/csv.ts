// Cells of a CSV for the German Excel: ";" between cells, a byte order mark,
// dd.mm.yyyy days, a decimal comma, CRLF line ends. The same rules Girovo's
// own export follows (the Import and export module's csv-write.ts).

export const SEPARATOR = ';';
export const EOL = '\r\n';
export const BOM = '\uFEFF';

/**
 * One text cell. A cell that starts with = + - @ (or a tab, a line break)
 * would be run as a formula, and a name or purpose is text anyone who sends
 * money can choose: a leading apostrophe makes Excel show it as text. Then
 * RFC 4180: a cell with the separator, a quote or a line break is quoted.
 */
export function textCell(value: unknown): string {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  s = s.replace(/\r\n?/g, '\n');
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const NUMBER_SHAPED = /^\d[\d .,:\/+\-eE%]*$/;

/** An IBAN or account number: kept as text where Excel would make a number of it. */
export function idCell(value: unknown): string {
  const s = value == null ? '' : String(value);
  return NUMBER_SHAPED.test(s) ? `"=""${s}"""` : textCell(s);
}

/** "-1234,50": from whole cents, so binary floating point never shows. */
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
