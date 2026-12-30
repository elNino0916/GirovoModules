// What the module describes (host.ts PageDrawing): the tile in the Analyse
// with one row per budget, and the form in Girovo's layer that sets them.
// Girovo draws both from these descriptions with its own kit of classes
// ("g-"); what the kit lacks is in STYLES ("bud-").
//
// Keys name what the user can act on. In the tile: "edit", "month",
// "show:<k>". In the form: "f:<k>" (a field), "cancel", "save". module.ts
// answers them. <k> is a short name the module gives a category
// (keyOf): a category's own id need not fit into a key.

import { currencyMark, fmtDay, fmtMoney, fmtMonth, maskedMoney, type FieldError } from './format.ts';
import type { HostBudgetField, HostBudgetLine, HostBudgets, Look, PageDrawing, PageNode } from './host.ts';
import type { Texts } from './texts.ts';

export type TileView = {
  look: Look;
  words: Texts;
  /** The accounts on view, in words; '' when there is one. */
  scope: string;
  /** The newest month with bookings, offered while the whole range is on view. */
  newest: string | null;
  /** The budgets as Girovo measured them; null while they are not read. */
  status: HostBudgets | null;
  /** The short name a category has in the page's keys. */
  keyOf: (id: string) => string;
};

export type FormView = {
  look: Look;
  words: Texts;
  currency: string;
  /** The largest budget, whole cents. */
  max: number;
  fields: readonly HostBudgetField[];
  /** What each field holds, as it was typed. */
  values: ReadonlyMap<string, string>;
  errors: ReadonlyMap<string, FieldError>;
  /** Budgets cannot be kept right now. */
  sessionOnly: boolean;
  keyOf: (id: string) => string;
  /** Something is typed: a press beside the form does not close it. */
  keep?: boolean;
};

type Attrs = Record<string, string | number | boolean>;
const el = (tag: string, attrs: Attrs = {}, children: PageNode[] = [], more: { key?: string; on?: ('click' | 'change' | 'input')[] } = {}): PageNode => ({ tag, attrs, children, ...more });
const glyph = (name: string): PageNode => el('span', { class: 'g-symbol', 'aria-hidden': true }, [name]);

/** The module's own additions to the kit. */
export const STYLES = `
.bud-note-line { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding-bottom: 8px; }
.bud-note-line > .g-button { margin-left: -12px; }
.bud-note { font-size: 13px; line-height: 18px; color: var(--ink-3); }
.bud-icon { display: grid; place-items: center; flex: none; width: 32px; height: 32px; color: var(--ink-2); }
.bud-icon > .g-symbol { font-size: 20px; }
.bud-main { display: block; flex: 1 1 0; min-width: 0; }
.bud-top { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0 12px; }
.bud-label { display: block; min-width: 0; font-size: 16px; line-height: 24px; font-weight: 500; color: var(--ink); }
.bud-figures { font-size: 14px; line-height: 20px; color: var(--ink-2); white-space: nowrap; }
.bud-strong { font-weight: 500; color: var(--ink); }
.bud-bar { margin-top: 8px; }
.bud-state-line { display: flex; align-items: center; min-height: 24px; margin-top: 6px; }
.bud-state { font-size: 13px; line-height: 18px; color: var(--ink-2); }
.bud-state--exact { font-weight: 500; }
.bud-state--open { color: var(--ink-3); }
.bud-basis { padding: 4px 0 8px; font-size: 13px; line-height: 18px; color: var(--ink-3); }
.bud-fields { margin-top: -4px; }
.bud-field { border-bottom: 1px solid var(--line); padding: 10px 0; }
.bud-field:last-child { border-bottom: 0; }
.bud-field-row { display: flex; align-items: center; gap: 12px; }
.bud-hint { display: block; font-size: 13px; line-height: 18px; color: var(--ink-3); }
.bud-amount { position: relative; flex: none; width: 9.5rem; }
.bud-amount > .g-input { padding-right: 36px; }
.bud-amount--wide > .g-input { padding-right: 64px; }
.bud-mark { position: absolute; top: 0; right: 14px; display: flex; align-items: center; height: 56px; font-size: 17px; font-weight: 500; color: var(--ink-3); pointer-events: none; }
.bud-error { display: flex; align-items: flex-start; justify-content: flex-end; gap: 6px; margin-top: 6px; font-size: 13px; line-height: 18px; font-weight: 500; color: var(--red); }
.bud-error > .g-symbol { margin-top: 1px; font-size: 16px; }
.bud-private { margin-top: 12px; font-size: 13px; line-height: 18px; color: var(--ink-3); }
`;

/** An amount in whole cents. Hidden, it is dots to look at and a word to hear, and the figure is nowhere in the drawing. */
function money(cents: number, currency: string, view: { look: Look; words: Texts }, strong = false): PageNode {
  const cls = strong ? 'g-num bud-strong' : 'g-num';
  if (view.look.veiled) return el('span', { class: cls, role: 'img', 'aria-label': view.words.amountHidden }, [maskedMoney(currency, view.look)]);
  return el('span', { class: cls }, [fmtMoney(cents, currency, view.look)]);
}

/** The line under the head: what the figures below can and cannot say. */
function noteOf(status: HostBudgets, view: TileView): string | null {
  const { words, look } = view;
  if (!status.month) return words.wholeRange;
  if (status.coverage === 'running') return words.running(fmtDay(status.month.to, look));
  if (status.coverage === 'partial') return words.partial(fmtDay(status.month.from, look), fmtDay(status.month.to, look));
  if (status.coverage === 'none') return words.none;
  return null;
}

/** "88,00 € übrig", "Budget ausgeschöpft", "40,00 € drüber" as a tag, "Rest offen". */
function stateOf(line: HostBudgetLine, status: HostBudgets, view: TileView): PageNode {
  const { words } = view;
  const amount = money(line.rest, status.currency, view);
  if (line.state === 'over') {
    // One piece inside the tag, so the words keep their own blanks.
    return el('span', { class: 'g-tag g-tag--emphasis' }, [el('span', {}, status.coverage === 'partial' ? words.overAtLeast(amount) : words.over(amount))]);
  }
  if (line.state === 'exact') return el('span', { class: 'bud-state bud-state--exact' }, [words.exact]);
  if (line.state === 'left') return el('span', { class: 'bud-state' }, words.left(amount));
  return el('span', { class: 'bud-state bud-state--open' }, [words.unknown]);
}

/** How far into the budget the month is: never longer than the track, and empty while nothing is spent. */
function barOf(line: HostBudgetLine): PageNode {
  const share = Number.isFinite(line.share) ? Math.min(1, Math.max(0, line.share)) : 0;
  // A small share still shows.
  const width = Math.max(1, Math.round(share * 100));
  return el('span', { class: 'g-track bud-bar', 'aria-hidden': true }, line.spent > 0 ? [el('span', { class: `g-w-${width}` })] : []);
}

function rowOf(line: HostBudgetLine, status: HostBudgets, measured: boolean, view: TileView): PageNode {
  const { words, look } = view;
  const k = view.keyOf(line.id);
  const budget = (strong: boolean) => money(line.budget, status.currency, view, strong);
  const figures = measured
    ? (status.coverage === 'partial' ? words.atLeastOf : words.of)(money(line.spent, status.currency, view, true), budget(false))
    : words.perMonth(budget(true));
  return el('li', {}, [
    el('button', { class: 'g-rowbutton' }, [
      el('span', { class: 'bud-icon g-wide-only', 'aria-hidden': true }, [el('span', { class: 'g-symbol' }, [line.icon])]),
      el('span', { class: 'bud-main' }, [
        el('span', { class: 'bud-top' }, [
          el('span', { class: 'bud-label' }, [line.label]),
          el('span', { class: 'bud-figures g-num' }, figures),
        ]),
        ...(measured
          ? [
              // How full a budget is says how much of it is spent: with amounts hidden the bar goes too.
              ...(look.veiled ? [] : [barOf(line)]),
              el('span', { class: 'bud-state-line' }, [stateOf(line, status, view)]),
            ]
          : []),
      ]),
      el('span', { class: 'g-symbol g-chev', 'aria-hidden': true }, ['chevron_right']),
      el('span', { class: 'g-sr' }, [`. ${words.showBookings}`]),
    ], { key: `show:${k}`, on: ['click'] }),
  ], { key: `l:${k}` });
}

/** The tile: nothing until the budgets are read, the way in while there are none, else the month against each budget. */
export function drawTile(view: TileView): PageDrawing {
  const { words, status } = view;
  if (!status) return { body: [] };

  if (status.lines.length === 0) {
    return {
      styles: STYLES,
      body: [
        el('section', { 'aria-labelledby': 'title' }, [
          el('div', { class: 'g-head' }, [
            el('div', {}, [el('h2', { class: 'g-head-title' }, [words.title], { key: 'title' })]),
            el('div', { class: 'g-head-actions' }, [
              el('button', { class: 'g-button g-button--tertiary g-button--xs' }, [words.set], { key: 'edit', on: ['click'] }),
            ]),
          ]),
        ]),
      ],
    };
  }

  // A month with something loaded is measured; the whole range, or a month with nothing loaded, shows each budget's own figure.
  const measured = !!status.month && status.coverage !== null && status.coverage !== 'none';
  const note = noteOf(status, view);
  return {
    styles: STYLES,
    body: [
      el('section', { 'aria-labelledby': 'title' }, [
        el('div', { class: 'g-head' }, [
          el('div', {}, [
            el('h2', { class: 'g-head-title' }, [words.title], { key: 'title' }),
            ...(view.scope ? [el('p', { class: 'g-head-sub' }, [view.scope])] : []),
          ]),
          el('div', { class: 'g-head-actions' }, [
            el('button', { class: 'g-button g-button--tertiary g-button--xs', 'aria-label': words.editLabel }, [glyph('edit'), words.edit], { key: 'edit', on: ['click'] }),
          ]),
        ]),
        ...(note
          ? [el('div', { class: 'bud-note-line' }, [
              el('p', { class: 'bud-note' }, [note]),
              ...(!status.month && view.newest
                ? [el('button', { class: 'g-button g-button--tertiary g-button--xs' }, [words.showMonth(fmtMonth(view.newest, view.look))], { key: 'month', on: ['click'] })]
                : []),
            ])]
          : []),
        el('ul', {}, status.lines.map((line) => rowOf(line, status, measured, view))),
        el('p', { class: 'bud-basis' }, [words.basis]),
      ]),
    ],
  };
}

const errorText = (error: FieldError, view: FormView): string => {
  const words = view.words.dialog;
  // The largest budget is Girovo's own figure, no amount of the user's: it is written out whatever the look hides.
  return error === 'format' ? words.invalid : error === 'notPositive' ? words.notPositive : words.tooLarge(fmtMoney(view.max, view.currency, view.look));
};

/** The form in Girovo's layer: one amount field per category, empty for none. */
export function drawForm(view: FormView): PageDrawing {
  const { words } = view;
  const mark = currencyMark(view.currency, view.look);
  const rows = view.fields.map((field) => {
    const k = view.keyOf(field.id);
    const error = view.errors.get(field.id);
    const hinted = field.average > 0;
    const described = [error ? `e:${k}` : '', hinted ? `h:${k}` : ''].filter(Boolean).join(' ');
    return el('li', { class: 'bud-field' }, [
      el('div', { class: 'bud-field-row' }, [
        el('span', { class: 'bud-icon g-wide-only', 'aria-hidden': true }, [el('span', { class: 'g-symbol' }, [field.icon])]),
        el('label', { class: 'g-grow', for: `f:${k}` }, [
          el('span', { class: 'bud-label' }, [field.label]),
          ...(hinted ? [el('span', { class: 'bud-hint' }, words.dialog.average(money(field.average, view.currency, view)), { key: `h:${k}` })] : []),
        ]),
        el('div', { class: mark.length > 1 ? 'bud-amount bud-amount--wide' : 'bud-amount' }, [
          el('input', {
            class: 'g-input g-input--amount',
            type: 'text',
            inputmode: 'decimal',
            'aria-label': words.dialog.amountFor(field.label),
            ...(described ? { 'aria-describedby': described } : {}),
            ...(error ? { 'aria-invalid': true } : {}),
            value: view.values.get(field.id) ?? '',
          }, [], { key: `f:${k}`, on: ['input', 'change'] }),
          el('span', { class: 'bud-mark', 'aria-hidden': true }, [mark]),
        ]),
      ]),
      ...(error ? [el('p', { class: 'bud-error', role: 'alert' }, [glyph('warning'), el('span', {}, [errorText(error, view)])], { key: `e:${k}` })] : []),
    ], { key: `r:${k}` });
  });
  return {
    surface: 'layer',
    keep: view.keep === true,
    styles: STYLES,
    body: [
      el('ul', { class: 'bud-fields' }, rows),
      el('p', { class: 'bud-private' }, [view.sessionOnly ? words.sessionOnly : words.dialog.private]),
    ],
    foot: [
      el('button', { class: 'g-button' }, [words.cancel], { key: 'cancel', on: ['click'] }),
      el('button', { class: 'g-button g-button--primary' }, [words.save], { key: 'save', on: ['click'] }),
    ],
  };
}
