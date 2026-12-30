// The small parts both drawings are made of (page.ts, layer.ts): an element,
// a glyph, a text for screen readers only, an amount.

import { fmtMoney, fmtRound } from './format.ts';
import type { Look, PageNode } from './host.ts';
import type { Texts } from './texts.ts';

export type Attrs = Record<string, string | number | boolean>;
export type More = { key?: string; on?: ('click' | 'change' | 'input')[] };

export const el = (tag: string, attrs: Attrs = {}, children: PageNode[] = [], more: More = {}): PageNode => ({ tag, attrs, children, ...more });

/** A glyph of Girovo's icon face. It says nothing: what it stands beside does. */
export const symbol = (name: string, cls = ''): PageNode => el('span', { class: `g-symbol${cls ? ` ${cls}` : ''}`, 'aria-hidden': true }, [name]);

/** A text only a screen reader gets. */
export const sr = (text: string): PageNode => el('span', { class: 'g-sr' }, [text]);

/** Parts with a dot between them; what is false or empty is left out. */
export function dots(items: (PageNode[] | string | false | null | undefined)[]): PageNode[] {
  const out: PageNode[] = [];
  for (const item of items) {
    if (!item || item.length === 0) continue;
    if (out.length) out.push(' \u00b7 ');
    if (typeof item === 'string') out.push(item);
    else out.push(...item);
  }
  return out;
}

/** The language and the look a figure is written in. */
export type Ink = { look: Look; words: Texts };

/**
 * An amount as an element of its own. Hidden, it is dots to look at and a
 * word to hear, and the figure is not in the drawing. `credit` colours
 * money in; `round` writes an estimate in whole units.
 */
export function money(ink: Ink, value: number, currency: string, opts: { signed?: boolean; credit?: boolean; round?: boolean } = {}): PageNode {
  const text = opts.round ? fmtRound(value, currency, ink.look, opts.signed) : fmtMoney(value, currency, ink.look, opts.signed);
  if (ink.look.veiled) return el('span', { class: 'ct-amount', role: 'img', 'aria-label': ink.words.amountHidden }, [text]);
  const green = !!opts.credit && Math.round(value * 100) > 0;
  return el('span', { class: `ct-amount${green ? ' ct-credit' : ''}` }, [text]);
}
