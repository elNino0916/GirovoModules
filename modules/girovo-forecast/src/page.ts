// The tile as the module describes it (host.ts PageDrawing): the figure the
// balance is heading for, the day it may slip below zero or past the Dispo,
// the chart from today to the month's end, and what is due until then.
// Girovo draws it from this description with its own kit of classes ("g-").
//
// Girovo has worked everything out (host.ts HostForecast). Nothing here can
// be pressed: the keys only tell the parts apart from one drawing to the
// next.

import { fmtDayShort, fmtMoney, fmtRound, monthName } from './format.ts';
import type { HostForecast, HostForecastEvent, Look, PageDrawing, PageNode } from './host.ts';
import type { Texts } from './texts.ts';

export type View = {
  look: Look;
  words: Texts;
  /** What Girovo answered; null while it has not, or could not. */
  forecast: HostForecast | null;
};

type Ready = Extract<HostForecast, { state: 'ready' }>;
type Attrs = Record<string, string | number | boolean>;
const el = (tag: string, attrs: Attrs = {}, children: PageNode[] = [], key?: string): PageNode => ({ tag, attrs, children, ...(key ? { key } : {}) });

/** The chart's own measure. It is stretched to the tile's width and stays this tall. */
const W = 520;
const H = 120;

/** The module's own additions to the kit. */
export const STYLES = `
.fc-sub { display: block; overflow: hidden; }
.fc-sub > span { display: flex; flex-wrap: wrap; margin-left: -0.8em; }
.fc-sub > span > span { min-width: 0; }
.fc-sub > span > span::before { content: "·" / ""; display: inline-block; width: 0.8em; text-align: center; }
.fc-figure { display: flex; align-items: baseline; gap: 6px; }
.fc-approx { font-size: 15px; line-height: 20px; color: var(--ink-3); }
.fc-tile { padding-top: 8px; }
.fc-end { font-size: 24px; line-height: 30px; font-weight: 500; }
.fc-end .g-num { font-variant-numeric: normal; }
.fc-neg { color: var(--red); }
.fc-credit { color: var(--green); }
.fc-amount { white-space: nowrap; }
.fc-low { margin-top: 2px; font-size: 13px; line-height: 18px; color: var(--ink-2); }
.fc-warn { margin-top: 12px; }
.fc-note { font-size: 14px; line-height: 20px; color: var(--ink-2); }
.fc-chart { position: relative; height: ${H}px; margin-top: 16px; }
.fc-chart > svg { display: block; width: 100%; height: ${H}px; }
.fc-chart path, .fc-chart line { vector-effect: non-scaling-stroke; }
.fc-dot { position: absolute; width: 8px; height: 8px; margin: -4px 0 0 -4px; border-radius: 9999px; background: var(--emphasis); pointer-events: none; }
.fc-axis { display: flex; justify-content: space-between; margin-top: 4px; font-size: 12px; line-height: 16px; color: var(--ink-2); }
.fc-due-title { margin-top: 20px; font-size: 14px; line-height: 20px; font-weight: 500; color: var(--ink-2); }
.fc-due { margin-top: 4px; }
.fc-due > li { display: grid; grid-template-columns: 56px minmax(0, 1fr) auto; align-items: center; gap: 12px; min-height: 40px; font-size: 14px; line-height: 20px; }
.fc-due-day { color: var(--ink-2); }
.fc-due-name { font-weight: 500; color: var(--ink); }
.fc-due-amount { text-align: right; font-weight: 500; }
.fc-due-approx { margin-right: 4px; font-weight: 400; color: var(--ink-2); }
.fc-basis { margin-top: 12px; font-size: 12.5px; line-height: 17px; color: var(--ink-3); }
.fc-hint { margin-top: 4px; font-size: 12.5px; line-height: 17px; color: var(--ink-3); }
`;

/** A figure. Hidden, it is dots to look at and a word to hear. */
function amount(text: string, view: View, tone = ''): PageNode {
  const cls = `g-num fc-amount${tone}`;
  return view.look.veiled ? el('span', { class: cls, role: 'img', 'aria-label': view.words.amountHidden }, [text]) : el('span', { class: cls }, [text]);
}

/** The tile's name, and under it whose forecast it is. */
function head(view: View, month: string, account: string): PageNode {
  const { words } = view;
  return el('div', { class: 'g-head' }, [
    el('div', {}, [
      el('h2', { class: 'g-head-title' }, [words.title(month)], 'title'),
      // Each part brings its dot, and the one a line begins with is cut off.
      el('p', { class: 'g-head-sub fc-sub' }, [el('span', {}, [account, words.estimate].filter(Boolean).map((part) => el('span', {}, [part])))]),
    ]),
  ]);
}

/**
 * The forecast drawn as Girovo draws an account's course: a staircase line
 * over a flat area, from today to the month's end, the zero line dashed
 * where the balance goes below it, the lowest point marked. Under it what
 * is due, by day. The figures above stay the statement; the chart only
 * shows the shape.
 */
function chart(f: Ready, view: View): { nodes: PageNode[]; rule: string } {
  const { look, words } = view;
  const days = f.days;
  if (days.length < 2 || days.some((d) => !Number.isFinite(d.balance))) return { nodes: [], rule: '' };

  // With the amounts hidden the chart keeps only its shape: no zero line to
  // say whether, and by how much, the balance goes below it.
  const min = Math.min(look.veiled ? Infinity : 0, ...days.map((d) => d.balance));
  const max = Math.max(...days.map((d) => d.balance));
  const span = max - min || 1;
  // Each day is a step of its own width, so the last day's change (the
  // salary on the 30th) is a step and not a stroke at the edge.
  const x = (i: number) => (i / days.length) * W;
  const y = (v: number) => 6 + (1 - (v - min) / span) * (H - 12);
  let line = `M0 ${y(days[0].balance).toFixed(1)}`;
  for (let i = 1; i < days.length; i++) line += `H${x(i).toFixed(1)}V${y(days[i].balance).toFixed(1)}`;
  line += `H${W}`;
  const area = `${line}V${H}H0Z`;
  const lowIndex = days.findIndex((d) => d.day === f.low.day);
  const zero = y(0).toFixed(1);

  const due = (e: HostForecastEvent, i: number) => el('li', {}, [
    el('span', { class: 'fc-due-day g-num' }, [fmtDayShort(e.day, look)]),
    el('span', { class: 'fc-due-name g-truncate' }, [e.name || words.pendingName]),
    el('span', { class: 'fc-due-amount' }, [
      ...(e.approximate ? [el('span', { class: 'fc-due-approx' }, [words.approx])] : []),
      // Money in is green. Hidden, it has no colour that would tell it from money out.
      amount(fmtMoney(e.amount, f.currency, look), view, e.amount > 0 && !look.veiled ? ' fc-credit' : ''),
    ]),
  ], `due:${i}`);

  return {
    nodes: [
      el('div', { class: 'fc-chart' }, [
        el('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': words.chartLabel }, [
          ...(!look.veiled && min < 0 ? [el('line', { x1: 0, x2: W, y1: zero, y2: zero, stroke: 'var(--chart-axis)', 'stroke-dasharray': '3 4' })] : []),
          el('path', { d: area, fill: 'var(--accent)', 'fill-opacity': 0.12 }),
          el('path', { d: line, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2 }),
        ]),
        // The chart is stretched, and a circle in it would be stretched with it: the mark lies over it.
        ...(lowIndex > 0 ? [el('span', { class: 'fc-dot', 'aria-hidden': true }, [], 'dot')] : []),
      ], 'chart'),
      el('div', { class: 'fc-axis g-num' }, [el('span', {}, [fmtDayShort(f.today, look)]), el('span', {}, [fmtDayShort(f.until, look)])], 'axis'),
      ...(f.due.length > 0
        ? [
            el('h3', { class: 'fc-due-title' }, [words.dueToMonthEnd], 'due-title'),
            el('ul', { class: 'fc-due', 'aria-labelledby': 'due-title' }, f.due.map(due), 'due'),
          ]
        : []),
    ],
    // Where the mark lies is the drawing's to say, and an element takes no style of its own: a rule says it.
    rule: lowIndex > 0 ? `.fc-dot { left: ${(((x(lowIndex) + x(lowIndex + 1)) / 2 / W) * 100).toFixed(2)}%; top: ${y(days[lowIndex].balance).toFixed(1)}px; }\n` : '',
  };
}

function ready(f: Ready, view: View): PageDrawing {
  const { look, words } = view;
  const currency = f.currency || 'EUR';
  const round = (v: number) => amount(fmtRound(v, currency, look), view);
  const drawn = chart({ ...f, currency }, view);

  return {
    styles: STYLES + drawn.rule,
    body: [
      el('section', { class: 'fc-tile', 'aria-labelledby': 'title' }, [
        head(view, monthName(f.today, look), f.account),
        el('p', { class: 'fc-figure' }, [
          el('span', { class: 'fc-approx' }, [words.approx]),
          // Hidden, the figure does not say by its colour which side of zero it is on.
          el('span', { class: `fc-end${f.end < 0 && !look.veiled ? ' fc-neg' : ''}` }, [round(f.end)]),
        ], 'figure'),
        ...(f.low.day !== f.until && f.low.balance < f.end
          ? [el('p', { class: 'fc-low g-num' }, words.low(round(f.low.balance), fmtDayShort(f.low.day, look)), 'low')]
          : []),
        ...(f.breach
          // A warning and no error: the neutral plate with the orange glyph, never red. Nothing has gone wrong yet.
          ? [el('div', { class: 'g-alert g-alert--warn fc-warn', role: 'status' }, [
              el('span', {}, (f.breach.line === 'limit' ? words.limit : words.zero)(fmtDayShort(f.breach.day, look), round(f.breach.balance))),
            ], 'warn')]
          : []),
        ...drawn.nodes,
        el('p', { class: 'fc-basis' }, [
          `${words.basis}: `,
          [
            words.balance,
            f.basis.pending > 0 ? words.pending(f.basis.pending) : '',
            f.basis.contracts > 0 ? words.regular(f.basis.contracts) : '',
            f.basis.orders > 0 ? words.orders(f.basis.orders) : '',
            f.basis.usualMonths != null ? words.usual(f.basis.usualMonths) : words.noUsual,
          ].filter(Boolean).join(', '),
        ], 'basis'),
        el('p', { class: 'fc-hint' }, [words.hint], 'hint'),
      ]),
    ],
  };
}

export function draw(view: View): PageDrawing {
  const f = view.forecast;
  // Nothing to project: the place takes no room.
  if (!f || f.state === 'none') return { body: [] };
  if (f.state === 'ready') return ready(f, view);
  // A balance read on another day is no ground to stand on. Girovo names no day then: the month is this moment's.
  return {
    styles: STYLES,
    body: [
      el('section', { class: 'fc-tile', 'aria-labelledby': 'title' }, [
        head(view, monthName(null, view.look), f.account),
        el('p', { class: 'fc-note' }, [view.words.notToday], 'note'),
      ]),
    ],
  };
}
