// The module as it is shipped: files/module.js, run the way Girovo's kernel
// runs it, a classic script that leaves `girovoModule` behind. Girovo is
// played by a few lines that answer what the module asks.
//
//   node --test module.test.mjs

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(HERE, 'module.json'), 'utf8'));
const plain = (value) => JSON.parse(JSON.stringify(value));

const LOOK = { theme: 'light', lang: 'de', locale: 'de-DE', veiled: false };
const ENGLISH = { theme: 'dark', lang: 'en', locale: 'en-GB', veiled: false };
const MINUS = '\u2212';
const NBSP = '\u00a0';

/** One balance for each day from `from` on. */
const days = (from, balances) => balances.map((balance, i) => ({ day: new Date(Date.parse(`${from}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10), balance }));

// The 12th to the 31st: the rent on the 15th, a little less every day, the salary on the 30th.
const BALANCES = [1790, 1760, 1730, 750, 720, 690, 660, 630, 600, 570, 540, 510, 480, 450, 420, 390, 360, 330, 3127.5, 3097.5];
const READY = {
  state: 'ready',
  account: 'Girokonto',
  currency: 'EUR',
  today: '2026-12-12',
  until: '2026-12-31',
  start: 1840,
  end: 3097.5,
  low: { day: '2026-12-29', balance: 330 },
  breach: null,
  days: days('2026-12-12', BALANCES),
  due: [
    { day: '2026-12-12', amount: -49.99, kind: 'contract', name: 'Stadtwerke Musterstadt', approximate: true },
    { day: '2026-12-15', amount: -950, kind: 'order', name: 'Miete', approximate: false },
    { day: '2026-12-30', amount: 2840, kind: 'contract', name: 'Arbeit GmbH', approximate: false },
    { day: '2026-12-30', amount: -12.5, kind: 'order', name: '', approximate: false },
  ],
  basis: { pending: 1, contracts: 2, orders: 2, usualMonths: 3 },
};
/** The last four days of a month with these balances, the lowest on `low`. */
const short = (balances, low, more = {}) => ({
  ...READY, today: '2026-12-28', days: days('2026-12-28', balances), end: balances.at(-1), low: { day: low, balance: Math.min(...balances) }, due: [], ...more,
});

/** A promise and the hand that settles it: an answer Girovo takes its time with. */
function gate() {
  let open;
  const answer = new Promise((resolve) => (open = resolve));
  return { answer, open };
}

/** The module, started, with a Girovo that answers from `data` and keeps what it was asked. */
function start(data = {}) {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(HERE, 'files', 'module.js'), 'utf8'), context);
  const provided = {};
  const asks = [];
  const logs = [];
  // `slow`: answers still on their way, one for each time the forecast is asked for.
  const girovo = { forecast: READY, slow: [], ...data };
  const answer = async (contract, method) => {
    const refused = girovo.refuse?.[`${contract} ${method}`];
    if (refused) throw { code: refused, message: 'refused', retry: 'later' };
    if (contract === 'girovo.forecast' && method === 'monthEnd') return girovo.slow.length ? girovo.slow.shift() : girovo.forecast;
    if (contract === 'girovo.page' && ['draw', 'toast', 'close', 'layer'].includes(method)) return null;
    throw { code: 'kernel.not-granted', message: `${contract} ${method}`, retry: 'never' };
  };
  const entry = vm.runInContext('girovoModule', context);
  entry.activate({
    self: { id: 'girovo-forecast', version: '0', realm: 'worker' },
    core: { api: '1.4.0' },
    provide: (name, methods) => (provided[name] = methods),
    host: {
      ask: async (contract, method, input) => {
        // Across the wall only plain data travels.
        const sent = input === undefined ? undefined : plain(input);
        asks.push({ contract, method, input: sent });
        return plain(await answer(contract, method, sent));
      },
    },
    files: { read: async () => new ArrayBuffer(0) },
    log: (level, message) => logs.push({ level, message }),
  });
  const page = provided['tile.payments@1.0.0'];
  const of = (contract, method) => asks.filter((a) => a.contract === contract && a.method === method).map((a) => a.input);
  const drawing = () => of('girovo.page', 'draw').at(-1);
  return { provided, page, asks, logs, girovo, of, drawing };
}

/** Opens the tile on a forecast and gives back what was drawn. */
async function drawn(forecast, look = LOOK) {
  const m = start({ forecast });
  await m.page.open({ look });
  return m.drawing();
}

/** Every element of a drawing, in order. */
function elements(nodes, out = []) {
  for (const node of nodes ?? []) {
    if (typeof node === 'string') continue;
    out.push(node);
    elements(node.children, out);
  }
  return out;
}
const text = (node) => (typeof node === 'string' ? node : (node.children ?? []).map(text).join(''));
const said = (drawing) => text({ children: drawing.body });
const byKey = (drawing, key) => elements(drawing.body).find((n) => n.key === key);
const byClass = (nodes, name) => elements(nodes).filter((n) => String(n.attrs?.class ?? '').split(' ').includes(name));
const shapes = (drawing) => byKey(drawing, 'chart').children[0].children;
const dueRows = (drawing) => byKey(drawing, 'due').children.map((li) => li.children.map(text));

// What Girovo draws of a description (the app's lib/kernel/page-clean.ts).
const KEY = /^[A-Za-z0-9_.:-]{1,120}$/;
const HTML = new Set(['div', 'span', 'p', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'section', 'header', 'footer', 'label', 'button', 'input', 'select', 'option', 'strong', 'em', 'small', 'hr', 'br', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'dl', 'dt', 'dd', 'fieldset', 'legend']);
const SVG = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'text', 'tspan', 'title']);
const SVG_ATTRS = new Set(['viewBox', 'width', 'height', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'points', 'transform', 'fill-rule', 'clip-rule', 'opacity', 'fill-opacity', 'stroke-opacity', 'text-anchor', 'dominant-baseline', 'font-size', 'font-weight', 'preserveAspectRatio']);
const GLOBAL = new Set(['class', 'role', 'title', 'hidden', 'lang', 'dir', 'tabindex']);

/** Holds a drawing to Girovo's list: nothing in it would be left out, and nothing in it leads anywhere. */
function held(drawing) {
  assert.ok(!('foot' in drawing), 'a place drawn in line has no foot');
  const keys = [];
  const walk = (nodes, inSvg) => {
    for (const n of nodes ?? []) {
      if (typeof n === 'string') continue;
      const svg = inSvg || n.tag === 'svg';
      assert.ok(inSvg ? SVG.has(n.tag) : HTML.has(n.tag) || n.tag === 'svg', n.tag);
      if (n.key !== undefined) keys.push(n.key);
      assert.ok(!n.on, 'nothing on the tile reports back');
      for (const [name, value] of Object.entries(n.attrs ?? {})) {
        if (/^aria-[a-z]{2,20}$/.test(name)) continue;
        assert.ok(svg ? SVG_ATTRS.has(name) || name === 'class' || name === 'role' : GLOBAL.has(name), `${n.tag} ${name}`);
        if (svg && (name === 'fill' || name === 'stroke')) assert.match(String(value), /^(?:[#a-zA-Z0-9.,%\s-]+|var\(--[a-z0-9-]+\)|currentColor)$/);
        else if (svg && SVG_ATTRS.has(name)) assert.match(String(value), /^[-+#a-zA-Z0-9.,%\s]*$/);
      }
      walk(n.children, svg);
    }
  };
  walk(drawing.body, false);
  for (const k of keys) assert.match(k, KEY);
  assert.equal(new Set(keys).size, keys.length);
  // What an element names by key is there.
  for (const n of elements(drawing.body)) for (const ref of ['aria-labelledby', 'aria-describedby']) if (n.attrs?.[ref]) assert.ok(keys.includes(n.attrs[ref]), n.attrs[ref]);
  assert.ok(!/url\(|@import|https?:|expression/.test(drawing.styles ?? ''));
}

test('it offers what its manifest names, asks only for what its manifest names, and reaches for nothing', async () => {
  const m = start();
  assert.deepEqual(Object.keys(m.provided), Object.entries(manifest.provides).map(([name, version]) => `${name}@${version}`));
  assert.deepEqual(Object.keys(m.provided), ['tile.payments@1.0.0']);
  assert.deepEqual(Object.keys(m.page).sort(), ['changed', 'close', 'event', 'open']);
  // Starting up asks Girovo nothing.
  assert.deepEqual(m.asks, []);
  await m.page.open({ look: LOOK });
  await m.page.changed({ what: 'data' });
  const named = Object.keys(manifest.requires.contracts);
  assert.deepEqual([...new Set(m.asks.map((a) => a.contract))].sort(), [...named].sort());
  // The forecast carries the balance and the regular payments: the manifest names exactly those.
  assert.deepEqual(manifest.permissions.data, ['balances', 'contracts']);
  assert.deepEqual(m.of('girovo.forecast', 'monthEnd'), [undefined, undefined]);
  // The script ran in a context with no global at all: no fetch, no storage, no document.
});

test('with nothing to project the place takes no room', async () => {
  const m = start({ forecast: { state: 'none', account: '' } });
  await m.page.open({ look: LOOK });
  assert.deepEqual(m.of('girovo.page', 'draw'), [{ body: [] }]);
  assert.deepEqual(m.logs, []);
  // An answer that is no forecast at all is drawn as none, never half.
  for (const odd of [null, {}, { state: 'ready' }, { ...READY, days: 'many' }, { ...READY, low: null }, { ...READY, due: [{ day: '2026-12-12' }] }]) {
    assert.deepEqual(await drawn(odd), { body: [] });
  }
});

test('a balance that is not today\'s: the title and one line', async () => {
  const d = await drawn({ state: 'stale', account: 'Girokonto' });
  held(d);
  // Girovo names no day here: the month is this moment's.
  const month = new Intl.DateTimeFormat('de-DE', { month: 'long' }).format(new Date());
  const [section] = d.body;
  assert.equal(d.body.length, 1);
  assert.deepEqual([section.tag, section.attrs['aria-labelledby']], ['section', 'title']);
  assert.deepEqual([byKey(d, 'title').tag, text(byKey(d, 'title'))], ['h2', `Kontostand Ende ${month}`]);
  assert.deepEqual(byClass(d.body, 'fc-sub')[0].children[0].children.map(text), ['Girokonto', 'Prognose']);
  assert.equal(text(byKey(d, 'note')), 'Die Prognose braucht den heutigen Kontostand.');
  assert.equal(said(d), `Kontostand Ende ${month}GirokontoPrognoseDie Prognose braucht den heutigen Kontostand.`);
  // No figure, no chart, nothing due.
  for (const key of ['figure', 'low', 'warn', 'chart', 'due', 'basis', 'hint']) assert.equal(byKey(d, key), undefined, key);
  // With one account there is no name to tell it by.
  const one = await drawn({ state: 'stale', account: '' });
  assert.deepEqual(byClass(one.body, 'fc-sub')[0].children[0].children.map(text), ['Prognose']);
});

test('the forecast: the figure, the lowest point, the chart, what is due and what it rests on', async () => {
  const d = await drawn(READY);
  held(d);
  const [section] = d.body;
  assert.deepEqual([d.body.length, section.tag, section.attrs['aria-labelledby']], [1, 'section', 'title']);
  // The parts in their order: head, figure, lowest point, chart, its days, what is due, the basis, the hint.
  assert.deepEqual(section.children.map((n) => n.key ?? n.attrs.class), ['g-head', 'figure', 'low', 'chart', 'axis', 'due-title', 'due', 'basis', 'hint']);

  // The month is the one Girovo counts today in.
  assert.deepEqual([byKey(d, 'title').tag, byKey(d, 'title').attrs.class, text(byKey(d, 'title'))], ['h2', 'g-head-title', 'Kontostand Ende Dezember']);
  assert.deepEqual(byClass(d.body, 'g-head-sub')[0].children[0].children.map(text), ['Girokonto', 'Prognose']);

  // Whole euros after "ca.", and no red while it stays above zero.
  assert.deepEqual(byKey(d, 'figure').children.map(text), ['ca.', `3.098${NBSP}€`]);
  assert.equal(byKey(d, 'figure').children[1].attrs.class, 'fc-end');
  assert.equal(text(byKey(d, 'low')), `Tiefster Stand ca. 330${NBSP}€ am 29.12.`);
  assert.equal(byKey(d, 'warn'), undefined);

  // The chart is a picture with a name, stretched to the tile's width.
  const svg = byKey(d, 'chart').children[0];
  assert.deepEqual(svg.attrs, { viewBox: '0 0 520 120', preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Erwarteter Kontostand bis zum Monatsende' });
  // Above zero all the way: no zero line, the area and the line over it.
  const y = (v) => 6 + (1 - v / 3127.5) * 108;
  let line = `M0 ${y(BALANCES[0]).toFixed(1)}`;
  for (let i = 1; i < BALANCES.length; i++) line += `H${(i * 26).toFixed(1)}V${y(BALANCES[i]).toFixed(1)}`;
  line += 'H520';
  assert.deepEqual(svg.children.map((s) => [s.tag, s.attrs]), [
    ['path', { d: `${line}V120H0Z`, fill: 'var(--accent)', 'fill-opacity': 0.12 }],
    ['path', { d: line, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2 }],
  ]);
  // The lowest point's mark lies over the chart, in the middle of its day's step, and a rule says where.
  const dot = byKey(d, 'dot');
  assert.deepEqual([dot.tag, dot.attrs], ['span', { class: 'fc-dot', 'aria-hidden': true }]);
  assert.ok(d.styles.endsWith(`.fc-dot { left: 87.50%; top: ${y(330).toFixed(1)}px; }\n`));
  assert.match(d.styles, /\.fc-chart path, \.fc-chart line \{ vector-effect: non-scaling-stroke; \}/);
  assert.deepEqual(byKey(d, 'axis').children.map(text), ['12.12.', '31.12.']);

  // What is due, by day: a varying amount after "ca.", money in with its plus and in green, a reserved amount by its own name.
  assert.deepEqual([byKey(d, 'due-title').tag, text(byKey(d, 'due-title'))], ['h3', 'Fällig bis Monatsende']);
  assert.deepEqual(dueRows(d), [
    ['12.12.', 'Stadtwerke Musterstadt', `ca.${MINUS}49,99${NBSP}€`],
    ['15.12.', 'Miete', `${MINUS}950,00${NBSP}€`],
    ['30.12.', 'Arbeit GmbH', `+2.840,00${NBSP}€`],
    ['30.12.', 'Vorgemerkter Umsatz', `${MINUS}12,50${NBSP}€`],
  ]);
  assert.deepEqual(byClass(d.body, 'fc-credit').map(text), [`+2.840,00${NBSP}€`]);

  assert.equal(
    text(byKey(d, 'basis')),
    `Gerechnet aus: Kontostand heute, 1${NBSP}Vorgemerkter Umsatz, 2${NBSP}regelmäßige Zahlungen, 2${NBSP}Aufträge deiner Bank, übliche Ausgaben der letzten 3 Monate`,
  );
  assert.equal(text(byKey(d, 'hint')), 'Nur eine Schätzung. Deine Bank kann anders buchen.');
  // No figure is a picture while amounts are shown.
  assert.deepEqual(elements(d.body).filter((n) => n.tag !== 'svg' && n.attrs?.role === 'img'), []);
});

test('the chart is the built-in one: a step for each day, from zero up, the zero line where the balance goes under it', async () => {
  let d = await drawn(short([100, 50, 0, 200], '2026-12-30'));
  held(d);
  assert.deepEqual(shapes(d).map((s) => s.attrs.d), ['M0 60.0H130.0V87.0H260.0V114.0H390.0V6.0H520V120H0Z', 'M0 60.0H130.0V87.0H260.0V114.0H390.0V6.0H520']);
  assert.ok(d.styles.endsWith('.fc-dot { left: 62.50%; top: 114.0px; }\n'));
  assert.deepEqual(byKey(d, 'axis').children.map(text), ['28.12.', '31.12.']);
  // Nothing due: no heading for it.
  assert.deepEqual([byKey(d, 'due-title'), byKey(d, 'due')], [undefined, undefined]);

  // Below zero: the scale reaches down to it, and zero is a dashed line under the area.
  d = await drawn(short([100, -100, 50, 300], '2026-12-29'));
  held(d);
  assert.deepEqual(shapes(d).map((s) => s.tag), ['line', 'path', 'path']);
  assert.deepEqual(shapes(d)[0].attrs, { x1: 0, x2: 520, y1: '87.0', y2: '87.0', stroke: 'var(--chart-axis)', 'stroke-dasharray': '3 4' });
  assert.equal(shapes(d)[2].attrs.d, 'M0 60.0H130.0V114.0H260.0V73.5H390.0V6.0H520');
  assert.ok(d.styles.endsWith('.fc-dot { left: 37.50%; top: 114.0px; }\n'));

  // The lowest point is today: no mark, and no rule for one.
  d = await drawn(short([100, 150, 200, 250], '2026-12-28'));
  assert.equal(byKey(d, 'dot'), undefined);
  assert.ok(!/\.fc-dot \{ left/.test(d.styles));
  // A course that never moves is drawn as a flat line.
  d = await drawn(short([0, 0, 0, 0], '2026-12-28'));
  assert.equal(shapes(d).at(-1).attrs.d, 'M0 114.0H130.0V114.0H260.0V114.0H390.0V114.0H520');

  // The month's last day has no course to draw, and as in Girovo's own tile the list of what is due goes with the chart.
  d = await drawn({ ...READY, today: '2026-12-31', days: days('2026-12-31', [900]), end: 900, low: { day: '2026-12-31', balance: 900 } });
  held(d);
  assert.deepEqual(d.body[0].children.map((n) => n.key ?? n.attrs.class), ['g-head', 'figure', 'basis', 'hint']);
});

test('below zero the figure is red, and the warning is a status on the neutral plate, never red', async () => {
  const under = short([100, -100, 50, -84.4], '2026-12-29', { breach: { day: '2026-12-29', balance: -100, line: 'zero' } });
  let d = await drawn(under);
  held(d);
  assert.deepEqual(byKey(d, 'figure').children.map(text), ['ca.', `${MINUS}84${NBSP}€`]);
  assert.equal(byKey(d, 'figure').children[1].attrs.class, 'fc-end fc-neg');
  assert.equal(text(byKey(d, 'low')), `Tiefster Stand ca. ${MINUS}100${NBSP}€ am 29.12.`);
  const warn = byKey(d, 'warn');
  assert.deepEqual([warn.tag, warn.attrs], ['div', { class: 'g-alert g-alert--warn fc-warn', role: 'status' }]);
  assert.equal(text(warn), `Am 29.12. könnte das Konto ins Minus gehen (ca. ${MINUS}100${NBSP}€). Dann fallen Dispozinsen an.`);
  assert.deepEqual(elements([warn]).filter((n) => /fc-neg|g-error|g-alert--error/.test(n.attrs?.class ?? '')), []);
  assert.deepEqual(d.body[0].children.map((n) => n.key ?? n.attrs.class), ['g-head', 'figure', 'low', 'warn', 'chart', 'axis', 'basis', 'hint']);

  d = await drawn({ ...under, breach: { day: '2026-12-31', balance: -2084.4, line: 'limit' } });
  assert.equal(text(byKey(d, 'warn')), `Am 31.12. könnte der Dispo nicht reichen (ca. ${MINUS}2.084${NBSP}€). Dann kann eine Zahlung zurückgehen.`);

  // The lowest point is the month's end, or no lower than it: it has no line of its own.
  d = await drawn(short([300, 200, 100, 50], '2026-12-31'));
  assert.equal(byKey(d, 'low'), undefined);
  d = await drawn(short([300, 300, 300, 300], '2026-12-29'));
  assert.equal(byKey(d, 'low'), undefined);
  // A figure that rounds to nothing has no sign.
  d = await drawn(short([300, 200, 100, -0.4], '2026-12-31'));
  assert.equal(text(byKey(d, 'figure').children[1]), `0${NBSP}€`);
});

test('the basis names only what is in the figure', async () => {
  let d = await drawn({ ...READY, basis: { pending: 0, contracts: 1, orders: 0, usualMonths: 1 } });
  assert.equal(text(byKey(d, 'basis')), `Gerechnet aus: Kontostand heute, 1${NBSP}regelmäßige Zahlung, übliche Ausgaben des letzten Monats`);
  d = await drawn({ ...READY, basis: { pending: 2, contracts: 0, orders: 1, usualMonths: null } });
  assert.equal(text(byKey(d, 'basis')), `Gerechnet aus: Kontostand heute, 2${NBSP}Vorgemerkte Umsätze, 1${NBSP}Auftrag deiner Bank, ohne übliche Ausgaben (dafür fehlt ein voller Monat)`);
  // Another currency is written as the language writes it.
  d = await drawn({ ...READY, currency: 'CHF' });
  assert.equal(text(byKey(d, 'figure').children[1]), `3.098${NBSP}CHF`);
  assert.equal(dueRows(d)[1][2], `${MINUS}950,00${NBSP}CHF`);
});

test('with amounts hidden no figure is on the tile, and the chart keeps only its shape', async () => {
  const under = short([300, 250, 200, -400], '2026-12-31', {
    breach: { day: '2026-12-31', balance: -400, line: 'zero' },
    low: { day: '2026-12-30', balance: -777 },
    due: [{ day: '2026-12-31', amount: 2840, kind: 'contract', name: 'Arbeit GmbH', approximate: true }, { day: '2026-12-31', amount: -612.34, kind: 'order', name: 'Miete', approximate: false }],
  });
  const d = await drawn(under, { ...LOOK, veiled: true });
  held(d);
  for (const figure of ['400', '777', '2.840', '612']) assert.ok(!said(d).includes(figure), figure);
  // Every figure is dots to look at and a word to hear.
  const figures = byClass(d.body, 'fc-amount');
  assert.equal(figures.length, 5);
  for (const f of figures) assert.deepEqual([f.attrs.role, f.attrs['aria-label'], text(f)], ['img', 'Betrag ausgeblendet', `\u2022\u2022\u2022\u2022\u2022${NBSP}€`]);
  // No colour says which side of zero a figure is on.
  assert.equal(byKey(d, 'figure').children[1].attrs.class, 'fc-end');
  assert.deepEqual([byClass(d.body, 'fc-neg'), byClass(d.body, 'fc-credit')], [[], []]);
  // "ca." beside the dots is read as it stands, and the warning still warns.
  assert.deepEqual(dueRows(d)[0], ['31.12.', 'Arbeit GmbH', `ca.\u2022\u2022\u2022\u2022\u2022${NBSP}€`]);
  assert.match(text(byKey(d, 'warn')), /^Am 31\.12\. könnte das Konto ins Minus gehen \(ca\. \u2022{5}\u00a0€\)\./);
  // No zero line, and the scale starts at the course's own lowest point.
  assert.deepEqual(shapes(d).map((s) => s.tag), ['path', 'path']);
  const above = await drawn(short([300, 250, 200, 400], '2026-12-30'), { ...LOOK, veiled: true });
  assert.equal(shapes(above)[1].attrs.d, 'M0 60.0H130.0V87.0H260.0V114.0H390.0V6.0H520');
  const shown = await drawn(short([300, 250, 200, 400], '2026-12-30'));
  assert.equal(shapes(shown)[1].attrs.d, 'M0 33.0H130.0V46.5H260.0V60.0H390.0V6.0H520');
  // English puts the mark first, another currency its own.
  const en = await drawn(READY, { ...ENGLISH, veiled: true });
  assert.deepEqual([text(byKey(en, 'figure').children[1]), byClass(en.body, 'fc-amount')[0].attrs['aria-label']], ['€\u2022\u2022\u2022\u2022\u2022', 'Amount hidden']);
  const chf = await drawn({ ...READY, currency: 'CHF' }, { ...LOOK, veiled: true });
  assert.equal(text(byKey(chf, 'figure').children[1]), `\u2022\u2022\u2022\u2022\u2022${NBSP}CHF`);
});

test('English is English', async () => {
  const d = await drawn({ ...READY, breach: { day: '2026-12-29', balance: -330, line: 'limit' } }, ENGLISH);
  held(d);
  assert.equal(text(byKey(d, 'title')), 'Balance at the end of December');
  assert.deepEqual(byClass(d.body, 'fc-sub')[0].children[0].children.map(text), ['Girokonto', 'Forecast']);
  assert.deepEqual(byKey(d, 'figure').children.map(text), ['approx.', '€3,098']);
  assert.equal(text(byKey(d, 'low')), 'Lowest approx. €330 on 29 Dec');
  assert.equal(text(byKey(d, 'warn')), `On 29 Dec the overdraft may not be enough (approx. ${MINUS}€330). A payment could then be returned.`);
  assert.equal(byKey(d, 'chart').children[0].attrs['aria-label'], 'Expected balance to the end of the month');
  assert.deepEqual(byKey(d, 'axis').children.map(text), ['12 Dec', '31 Dec']);
  assert.equal(text(byKey(d, 'due-title')), 'Due by the end of the month');
  assert.deepEqual(dueRows(d), [
    ['12 Dec', 'Stadtwerke Musterstadt', `approx.${MINUS}€49.99`],
    ['15 Dec', 'Miete', `${MINUS}€950.00`],
    ['30 Dec', 'Arbeit GmbH', '+€2,840.00'],
    ['30 Dec', 'Pending transaction', `${MINUS}€12.50`],
  ]);
  assert.equal(text(byKey(d, 'basis')), `Worked out from: today’s balance, 1${NBSP}pending transaction, 2${NBSP}regular payments, 2${NBSP}orders at your bank, usual spending of the last 3 months`);
  assert.equal(text(byKey(d, 'hint')), 'Only an estimate. Your bank may book differently.');
  const zero = await drawn({ ...READY, breach: { day: '2026-12-29', balance: -330, line: 'zero' }, basis: { pending: 1, contracts: 1, orders: 1, usualMonths: null } }, ENGLISH);
  assert.equal(text(byKey(zero, 'warn')), `On 29 Dec the account could go overdrawn (approx. ${MINUS}€330). Overdraft interest then applies.`);
  assert.equal(text(byKey(zero, 'basis')), `Worked out from: today’s balance, 1${NBSP}pending transaction, 1${NBSP}regular payment, 1${NBSP}order at your bank, without usual spending (that needs a full month)`);
  const stale = await drawn({ state: 'stale', account: '' }, ENGLISH);
  assert.equal(said(stale), `Balance at the end of ${new Intl.DateTimeFormat('en-GB', { month: 'long' }).format(new Date())}ForecastThe forecast needs today’s balance.`);
});

test('a change of the look draws anew from what is held, a change of the data reads again', async () => {
  const m = start();
  await m.page.open({ look: LOOK });
  await m.page.changed({ what: 'look', look: { ...LOOK, veiled: true } });
  assert.equal(text(byKey(m.drawing(), 'figure').children[1]), `\u2022\u2022\u2022\u2022\u2022${NBSP}€`);
  await m.page.changed({ what: 'look', look: ENGLISH });
  assert.deepEqual(byKey(m.drawing(), 'figure').children.map(text), ['approx.', '€3,098']);
  // The look alone asks Girovo for nothing but the drawing.
  assert.equal(m.of('girovo.forecast', 'monthEnd').length, 1);
  assert.equal(m.of('girovo.page', 'draw').length, 3);

  // A bank load ended: the balance is another one.
  m.girovo.forecast = { ...READY, end: 2500.2 };
  await m.page.changed({ what: 'data' });
  assert.equal(m.of('girovo.forecast', 'monthEnd').length, 2);
  assert.deepEqual(byKey(m.drawing(), 'figure').children.map(text), ['approx.', '€2,500']);
  // The account on view is one with nothing to project: the tile goes, and comes back with the next.
  m.girovo.forecast = { state: 'none', account: '' };
  await m.page.changed({ what: 'data' });
  assert.deepEqual(m.drawing(), { body: [] });
  m.girovo.forecast = { state: 'stale', account: 'Tagesgeld' };
  await m.page.changed({ what: 'data' });
  assert.match(said(m.drawing()), /TagesgeldForecastThe forecast needs today’s balance\.$/);

  // What the tile has no part in changes nothing, and neither does a look that is none.
  const before = m.asks.length;
  await m.page.changed({ what: 'view', view: { month: '2026-12', newest: '2026-12', scope: '' } });
  await m.page.changed({ what: 'layer', open: false });
  await m.page.changed({ what: 'look' });
  await m.page.changed({});
  await m.page.changed();
  assert.equal(m.asks.length, before);
});

test('nothing on the tile can be pressed: no event asks Girovo for anything', async () => {
  const m = start();
  await m.page.open({ look: LOOK });
  const before = m.asks.length;
  await m.page.event({ key: 'title', type: 'click' });
  await m.page.event({ key: 'due:0', type: 'click' });
  await m.page.event({ key: 'figure', type: 'change', value: '1', checked: true });
  await m.page.event({ key: 'figure', type: 'input', value: '12' });
  await m.page.event({ key: '', type: 'escape' });
  await m.page.event({ key: 'chart', type: 'hover' });
  await m.page.event({ key: 'title', type: 'click', surface: 'layer' });
  await m.page.event();
  assert.equal(m.asks.length, before);
  // In its whole life the module asks for two things, and neither takes a press.
  await m.page.changed({ what: 'data' });
  await m.page.changed({ what: 'look', look: ENGLISH });
  await m.page.close();
  assert.deepEqual([...new Set(m.asks.map((a) => `${a.contract} ${a.method}`))].sort(), ['girovo.forecast monthEnd', 'girovo.page draw']);
});

test('what Girovo refuses for a reason of its own is passed over without a word', async () => {
  for (const code of ['girovo.signed-out', 'girovo.page.not-open', 'girovo.busy', 'girovo.no-press']) {
    // The forecast is not handed over: nothing to show, nothing said.
    const unread = start({ refuse: { 'girovo.forecast monthEnd': code } });
    await unread.page.open({ look: LOOK });
    assert.deepEqual(unread.of('girovo.page', 'draw'), [{ body: [] }], code);
    assert.deepEqual([unread.logs, unread.of('girovo.page', 'toast')], [[], []], code);
    // The drawing is not taken: the tile is gone, and that is no failure of the module's.
    const undrawn = start({ refuse: { 'girovo.page draw': code } });
    await undrawn.page.open({ look: LOOK });
    await undrawn.page.changed({ what: 'look', look: ENGLISH });
    await undrawn.page.changed({ what: 'data' });
    assert.deepEqual([undrawn.logs, undrawn.of('girovo.page', 'toast')], [[], []], code);
  }
});

test('a forecast that cannot be read leaves the place empty, and one read before stays', async () => {
  const broken = start({ refuse: { 'girovo.forecast monthEnd': 'kernel.not-granted' } });
  await broken.page.open({ look: LOOK });
  assert.deepEqual(broken.of('girovo.page', 'draw'), [{ body: [] }]);
  assert.deepEqual(broken.logs, [{ level: 'warn', message: 'the forecast could not be read: kernel.not-granted' }]);
  // Nothing is said on screen: a tile that is not there needs no word.
  assert.deepEqual(broken.of('girovo.page', 'toast'), []);
  // It reads again when the data changes.
  broken.girovo.refuse = {};
  await broken.page.changed({ what: 'data' });
  assert.equal(text(byKey(broken.drawing(), 'title')), 'Kontostand Ende Dezember');

  const later = start();
  await later.page.open({ look: LOOK });
  later.girovo.refuse = { 'girovo.forecast monthEnd': 'girovo.forecast.failed' };
  await later.page.changed({ what: 'data' });
  assert.equal(later.of('girovo.page', 'draw').length, 1);
  assert.equal(later.logs.length, 1);
  await later.page.changed({ what: 'look', look: ENGLISH });
  assert.deepEqual(byKey(later.drawing(), 'figure').children.map(text), ['approx.', '€3,098']);

  // A drawing Girovo refuses for what is in it is the module's failure, and Girovo is told.
  const large = start({ refuse: { 'girovo.page draw': 'girovo.page.too-large' } });
  await assert.rejects(large.page.open({ look: LOOK }), { code: 'girovo.page.too-large' });
  // Opening takes the look.
  await assert.rejects(start().page.open({}), { code: 'tile.payments.bad-input' });
  await assert.rejects(start().page.open(), { code: 'tile.payments.bad-input' });
});

test('a tile that is closed draws nothing more, and a late answer is dropped', async () => {
  const m = start();
  await m.page.open({ look: LOOK });
  await m.page.close();
  const before = m.asks.length;
  await m.page.changed({ what: 'data' });
  await m.page.changed({ what: 'look', look: ENGLISH });
  await m.page.event({ key: 'title', type: 'click' });
  assert.equal(m.asks.length, before);
  // Opened again it reads again.
  m.girovo.forecast = { ...READY, end: 12 };
  await m.page.open({ look: LOOK });
  assert.equal(text(byKey(m.drawing(), 'figure').children[1]), `12${NBSP}€`);

  // The answer comes after the tile closed: nothing is drawn.
  const slow = gate();
  const closed = start({ slow: [slow.answer] });
  const opening = closed.page.open({ look: LOOK });
  await closed.page.close();
  slow.open(READY);
  await opening;
  assert.deepEqual(closed.of('girovo.page', 'draw'), []);

  // Closed and opened again while the first answer was on its way: only the second tile's answer is drawn.
  const first = gate();
  const again = start({ slow: [first.answer], forecast: { ...READY, end: 77 } });
  const one = again.page.open({ look: LOOK });
  await again.page.close();
  await again.page.open({ look: ENGLISH });
  first.open({ ...READY, end: 11 });
  await one;
  assert.deepEqual(again.of('girovo.page', 'draw').map((d) => text(byKey(d, 'figure').children[1])), ['€77']);

  // Two readings on their way: the newer answer is the one that is kept, whichever comes first.
  const older = gate();
  const newer = gate();
  const twice = start();
  await twice.page.open({ look: LOOK });
  twice.girovo.slow = [older.answer, newer.answer];
  const a = twice.page.changed({ what: 'data' });
  const b = twice.page.changed({ what: 'data' });
  newer.open({ ...READY, end: 222 });
  await b;
  older.open({ ...READY, end: 111 });
  await a;
  assert.deepEqual(twice.of('girovo.page', 'draw').map((d) => text(byKey(d, 'figure').children[1])), [`3.098${NBSP}€`, `222${NBSP}€`]);
});
