// Girovo's Steuerjahr module: one year's bookings in the categories the user
// picks, for the tax return, as a PDF, a CSV, or a ZIP with the receipts.
//
// It fills a place in the Analyse with a page of its own (host.ts
// "page.analysis"). Girovo's kernel runs this script in a worker behind a
// wall: it opens no file and reaches no network. It asks Girovo for the
// year's bookings, the accounts and the names of the receipts, describes its
// page, and Girovo draws it. A file is saved, a sheet printed and a year read
// at the bank by Girovo, when this module asks and the user agrees.

import { fmtDay, fmtMovement } from './format.ts';
import { fail, type ModuleContext } from './girovo.ts';
import {
  HOST_BANK, HOST_BOOKINGS, HOST_FILES, HOST_PAGE, HOST_PRINT, HOST_RECEIPTS, PAGE_ANALYSIS,
  type HostAccount, type HostBooking, type HostCategory, type HostReceipt, type Look, type PageEvent, type Saved, type SheetAsk,
} from './host.ts';
import { draw, type View } from './page.ts';
import { defaultTaxYear, isoDay, taxBookings, taxYear, taxYearCsv, taxYears, uniqueNames, type TaxYear } from './tax-year.ts';
import { textsFor } from './texts.ts';

/** Girovo's own categories a tax return usually asks about; the user's own ones are picked too. */
const DEFAULT_PICKS = ['taxes', 'insurance', 'health'];

type Open = {
  look: Look;
  today: Date;
  accounts: HostAccount[];
  categories: HostCategory[];
  bookings: HostBooking[];
  /** The receipts kept with the year's bookings. */
  receipts: HostReceipt[];
  years: number[];
  year: number;
  skipped: Set<string>;
  picked: Set<string>;
  zipping: boolean;
  /** Girovo has answered once: until then the page has nothing to choose from, and says nothing about choosing. */
  loaded: boolean;
  /** The reading failed: the page says so where the lists would be. */
  unread: boolean;
  /**
   * Short names for what a key on the page stands for. An account's id is
   * whatever the bank calls the account, and a key takes few characters: the
   * page names the account "k3" and this says which one that is.
   */
  short: Map<string, string>;
  long: Map<string, string>;
};

/** What Girovo says when it shows nothing because the user did not press, or something else is in front: no failure. */
const QUIET = new Set(['girovo.no-press', 'girovo.busy', 'girovo.page.not-open', 'girovo.signed-out']);
const codeOf = (err: unknown): string => (err as { code?: string } | null)?.code ?? '';

export function activate(ctx: ModuleContext): void {
  let page: Open | null = null;
  /** Counts the pages opened: an answer that comes after its page closed is dropped. */
  let run = 0;

  const ask = <T>(contract: string, method: string, input?: unknown) => ctx.host.ask<T>(contract, method, input);
  const toast = (text: string, tone: 'info' | 'success' | 'error' = 'info') => ask(HOST_PAGE, 'toast', { text, tone }).catch(() => {});

  /** The short name of an account or a category on the page, the same one every time. */
  const keyOf = (p: Open, id: string): string => {
    let key = p.short.get(id);
    if (!key) {
      key = `k${p.short.size + 1}`;
      p.short.set(id, key);
      p.long.set(key, id);
    }
    return key;
  };

  /** What the page shows: derived from what is held, every time. */
  function view(p: Open): View & { bookingsOf: HostBooking[]; receiptsOf: HostReceipt[] } {
    const inScope = p.accounts.filter((a) => !p.skipped.has(a.id));
    const shown = p.categories.filter((c) => !c.neutral);
    // Spending first, the side a return mostly asks about.
    const categories = [...shown.filter((c) => c.direction !== 'in'), ...shown.filter((c) => c.direction === 'in')];
    const everything = taxYear({ year: p.year, accounts: inScope, bookings: p.bookings, categories: p.categories, include: new Set(categories.map((c) => c.id)), today: p.today });
    const summary: TaxYear = { ...everything, groups: everything.groups.filter((g) => p.picked.has(g.id)) };
    const bookingsOf = taxBookings(summary);
    // In the order of the bookings, oldest first: so the files stand in the ZIP, and so a name taken twice is told apart.
    const place = new Map(bookingsOf.map((b, i) => [b.key, i]));
    const receiptsOf = p.receipts
      .filter((r) => place.has(r.booking))
      .map((r, i) => ({ r, i }))
      .sort((a, b) => place.get(a.r.booking)! - place.get(b.r.booking)! || a.i - b.i)
      .map(({ r }) => r);
    return {
      look: p.look,
      words: textsFor(p.look.lang),
      year: p.year,
      years: p.years,
      accounts: p.accounts,
      skipped: p.skipped,
      categories,
      picked: p.picked,
      everything,
      summary,
      lines: summary.groups.reduce((n, g) => n + g.lines.length, 0),
      receipts: receiptsOf.length,
      zipping: p.zipping,
      loaded: p.loaded,
      unread: p.unread,
      keyOf: (id) => keyOf(p, id),
      bookingsOf,
      receiptsOf,
    };
  }

  const show = (p: Open) => ask(HOST_PAGE, 'draw', draw(view(p)));

  /** Reads what Girovo holds and keeps what the user chose. */
  async function load(p: Open, mine: number): Promise<void> {
    const [{ accounts }, { categories }, { bookings }] = await Promise.all([
      ask<{ accounts: HostAccount[] }>(HOST_BOOKINGS, 'accounts'),
      ask<{ categories: HostCategory[] }>(HOST_BOOKINGS, 'categories'),
      ask<{ bookings: HostBooking[] }>(HOST_BOOKINGS, 'bookings', { from: '1991-01-01', to: `${p.today.getFullYear()}-12-31` }),
    ]);
    if (mine !== run) return;
    const first = p.categories.length === 0;
    // A Depot has no Umsätze.
    p.accounts = accounts.filter((a) => a.bookings);
    p.categories = categories;
    p.bookings = bookings;
    p.years = taxYears(bookings, p.today);
    if (first) {
      p.year = defaultTaxYear(p.years, p.today);
      p.picked = new Set([...DEFAULT_PICKS, ...categories.filter((c) => c.custom && !c.neutral).map((c) => c.id)]);
    } else if (!p.years.includes(p.year)) p.year = defaultTaxYear(p.years, p.today);
    p.loaded = true;
    p.unread = false;
    await receipts(p, mine);
  }

  /** The names of the receipts kept with the year's bookings. */
  async function receipts(p: Open, mine: number): Promise<void> {
    const keys = p.bookings.filter((b) => b.day >= `${p.year}-01-01` && b.day <= `${p.year}-12-31`).map((b) => b.key);
    const { receipts: found } = keys.length ? await ask<{ receipts: HostReceipt[] }>(HOST_RECEIPTS, 'names', { bookings: keys }) : { receipts: [] };
    if (mine === run) p.receipts = found;
  }

  /** A receipt at a booking: one file can be kept with two bookings, and is then named once for each. */
  const pair = (r: HostReceipt) => `${r.booking} ${r.id}`;

  /** The receipts' names in the ZIP and the CSV: "2025-12-12 UNICEF Deutschland Spende.pdf". */
  function receiptNames(v: ReturnType<typeof view>): Map<string, string> {
    const bookingOf = new Map(v.bookingsOf.map((b) => [b.key, b]));
    const names = uniqueNames(v.receiptsOf.map((r) => {
      const b = bookingOf.get(r.booking);
      return [b?.day, b?.name.slice(0, 40), r.name].filter(Boolean).join(' ');
    }));
    return new Map(v.receiptsOf.map((r, i) => [pair(r), names[i]]));
  }

  function csv(p: Open, v: ReturnType<typeof view>, names: Map<string, string>): string {
    const labelOf = new Map(p.categories.map((c) => [c.id, c.label]));
    const ibanOf = new Map(p.accounts.map((a) => [a.id, a.iban]));
    return taxYearCsv(v.summary, {
      header: v.words.csvHeader,
      label: (id) => labelOf.get(id) ?? id,
      account: (id) => ibanOf.get(id) ?? '',
      receipts: (b) => v.receiptsOf.filter((r) => r.booking === b.key).map((r) => names.get(pair(r)) ?? r.name),
    });
  }

  const fileName = (p: Open, kind: 'csv' | 'zip'): string => {
    const words = textsFor(p.look.lang).file;
    return kind === 'zip' ? `${words.base}_${p.year}_${words.receipts}.zip` : `${words.base}_${p.year}.csv`;
  };

  async function saveCsv(p: Open): Promise<void> {
    const v = view(p);
    if (v.lines === 0) return;
    try {
      const { saved } = await ask<Saved>(HOST_FILES, 'save', { name: fileName(p, 'csv'), type: 'text/csv', text: csv(p, v, receiptNames(v)) });
      if (saved) void toast(v.words.savedCsv, 'success');
    } catch (err) {
      if (!QUIET.has(codeOf(err))) void toast(v.words.notSaved, 'error');
    }
  }

  async function saveZip(p: Open): Promise<void> {
    if (p.zipping) return;
    const v = view(p);
    if (v.lines === 0) return;
    const names = receiptNames(v);
    p.zipping = true;
    void show(p).catch(() => {});
    try {
      const { saved } = await ask<Saved>(HOST_RECEIPTS, 'zip', {
        name: fileName(p, 'zip'),
        texts: [{ name: fileName(p, 'csv'), text: csv(p, v, names) }],
        receipts: v.receiptsOf.map((r) => ({ id: r.id, name: names.get(pair(r)) ?? r.name })),
      });
      if (saved) void toast(v.words.savedZip, 'success');
    } catch (err) {
      if (!QUIET.has(codeOf(err))) void toast(codeOf(err) === 'girovo.receipts.unreadable' ? v.words.zipFailed : v.words.notSaved, 'error');
    } finally {
      p.zipping = false;
      if (page === p) void show(p).catch(() => {});
    }
  }

  /** The sheet Girovo prints: what the page shows, written out line by line. */
  function sheet(p: Open, v: ReturnType<typeof view>): SheetAsk {
    const { doc, file } = v.words;
    const labelOf = new Map(p.categories.map((c) => [c.id, c.label]));
    const coverageOf = new Map(v.summary.accounts.map((a) => [a.id, a]));
    const shares = v.summary.groups.some((g) => g.lines.some((l) => l.share));
    const cover = (id: string): string => {
      const c = coverageOf.get(id);
      if (!c) return '';
      return c.coverage === 'partial' ? doc.coverage.partial(fmtDay(c.from!, p.look), fmtDay(c.to!, p.look)) : doc.coverage[c.coverage];
    };
    return {
      file: `${file.base}_${p.year}`,
      title: doc.title,
      facts: [{ label: doc.year, value: String(p.year) }],
      from: v.summary.from,
      to: v.summary.to,
      lead: doc.subtitle(p.year),
      accounts: v.summary.accounts.map((a) => ({ id: a.id, note: `${doc.loaded}: ${cover(a.id)}` })),
      overview: {
        heading: doc.overview,
        label: doc.category,
        count: doc.bookings,
        rows: v.summary.groups.map((g) => ({ label: labelOf.get(g.id) ?? g.id, count: g.lines.length, amount: g.total })),
      },
      groups: v.summary.groups.map((g) => ({
        heading: labelOf.get(g.id) ?? g.id,
        totalLabel: doc.total,
        total: g.total,
        rows: g.lines.map((l) => ({
          day: l.booking.day,
          name: l.booking.name || v.words.fallbackName,
          purpose: l.booking.purpose,
          iban: l.booking.iban,
          amount: l.amount,
          ...(l.share ? { note: doc.share(fmtMovement(l.booking.amount, { ...p.look, veiled: false })) } : {}),
        })),
      })),
      notes: [!v.summary.complete ? doc.incomplete : '', shares ? doc.splitNote : '', doc.basis].filter(Boolean),
      end: doc.end(v.lines),
    };
  }

  const toggle = (set: Set<string>, id: string, on: boolean | undefined) => {
    if (on ?? !set.has(id)) set.add(id);
    else set.delete(id);
  };

  async function event(input: PageEvent): Promise<void> {
    const p = page;
    if (!p || typeof input?.key !== 'string') return;
    const mine = run;
    const [what, short = ''] = input.key.split(':');
    const id = p.long.get(short) ?? '';
    const words = textsFor(p.look.lang);

    if (what === 'year' && input.type === 'change') {
      const year = Number(input.value);
      if (!p.years.includes(year)) return;
      p.year = year;
      // The year's receipts first: what the page then offers is all there.
      p.receipts = [];
      await receipts(p, mine).catch(() => mine === run && void toast(words.notRead, 'error'));
    } else if (what === 'account' && input.type === 'change') {
      if (!p.accounts.some((a) => a.id === id)) return;
      // Ticked is in scope: the set holds the ones left out.
      toggle(p.skipped, id, input.checked === undefined ? undefined : !input.checked);
    } else if (what === 'category' && input.type === 'change') {
      if (!p.categories.some((c) => c.id === id)) return;
      toggle(p.picked, id, input.checked);
    } else if (what === 'load' && input.type === 'click') {
      if (!p.accounts.some((a) => a.id === id)) return;
      // Girovo asks the user and goes to the bank itself. What it reads comes back as a change of the data.
      await ask(HOST_BANK, 'load', { account: id, from: `${p.year}-01-01`, to: `${p.year}-12-31` }).catch((err) => {
        if (!QUIET.has(codeOf(err))) void toast(words.notLoaded, 'error');
      });
      return;
    } else if (what === 'csv' && input.type === 'click') {
      await saveCsv(p);
      return;
    } else if (what === 'zip' && input.type === 'click') {
      await saveZip(p);
      return;
    } else if (what === 'pdf' && input.type === 'click') {
      const v = view(p);
      if (v.lines === 0) return;
      try {
        await ask(HOST_PRINT, 'sheet', sheet(p, v));
      } catch (err) {
        if (!QUIET.has(codeOf(err))) void toast(words.notPrinted, 'error');
        return;
      }
      // The sheet is on its way: the page has done its part.
      await ask(HOST_PAGE, 'close').catch(() => {});
      return;
    } else return;
    if (mine === run && page === p) await show(p);
  }

  ctx.provide(`${PAGE_ANALYSIS}@1.0.0`, {
    async open(input: { look: Look }) {
      if (!input?.look || typeof input.look.lang !== 'string') fail('page.analysis.bad-input', 'open takes the look');
      run += 1;
      const mine = run;
      const today = new Date();
      const p: Open = {
        look: input.look, today, accounts: [], categories: [], bookings: [], receipts: [], years: [today.getFullYear()], year: today.getFullYear(),
        skipped: new Set(), picked: new Set(), zipping: false, loaded: false, unread: false, short: new Map(), long: new Map(),
      };
      page = p;
      try {
        await load(p, mine);
      } catch (err) {
        if (mine !== run) return;
        // The page stays, with what there is, and says why nothing is listed.
        p.unread = !p.loaded;
        ctx.log('warn', `the bookings could not be read: ${(err as { code?: string } | null)?.code ?? 'unknown'}`);
      }
      if (mine === run) await show(p);
    },
    event: event as never,
    async changed(input: { what: 'look'; look: Look } | { what: 'data' }) {
      const p = page;
      if (!p) return;
      const mine = run;
      if (input?.what === 'look' && input.look) p.look = input.look;
      else if (input?.what === 'data') await load(p, mine).catch(() => {});
      if (mine === run && page === p) await show(p);
    },
    async close() {
      run += 1;
      page = null;
    },
  } as never);
}

// For the tests: the day a summary is made as of.
export { isoDay };
