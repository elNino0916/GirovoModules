// Girovo's Prognose module: where the balance of the account on view is
// heading by the month's end, the day it may slip below zero or past the
// Dispo, and what is due until then.
//
// It fills a place in Zahlungen with a tile of its own (host.ts
// "tile.payments"). Girovo's kernel runs this script in a worker behind a
// wall: it opens no file and reaches no network. Girovo works the forecast
// out and hands it over (host.ts "girovo.forecast"); this module describes
// the tile, and Girovo draws it. Nothing on the tile can be pressed, so the
// module asks for nothing that takes a press.

import { fail, type ModuleContext } from './girovo.ts';
import { HOST_FORECAST, HOST_PAGE, TILE_PAYMENTS, type HostForecast, type Look } from './host.ts';
import { draw } from './page.ts';
import { textsFor } from './texts.ts';

type Open = {
  look: Look;
  /** What Girovo answered last; null until it has. */
  forecast: HostForecast | null;
};

/** What Girovo says when it answers nothing because the tile is gone or nobody is signed in: no failure. */
const QUIET = new Set(['girovo.no-press', 'girovo.busy', 'girovo.page.not-open', 'girovo.signed-out']);
const codeOf = (err: unknown): string => (err as { code?: string } | null)?.code ?? '';

type Loose = Record<string, unknown> | null | undefined;
const isDay = (value: unknown): boolean => typeof (value as Loose)?.day === 'string' && typeof (value as Loose)?.balance === 'number';
const isDue = (value: unknown): boolean => typeof (value as Loose)?.day === 'string' && typeof (value as Loose)?.amount === 'number' && typeof (value as Loose)?.name === 'string';

/** Girovo's answer as the tile can draw it. One that is no forecast at all is none: the tile then shows nothing. */
function known(answer: unknown): HostForecast {
  const f = answer as Loose;
  const account = typeof f?.account === 'string' ? f.account : '';
  if (f?.state === 'stale') return { state: 'stale', account };
  if (f?.state !== 'ready') return { state: 'none', account };
  const whole = typeof f.today === 'string' && typeof f.until === 'string' && typeof f.end === 'number' && isDay(f.low)
    && Array.isArray(f.days) && f.days.every(isDay) && Array.isArray(f.due) && f.due.every(isDue)
    && typeof f.basis === 'object' && !!f.basis && (f.breach == null || isDay(f.breach));
  return whole ? ({ ...f, account, currency: typeof f.currency === 'string' ? f.currency : '' } as HostForecast) : { state: 'none', account };
}

export function activate(ctx: ModuleContext): void {
  let page: Open | null = null;
  /** Counts the tiles opened: an answer that comes after its tile closed is dropped. */
  let run = 0;
  /** Counts the readings: of two that are on their way, only the newer one's answer is kept. */
  let reading = 0;

  const ask = <T>(contract: string, method: string, input?: unknown) => ctx.host.ask<T>(contract, method, input);

  /** Draws what is held. A drawing Girovo does not take because the tile is gone is no failure. */
  const show = (p: Open) =>
    ask(HOST_PAGE, 'draw', draw({ look: p.look, words: textsFor(p.look.lang), forecast: p.forecast })).catch((err) => {
      if (!QUIET.has(codeOf(err))) throw err;
    });

  /** Asks Girovo where the balance is heading. Says whether there is something new to draw. */
  async function read(p: Open, mine: number): Promise<boolean> {
    reading += 1;
    const turn = reading;
    try {
      const answer = await ask<unknown>(HOST_FORECAST, 'monthEnd');
      if (mine !== run || turn !== reading) return false;
      p.forecast = known(answer);
      return true;
    } catch (err) {
      // What was read before stays. Without it the tile shows nothing.
      if (mine === run && !QUIET.has(codeOf(err))) ctx.log('warn', `the forecast could not be read: ${codeOf(err) || 'unknown'}`);
      return false;
    }
  }

  ctx.provide(`${TILE_PAYMENTS}@1.0.0`, {
    async open(input: { look: Look }) {
      if (!input?.look || typeof input.look.lang !== 'string') fail('tile.payments.bad-input', 'open takes the look');
      run += 1;
      const mine = run;
      const p: Open = { look: input.look, forecast: null };
      page = p;
      await read(p, mine);
      // Drawn either way: with nothing to show the place takes no room.
      if (mine === run) await show(p);
    },
    /** Nothing on the tile can be pressed, and it has nothing open that Escape would close. */
    async event() {},
    async changed(input: { what: 'look'; look: Look } | { what: 'data' } | { what: string }) {
      const p = page;
      if (!p) return;
      const mine = run;
      if (input?.what === 'look') {
        const look = (input as { look?: Look }).look;
        if (!look || typeof look.lang !== 'string') return;
        p.look = look;
      } else if (input?.what === 'data') {
        if (!(await read(p, mine))) return;
      } else return;
      if (mine === run && page === p) await show(p);
    },
    async close() {
      run += 1;
      page = null;
    },
  } as never);
}
