// The view as the module describes it (host.ts PageDrawing): the summary
// with the accounts it rests on, the regular income, the payments out in
// their groups, the row that adds a contract, and what has ended or was
// hidden. Girovo draws it from this description with its own kit ("g-").
//
// Keys name what the user can act on, "<what>:<k>". <k> is a short name the
// module gives a contract, an account or a group (View.keyOf): one key
// names one element in the whole drawing, and module.ts says what it stands
// for.
//
//   row:<k>      a contract's row: folds its details open
//   more:<k>     its menu, with "scrim" under it while it is open
//   show:<k> rename:<k> remind:<k> letter:<k> hide:<k>
//                what can be done with it; "m.show:<k>" is the same in the menu
//   restore:<k>  a hidden contract comes back
//   load:<k> year:<k> retry:<k>
//                an account's Umsätze are asked of the bank
//   history:a history:b basis
//                the same for the account on view
//   add          a contract is added
//   open:ended open:hidden
//                the two lists behind a disclosure

import { daysFrom, fmtDay, fmtDayShort, fmtMonth, fmtRange, namesList } from './format.ts';
import type { HostContractAccount, HostContractList, HostContractRow, Look, PageDrawing, PageNode } from './host.ts';
import { dots, el, money, sr, symbol, type Ink } from './nodes.ts';
import { STYLES } from './styles.ts';
import type { Texts } from './texts.ts';

export type View = {
  look: Look;
  words: Texts;
  /** What Girovo answered last; null until it has. */
  list: HostContractList | null;
  /** The first reading failed. */
  unread: boolean;
  /** The contracts whose details are folded open, by id. */
  expanded: ReadonlySet<string>;
  /** The contract whose menu is open, by id. */
  menu: string | null;
  /** Which of the two lists at the end are open. */
  open: { ended: boolean; hidden: boolean };
  /** The short name a contract, an account or a group has in the page's keys. */
  keyOf: (kind: 'row' | 'account' | 'group', id: string) => string;
};

const nameOf = (row: HostContractRow, words: Texts): string => row.name || words.noName;

/** Every payment out that is still running. */
export const expenses = (list: HostContractList): HostContractRow[] => list.groups.flatMap((g) => g.rows);

/**
 * The accounts the coverage list names: all but a failed one, which the
 * notice above names with its reason. One account read in full is not
 * listed: the list shows only when it offers something.
 */
export function coverageRows(accounts: readonly HostContractAccount[]): HostContractAccount[] {
  const listed = accounts.filter((a) => a.status !== 'failed' && (a.status !== 'unsupported' || accounts.length > 1));
  return listed.length === 1 && listed[0].status === 'included' ? [] : listed;
}

/** A day in words, counted from Girovo's today: "heute", "in 5 Tagen". */
function relative(day: string, today: string, view: View): string {
  const words = view.words.relative;
  const n = daysFrom(today, day);
  if (n === null) return fmtDay(day, view.look);
  if (n === 0) return words.today;
  if (n === 1) return words.tomorrow;
  if (n === -1) return words.yesterday;
  return n > 0 ? words.inDays(n) : words.daysAgo(-n);
}

/** Where a contract stands: its next expected booking, or why there is none. */
function due(row: HostContractRow, today: string, view: View, compact: boolean): PageNode[] {
  const words = view.words.due;
  const last = fmtDay(row.last, view.look);
  const next = fmtDay(row.next, view.look);
  if (row.due === 'ended') return compact ? [words.endedCompact(last)] : [el('span', { class: 'ct-col-top' }, [words.last(last)])];
  if (row.due === 'overdue') {
    return compact
      ? [words.overdueCompact(next)]
      : [el('span', { class: 'ct-col-top' }, [symbol('schedule'), next]), el('span', { class: 'ct-col-sub' }, [words.overdue])];
  }
  if (row.due === 'missing') {
    return compact ? [words.missingCompact(next)] : [el('span', { class: 'ct-col-top' }, [next]), el('span', { class: 'ct-col-sub' }, [words.missing])];
  }
  return compact
    ? [words.expectedCompact(next)]
    : [el('span', { class: 'ct-col-top' }, [next]), el('span', { class: 'ct-col-sub' }, [words.expected(relative(row.next, today, view))])];
}

/** The head of the columns a row has from 768 px up. It is for the eye: each cell says what it is to a screen reader. */
function columns(view: View, next?: string): PageNode {
  const words = view.words;
  return el('div', { class: 'ct-cols ct-wide', 'aria-hidden': true }, [
    el('span', {}, [words.columns.contract]),
    el('span', {}, [next ?? words.columns.next]),
    el('span', { class: 'ct-right' }, [words.amount]),
    el('span', { class: 'ct-right' }, [words.columns.perYear]),
  ]);
}

/** One contract: who, how often, what it costs, when it is due next. Folded open, the bookings the guess was made from. */
function contractRow(row: HostContractRow, list: HostContractList, view: View): PageNode {
  const { words } = view;
  const ink: Ink = view;
  const k = view.keyOf('row', row.id);
  const n = nameOf(row, words);
  const credit = row.kind === 'income';
  const open = view.expanded.has(row.id);
  const menu = view.menu === row.id;
  // A fixed price that changed within the year, or a last amount above the one before.
  const price = row.variable ? null : row.price;
  const rose = !row.variable && !!row.rose && row.rose.by > 0 ? row.rose : null;
  // Income is not cancelled: a reminder and a letter only for what is paid.
  const reminder = credit ? null : row.reminder;
  // A fixed price to the cent. One that varies as "ca." in whole units.
  const amount = (): PageNode[] => (row.variable
    ? [el('span', { class: 'ct-prefix' }, [words.approx]), ' ', money(ink, row.amount, row.currency, { signed: true, credit: true, round: true })]
    : [money(ink, row.amount, row.currency, { signed: true, credit: true })]);
  const perYear = () => money(ink, Math.abs(row.perYear), row.currency, { round: true });

  const tags: PageNode[] = [
    ...(price
      ? [el('span', { class: `g-tag${price.by > 0 && !credit ? ' g-tag--emphasis' : ''}` }, words.roseSince(money(ink, price.by, row.currency, { signed: true }), fmtMonth(price.since, view.look)))]
      : rose
        ? [el('span', { class: 'g-tag g-tag--emphasis' }, words.rose(money(ink, rose.by, row.currency, { signed: true })))]
        : []),
    ...(reminder ? [el('span', { class: `g-tag${reminder.near ? ' g-tag--pending' : ''}` }, [symbol('notifications'), words.cancelBy(fmtDay(reminder.by, view.look))])] : []),
    // Added by the user: not a guess of Girovo's.
    ...(row.manual ? [el('span', { class: 'g-tag' }, [words.manual.mark])] : []),
  ];

  const button = el('button', { class: 'ct-rowbtn', 'aria-expanded': open, 'aria-controls': `detail:${k}` }, [
    el('span', { class: 'ct-who' }, [
      el('span', { class: 'g-avatar', 'aria-hidden': true }, [row.initials]),
      el('span', { class: 'ct-main' }, [
        el('span', { class: 'ct-nameline' }, [
          el('span', { class: 'ct-name' }, [n]),
          // Narrow: the amount rides on the name's line.
          el('span', { class: 'ct-figure-row ct-narrow' }, amount()),
        ]),
        // Narrow, the category gives way to the yearly figure: it is in the details.
        el('span', { class: 'ct-sub' }, [
          row.rhythm,
          el('span', { class: 'ct-narrow' }, [' \u00b7 ', ...words.perYear(perYear())]),
          el('span', { class: 'ct-wide' }, [
            el('span', { 'aria-hidden': true }, [' \u00b7 ']),
            sr(', '),
            row.category,
            ...(row.account ? [` \u00b7 ${row.account}`] : []),
          ]),
        ]),
        el('span', { class: 'ct-due ct-narrow' }, due(row, list.today, view, true)),
        ...(tags.length ? [el('span', { class: 'ct-tags' }, tags)] : []),
      ]),
      symbol('expand_more', 'g-chev g-chev--own'),
    ]),
    el('span', { class: 'ct-wide' }, [sr(`${credit ? words.columns.nextIncoming : words.columns.next}: `), ...due(row, list.today, view, false)]),
    el('span', { class: 'ct-wide ct-right' }, [
      sr(`${words.amount}: `),
      el('span', { class: 'ct-figure-row' }, amount()),
      el('span', { class: 'ct-col-sub' }, [words.lastShort(fmtDayShort(row.last, view.look))]),
    ]),
    el('span', { class: 'ct-wide ct-right ct-year' }, [sr(`${words.columns.perYear}: `), perYear()]),
  ], { key: `row:${k}`, on: ['click'] });

  const item = (what: string, glyph: string, label: string, hint?: string): PageNode =>
    el('button', { class: 'g-menu-item', role: 'menuitem' }, [symbol(glyph), el('span', {}, [label, ...(hint ? [el('small', {}, [hint])] : [])])], { key: `m.${what}:${k}`, on: ['click'] });
  const remind = reminder ? words.reminder.change : words.reminder.set;
  const hide = row.manual ? words.manual.remove : words.dismiss;

  // Narrow, the row itself opens what can be done (the details below): no menu there.
  const more = el('span', { class: 'g-menu-anchor ct-wide' }, [
    el('button', { class: 'g-iconbutton', 'aria-label': words.actionsFor(n), 'aria-haspopup': 'menu', 'aria-expanded': menu }, [symbol('more_horiz')], { key: `more:${k}`, on: ['click'] }),
    ...(menu
      ? [
          el('button', { class: 'g-scrim', tabindex: '-1', 'aria-hidden': true }, [], { key: 'scrim', on: ['click'] }),
          el('div', { class: 'g-menu', role: 'menu', 'aria-label': words.actionsFor(n) }, [
            item('show', 'receipt_long', words.bookings.show),
            item('rename', 'edit', words.rename.action),
            ...(credit ? [] : [item('remind', 'notifications', remind), item('letter', 'description', words.letter.action)]),
            item('hide', 'visibility_off', hide, row.manual ? words.manual.removeHint : words.dismissHint),
          ], { key: `menu:${k}` }),
        ]
      : []),
  ]);

  const act = (what: string, label: string, cls = ''): PageNode =>
    el('button', { class: `g-button${cls ? ` ${cls}` : ''}` }, [label], { key: `${what}:${k}`, on: ['click'] });

  const detail: PageNode[] = open
    ? [
        el('p', { class: 'ct-detail-line' }, [
          el('span', { class: 'ct-narrow' }, [`${row.category} \u00b7 `]),
          words.since(row.count, fmtDay(row.first, view.look)),
          ...(row.directDebit ? [` \u00b7 ${words.byDirectDebit}`] : []),
          ...(row.variable ? [` \u00b7 ${words.varies}`] : []),
          ...(row.account ? [el('span', { class: 'ct-narrow' }, [` \u00b7 ${row.account}`])] : []),
          ...(price
            ? [' \u00b7 ', ...words.before(money(ink, price.before, row.currency)), ...(price.by > 0 ? [' \u00b7 ', ...words.perYearMore(money(ink, price.perYear, row.currency))] : [])]
            : rose && rose.before != null
              ? [' \u00b7 ', ...words.before(money(ink, Math.abs(rose.before), row.currency))]
              : []),
        ]),
        // What a dispute or a blocked Lastschrift at the bank asks for.
        ...(row.creditorId || row.mandate
          ? [el('dl', { class: 'ct-ids' }, [
              ...(row.creditorId ? [el('div', {}, [el('dt', {}, [words.creditorId]), el('dd', {}, [row.creditorId])])] : []),
              ...(row.mandate ? [el('div', {}, [el('dt', {}, [words.mandate]), el('dd', {}, [row.mandate])])] : []),
            ])]
          : []),
        el('ol', { class: 'ct-bookings' }, row.bookings.slice(0, 6).map((b) => el('li', {}, [
          el('span', { class: 'ct-bookings-day' }, [fmtDay(b.day, view.look)]),
          el('span', { class: 'ct-bookings-what' }, [
            // A booking filed under another category than the contract says so.
            ...(b.category ? [el('span', { class: 'ct-bookings-cat' }, [...(b.icon ? [symbol(b.icon)] : []), b.category])] : []),
            money(ink, b.amount, b.currency, { signed: true, credit: true }),
          ]),
        ]))),
        el('div', { class: 'ct-actions' }, [
          act('show', words.bookings.show),
          // Narrow there is no menu: renaming and the reminder are offered here.
          act('rename', words.rename.action, 'ct-narrow'),
          ...(credit ? [] : [act('remind', remind, 'ct-narrow'), act('letter', words.letter.action)]),
          act('hide', hide, 'g-button--tertiary'),
        ]),
      ]
    : [];

  return el('li', {}, [
    el('div', { class: 'g-band ct-line' }, [button, more]),
    el('div', { class: 'g-band ct-detail', hidden: !open }, detail, { key: `detail:${k}` }),
  ], { key: `item:${k}` });
}

/** A contract the user set aside, with the way back. */
function hiddenRow(row: HostContractRow, view: View): PageNode {
  const { words } = view;
  const k = view.keyOf('row', row.id);
  const n = nameOf(row, words);
  return el('li', { class: 'ct-hidden' }, [
    el('span', { class: 'g-avatar g-avatar--sm', 'aria-hidden': true }, [row.initials]),
    el('span', { class: 'g-grow' }, [
      el('span', { class: 'ct-hidden-name' }, [n]),
      // The amount first: a narrow screen then cuts the rhythm's word, never the figure.
      el('span', { class: 'ct-sub' }, [money(view, row.amount, row.currency, { signed: true }), ` \u00b7 ${row.rhythm}`]),
    ]),
    // The button's name begins with what it shows, and then says which contract.
    el('button', { class: 'g-button g-button--tertiary g-button--xs' }, [symbol('undo'), words.restore, sr(words.restoreWhich(n))], { key: `restore:${k}`, on: ['click'] }),
  ], { key: `item:${k}` });
}

/** A titled group of rows. */
function group(view: View, list: HostContractList, key: string, title: string, sub: PageNode[], rows: HostContractRow[], next?: string): PageNode {
  return el('section', { 'aria-labelledby': key }, [
    el('div', { class: 'g-head' }, [
      el('div', {}, [el('h3', { class: 'g-head-title' }, [title], { key }), ...(sub.length ? [el('p', { class: 'g-head-sub' }, sub)] : [])]),
    ]),
    columns(view, next),
    el('ul', { class: 'ct-rows' }, rows.map((row) => contractRow(row, list, view))),
  ]);
}

/** A figure of the summary: what it is, the figure with "ca." or "mind." before it, and what it rests on. */
function figure(view: View, label: string, sub: string, value: PageNode | null, opts: { prefix?: string; wide?: boolean } = {}): PageNode {
  return el('div', { class: `ct-figure${opts.wide ? ' ct-figure--wide' : ''}` }, [
    el('dt', {}, [label]),
    el('dd', { class: 'ct-figure-value' }, value
      ? [el('span', { class: 'ct-prefix' }, [opts.prefix ?? view.words.approx]), value]
      : [el('span', { class: 'ct-figure-none' }, [view.words.noneRecognised])]),
    el('dd', { class: 'ct-figure-sub' }, [sub]),
  ]);
}

/** Accounts that failed: no sum is shown without them, and it says which and why. */
function failedNotice(failed: HostContractAccount[], view: View): PageNode {
  const { words } = view;
  return el('div', { class: 'g-alert g-alert--error' }, [
    el('div', { class: 'g-grow' }, [
      el('p', { class: 'g-strong' }, [`${words.fetchFailed}: ${namesList(failed.map((a) => a.label), view.look)}`]),
      el('p', {}, [[failed[0].error, words.failedHint(failed.length)].filter(Boolean).join(' ')]),
      el('div', { class: 'ct-failed-actions' }, failed.filter((a) => a.load).map((a) =>
        el('button', { class: 'g-button g-button--xs' }, [failed.length === 1 ? words.retry : words.reloadAccount(a.label)], { key: `retry:${view.keyOf('account', a.id)}`, on: ['click'] }))),
    ]),
  ]);
}

/**
 * Which accounts the contracts were read from, each with its own days, and
 * which were not, with the way to add them or a year of them. Loading
 * another account here only adds its bookings.
 */
function accountList(rows: HostContractAccount[], view: View): PageNode[] {
  const { words } = view;
  if (!rows.length) return [];
  let asks = false;
  const items = rows.map((a) => {
    const k = view.keyOf('account', a.id);
    const load = a.status === 'missing' && !!a.load;
    const year = a.status === 'included' && a.short && !!a.loadYear;
    asks ||= load || year;
    const info = a.status === 'included'
      // Fewer days of history than were asked for: the bank sent less, or the account is newer.
      ? dots([fmtRange(a.from, a.to, view.look), a.thin && words.historyDays(a.days)])
      : [a.status === 'loading' ? words.loading : a.status === 'missing' ? words.notIncluded : a.status === 'unsupported' ? words.noFints : ''];
    return el('li', { class: 'ct-account' }, [
      el('span', { class: 'ct-account-name' }, [a.label]),
      el('span', { class: 'ct-account-info' }, info),
      ...(load ? [el('button', { class: 'g-button g-button--tertiary g-button--xs' }, [words.bookings.load, sr(` ${words.forAccount(a.label)}`)], { key: `load:${k}`, on: ['click'] })] : []),
      ...(year ? [el('button', { class: 'g-button g-button--tertiary g-button--xs' }, [words.loadYear, sr(` ${words.forAccount(a.label)}`)], { key: `year:${k}`, on: ['click'] })] : []),
    ], { key: `account:${k}` });
  });
  return [el('div', { class: 'ct-accounts' }, [
    el('h4', {}, [words.accounts]),
    el('ul', {}, items),
    // Said once, under the buttons that may ask the bank for an approval.
    ...(asks ? [el('p', { class: 'ct-note' }, [words.mayNeedApproval])] : []),
  ])];
}

/**
 * Too little history for the slower rhythms: which account, and the one
 * button that loads more. Only where the coverage list names no accounts;
 * there each short one offers its own year. It is drawn in two places, of
 * which a width shows one, so `which` tells their keys apart.
 */
function historyNotice(list: HostContractList, view: View, which: 'a' | 'b'): PageNode[] {
  const { words } = view;
  const short = list.accounts.filter((a) => a.status === 'included' && a.short);
  if (!short.length) return [];
  // "GiroKomfort und Visa Classic reichen 91 Tage zurück" when they agree.
  const same = short.every((a) => a.days === short[0].days);
  const reach = same
    ? words.reach(namesList(short.map((a) => a.label), view.look), short.length !== 1, short[0].days)
    : short.map((a) => words.reach(a.label, false, a.days)).join(', ');
  const active = short.find((a) => a.active && a.loadYear);
  return [
    el('p', {}, [`${reach}.`]),
    ...(active
      ? [el('div', { class: 'ct-notice-load' }, [
          el('button', { class: 'g-button g-button--xs' }, [words.loadYearLong], { key: `history:${which}`, on: ['click'] }),
          el('span', {}, [words.mayNeedApproval]),
        ])]
      : []),
  ];
}

/** Nothing loaded at all: why, and the way to change it. */
function noBasis(list: HostContractList, view: View): PageNode[] {
  const { words } = view;
  const own = list.accounts.find((a) => a.active);
  if (own?.status === 'failed') {
    return [el('section', { class: 'ct-empty', 'aria-label': words.label, role: 'alert' }, [
      el('p', { class: 'ct-empty-title' }, [words.fetchFailed]),
      el('p', { class: 'ct-empty-text' }, [[own.error, words.cannotRecognise].filter(Boolean).join(' ')]),
      ...(own.load ? [el('div', { class: 'ct-empty-action' }, [el('button', { class: 'g-button g-button--xs' }, [words.retry], { key: 'basis', on: ['click'] })])] : []),
    ])];
  }
  const can = !!own?.load;
  return [el('section', { class: 'ct-empty', 'aria-label': words.label }, [
    el('p', { class: 'ct-empty-title' }, [words.notLoaded]),
    el('p', { class: 'ct-empty-text' }, [can && own ? `${words.howItWorks} ${words.loadHint(own.label)}` : words.howItWorks]),
    ...(can ? [el('div', { class: 'ct-empty-action' }, [el('button', { class: 'g-button g-button--primary g-button--xs' }, [words.bookings.load], { key: 'basis', on: ['click'] })])] : []),
  ])];
}

/** One of the two lists at the end: a row that opens it, and under it what it holds. */
function disclosure(view: View, which: 'ended' | 'hidden', title: string, open: boolean, content: PageNode[]): PageNode {
  return el('div', { class: 'ct-disclosure' }, [
    el('button', { class: 'g-rowbutton', 'aria-expanded': open, 'aria-controls': `list:${which}` }, [
      el('span', { class: 'g-grow g-strong' }, [title]),
      el('span', { class: 'ct-disclosure-note ct-sm' }, [view.words.notInTotals]),
      symbol('expand_more', 'g-chev'),
    ], { key: `open:${which}`, on: ['click'] }),
    el('div', { hidden: !open }, open ? content : [], { key: `list:${which}` }),
  ]);
}

/** The one line that stands while nothing can be listed. */
const quiet = (text: string, error = false): PageNode[] => [el('p', { class: error ? 'g-error' : 'ct-status', role: 'status' }, [text])];

export function draw(view: View): PageDrawing {
  const { words, list } = view;
  if (!list) return { styles: STYLES, body: quiet(view.unread ? words.notRead : words.recognising, view.unread) };
  if (list.loading) return { styles: STYLES, body: quiet(words.recognising) };
  if (!list.basis) return { styles: STYLES, body: noBasis(list, view) };

  const ink: Ink = view;
  const { basis, totals, income, groups, ended, hidden } = list;
  const expense = expenses(list);
  const live = income.length + expense.length;
  const coverage = coverageRows(list.accounts);
  // Where the coverage list names the accounts, each short one offers its own year.
  const notice = basis.short && coverage.length === 0 && historyNotice(list, view, 'a').length > 0;
  const range = fmtRange(basis.from, basis.to, view.look);

  const housing = groups.find((g) => g.id === 'housing');
  const rest = groups.filter((g) => g.id !== 'housing');
  const restMonthly = Math.round(rest.reduce((sum, g) => sum + g.perMonth * 100, 0)) / 100;
  const restCount = rest.reduce((n, g) => n + g.rows.length, 0);
  const failed = list.accounts.filter((a) => a.status === 'failed');
  // Rent and energy apart from everything else, when there is both.
  const split = !!housing && rest.length > 0;
  const sum = (value: number, currency: string) => money(ink, value, currency, { round: true });

  const figures = el('dl', { class: `ct-figures${split ? ' ct-figures--split' : ''}` }, [
    ...(split && housing
      ? [
          figure(view, housing.label, words.perMonthWith(words.count.contracts(housing.rows.length)), sum(housing.perMonth, list.currency)),
          figure(view, words.subscriptions, words.perMonthWith(words.count.contracts(restCount)), sum(restMonthly, list.currency)),
        ]
      : [figure(view, words.fixedCosts, words.perMonthWith(words.count.contracts(expense.length)), sum(totals.perMonthExpense, list.currency))]),
    figure(
      view,
      words.incoming,
      income.length ? words.perMonthWith(words.count.regularIncoming(income.length)) : words.inLoadedHistory,
      income.length ? sum(totals.perMonthIncome, list.currency) : null,
    ),
    figure(
      view,
      words.fixedPerYear,
      list.unseen ? words.unseenPayments(list.unseen) : words.projected,
      sum(totals.perYearExpense, list.currency),
      { prefix: list.unseen ? words.atLeast : words.approx, wide: !split },
    ),
  ]);

  const left = dots([basis.bookings > 0 && words.excluded, list.otherCurrency > 0 && words.otherCurrency(list.otherCurrency)]);
  const summary = el('section', { 'aria-labelledby': 'summary' }, [
    el('h3', { class: 'g-sr' }, [words.summary], { key: 'summary' }),
    // A sum without a failed account would look complete and is not. With nothing found there is nothing to add up.
    ...(failed.length ? [failedNotice(failed, view)] : live > 0 ? [figures] : []),
    // What the figures leave out, then which accounts they are drawn from.
    ...(left.length ? [el('p', { class: 'ct-basis' }, left)] : []),
    ...accountList(coverage, view),
    ...(notice ? [el('div', { class: 'ct-notice ct-sm' }, historyNotice(list, view, 'a'))] : []),
  ]);

  // No bookings at all is another finding than bookings without a rhythm.
  const empty = live === 0 && !list.incomplete
    ? [el('section', { class: 'ct-empty', 'aria-label': words.noneFound }, basis.bookings === 0
        ? [el('p', { class: 'ct-empty-title' }, [words.bookings.noneInRange]), el('p', { class: 'ct-empty-text' }, [words.noneInRange(range)])]
        : [el('p', { class: 'ct-empty-title' }, [words.noRegular]), el('p', { class: 'ct-empty-text' }, [`${words.noRegularHint(range)}${basis.short ? ` ${words.longerHelps}` : ''}`])])]
    : [];

  const incoming = income.length
    ? [group(
        view, list, 'group:income', words.regularIncome,
        list.incomplete ? [words.count.regularIncoming(income.length)] : words.perMonth(sum(totals.perMonthIncome, list.currency)),
        income, words.columns.nextIncoming,
      )]
    : [];

  // The payments out, grouped as a household reads them, each group with its own sums. While an account failed, no sum.
  const outgoing = groups.map((g) => group(
    view, list, `group:${view.keyOf('group', g.id)}`, g.label,
    dots([!list.incomplete && words.perMonth(sum(g.perMonth, g.currency)), !list.incomplete && words.perYear(sum(g.perYear, g.currency)), words.count.contracts(g.rows.length)]),
    g.rows,
  ));

  // Narrow, the notice follows the lists: above them it would push them off the first screen.
  const late = notice ? historyNotice(list, view, 'b') : [];

  const add = el('section', { 'aria-label': words.manual.add }, [
    el('button', { class: 'g-rowbutton', 'aria-haspopup': 'dialog' }, [
      el('span', { class: 'g-avatar', 'aria-hidden': true }, [symbol('add')]),
      el('span', { class: 'ct-entry' }, [el('span', { class: 'ct-entry-title' }, [words.manual.add]), el('span', { class: 'ct-entry-sub' }, [words.manual.addHint])]),
    ], { key: 'add', on: ['click'] }),
  ]);

  const more = ended.length || hidden.length
    ? [el('section', { 'aria-label': words.moreFound }, [
        ...(ended.length
          ? [disclosure(view, 'ended', words.endedTitle(ended.length), view.open.ended, [
              el('p', { class: 'ct-disclosure-hint' }, [words.endedHint]),
              el('ul', { class: 'ct-rows' }, ended.map((row) => contractRow(row, list, view))),
            ])]
          : []),
        ...(hidden.length
          ? [disclosure(view, 'hidden', words.hiddenTitle(hidden.length), view.open.hidden, [
              ...(list.sessionOnly ? [el('p', { class: 'ct-disclosure-hint' }, [words.sessionOnly])] : []),
              el('ul', { class: 'ct-rows' }, hidden.map((row) => hiddenRow(row, view))),
            ])]
          : []),
      ])]
    : [];

  return {
    styles: STYLES,
    body: [el('div', { class: 'ct-page' }, [
      summary,
      ...empty,
      ...incoming,
      ...outgoing,
      ...(late.length ? [el('section', { class: 'ct-notice ct-sm-not', 'aria-label': words.longerHistory }, late)] : []),
      add,
      ...more,
    ])],
  };
}
