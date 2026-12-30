// Girovo's Verträge module: the contracts and subscriptions Girovo finds in
// the bookings, what they cost a month and a year, and what can be done with
// each: a name of the user's own, a reminder of the notice period, a
// cancellation letter, hiding it, and adding one Girovo missed.
//
// It fills a place in Zahlungen with a view of its own (host.ts
// "page.payments"). Girovo's kernel runs this script in a worker behind a
// wall: it opens no file and reaches no network. Girovo works the list out
// and hands it over (girovo.contracts list); this module describes the view
// and its dialogs, and Girovo draws them. Every change is Girovo's to make,
// when this module asks for it on a press of the user's.

import { fmtRound, isDay } from './format.ts';
import { fail, type ModuleContext } from './girovo.ts';
import {
  HOST_BANK, HOST_CONTRACTS, HOST_PAGE, HOST_STORAGE, PAGE_PAYMENTS,
  type HostContractAccount, type HostContractCandidate, type HostContractList, type HostContractRow, type HostLetter, type Look, type PageEvent,
} from './host.ts';
import { LEADS, NAME_MAX, bankName, drawLayer, held, layerAsk, type Dialog, type Preview } from './layer.ts';
import { draw, expenses } from './page.ts';
import { textsFor } from './texts.ts';

type Kind = 'row' | 'account' | 'group' | 'booking';

type Open = {
  look: Look;
  /** What Girovo answered last. */
  list: HostContractList | null;
  /** The first reading failed: the view says so where the lists would be. */
  unread: boolean;
  expanded: Set<string>;
  menu: string | null;
  open: { ended: boolean; hidden: boolean };
  dialog: Dialog | null;
  /** A dialog is on its way up: a second press does not ask for another. */
  opening: boolean;
  /** Counts the dialogs and what is read for them: an answer that comes for an earlier one is dropped. */
  turn: number;
  /**
   * Short names for what a key on the page stands for. One key names one
   * element in the whole drawing and takes few characters: the page names a
   * contract "k3" and this says which one that is, and of which kind.
   */
  short: Map<string, string>;
  long: Map<string, { kind: Kind; id: string }>;
};

/** What Girovo says when it does nothing because the user did not press, or something else is in front: no failure. */
const QUIET = new Set(['girovo.no-press', 'girovo.busy', 'girovo.page.not-open', 'girovo.signed-out']);
const codeOf = (err: unknown): string => (err as { code?: string } | null)?.code ?? '';

/** The key the two disclosures' state is kept under (girovo.storage). */
const STORE_KEY = 'open';
/** How long "Text kopiert" stands on its button. */
const COPIED_MS = 1600;
/** The glyph on the plate of the row in Zahlungen that leads here. */
const GLYPH = 'receipt_long';

const allRows = (list: HostContractList): HostContractRow[] => [...list.income, ...expenses(list), ...list.ended, ...list.hidden];

export function activate(ctx: ModuleContext): void {
  let page: Open | null = null;
  /** Counts the pages opened: an answer that comes after its page closed is dropped. */
  let run = 0;

  const ask = <T>(contract: string, method: string, input?: unknown) => ctx.host.ask<T>(contract, method, input);
  const toast = (text: string, tone: 'info' | 'success' | 'error' = 'info') => ask(HOST_PAGE, 'toast', { text, tone }).catch(() => {});
  /** Says that something failed, unless Girovo only held back. */
  const said = (p: Open, err: unknown, text?: string) => {
    if (!QUIET.has(codeOf(err))) void toast(text ?? textsFor(p.look.lang).failed, 'error');
  };

  /** The short name of a contract, an account, a group or a booking on the page, the same one every time. */
  const keyOf = (p: Open, kind: Kind, id: string): string => {
    const name = `${kind} ${id}`;
    let key = p.short.get(name);
    if (!key) {
      key = `k${p.short.size + 1}`;
      p.short.set(name, key);
      p.long.set(key, { kind, id });
    }
    return key;
  };
  const idOf = (p: Open, kind: Kind, short: string): string => {
    const found = p.long.get(short);
    return found?.kind === kind ? found.id : '';
  };

  /** A drawing Girovo did not take is noted and nothing else: what was on the page stays. */
  const drawn = (err: unknown) => {
    if (!QUIET.has(codeOf(err))) ctx.log('warn', `a drawing was not taken: ${codeOf(err) || 'unknown'}`);
  };

  const show = (p: Open) => ask(HOST_PAGE, 'draw', draw({
    look: p.look, words: textsFor(p.look.lang), list: p.list, unread: p.unread, expanded: p.expanded, menu: p.menu, open: p.open,
    keyOf: (kind, id) => keyOf(p, kind, id),
  })).then(() => {}, drawn);

  const showLayer = async (p: Open): Promise<void> => {
    // A dialog on its way up is drawn once what it shows is read.
    if (!p.dialog || p.opening) return;
    // The user may have closed the dialog a moment ago: then there is nothing to draw into.
    await ask(HOST_PAGE, 'draw', drawLayer(p.dialog, {
      look: p.look, words: textsFor(p.look.lang), today: p.list?.today ?? '', keyOf: (id) => keyOf(p, 'booking', id),
    })).then(() => {}, drawn);
  };

  /** Reads the list anew and lets go of what is no longer in it. */
  async function read(p: Open, mine: number): Promise<void> {
    const list = await ask<HostContractList>(HOST_CONTRACTS, 'list');
    if (mine !== run) return;
    p.list = list;
    p.unread = false;
    const rows = new Map(allRows(list).map((row) => [row.id, row]));
    for (const id of [...p.expanded]) if (!rows.has(id)) p.expanded.delete(id);
    if (p.menu && !rows.has(p.menu)) p.menu = null;
    const d = p.dialog;
    if (d && (d.kind === 'rename' || d.kind === 'reminder' || d.kind === 'letter')) {
      const row = rows.get(d.row.id);
      // The contract the dialog is about is gone: so is the dialog.
      if (row) d.row = row;
      else await closeLayer(p);
    }
  }

  async function closeLayer(p: Open): Promise<void> {
    p.dialog = null;
    p.turn += 1;
    await ask(HOST_PAGE, 'close', { surface: 'layer' }).catch(() => {});
  }

  /**
   * Opens a dialog: Girovo's layer with its title (which takes the press),
   * then what the dialog needs read first, then the module's drawing in it,
   * so the layer's first drawing is whole. The reading comes after the layer
   * because Girovo writes the letter only while the layer is open.
   */
  async function openDialog(p: Open, dialog: Dialog, prepare?: (turn: number) => Promise<void>): Promise<void> {
    if (p.opening) return;
    p.opening = true;
    p.turn += 1;
    const turn = p.turn;
    const before = p.dialog;
    let read = true;
    try {
      p.dialog = dialog;
      const { open } = await ask<{ open: boolean }>(HOST_PAGE, 'layer', layerAsk(dialog, textsFor(p.look.lang)));
      if (page !== p || p.turn !== turn) return;
      if (!open) {
        p.dialog = null;
        return;
      }
      read = (await prepare?.(turn).then(() => true, () => false)) ?? true;
      if (page !== p || p.turn !== turn) return;
    } catch (err) {
      // Girovo did not open it: what was there before stays.
      if (page === p && p.turn === turn) p.dialog = before;
      said(p, err);
      return;
    } finally {
      p.opening = false;
    }
    if (!read) {
      // What it would show could not be read: an empty dialog would say there is nothing.
      await closeLayer(p);
      said(p, null);
      return;
    }
    await showLayer(p);
  }

  /** The letter as it reads with what the fields hold. Only the newest answer counts. */
  async function readLetter(p: Open, d: Extract<Dialog, { kind: 'letter' }>, turn: number): Promise<void> {
    const { text } = await ask<HostLetter>(HOST_CONTRACTS, 'letter', letterInput(d));
    if (page === p && p.turn === turn && p.dialog === d) d.text = text;
  }
  const letterInput = (d: Extract<Dialog, { kind: 'letter' }>) => ({
    id: d.row.id,
    ...(d.number.trim() ? { customerNumber: d.number.trim() } : {}),
    ...(isDay(d.end) ? { end: d.end } : {}),
  });

  /** The bookings a contract can be made from, for what the search field holds. */
  async function readCandidates(p: Open, d: Extract<Dialog, { kind: 'pick' }>, turn: number): Promise<void> {
    const query = d.query.trim();
    const found = await ask<HostContractCandidate[]>(HOST_CONTRACTS, 'candidates', query ? { query } : {});
    if (page === p && p.turn === turn && p.dialog === d) d.candidates = Array.isArray(found) ? found : [];
  }

  /** A change of the user's data: Girovo makes it and then says that the data changed. Nothing is drawn ahead of that. */
  async function write(p: Open, method: string, input: unknown): Promise<boolean> {
    try {
      const answer = await ask<{ saved?: boolean } | null>(HOST_CONTRACTS, method, input);
      if (answer?.saved === false) {
        said(p, null);
        return false;
      }
      return true;
    } catch (err) {
      said(p, err);
      return false;
    }
  }

  /** Asks Girovo to read an account's Umsätze at the bank. Girovo asks the user itself. */
  async function load(p: Open, account: HostContractAccount | undefined, span: { from: string; to: string } | null | undefined): Promise<void> {
    if (!account || !span) return;
    await ask(HOST_BANK, 'load', { account: account.id, from: span.from, to: span.to }).catch((err) => said(p, err, textsFor(p.look.lang).loadFailed));
  }

  /** A timer, where the worker has one. */
  const later = typeof setTimeout === 'function' ? (then: () => void, ms: number) => void setTimeout(then, ms) : null;

  /** What the user did in a dialog. */
  async function layerEvent(p: Open, d: Dialog, input: PageEvent, what: string, rest: string): Promise<void> {
    const words = textsFor(p.look.lang);
    const typed = input.type === 'input' || input.type === 'change';
    const click = input.type === 'click';
    const value = typeof input.value === 'string' ? input.value : '';
    const key = `${what}:${rest}`;
    if (key === 'x:cancel' || key === 'x:close') {
      if (click) await closeLayer(p);
      return;
    }

    if (d.kind === 'rename') {
      if (key === 'f:name' && typed) d.draft = value.slice(0, NAME_MAX);
      else if (key === 'x:save' && click) {
        const next = d.draft.trim();
        // Typing the bank's own name back in is the same as having none.
        if (await write(p, 'rename', { id: d.row.id, name: next && next !== bankName(d.row, words) ? next : '' })) await closeLayer(p);
      } else if (key === 'x:reset' && click) {
        if (await write(p, 'rename', { id: d.row.id, name: '' })) await closeLayer(p);
      }
      return;
    }

    if (d.kind === 'reminder') {
      if (key === 'f:by' && typed) {
        d.by = value;
        // The first thing typed is drawn: from then on a press beside the dialog does not close it.
        if (d.touched && !d.error) return;
        d.touched = true;
        d.error = '';
      } else if (what === 'lead' && click) {
        const lead = Number(rest);
        if (!LEADS.some((l) => l === lead)) return;
        d.lead = lead;
        d.touched = true;
      } else if (key === 'x:save' && click) {
        const today = p.list?.today ?? '';
        d.error = !isDay(d.by) ? 'missing' : d.by < today ? 'past' : '';
        if (!d.error) {
          if (await write(p, 'remind', { id: d.row.id, reminder: { by: d.by, lead: d.lead } })) await closeLayer(p);
          return;
        }
      } else if (key === 'x:remove' && click) {
        if (await write(p, 'remind', { id: d.row.id, reminder: null })) await closeLayer(p);
        return;
      } else return;
      if (p.dialog === d) await showLayer(p);
      return;
    }

    if (d.kind === 'letter') {
      if ((key === 'f:number' || key === 'f:end') && typed) {
        const was = held(d);
        if (key === 'f:number') d.number = value.slice(0, 60);
        else d.end = value;
        const stale = d.copied;
        d.copied = false;
        // The letter is read again once the field is left or a day is picked, not at every letter typed.
      // Typing draws only when it changes what stands around the fields.
        if (input.type === 'change') {
          p.turn += 1;
          await readLetter(p, d, p.turn).catch(() => {});
        } else if (!stale && was === held(d)) return;
      } else if ((key === 'x:copy' || key === 'x:print' || key === 'x:mail') && click) {
        const way = key === 'x:copy' ? 'copy' : key === 'x:print' ? 'print' : 'mail';
        try {
          const { done } = await ask<{ done: boolean }>(HOST_CONTRACTS, 'letterOut', { ...letterInput(d), way });
          if (way !== 'copy') return;
          if (!done) {
            void toast(words.copyFailed, 'error');
            return;
          }
        } catch (err) {
          said(p, err, way === 'copy' ? words.copyFailed : undefined);
          return;
        }
        d.copied = true;
        later?.(() => {
          if (page !== p || p.dialog !== d || !d.copied) return;
          d.copied = false;
          void showLayer(p);
        }, COPIED_MS);
      } else return;
      if (page === p && p.dialog === d) await showLayer(p);
      return;
    }

    if (d.kind === 'pick') {
      if (key === 'f:query' && input.type === 'input') {
        d.query = value;
        p.turn += 1;
        const turn = p.turn;
        await readCandidates(p, d, turn).catch(() => {});
        if (page === p && p.turn === turn && p.dialog === d) await showLayer(p);
      } else if (what === 'pick' && click) {
        const id = idOf(p, 'booking', rest);
        const booking = d.candidates.find((c) => c.id === id);
        if (!booking) return;
        const next: Dialog = { kind: 'details', booking, preview: null, unread: false, name: '', rhythm: '' };
        await openDialog(p, next, async () => {
          try {
            const preview = await ask<Preview | null>(HOST_CONTRACTS, 'preview', { booking: booking.id });
            next.preview = preview;
            next.name = preview?.name ?? '';
            next.rhythm = preview?.rhythm ?? '';
          } catch {
            next.unread = true;
          }
        });
      }
      return;
    }

    // The details of a contract to add.
    if (key === 'f:name' && typed) d.name = value.slice(0, NAME_MAX);
    else if (key === 'f:rhythm' && input.type === 'change') {
      if (d.preview?.rhythms.some((r) => r.id === value)) d.rhythm = value;
    } else if (key === 'x:other' && click) {
      const next: Dialog = { kind: 'pick', query: '', candidates: [] };
      await openDialog(p, next, (turn) => readCandidates(p, next, turn));
    } else if (key === 'x:save' && click) {
      if (!d.preview) return;
      const name = d.name.trim();
      // The bank's own name is kept as the bank's: only another one is the user's. Girovo says itself that it was added.
      if (await write(p, 'add', { booking: d.booking.id, name: name !== d.preview.name ? name : '', rhythm: d.rhythm })) await closeLayer(p);
    }
  }

  async function event(input: PageEvent): Promise<void> {
    const p = page;
    if (!p) return;
    const mine = run;
    // Escape names no element. It closes the menu that is open; a dialog is closed by Girovo.
    if (input?.type === 'escape') {
      if (!p.menu) return;
      p.menu = null;
      await show(p);
      return;
    }
    if (typeof input?.key !== 'string') return;
    const at = input.key.indexOf(':');
    const what = at < 0 ? input.key : input.key.slice(0, at);
    const rest = at < 0 ? '' : input.key.slice(at + 1);
    if (what === 'f' || what === 'x' || what === 'lead' || what === 'pick') {
      if (p.dialog) await layerEvent(p, p.dialog, input, what, rest);
      return;
    }
    if (input.type !== 'click') return;
    const list = p.list;

    if (what === 'open' && (rest === 'ended' || rest === 'hidden')) {
      p.open = { ...p.open, [rest]: !p.open[rest] };
      // Kept for the next time. The page works without it.
      void ask(HOST_STORAGE, 'set', { key: STORE_KEY, value: JSON.stringify(p.open) }).catch(() => {});
    } else if (what === 'scrim') {
      if (!p.menu) return;
      p.menu = null;
    } else if (!list) return;
    else if (what === 'row') {
      const id = idOf(p, 'row', rest);
      if (!allRows(list).some((row) => row.id === id)) return;
      if (p.expanded.has(id)) p.expanded.delete(id);
      else p.expanded.add(id);
      p.menu = null;
    } else if (what === 'more') {
      const id = idOf(p, 'row', rest);
      if (!allRows(list).some((row) => row.id === id)) return;
      p.menu = p.menu === id ? null : id;
    } else if (what === 'add') {
      const next: Dialog = { kind: 'pick', query: '', candidates: [] };
      await openDialog(p, next, (turn) => readCandidates(p, next, turn));
      return;
    } else if (what === 'load' || what === 'year' || what === 'retry') {
      const account = list.accounts.find((a) => a.id === idOf(p, 'account', rest));
      // Only what the account's row offers: a year for one that is in and short, a first load or another try otherwise.
      if (what === 'year' ? account?.status === 'included' && account.short : account?.status === (what === 'load' ? 'missing' : 'failed')) {
        await load(p, account, what === 'year' ? account?.loadYear : account?.load);
      }
      return;
    } else if (what === 'history' || what === 'basis') {
      const account = list.accounts.find((a) => a.active);
      // The year where the view offers it, the first load only while nothing is in.
      if (what === 'history' ? !!list.basis && account?.status === 'included' && account.short : !list.basis) {
        await load(p, account, what === 'history' ? account?.loadYear : account?.load);
      }
      return;
    } else if (what === 'restore') {
      const row = list.hidden.find((r) => r.id === idOf(p, 'row', rest));
      if (row) await write(p, 'restore', { id: row.id });
      return;
    } else {
      // What can be done with a contract, from its details or from its menu.
      const menu = what.startsWith('m.');
      const action = menu ? what.slice(2) : what;
      const id = idOf(p, 'row', rest);
      const row = [...list.income, ...expenses(list), ...list.ended].find((r) => r.id === id);
      if (!row || !['show', 'rename', 'remind', 'letter', 'hide'].includes(action)) return;
      // Income is not cancelled.
      if (row.kind === 'income' && (action === 'remind' || action === 'letter')) return;
      if (menu && p.menu) {
        // The menu goes with the pick. The drawing needs no press; what follows takes the one there is.
        p.menu = null;
        void show(p);
      }
      if (action === 'show') {
        try {
          await ask(HOST_CONTRACTS, 'show', { id: row.id });
        } catch (err) {
          said(p, err);
        }
      } else if (action === 'hide') await write(p, 'hide', { id: row.id });
      else if (action === 'rename') await openDialog(p, { kind: 'rename', row, draft: row.ownName });
      else if (action === 'remind') {
        const lead = row.reminder && LEADS.some((l) => l === row.reminder?.lead) ? row.reminder.lead : 30;
        await openDialog(p, { kind: 'reminder', row, by: row.reminder?.by ?? '', lead, error: '', touched: false });
      } else {
        const next: Dialog = { kind: 'letter', row, number: '', end: '', text: '', copied: false };
        await openDialog(p, next, (turn) => readLetter(p, next, turn));
      }
      return;
    }
    if (mine === run && page === p) await show(p);
  }

  ctx.provide(`${PAGE_PAYMENTS}@1.0.0`, {
    async open(input: { look: Look }) {
      if (!input?.look || typeof input.look.lang !== 'string') fail('page.payments.bad-input', 'open takes the look');
      run += 1;
      const mine = run;
      const p: Open = {
        look: input.look, list: null, unread: false, expanded: new Set(), menu: null, open: { ended: false, hidden: false }, opening: false,
        dialog: null, turn: 0, short: new Map(), long: new Map(),
      };
      page = p;
      // Which of the two lists were open the last time. Without an answer both are closed.
      const kept = ask<{ value: string | null }>(HOST_STORAGE, 'get', { key: STORE_KEY }).then(({ value }) => {
        const was = JSON.parse(value ?? '{}') as { ended?: unknown; hidden?: unknown } | null;
        if (mine === run) p.open = { ended: was?.ended === true, hidden: was?.hidden === true };
      }).catch(() => {});
      try {
        await read(p, mine);
      } catch (err) {
        if (mine !== run) return;
        p.unread = true;
        ctx.log('warn', `the contracts could not be read: ${codeOf(err) || 'unknown'}`);
      }
      await kept;
      if (mine === run) await show(p);
    },
    event: event as never,
    async changed(input: { what: 'look'; look: Look } | { what: 'data' } | { what: 'layer'; open: false } | { what: 'view' }) {
      const p = page;
      if (!p) return;
      const mine = run;
      if (input?.what === 'layer') {
        // The user closed the dialog.
        p.dialog = null;
        p.turn += 1;
        return;
      }
      if (input?.what === 'look' && input.look) {
        const spoken = input.look.lang !== p.look.lang || input.look.locale !== p.look.locale;
        p.look = input.look;
        // The rhythms, the groups and the letter come in Girovo's words: in another language they are read anew.
        if (spoken) {
          await read(p, mine).catch(() => {});
          const d = p.dialog;
          if (d?.kind === 'letter') await readLetter(p, d, p.turn).catch(() => {});
        }
      } else if (input?.what === 'data') {
        await read(p, mine).catch(() => {});
        const d = p.dialog;
        if (d?.kind === 'pick') await readCandidates(p, d, p.turn).catch(() => {});
      } else return;
      if (mine !== run || page !== p) return;
      await show(p);
      await showLayer(p);
    },
    async close() {
      run += 1;
      page = null;
    },
    /** The line of the row in Zahlungen that leads here: how many were found and what they cost a year, and the row's glyph. */
    async line(input: { look: Look }) {
      const look = input?.look;
      if (!look || typeof look.lang !== 'string') return { text: '', icon: GLYPH };
      const words = textsFor(look.lang);
      const list = await ask<HostContractList>(HOST_CONTRACTS, 'list').catch(() => null);
      if (!list || list.loading || !list.basis) return { text: '', icon: GLYPH };
      const count = list.income.length + expenses(list).length;
      return { text: count > 0 ? words.entrySummary(count, fmtRound(list.totals.perYearExpense, list.currency, look)) : words.entryNone, icon: GLYPH };
    },
  } as never);
}
