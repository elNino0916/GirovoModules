// The page as the module describes it (host.ts PageDrawing): the year, the
// accounts, the categories, the sums as they stand, and the three ways out.
// Girovo draws it from this description with its own kit of classes ("g-").
//
// Keys name what the user can act on: "year", "account:<k>", "load:<k>",
// "category:<k>", "csv", "zip", "pdf". module.ts answers them. <k> is a short
// name the module gives an account or a category (View.keyOf): an account's
// own id is the bank's to choose and need not fit into a key.

import { fmtDay, fmtMoney } from './format.ts';
import type { HostAccount, HostCategory, Look, PageDrawing, PageNode } from './host.ts';
import type { AccountCoverage, TaxYear } from './tax-year.ts';
import type { Texts } from './texts.ts';

export type View = {
  look: Look;
  words: Texts;
  year: number;
  years: readonly number[];
  /** The accounts a summary can be made of. */
  accounts: readonly HostAccount[];
  skipped: ReadonlySet<string>;
  /** Spending first, then money in. */
  categories: readonly HostCategory[];
  picked: ReadonlySet<string>;
  /** Every category's figures for the year, so the list can say what each holds. */
  everything: TaxYear;
  /** The picked categories' part of it. */
  summary: TaxYear;
  lines: number;
  receipts: number;
  zipping: boolean;
  /** Girovo has answered once. */
  loaded: boolean;
  /** The first reading failed. */
  unread: boolean;
  /** The short name an account or a category has in the page's keys. */
  keyOf: (id: string) => string;
};

type Attrs = Record<string, string | number | boolean>;
const el = (tag: string, attrs: Attrs = {}, children: PageNode[] = [], more: { key?: string; on?: ('click' | 'change' | 'input')[] } = {}): PageNode => ({ tag, attrs, children, ...more });

/** The module's own additions to the kit. */
export const STYLES = `
.tax-year { max-width: 12rem; }
.tax-least { margin-right: 4px; font-size: 12px; line-height: 18px; font-weight: 400; color: var(--ink-3); }
.tax-load { margin-right: -8px; flex: none; }
`;

/** A tick with its line: the line is the tick's name, what stands under it describes it. */
function check(key: string, checked: boolean, label: string, description: string | undefined): PageNode {
  return el('label', { class: 'g-check' }, [
    el('input', { type: 'checkbox', checked, 'aria-label': label, ...(description ? { 'aria-describedby': `${key}:d` } : {}) }, [], { key, on: ['change'] }),
    el('span', {}, [label, ...(description ? [el('small', {}, [description], { key: `${key}:d` })] : [])]),
  ]);
}

function coverageText(cov: AccountCoverage | undefined, view: View): string {
  const words = view.words.coverage;
  if (!cov || cov.coverage === 'none') return words.none;
  if (cov.coverage === 'partial') return words.partial(fmtDay(cov.from!, view.look), fmtDay(cov.to!, view.look));
  return words[cov.coverage];
}

export function draw(view: View): PageDrawing {
  const { words, summary, everything, year } = view;
  const inScope = view.accounts.filter((a) => !view.skipped.has(a.id));
  const coverageOf = new Map(everything.accounts.map((a) => [a.id, a]));
  const groupOf = new Map(everything.groups.map((g) => [g.id, g]));
  const ready = view.picked.size > 0 && inScope.length > 0 && view.lines > 0;

  const accounts = view.accounts.map((a) => {
    const cov = coverageOf.get(a.id);
    const whole = cov?.coverage === 'complete' || cov?.coverage === 'running';
    const on = !view.skipped.has(a.id);
    return el('li', { class: 'g-row' }, [
      el('div', { class: 'g-grow' }, [check(`account:${view.keyOf(a.id)}`, on, a.label, coverageText(cov, view))]),
      ...(!whole && on
        ? [el('button', { class: 'g-button g-button--tertiary g-button--xs tax-load', title: words.loadHint, 'aria-describedby': `account:${view.keyOf(a.id)}` }, [words.load], { key: `load:${view.keyOf(a.id)}`, on: ['click'] })]
        : []),
    ], { key: `a:${view.keyOf(a.id)}` });
  });

  const categories = view.categories.map((c, i) => {
    const g = groupOf.get(c.id);
    const first = i === 0 || (view.categories[i - 1].direction === 'in') !== (c.direction === 'in');
    return el('li', { class: 'g-row g-row--center' }, [
      ...(first ? [el('p', { class: 'g-subhead' }, [c.direction === 'in' ? words.incoming : words.spending])] : []),
      el('span', { class: 'g-plate g-wide-only', 'aria-hidden': true }, [el('span', { class: 'g-symbol' }, [c.icon])]),
      el('div', { class: 'g-grow' }, [check(`category:${view.keyOf(c.id)}`, view.picked.has(c.id), c.label, g ? words.count(g.lines.length) : undefined)]),
      ...(g
        ? [el('span', { class: `g-money${g.total > 0 && !view.look.veiled ? ' g-money--credit' : ''}` }, [
            ...(!summary.complete ? [el('span', { class: 'tax-least' }, [words.atLeast])] : []),
            // Hidden, the figure is dots to look at and a word to hear.
            view.look.veiled ? el('span', { role: 'img', 'aria-label': words.amountHidden }, [fmtMoney(g.total, view.look)]) : fmtMoney(g.total, view.look),
          ])]
        : []),
    ], { key: `c:${view.keyOf(c.id)}` });
  });

  const notes: PageNode[] = [
    ...(view.unread ? [el('p', { class: 'g-error' }, [words.notRead])] : []),
    // Nothing to choose from yet: nothing is said about choosing.
    ...(view.loaded && view.picked.size === 0 ? [el('p', { class: 'g-error' }, [words.pickOne])] : []),
    ...(view.loaded && inScope.length === 0 ? [el('p', { class: 'g-error' }, [words.noAccount])] : []),
    ...(view.loaded && view.picked.size > 0 && inScope.length > 0 && view.lines === 0 ? [el('p', { class: 'g-text' }, [words.empty(year)])] : []),
    ...(summary.otherCurrency > 0 ? [el('div', { class: 'g-alert g-alert--info' }, [words.otherCurrency(summary.otherCurrency)])] : []),
    ...(ready ? [el('p', { class: 'g-hint' }, [el('span', { class: 'g-symbol', 'aria-hidden': true }, ['receipt_long']), words.zipHint(view.receipts)])] : []),
    el('p', { class: 'g-small' }, [words.disclaimer]),
  ];

  return {
    styles: STYLES,
    body: [
      el('p', { class: 'g-text' }, [words.intro]),
      el('div', { class: 'g-mt-5 tax-year' }, [
        el('label', { class: 'g-label', for: 'year' }, [words.year]),
        el('select', { class: 'g-select', value: String(year) }, view.years.map((y) => el('option', { value: String(y) }, [String(y)])), { key: 'year', on: ['change'] }),
      ]),
      el('section', { class: 'g-section', 'aria-labelledby': 'accounts' }, [
        el('h3', { class: 'g-title' }, [words.accounts], { key: 'accounts' }),
        el('ul', { class: 'g-list' }, accounts),
        ...(!summary.complete && inScope.length > 0 ? [el('div', { class: 'g-alert g-alert--warn g-mt-3' }, [`${words.incomplete(year)} ${words.loadHint}`])] : []),
      ]),
      el('section', { class: 'g-section', 'aria-labelledby': 'categories' }, [
        el('h3', { class: 'g-title' }, [words.categories], { key: 'categories' }),
        el('ul', { class: 'g-list' }, categories),
      ]),
      el('div', { class: 'g-mt-5 g-stack' }, notes),
    ],
    foot: [
      // While Girovo packs the ZIP nothing else can be shown: the other two wait with it.
      el('button', { class: 'g-button', disabled: !ready || view.zipping }, [words.csv], { key: 'csv', on: ['click'] }),
      el('button', { class: 'g-button', disabled: !ready || view.zipping, 'aria-busy': view.zipping }, [words.zip], { key: 'zip', on: ['click'] }),
      el('button', { class: 'g-button g-button--primary', disabled: !ready || view.zipping }, [words.pdf], { key: 'pdf', on: ['click'] }),
    ],
  };
}
