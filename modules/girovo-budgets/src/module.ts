// Girovo's Budgets module: the monthly budgets per category against the
// month the Analyse shows, and the form that sets them.
//
// It fills a tile among the Analyse's own (host.ts "tile.analysis"). Girovo's
// kernel runs this script in a worker behind a wall: it opens no file and
// reaches no network. Girovo measures the month against the budgets itself
// (girovo.budgets); this module asks for the result, describes its tile, and
// Girovo draws it. The form is a layer of Girovo's with the module's drawing
// in it. A budget is saved, a category's bookings shown and the Analyse
// turned to a month by Girovo, each on a press of the user's.

import { fmtAmountInput, parseBudgetInput, type FieldError } from './format.ts';
import { fail, type ModuleContext } from './girovo.ts';
import {
  HOST_BUDGETS, HOST_PAGE, TILE_ANALYSIS,
  type AnalysisView, type HostBudgetField, type HostBudgets, type LayerAsk, type Look, type PageEvent,
} from './host.ts';
import { drawForm, drawTile } from './page.ts';
import { textsFor } from './texts.ts';

type FormAnswer = { currency: string; max: number; fields: HostBudgetField[]; sessionOnly: boolean };

/** The form while its layer is open: what Girovo said once, and what the user typed since. */
type Form = FormAnswer & {
  /** What each field holds, as it was typed. Seeded once: it is the user's until they save or leave. */
  values: Map<string, string>;
  errors: Map<string, FieldError>;
  /** Girovo is saving: a second press waits for the first. */
  saving: boolean;
  /** What each field held when the form opened. */
  seed: Map<string, string>;
};

type Open = {
  look: Look;
  view: AnalysisView;
  /** The budgets as Girovo measured them; null while they are not read. */
  status: HostBudgets | null;
  form: Form | null;
  /** The layer is asked for and not drawn yet. */
  opening: boolean;
  /** Counts the layers opened and closed: a form that was read for a layer the user closed meanwhile is dropped. */
  layer: number;
  /**
   * Short names for what a key on the page stands for. A category's id is
   * Girovo's or the user's to choose, and a key takes few characters: the
   * page names the category "k3" and this says which one that is.
   */
  short: Map<string, string>;
  long: Map<string, string>;
};

/** What Girovo says when it shows nothing because the user did not press, or something else is in front: no failure. */
const QUIET = new Set(['girovo.no-press', 'girovo.busy', 'girovo.page.not-open', 'girovo.signed-out']);
const codeOf = (err: unknown): string => (err as { code?: string } | null)?.code ?? '';

const WHOLE_RANGE: AnalysisView = { month: null, newest: null, scope: '' };

export function activate(ctx: ModuleContext): void {
  let page: Open | null = null;
  /** Counts the tiles opened: an answer that comes after its tile closed is dropped. */
  let run = 0;
  /** Counts the readings: of two that overlap only the newer one counts. */
  let reads = 0;

  const ask = <T>(contract: string, method: string, input?: unknown) => ctx.host.ask<T>(contract, method, input);
  const toast = (text: string, tone: 'info' | 'success' | 'error' = 'info') => ask(HOST_PAGE, 'toast', { text, tone }).catch(() => {});
  /** A drawing Girovo did not take is noted and nothing else: what was on the page stays. */
  const drawn = (err: unknown) => {
    if (!QUIET.has(codeOf(err))) ctx.log('warn', `a drawing was not taken: ${codeOf(err) || 'unknown'}`);
  };

  /** The short name of a category on the page, the same one every time. */
  const keyOf = (p: Open, id: string): string => {
    let key = p.short.get(id);
    if (!key) {
      key = `k${p.short.size + 1}`;
      p.short.set(id, key);
      p.long.set(key, id);
    }
    return key;
  };

  const showTile = (p: Open) =>
    ask(HOST_PAGE, 'draw', drawTile({ look: p.look, words: textsFor(p.look.lang), scope: p.view.scope, newest: p.view.newest, status: p.status, keyOf: (id) => keyOf(p, id) })).catch(drawn);

  const showForm = (p: Open) => {
    const form = p.form;
    if (!form) return Promise.resolve();
    return ask(HOST_PAGE, 'draw', drawForm({
      look: p.look, words: textsFor(p.look.lang), currency: form.currency, max: form.max, fields: form.fields,
      values: form.values, errors: form.errors, sessionOnly: form.sessionOnly, keyOf: (id) => keyOf(p, id),
      // With something typed, a press beside the form does not close it.
      keep: form.fields.some((f) => (form.values.get(f.id) ?? '').trim() !== (form.seed.get(f.id) ?? '')),
    })).catch(drawn);
  };

  /** Reads the budgets against the month on view. False when a newer reading, or another tile, has taken its place. */
  async function read(p: Open, mine: number): Promise<boolean> {
    reads += 1;
    const turn = reads;
    let status: HostBudgets | null = null;
    let failed: unknown = null;
    try {
      status = await ask<HostBudgets>(HOST_BUDGETS, 'status');
    } catch (err) {
      failed = err;
    }
    if (mine !== run || turn !== reads || page !== p) return false;
    if (failed || !status || !Array.isArray(status.lines)) {
      ctx.log('warn', `the budgets could not be read: ${codeOf(failed) || 'unknown'}`);
      throw failed ?? { code: 'girovo.budgets.bad-answer', message: 'status gave no lines', retry: 'later' };
    }
    p.status = status;
    return true;
  }

  /** Opens the form: Girovo's layer first, on the press that asked for it, and the rows read beside it. */
  async function edit(p: Open, mine: number): Promise<void> {
    if (p.form || p.opening) return;
    const words = textsFor(p.look.lang);
    p.opening = true;
    p.layer += 1;
    const turn = p.layer;
    const still = () => mine === run && page === p && turn === p.layer;
    const opened = ask<{ open: boolean }>(HOST_PAGE, 'layer', { title: words.dialog.title, description: words.dialog.intro, size: 'md' } satisfies LayerAsk);
    const asked = ask<FormAnswer>(HOST_BUDGETS, 'form');
    // Looked at further down, once the layer has answered.
    asked.catch(() => {});
    try {
      try {
        const { open } = await opened;
        if (!open) return;
      } catch (err) {
        if (!QUIET.has(codeOf(err))) void toast(words.notShown, 'error');
        return;
      }
      let answer: FormAnswer;
      try {
        answer = await asked;
        if (!answer || !Array.isArray(answer.fields)) throw { code: 'girovo.budgets.bad-answer' };
      } catch (err) {
        if (!still()) return;
        // Nothing to fill the layer with: it goes again.
        p.layer += 1;
        await ask(HOST_PAGE, 'close', { surface: 'layer' }).catch(() => {});
        if (!QUIET.has(codeOf(err))) void toast(words.notRead, 'error');
        return;
      }
      // The user closed the layer while its rows were read.
      if (!still()) return;
      const seed = new Map(answer.fields.map((f) => [f.id, f.budget > 0 ? fmtAmountInput(f.budget, p.look.lang) : '']));
      p.form = { ...answer, values: new Map(seed), errors: new Map(), saving: false, seed };
      await showForm(p);
    } finally {
      p.opening = false;
    }
  }

  /** Every field read as a budget. With one that is none, nothing is saved and each says what is wrong with it. */
  async function save(p: Open, form: Form): Promise<void> {
    if (form.saving) return;
    const words = textsFor(p.look.lang);
    // No name of a category can be mistaken for something an object has by itself.
    const budgets: Record<string, number> = Object.create(null);
    const found = new Map<string, FieldError>();
    for (const field of form.fields) {
      const typed = parseBudgetInput(form.values.get(field.id) ?? '', p.look.lang, form.max);
      if (typed.error) found.set(field.id, typed.error);
      else if (typed.cents) budgets[field.id] = typed.cents;
    }
    if (found.size > 0) {
      form.errors = found;
      await showForm(p);
      return;
    }
    form.saving = true;
    try {
      // The press on "Speichern" is this one call's.
      const { saved } = await ask<{ saved: boolean }>(HOST_BUDGETS, 'set', { budgets });
      if (!saved) {
        void toast(words.notSaved, 'error');
        return;
      }
    } catch (err) {
      if (!QUIET.has(codeOf(err))) void toast(words.notSaved, 'error');
      return;
    } finally {
      form.saving = false;
    }
    // Saved: the layer has done its part. What the tile shows comes as a change of the data.
    if (page === p && p.form === form) await shut(p);
  }

  /** Closes the form's layer. */
  async function shut(p: Open): Promise<void> {
    p.form = null;
    p.layer += 1;
    await ask(HOST_PAGE, 'close', { surface: 'layer' }).catch(() => {});
  }

  async function event(input: PageEvent): Promise<void> {
    const p = page;
    if (!p || typeof input?.key !== 'string') return;
    const mine = run;
    const [what, short = ''] = input.key.split(':');
    const id = p.long.get(short) ?? '';
    const words = textsFor(p.look.lang);
    const form = p.form;

    if (what === 'edit' && input.type === 'click') {
      await edit(p, mine);
    } else if (what === 'month' && input.type === 'click') {
      // Offered while the whole range is on view.
      if (!p.status || p.status.month || !p.view.newest) return;
      await ask(HOST_BUDGETS, 'showMonth', { month: p.view.newest }).catch((err) => {
        if (!QUIET.has(codeOf(err))) void toast(words.notShown, 'error');
      });
    } else if (what === 'show' && input.type === 'click') {
      if (!p.status?.lines.some((line) => line.id === id)) return;
      await ask(HOST_BUDGETS, 'show', { category: id }).catch((err) => {
        if (!QUIET.has(codeOf(err))) void toast(words.notShown, 'error');
      });
    } else if (what === 'f' && form && (input.type === 'input' || input.type === 'change')) {
      if (!form.fields.some((f) => f.id === id)) return;
      const text = typeof input.value === 'string' ? input.value : '';
      form.values.set(id, text);
      if (input.type === 'input') {
        // Typing takes the field's complaint away; it is looked at again when the user leaves it.
        form.errors.delete(id);
        // Every keystroke is answered with a drawing, also where nothing on the page differs. A field
        // takes the newest drawing's word once its newest keystroke is answered, and an older drawing
        // may have said less than is typed by now: this one says all of it.
        await showForm(p);
        return;
      }
      const typed = parseBudgetInput(text, p.look.lang, form.max);
      if (typed.error) form.errors.set(id, typed.error);
      else form.errors.delete(id);
      // A valid amount is written back the way the language writes it.
      if (typed.cents) form.values.set(id, fmtAmountInput(typed.cents, p.look.lang));
      // Drawn before this event is answered: only then does the field take what the drawing says.
      await showForm(p);
    } else if (what === 'save' && form && input.type === 'click') {
      await save(p, form);
    } else if (what === 'cancel' && form && input.type === 'click') {
      await shut(p);
    }
    // Anything else, Escape included: the tile has nothing open that it would close.
  }

  ctx.provide(`${TILE_ANALYSIS}@1.0.0`, {
    async open(input: { look: Look; view?: AnalysisView }) {
      if (!input?.look || typeof input.look.lang !== 'string') fail('tile.analysis.bad-input', 'open takes the look');
      run += 1;
      const mine = run;
      const p: Open = { look: input.look, view: input.view ?? WHOLE_RANGE, status: null, form: null, opening: false, layer: 0, short: new Map(), long: new Map() };
      page = p;
      // Not read, the tile takes no room: there is nothing it could say.
      const fresh = await read(p, mine).catch(() => mine === run && page === p);
      if (fresh) await showTile(p);
    },
    event: event as never,
    async changed(input: { what: 'look'; look: Look } | { what: 'data' } | { what: 'view'; view: AnalysisView } | { what: 'layer'; open: false }) {
      const p = page;
      if (!p) return;
      const mine = run;
      if (input?.what === 'look' && input.look) {
        p.look = input.look;
        await Promise.all([showTile(p), showForm(p)]);
      } else if (input?.what === 'data') {
        // What was read stays where a new reading fails.
        const fresh = await read(p, mine).catch(() => false);
        if (fresh) await showTile(p);
      } else if (input?.what === 'view' && input.view) {
        p.view = input.view;
        const fresh = await read(p, mine).catch(() => {
          // The lines of another month say nothing about this one.
          if (mine !== run || page !== p) return false;
          p.status = null;
          return true;
        });
        if (fresh) await showTile(p);
      } else if (input?.what === 'layer' && input.open === false) {
        // The user closed the layer: what was typed goes with it.
        p.form = null;
        p.layer += 1;
      }
    },
    async close() {
      run += 1;
      page = null;
    },
  } as never);
}
