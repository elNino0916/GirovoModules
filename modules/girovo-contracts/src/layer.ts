// The module's dialogs, one at a time, drawn into the layer Girovo opens
// over the view (host.ts "layer"). Girovo brings the title row and the close
// button, the module the content and the buttons at the foot.
//
// Keys, all their own so none meets one of the view's:
//
//   f:name f:by f:number f:end f:query f:rhythm   the fields
//   lead:7 lead:14 lead:30                        how long before the reminder comes
//   pick:<k>                                      a booking to make a contract from
//   x:cancel x:save x:reset x:remove x:other      the buttons at the foot
//   x:copy x:print x:mail x:close                 the letter's ways out

import { fmtDay } from './format.ts';
import type { HostContractCandidate, HostContractRow, LayerAsk, Look, PageDrawing, PageNode } from './host.ts';
import { el, money, symbol, type Ink } from './nodes.ts';
import { STYLES } from './styles.ts';
import type { Texts } from './texts.ts';

/** The longest name a contract takes. */
export const NAME_MAX = 70;
/** How many days before its day a reminder can come. */
export const LEADS = [7, 14, 30] as const;

export type Preview = { name: string; rhythm: string; rhythms: { id: string; label: string }[]; guessed: boolean; count: number; first: string };

export type Dialog =
  | { kind: 'rename'; row: HostContractRow; draft: string }
  | { kind: 'reminder'; row: HostContractRow; by: string; lead: number; error: '' | 'missing' | 'past'; touched: boolean }
  | { kind: 'letter'; row: HostContractRow; number: string; end: string; text: string; copied: boolean }
  | { kind: 'pick'; query: string; candidates: HostContractCandidate[] }
  | { kind: 'details'; booking: HostContractCandidate; preview: Preview | null; unread: boolean; name: string; rhythm: string };

export type LayerView = {
  look: Look;
  words: Texts;
  /** Today as Girovo counts it, yyyy-mm-dd. */
  today: string;
  /** The short name a booking has in the layer's keys. */
  keyOf: (id: string) => string;
};

const nameOf = (row: HostContractRow, words: Texts): string => row.name || words.noName;

/** The name the bank gives a contract: what stands there when the user has none of their own. */
export const bankName = (row: HostContractRow, words: Texts): string => row.bankName || (row.ownName ? '' : row.name) || words.noName;

/**
 * Something is typed in the dialog that a press beside it would throw away:
 * a reminder that was changed, a letter with a field filled in.
 */
export const held = (dialog: Dialog): boolean => (dialog.kind === 'reminder' ? dialog.touched : dialog.kind === 'letter' ? !!dialog.number || !!dialog.end : false);

/** The title row Girovo draws for a dialog. */
export function layerAsk(dialog: Dialog, words: Texts): LayerAsk {
  if (dialog.kind === 'rename') return { title: words.rename.title, description: words.rename.description(bankName(dialog.row, words)), size: 'sm' };
  if (dialog.kind === 'reminder') return { title: words.reminder.title, description: words.reminder.description(nameOf(dialog.row, words)), size: 'sm' };
  if (dialog.kind === 'letter') return { title: words.letter.title, description: words.letter.description(nameOf(dialog.row, words)), size: 'md' };
  if (dialog.kind === 'pick') return { title: words.manual.pickTitle, description: words.manual.pickIntro, size: 'md' };
  return { title: words.manual.title, size: 'md' };
}

const button = (key: string, label: PageNode[], cls = '', attrs: Record<string, string | boolean> = {}): PageNode =>
  el('button', { class: `g-button${cls ? ` ${cls}` : ''}`, ...attrs }, label, { key, on: ['click'] });

/** A field with its name above it and a line under it: a hint, or what is wrong. */
function field(key: string, label: string, input: Record<string, string | number | boolean>, note?: { text: string; error?: boolean }): PageNode {
  return el('div', { class: 'g-field' }, [
    el('label', { class: 'g-label', for: key }, [label]),
    el('input', { class: 'g-input', ...input, ...(note ? { 'aria-describedby': `${key}:note` } : {}), ...(note?.error ? { 'aria-invalid': true } : {}) }, [], { key, on: ['input', 'change'] }),
    ...(note ? [el('p', { class: `ct-hint${note.error ? ' ct-hint--error' : ''}`, ...(note.error ? { role: 'alert' } : {}) }, [note.text], { key: `${key}:note` })] : []),
  ]);
}

/** A booking as a line: who, when, how much. */
function bookingLine(booking: HostContractCandidate, view: LayerView): PageNode[] {
  const ink: Ink = view;
  return [
    el('span', { class: 'g-grow' }, [
      el('span', { class: 'ct-pick-name' }, [booking.name || view.words.noName]),
      el('span', { class: 'ct-pick-day' }, [fmtDay(booking.day, view.look)]),
    ]),
    el('span', { class: 'ct-pick-amount' }, [money(ink, booking.amount, booking.currency, { signed: true, credit: true })]),
  ];
}

function rename(dialog: Extract<Dialog, { kind: 'rename' }>, view: LayerView): Pick<PageDrawing, 'body' | 'foot'> {
  const { words } = view;
  return {
    body: [field('f:name', words.rename.label, { value: dialog.draft, maxlength: NAME_MAX, placeholder: bankName(dialog.row, words) })],
    foot: [
      // Left empty, the bank's name comes back: the button says so where there is a name to take away.
      ...(dialog.row.ownName ? [button('x:reset', [words.rename.reset], 'g-button--tertiary ct-first')] : []),
      button('x:cancel', [words.cancel]),
      button('x:save', [words.save], 'g-button--primary'),
    ],
  };
}

function reminder(dialog: Extract<Dialog, { kind: 'reminder' }>, view: LayerView): Pick<PageDrawing, 'body' | 'foot'> {
  const words = view.words.reminder;
  const leads: Record<number, string> = { 7: words.leads.week, 14: words.leads.twoWeeks, 30: words.leads.month };
  return {
    body: [
      field('f:by', words.by, { type: 'date', min: view.today, value: dialog.by }, dialog.error ? { text: words[dialog.error], error: true } : { text: words.byHint }),
      el('p', { class: 'ct-lead', 'aria-hidden': true }, [words.lead]),
      el('div', { class: 'g-segmented', role: 'group', 'aria-label': words.lead }, LEADS.map((lead) =>
        el('button', { 'aria-pressed': dialog.lead === lead }, [leads[lead]], { key: `lead:${lead}`, on: ['click'] }))),
      el('p', { class: 'ct-hint g-mt-5' }, [words.notify]),
    ],
    foot: [
      ...(dialog.row.reminder ? [button('x:remove', [words.remove], 'g-button--tertiary ct-first')] : []),
      button('x:cancel', [view.words.cancel]),
      button('x:save', [words.save], 'g-button--primary'),
    ],
  };
}

function letter(dialog: Extract<Dialog, { kind: 'letter' }>, view: LayerView): Pick<PageDrawing, 'body' | 'foot'> {
  const words = view.words.letter;
  // What Girovo cannot fill stands in square brackets, and is marked.
  const parts = dialog.text.split(/(\[[^\]\n]+\])/).map((part, i) => (i % 2 ? el('span', { class: 'ct-gap' }, [part]) : part)).filter((part) => part !== '');
  return {
    body: [
      el('div', { class: 'ct-two' }, [
        field('f:number', words.number, { value: dialog.number, maxlength: 60 }, { text: words.numberHint }),
        field('f:end', words.end, { type: 'date', value: dialog.end }, { text: words.endHint }),
      ]),
      el('div', { class: 'ct-letter', role: 'region', 'aria-label': words.preview, tabindex: '0' }, parts, { key: 'preview' }),
      el('p', { class: 'ct-hint g-mt-2' }, [words.fill]),
      el('span', { class: 'g-sr', 'aria-live': 'polite' }, [dialog.copied ? words.copied : '']),
    ],
    foot: [
      button('x:copy', [symbol(dialog.copied ? 'check' : 'content_copy'), dialog.copied ? words.copied : words.copy]),
      button('x:print', [symbol('description'), words.pdf]),
      // The user's own mail program, the address left to them.
      button('x:mail', [symbol('mail'), words.mail]),
      button('x:close', [view.words.close], 'g-button--primary'),
    ],
  };
}

function pick(dialog: Extract<Dialog, { kind: 'pick' }>, view: LayerView): Pick<PageDrawing, 'body' | 'foot'> {
  const words = view.words.manual;
  return {
    body: [
      el('input', { class: 'g-input', type: 'search', 'aria-label': words.search, placeholder: words.search, value: dialog.query }, [], { key: 'f:query', on: ['input'] }),
      dialog.candidates.length
        ? el('ul', { class: 'ct-picks' }, dialog.candidates.map((c) => {
            const k = view.keyOf(c.id);
            return el('li', {}, [el('button', { class: 'ct-pick' }, bookingLine(c, view), { key: `pick:${k}`, on: ['click'] })], { key: `picked:${k}` });
          }), { key: 'picks' })
        : el('p', { class: 'g-small g-mt-3', role: 'status' }, [words.noMatches], { key: 'none' }),
    ],
    foot: [button('x:cancel', [view.words.cancel])],
  };
}

function details(dialog: Extract<Dialog, { kind: 'details' }>, view: LayerView): Pick<PageDrawing, 'body' | 'foot'> {
  const words = view.words.manual;
  const { preview } = dialog;
  return {
    body: [
      // The booking it is made from.
      el('div', { class: 'ct-plate' }, bookingLine(dialog.booking, view)),
      ...(preview
        ? [
            field('f:name', words.name, { value: dialog.name, maxlength: NAME_MAX }),
            el('div', { class: 'g-field' }, [
              el('label', { class: 'g-label', for: 'f:rhythm' }, [words.rhythm]),
              el('select', { class: 'g-select', value: dialog.rhythm, ...(preview.guessed ? { 'aria-describedby': 'f:rhythm:note' } : {}) },
                preview.rhythms.map((r) => el('option', { value: r.id }, [r.label])), { key: 'f:rhythm', on: ['change'] }),
              ...(preview.guessed ? [el('p', { class: 'ct-hint' }, [words.guessed], { key: 'f:rhythm:note' })] : []),
            ]),
            el('p', { class: 'g-small' }, [words.found(preview.count, fmtDay(preview.first, view.look))]),
          ]
        : dialog.unread
          ? [el('p', { class: 'g-error', role: 'alert' }, [view.words.failed])]
          : [el('div', { class: 'g-alert g-alert--info' }, [words.noPayer])]),
    ],
    foot: [
      button('x:other', [words.other], 'g-button--tertiary ct-first'),
      button('x:cancel', [view.words.cancel]),
      ...(preview ? [button('x:save', [words.save], 'g-button--primary')] : []),
    ],
  };
}

/** The open dialog as a drawing for the layer. */
export function drawLayer(dialog: Dialog, view: LayerView): PageDrawing {
  const drawn = dialog.kind === 'rename' ? rename(dialog, view)
    : dialog.kind === 'reminder' ? reminder(dialog, view)
      : dialog.kind === 'letter' ? letter(dialog, view)
        : dialog.kind === 'pick' ? pick(dialog, view)
          : details(dialog, view);
  return { surface: 'layer', ...(held(dialog) ? { keep: true } : {}), styles: STYLES, ...drawn };
}
