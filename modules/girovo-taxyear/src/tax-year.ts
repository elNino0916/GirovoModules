// The Steuer-Jahresübersicht: one calendar year's bookings in the categories
// the user picks, grouped and summed.
//
// It is a compilation, not advice: the module does not know what is
// deductible and does not pretend to. It knows which bookings the user filed
// where. A split booking contributes only its share.
//
// What is loaded decides what may be said. A year the loaded days do not
// cover from 1 January to 31 December (or to today, in the running year) is
// incomplete, every sum is then a minimum, and the sheet says which days it
// covers per account.
//
// Booked Umsätze only, by the bank's day, in euros; other currencies are set
// aside and counted.

import { BOM, EOL, SEPARATOR, amountCell, dayCell, idCell, textCell } from './csv.ts';
import type { HostAccount, HostBooking, HostCategory } from './host.ts';

export type YearCoverage = 'complete' | 'running' | 'partial' | 'none';
export type TaxLine = { booking: HostBooking; amount: number; share: boolean };
export type TaxGroup = { id: string; lines: TaxLine[]; total: number };
export type AccountCoverage = { id: string; coverage: YearCoverage; from?: string; to?: string };
export type TaxYear = {
  year: number;
  from: string;
  to: string;
  groups: TaxGroup[];
  accounts: AccountCoverage[];
  /** Every account in scope covers the year: the sums are the year's. */
  complete: boolean;
  /** Bookings left out for being in another currency. */
  otherCurrency: number;
};

const cents = (v: number) => Math.round(Number(v) * 100);
export const isoDay = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The years a summary can be made of: every one with a booking, and this one. Newest first. */
export function taxYears(bookings: readonly HostBooking[], today: Date): number[] {
  const years = new Set<number>([today.getFullYear()]);
  for (const b of bookings) {
    const y = Number(b.day.slice(0, 4));
    if (y > 1990 && y <= today.getFullYear()) years.add(y);
  }
  return [...years].sort((a, b) => b - a);
}

/** The year a summary opens on: last year while its return is the usual one to do, else the newest with bookings. */
export function defaultTaxYear(years: readonly number[], today: Date): number {
  const last = today.getFullYear() - 1;
  return years.includes(last) ? last : years[0] ?? today.getFullYear();
}

/** How the loaded days `span` cover the year `year` (as of `today`). */
export function yearCoverage(span: { from: string; to: string } | null, year: number, today: Date): { coverage: YearCoverage; from?: string; to?: string } {
  const start = `${year}-01-01`;
  const running = year === today.getFullYear();
  const end = running ? isoDay(today) : `${year}-12-31`;
  if (!span?.from || !span.to) return { coverage: 'none' };
  const from = span.from > start ? span.from : start;
  const to = span.to < end ? span.to : end;
  if (from > to) return { coverage: 'none' };
  if (from === start && to === end) return { coverage: running ? 'running' : 'complete', from, to };
  return { coverage: 'partial', from, to };
}

/** What a booking adds to each category, in cents: its whole amount to its category, or each share to its own. */
function pieces(b: HostBooking): { id: string; cents: number }[] {
  return b.parts?.length ? b.parts.map((p) => ({ id: p.category, cents: cents(p.amount) })) : [{ id: b.category, cents: cents(b.amount) }];
}

/**
 * The summary of `year`: every booking of the year on the accounts in scope
 * whose category (or one of whose shares) is in `include`, grouped by
 * category.
 */
export function taxYear(opts: {
  year: number;
  accounts: readonly HostAccount[];
  bookings: readonly HostBooking[];
  categories: readonly HostCategory[];
  include: ReadonlySet<string>;
  today: Date;
}): TaxYear {
  const { year, today } = opts;
  const from = `${year}-01-01`;
  const to = year === today.getFullYear() ? isoDay(today) : `${year}-12-31`;
  const defs = new Map(opts.categories.map((c) => [c.id, c]));
  const groups = new Map<string, TaxGroup>();
  const inScope = new Set(opts.accounts.map((a) => a.id));
  let otherCurrency = 0;

  for (const b of opts.bookings) {
    if (!inScope.has(b.account) || b.day < `${year}-01-01` || b.day > `${year}-12-31`) continue;
    const counted = pieces(b).filter((p) => opts.include.has(p.id) && !defs.get(p.id)?.neutral);
    if (!counted.length) continue;
    if ((b.currency || 'EUR') !== 'EUR') {
      otherCurrency += 1;
      continue;
    }
    const share = counted.length > 1 || cents(b.amount) !== counted.reduce((sum, p) => sum + p.cents, 0);
    for (const p of counted) {
      let g = groups.get(p.id);
      if (!g) groups.set(p.id, (g = { id: p.id, lines: [], total: 0 }));
      g.lines.push({ booking: b, amount: p.cents / 100, share });
      g.total = (cents(g.total) + p.cents) / 100;
    }
  }

  const order = (g: TaxGroup) => (defs.get(g.id)?.direction === 'in' || g.total > 0 ? 1 : 0);
  const byDay = (x: TaxLine, y: TaxLine) => (x.booking.day < y.booking.day ? -1 : x.booking.day > y.booking.day ? 1 : 0);
  const sorted = [...groups.values()]
    .map((g) => ({ ...g, lines: g.lines.sort(byDay) }))
    .sort((x, y) => order(x) - order(y) || Math.abs(y.total) - Math.abs(x.total));
  const accounts = opts.accounts.map((a) => ({ id: a.id, ...yearCoverage(a.loaded, year, today) }));

  return {
    year,
    from,
    to,
    groups: sorted,
    accounts,
    complete: accounts.length > 0 && accounts.every((a) => a.coverage === 'complete' || a.coverage === 'running'),
    otherCurrency,
  };
}

/** The bookings of a summary, once each, oldest first: what the receipts are looked up for. */
export function taxBookings(summary: TaxYear): HostBooking[] {
  const seen = new Set<string>();
  const out: HostBooking[] = [];
  for (const g of summary.groups) {
    for (const l of g.lines) {
      if (!seen.has(l.booking.key)) {
        seen.add(l.booking.key);
        out.push(l.booking);
      }
    }
  }
  return out.sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : 0));
}

/**
 * The summary as a CSV for German Excel: one row per line, in groups, the
 * category first, so a pivot table or a filter on the first column gives
 * the sums back. A split booking's row carries its share and says so.
 */
export function taxYearCsv(
  summary: TaxYear,
  opts: {
    header: readonly string[];
    label: (category: string) => string;
    account: (id: string) => string;
    receipts: (booking: HostBooking) => readonly string[];
  },
): string {
  const rows = [opts.header.map(textCell).join(SEPARATOR)];
  for (const g of summary.groups) {
    for (const l of g.lines) {
      const b = l.booking;
      rows.push([
        textCell(opts.label(g.id)),
        dayCell(b.day),
        dayCell(b.valueDay),
        idCell(opts.account(b.account)),
        textCell(b.name),
        textCell(b.purpose),
        amountCell(l.amount),
        l.share ? amountCell(b.amount) : '',
        textCell(b.note),
        textCell(opts.receipts(b).join(', ')),
      ].join(SEPARATOR));
    }
  }
  return BOM + rows.join(EOL) + EOL;
}

/** Names that are each other's, made different: "a.pdf", "a (2).pdf". */
export function uniqueNames(names: readonly string[]): string[] {
  const seen = new Set<string>();
  return names.map((raw) => {
    const clean = String(raw).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^\.+/, '').trim() || '_';
    const dot = clean.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ''];
    let name = clean;
    for (let n = 2; seen.has(name.toLowerCase()); n += 1) name = `${stem} (${n})${ext}`;
    seen.add(name.toLowerCase());
    return name;
  });
}
