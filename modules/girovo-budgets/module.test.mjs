// The module as it is shipped: files/module.js, run the way Girovo's kernel
// runs it, a classic script that leaves `girovoModule` behind. Girovo is
// played by a few lines that answer what the module asks, and that hold it
// to the press rule: one call that takes a press for each click.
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
const VIEW = { month: '2026-11', newest: '2026-12', scope: 'Alle Konten' };
const NOVEMBER = { month: '2026-11', from: '2026-11-01', to: '2026-11-30' };

// A category's id is Girovo's or the user's to choose: an "@", a blank.
const HOBBY = 'c hobby@1';
const line = (id, label, icon, budget, spent, state, rest) => ({ id, label, icon, budget, spent, rest, state, share: Math.min(1, spent / budget) });
const LINES = [
  line('groceries', 'Lebensmittel', 'shopping_basket', 30000, 21240, 'left', 8760),
  line('dining', 'Restaurants', 'restaurant', 10000, 10000, 'exact', 0),
  line(HOBBY, 'Hobby', 'sell', 5000, 9000, 'over', 4000),
  line('mobility', 'Mobilität', 'directions_car', 8000, 0, 'left', 8000),
  line('housing', 'Wohnen', 'home', 300000, 10, 'left', 299990),
];
const STATUS = { currency: 'EUR', month: NOVEMBER, coverage: 'full', lines: LINES, sessionOnly: false };
/** The same month with days missing: what was spent is a floor, and nothing is said to be left. */
const PARTIAL = {
  ...STATUS,
  month: { month: '2026-11', from: '2026-11-12', to: '2026-11-30' },
  coverage: 'partial',
  lines: LINES.map((l) => (l.state === 'over' ? l : { ...l, state: 'unknown', rest: 0 })),
};
const FORM = {
  currency: 'EUR',
  max: 99_999_999,
  sessionOnly: false,
  fields: [
    { id: 'groceries', label: 'Lebensmittel', icon: 'shopping_basket', budget: 30000, average: 28450 },
    { id: 'dining', label: 'Restaurants', icon: 'restaurant', budget: 10000, average: 0 },
    { id: HOBBY, label: 'Hobby', icon: 'sell', budget: 5000, average: 6100 },
    { id: 'health', label: 'Gesundheit', icon: 'ecg_heart', budget: 0, average: 1234 },
    { id: 'mobility', label: 'Mobilität', icon: 'directions_car', budget: 123456, average: 0 },
  ],
};

/** The calls that take a press of the user's on the module's page. */
const PRESSED = new Set(['girovo.page layer', 'girovo.budgets set', 'girovo.budgets show', 'girovo.budgets showMonth']);

/** The module, started, with a Girovo that answers from `data` and keeps what it was asked. */
function start(data = {}) {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(HERE, 'files', 'module.js'), 'utf8'), context);
  const provided = {};
  const asks = [];
  const girovo = { status: STATUS, form: FORM, saved: true, shown: true, layer: true, presses: 0, ...data };
  const answer = (contract, method) => {
    const name = `${contract} ${method}`;
    // A press stands for one call, and is spent by it whatever comes of it.
    if (PRESSED.has(name)) {
      if (girovo.presses < 1) throw { code: 'girovo.no-press', message: 'nothing was pressed', retry: 'later' };
      girovo.presses -= 1;
    }
    const refused = girovo.refuse?.[name];
    if (refused) throw { code: refused, message: 'refused', retry: 'later' };
    if (name === 'girovo.budgets status') return girovo.status;
    if (name === 'girovo.budgets form') return girovo.form;
    if (name === 'girovo.budgets set') return { saved: girovo.saved };
    if (name === 'girovo.budgets show' || name === 'girovo.budgets showMonth') return { shown: girovo.shown };
    if (name === 'girovo.page layer') return { open: girovo.layer };
    if (contract === 'girovo.page') return null;
    throw { code: 'kernel.not-granted', message: name, retry: 'never' };
  };
  const entry = vm.runInContext('girovoModule', context);
  entry.activate({
    self: { id: 'girovo-budgets', version: '0', realm: 'worker' },
    core: { api: '1.4.0' },
    provide: (name, methods) => (provided[name] = methods),
    host: {
      ask: async (contract, method, input) => {
        // Across the wall only plain data travels.
        const sent = input === undefined ? undefined : plain(input);
        asks.push({ contract, method, input: sent });
        const answered = answer(contract, method);
        return answered == null ? answered : plain(answered);
      },
    },
    files: { read: async () => new ArrayBuffer(0) },
    log: () => {},
  });
  const page = provided['tile.analysis@1.0.0'];
  const of = (contract, method) => asks.filter((a) => a.contract === contract && a.method === method).map((a) => a.input);
  const names = (from = 0) => asks.slice(from).map((a) => `${a.contract} ${a.method}`);
  /** The newest drawing of the tile, and of the layer. */
  const tile = () => of('girovo.page', 'draw').filter((d) => d.surface !== 'layer').at(-1);
  const layer = () => of('girovo.page', 'draw').filter((d) => d.surface === 'layer').at(-1);
  /** What the user does: a click is a press, typing and leaving a field are none. */
  const tell = async (event) => {
    girovo.presses = event.type === 'click' ? 1 : 0;
    await page.event(event);
    girovo.presses = 0;
  };
  const click = (key) => tell({ key, type: 'click' });
  const inLayer = (key, type, value) => tell({ key, type, surface: 'layer', ...(value === undefined ? {} : { value }) });
  /** Opens the tile and the form. */
  const opened = async (look = LOOK) => {
    await page.open({ look, view: VIEW });
    await click('edit');
  };
  return { provided, page, asks, girovo, of, names, tile, layer, tell, click, inLayer, opened };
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
const all = (drawing) => elements([...drawing.body, ...(drawing.foot ?? [])]);
const said = (drawing) => text({ children: drawing.body });
const byKey = (drawing, key) => all(drawing).find((n) => n.key === key);
const has = (node, cls) => String(node.attrs?.class ?? '').split(' ').includes(cls);
const within = (node, cls) => elements([node]).filter((n) => has(n, cls));
/** What a key may be made of (the app's lib/kernel/page-clean.ts): an element with another key sends no events. */
const KEY = /^[A-Za-z0-9_.:-]{1,120}$/;
/** A budget's row in the tile, found the way a user finds it: by what it says. */
const row = (drawing, label) => all(drawing).find((n) => n.tag === 'button' && n.key?.startsWith('show:') && text(within(n, 'bud-label')[0]) === label);
const rows = (drawing) => all(drawing).filter((n) => n.tag === 'button' && n.key?.startsWith('show:'));
const figures = (drawing, label) => text(within(row(drawing, label), 'bud-figures')[0]);
const state = (drawing, label) => within(row(drawing, label), 'bud-state-line')[0];
const bar = (drawing, label) => within(row(drawing, label), 'g-track')[0];
/** A field of the form, by the name a screen reader says. */
const field = (drawing, label, lang = 'de') =>
  all(drawing).find((n) => n.tag === 'input' && n.attrs['aria-label'] === (lang === 'en' ? `Budget for ${label} per month` : `Budget für ${label} pro Monat`));
const fieldRow = (drawing, label, lang) => all(drawing).find((n) => n.tag === 'li' && elements([n]).includes(field(drawing, label, lang)));
const errorOf = (drawing, label) => within(fieldRow(drawing, label), 'bud-error')[0];
/** Nothing in a drawing leads anywhere, every key is one Girovo takes, and each names one element. */
function sound(drawing) {
  for (const n of all(drawing)) {
    assert.ok(!['a', 'img', 'iframe', 'script', 'form', 'link'].includes(n.tag), n.tag);
    for (const name of Object.keys(n.attrs ?? {})) assert.ok(!/^(href|src|style|on)/.test(name), name);
  }
  assert.ok(!/url\(|@import|https?:/.test(drawing.styles ?? ''));
  const keys = all(drawing).map((n) => n.key).filter((k) => k !== undefined);
  for (const k of keys) assert.match(k, KEY);
  assert.equal(new Set(keys).size, keys.length);
  // What an attribute names by key is in the drawing.
  for (const n of all(drawing)) {
    for (const name of ['for', 'aria-labelledby', 'aria-describedby']) {
      for (const ref of String(n.attrs?.[name] ?? '').split(' ').filter(Boolean)) assert.ok(keys.includes(ref), `${name} ${ref}`);
    }
  }
}

test('it offers what its manifest names, asks only for what its manifest names, and reaches for nothing', async () => {
  const m = start();
  assert.deepEqual(Object.keys(m.provided), Object.entries(manifest.provides).map(([name, version]) => `${name}@${version}`));
  assert.deepEqual(Object.keys(m.page).sort(), ['changed', 'close', 'event', 'open']);
  await m.opened();
  await m.inLayer('save', 'click');
  await m.click(row(m.tile(), 'Hobby').key);
  await m.page.changed({ what: 'view', view: { ...VIEW, month: null } });
  m.girovo.status = { ...STATUS, month: null, coverage: null };
  await m.page.changed({ what: 'data' });
  await m.click('month');
  const named = Object.keys(manifest.requires.contracts);
  for (const ask of m.asks) assert.ok(named.includes(ask.contract), ask.contract);
  assert.deepEqual([...new Set(m.asks.map((a) => a.contract))].sort(), [...named].sort());
  assert.deepEqual([...new Set(m.asks.map((a) => `${a.contract} ${a.method}`))].sort(), [
    'girovo.budgets form', 'girovo.budgets set', 'girovo.budgets show', 'girovo.budgets showMonth', 'girovo.budgets status',
    'girovo.page close', 'girovo.page draw', 'girovo.page layer',
  ]);
  // The budgets are the one kind of data its contracts carry.
  assert.deepEqual(manifest.permissions.data, ['budgets']);
  // The script ran in a context with no global at all: no fetch, no storage, no document.
});

test('opening draws the month against each budget: figures, bar, and what is left', async () => {
  const m = start();
  await m.page.open({ look: LOOK, view: VIEW });
  assert.deepEqual(m.names(), ['girovo.budgets status', 'girovo.page draw']);
  const d = m.tile();
  sound(d);
  // A place drawn in line has no foot, and is its own section with a head.
  assert.equal(d.foot, undefined);
  assert.equal(d.surface, undefined);
  const [section] = d.body;
  assert.deepEqual([d.body.length, section.tag, section.attrs['aria-labelledby']], [1, 'section', 'title']);
  assert.deepEqual([byKey(d, 'title').tag, text(byKey(d, 'title'))], ['h2', 'Monatsbudgets']);
  assert.equal(text(within(section, 'g-head-sub')[0]), 'Alle Konten');
  const edit = byKey(d, 'edit');
  assert.deepEqual([edit.tag, text(edit), edit.attrs['aria-label'], edit.on], ['button', 'editBearbeiten', 'Monatsbudgets bearbeiten', ['click']]);
  assert.equal(within(edit, 'g-symbol')[0].attrs['aria-hidden'], true);
  // A whole month says nothing about what is loaded, and offers no other month.
  assert.equal(within(section, 'bud-note').length, 0);
  assert.equal(byKey(d, 'month'), undefined);

  assert.deepEqual(rows(d).map((r) => text(within(r, 'bud-label')[0])), ['Lebensmittel', 'Restaurants', 'Hobby', 'Mobilität', 'Wohnen']);
  for (const r of rows(d)) assert.ok(has(r, 'g-rowbutton') && r.on.includes('click'));
  assert.equal(figures(d, 'Lebensmittel'), '212,40\u00a0€ von 300,00\u00a0€');
  assert.equal(text(state(d, 'Lebensmittel')), '87,60\u00a0€ übrig');
  assert.equal(text(state(d, 'Restaurants')), 'Budget ausgeschöpft');
  // Over the budget is a tag with Girovo's mark, never coloured text.
  const over = state(d, 'Hobby').children[0];
  assert.ok(has(over, 'g-tag') && has(over, 'g-tag--emphasis'));
  assert.equal(text(over), '40,00\u00a0€ drüber');
  assert.equal(figures(d, 'Hobby'), '90,00\u00a0€ von 50,00\u00a0€');
  // The bar is the share in whole percent: full when over, empty while nothing is spent, and never too short to see.
  const width = (label) => bar(d, label).children.map((c) => c.attrs.class);
  assert.deepEqual([width('Lebensmittel'), width('Restaurants'), width('Hobby'), width('Mobilität'), width('Wohnen')], [['g-w-71'], ['g-w-100'], ['g-w-100'], [], ['g-w-1']]);
  assert.equal(bar(d, 'Lebensmittel').attrs['aria-hidden'], true);
  // The icon is Girovo's glyph for the category, for the eye alone; the row says what a press does.
  const icon = within(row(d, 'Lebensmittel'), 'bud-icon')[0];
  assert.deepEqual([text(icon), icon.attrs['aria-hidden']], ['shopping_basket', true]);
  assert.equal(text(within(row(d, 'Lebensmittel'), 'g-sr')[0]), '. Umsätze anzeigen');
  assert.equal(text(within(row(d, 'Lebensmittel'), 'g-chev')[0]), 'chevron_right');
  assert.equal(text(within(section, 'bud-basis')[0]), 'Wie bei „Ausgaben nach Kategorie“: nur gebuchte Umsätze, Erstattungen abgezogen, ohne Umbuchungen.');
  // A category's own id is in no key.
  assert.ok(!all(d).some((n) => n.key?.includes(HOBBY) || n.key?.includes('groceries')));

  // One account on view: no line under the title.
  const single = start();
  await single.page.open({ look: LOOK, view: { ...VIEW, scope: '' } });
  assert.equal(within(single.tile().body[0], 'g-head-sub').length, 0);
  // Opened without a view it is the whole range.
  const bare = start({ status: { ...STATUS, month: null, coverage: null } });
  await bare.page.open({ look: LOOK });
  assert.match(said(bare.tile()), /Budgets gelten pro Monat/);
  assert.equal(byKey(bare.tile(), 'month'), undefined);
});

test('the note says how much of the month is loaded, and the rows say no more than that', async () => {
  // The running month: what is left is what is left for its remaining days.
  const running = start({ status: { ...STATUS, month: { month: '2026-12', from: '2026-12-01', to: '2026-12-30' }, coverage: 'running' } });
  await running.page.open({ look: LOOK, view: { ...VIEW, month: '2026-12' } });
  let d = running.tile();
  assert.equal(text(within(d.body[0], 'bud-note')[0]), 'Der Monat läuft noch. Stand: 30.12.2026.');
  assert.equal(text(state(d, 'Lebensmittel')), '87,60\u00a0€ übrig');
  assert.equal(byKey(d, 'month'), undefined);

  // Days are missing: the spending is a floor, nothing is "übrig", only being over is certain.
  const partial = start({ status: PARTIAL });
  await partial.page.open({ look: LOOK, view: VIEW });
  d = partial.tile();
  sound(d);
  assert.equal(text(within(d.body[0], 'bud-note')[0]), 'Nur 12.11.2026 bis 30.11.2026 geladen. Die Ausgaben können höher sein.');
  assert.equal(figures(d, 'Lebensmittel'), 'mind. 212,40\u00a0€ von 300,00\u00a0€');
  assert.equal(text(state(d, 'Lebensmittel')), 'Rest offen');
  assert.equal(text(state(d, 'Hobby')), 'mind. 40,00\u00a0€ drüber');
  assert.ok(bar(d, 'Lebensmittel'));

  // Nothing of the month is loaded: each budget's own figure, no bar, no state.
  const none = start({ status: { ...STATUS, coverage: 'none', lines: LINES.map((l) => ({ ...l, spent: 0, rest: 0, share: 0, state: 'unknown' })) } });
  await none.page.open({ look: LOOK, view: VIEW });
  d = none.tile();
  assert.equal(text(within(d.body[0], 'bud-note')[0]), 'Für diesen Monat sind keine Umsätze geladen.');
  assert.equal(figures(d, 'Lebensmittel'), '300,00\u00a0€ pro Monat');
  assert.deepEqual([bar(d, 'Lebensmittel'), state(d, 'Lebensmittel')], [undefined, undefined]);

  // The whole range: the budgets alone, and the newest month on offer.
  const range = start({ status: { ...STATUS, month: null, coverage: null } });
  await range.page.open({ look: LOOK, view: { month: null, newest: '2026-12', scope: '' } });
  d = range.tile();
  sound(d);
  assert.equal(text(within(d.body[0], 'bud-note')[0]), 'Budgets gelten pro Monat. Wähle oben einen Monat.');
  assert.deepEqual([byKey(d, 'month').tag, text(byKey(d, 'month'))], ['button', 'Dezember 2026 anzeigen']);
  assert.equal(figures(d, 'Hobby'), '50,00\u00a0€ pro Monat');
  assert.deepEqual([bar(d, 'Hobby'), state(d, 'Hobby')], [undefined, undefined]);
  await range.click('month');
  assert.deepEqual(range.of('girovo.budgets', 'showMonth'), [{ month: '2026-12' }]);
  // No month with bookings: nothing to offer.
  const empty = start({ status: { ...STATUS, month: null, coverage: null } });
  await empty.page.open({ look: LOOK, view: { month: null, newest: null, scope: '' } });
  assert.equal(byKey(empty.tile(), 'month'), undefined);
  await empty.click('month');
  assert.deepEqual(empty.of('girovo.budgets', 'showMonth'), []);
  // A month on view offers none either, whatever key is told.
  await running.click('month');
  assert.deepEqual(running.of('girovo.budgets', 'showMonth'), []);
});

test('without a budget the tile is its head and the way in, and unread it takes no room', async () => {
  const m = start({ status: { ...STATUS, lines: [] } });
  await m.page.open({ look: LOOK, view: VIEW });
  const d = m.tile();
  sound(d);
  assert.equal(said(d), 'MonatsbudgetsBudgets festlegen');
  assert.deepEqual([byKey(d, 'edit').tag, text(byKey(d, 'edit')), byKey(d, 'edit').on], ['button', 'Budgets festlegen', ['click']]);
  assert.equal(rows(d).length, 0);
  // The way in opens the same form.
  await m.click('edit');
  assert.deepEqual(m.of('girovo.page', 'layer'), [{ title: 'Monatsbudgets', description: 'Wie viel willst du pro Monat höchstens ausgeben? Leer heißt: kein Budget.', size: 'md' }]);

  // Girovo could not say: an empty drawing, which makes the place take no room.
  for (const data of [{ refuse: { 'girovo.budgets status': 'girovo.budgets.failed' } }, { status: null }, { status: { currency: 'EUR' } }]) {
    const broken = start(data);
    await broken.page.open({ look: LOOK, view: VIEW });
    assert.deepEqual(broken.of('girovo.page', 'draw'), [{ body: [] }]);
    assert.deepEqual(broken.of('girovo.page', 'toast'), []);
  }
});

test('a row shows its category in the Analyse: one call for one press', async () => {
  const m = start();
  await m.page.open({ look: LOOK, view: VIEW });
  const before = m.asks.length;
  await m.click(row(m.tile(), 'Hobby').key);
  // The category by Girovo's own id, and nothing drawn anew.
  assert.deepEqual(m.names(before), ['girovo.budgets show']);
  assert.deepEqual(m.of('girovo.budgets', 'show'), [{ category: HOBBY }]);
  // Girovo showed nothing: nothing is said.
  m.girovo.shown = false;
  await m.click(row(m.tile(), 'Lebensmittel').key);
  assert.deepEqual(m.of('girovo.page', 'toast'), []);
  // A key nobody has, a category's own id, a row told as typed: nothing happens.
  const quiet = m.asks.length;
  await m.click('show:k99');
  await m.click('show:groceries');
  await m.click('show');
  await m.click('nothing');
  await m.tell({ key: row(m.tile(), 'Hobby').key, type: 'change', value: 'x' });
  await m.tell({ key: '', type: 'escape' });
  await m.tell({ key: row(m.tile(), 'Hobby').key, type: 'hover' });
  await m.page.event({});
  await m.page.event(null);
  assert.equal(m.asks.length, quiet);

  // Refused because nothing was pressed or something else is in front: nothing is said. A failure is said.
  for (const code of ['girovo.no-press', 'girovo.busy', 'girovo.page.not-open', 'girovo.signed-out']) {
    const refused = start({ refuse: { 'girovo.budgets show': code, 'girovo.budgets showMonth': code }, status: { ...STATUS, month: null, coverage: null } });
    await refused.page.open({ look: LOOK, view: { ...VIEW, month: null } });
    await refused.click(row(refused.tile(), 'Hobby').key);
    await refused.click('month');
    assert.deepEqual(refused.of('girovo.page', 'toast'), [], code);
  }
  const failing = start({ refuse: { 'girovo.budgets show': 'girovo.budgets.failed', 'girovo.budgets showMonth': 'girovo.budgets.failed' }, status: { ...STATUS, month: null, coverage: null } });
  await failing.page.open({ look: LOOK, view: { ...VIEW, month: null } });
  await failing.click(row(failing.tile(), 'Hobby').key);
  await failing.click('month');
  assert.deepEqual(failing.of('girovo.page', 'toast'), Array(2).fill({ text: 'Das ließ sich nicht anzeigen.', tone: 'error' }));
  // A press that was never made: Girovo refuses, and the module says nothing.
  const unpressed = start();
  await unpressed.page.open({ look: LOOK, view: VIEW });
  await unpressed.page.event({ key: row(unpressed.tile(), 'Hobby').key, type: 'click' });
  assert.deepEqual(unpressed.of('girovo.page', 'toast'), []);
});

test('the view and the data: each change reads the budgets again and draws the tile', async () => {
  const m = start();
  await m.page.open({ look: LOOK, view: VIEW });
  let before = m.asks.length;
  m.girovo.status = { ...STATUS, month: { month: '2026-10', from: '2026-10-01', to: '2026-10-31' }, lines: [line('groceries', 'Lebensmittel', 'shopping_basket', 30000, 31000, 'over', 1000)] };
  await m.page.changed({ what: 'view', view: { month: '2026-10', newest: '2026-12', scope: 'Girokonto' } });
  assert.deepEqual(m.names(before), ['girovo.budgets status', 'girovo.page draw']);
  let d = m.tile();
  assert.equal(text(within(d.body[0], 'g-head-sub')[0]), 'Girokonto');
  assert.equal(text(state(d, 'Lebensmittel')), '10,00\u00a0€ drüber');
  assert.equal(rows(d).length, 1);
  // A category keeps its key from drawing to drawing.
  await m.click(row(d, 'Lebensmittel').key);
  assert.deepEqual(m.of('girovo.budgets', 'show').at(-1), { category: 'groceries' });

  before = m.asks.length;
  m.girovo.status = { ...STATUS, lines: [] };
  await m.page.changed({ what: 'data' });
  assert.deepEqual(m.names(before), ['girovo.budgets status', 'girovo.page draw']);
  assert.equal(said(m.tile()), 'MonatsbudgetsBudgets festlegen');

  // The data changed and Girovo cannot say how: what was read stays, and nothing is drawn.
  m.girovo.status = STATUS;
  await m.page.changed({ what: 'data' });
  before = m.of('girovo.page', 'draw').length;
  m.girovo.refuse = { 'girovo.budgets status': 'girovo.budgets.failed' };
  await m.page.changed({ what: 'data' });
  assert.equal(m.of('girovo.page', 'draw').length, before);
  assert.equal(rows(m.tile()).length, 5);
  // Another month and Girovo cannot say: the old month's lines say nothing about it, so the tile goes.
  await m.page.changed({ what: 'view', view: { ...VIEW, month: '2026-09' } });
  assert.deepEqual(m.tile(), { body: [] });
  // And comes back with the next reading.
  m.girovo.refuse = {};
  await m.page.changed({ what: 'data' });
  assert.equal(rows(m.tile()).length, 5);
  // A change it does not know, or one that names nothing: nothing happens.
  before = m.asks.length;
  await m.page.changed({ what: 'weather' });
  await m.page.changed({ what: 'view' });
  await m.page.changed({ what: 'look' });
  await m.page.changed(null);
  assert.equal(m.asks.length, before);
});

test('Bearbeiten opens Girovo\'s layer on the press and draws the form into it', async () => {
  const m = start();
  await m.page.open({ look: LOOK, view: VIEW });
  const before = m.asks.length;
  await m.click('edit');
  // The layer is the first thing asked, and the one call that took the press.
  assert.deepEqual(m.names(before), ['girovo.page layer', 'girovo.budgets form', 'girovo.page draw']);
  assert.deepEqual(m.of('girovo.page', 'layer'), [{ title: 'Monatsbudgets', description: 'Wie viel willst du pro Monat höchstens ausgeben? Leer heißt: kein Budget.', size: 'md' }]);
  const d = m.layer();
  sound(d);
  assert.equal(d.surface, 'layer');
  // One field per category Girovo names, in its order, with the budget as the language writes it.
  const fields = all(d).filter((n) => n.tag === 'input');
  assert.deepEqual(fields.map((f) => [f.attrs['aria-label'], f.attrs.value]), [
    ['Budget für Lebensmittel pro Monat', '300,00'],
    ['Budget für Restaurants pro Monat', '100,00'],
    ['Budget für Hobby pro Monat', '50,00'],
    ['Budget für Gesundheit pro Monat', ''],
    ['Budget für Mobilität pro Monat', '1.234,56'],
  ]);
  for (const f of fields) {
    assert.ok(has(f, 'g-input') && has(f, 'g-input--amount'));
    assert.deepEqual([f.attrs.type, f.attrs.inputmode, f.on, f.attrs['aria-invalid']], ['text', 'decimal', ['input', 'change'], undefined]);
  }
  // The label names the category and is the field's own; the average is its description where there is one.
  const groceries = field(d, 'Lebensmittel');
  const r = fieldRow(d, 'Lebensmittel');
  const label = elements([r]).find((n) => n.tag === 'label');
  assert.equal(label.attrs.for, groceries.key);
  assert.equal(text(label), 'Lebensmittelbisher Ø 284,50\u00a0€ pro Monat');
  assert.equal(text(byKey(d, groceries.attrs['aria-describedby'])), 'bisher Ø 284,50\u00a0€ pro Monat');
  assert.equal(field(d, 'Restaurants').attrs['aria-describedby'], undefined);
  assert.equal(text(fieldRow(d, 'Restaurants')), 'restaurantRestaurants€');
  const mark = within(r, 'bud-mark')[0];
  assert.deepEqual([text(mark), mark.attrs['aria-hidden']], ['€', true]);
  assert.deepEqual([text(within(r, 'bud-icon')[0]), within(r, 'bud-icon')[0].attrs['aria-hidden']], ['shopping_basket', true]);
  assert.equal(text(within({ children: d.body }, 'bud-private')[0]), 'Verschlüsselt auf diesem Rechner. Deine Bank sieht sie nicht.');
  assert.deepEqual(d.foot.map((b) => [b.key, text(b), b.attrs.class, b.on]), [
    ['cancel', 'Abbrechen', 'g-button', ['click']],
    ['save', 'Speichern', 'g-button g-button--primary', ['click']],
  ]);
  // The tile behind it is as it was, and a second press on Bearbeiten opens nothing more.
  const asked = m.asks.length;
  await m.click('edit');
  assert.equal(m.asks.length, asked);

  // Budgets that last for the session only say so.
  const session = start({ form: { ...FORM, sessionOnly: true } });
  await session.opened();
  assert.equal(text(within({ children: session.layer().body }, 'bud-private')[0]), 'Gilt nur für diese Sitzung. Girovo speichert gerade nichts.');
  // Another currency: its mark after the field.
  const francs = start({ form: { ...FORM, currency: 'CHF' } });
  await francs.opened();
  assert.equal(text(within({ children: francs.layer().body }, 'bud-mark')[0]), 'CHF');
});

test('a field is read when the user leaves it: written back when it is an amount, told why when it is none', async () => {
  const m = start();
  await m.opened();
  const key = (label) => field(m.layer(), label).key;
  /** Leaves a field with this in it, and says what the form then shows there. */
  const leave = async (label, value) => {
    const draws = m.of('girovo.page', 'draw').length;
    const told = m.inLayer(key(label), 'change', value);
    await told;
    // The drawing was asked for before the event was answered: only so does the field take the amount as it is written back.
    assert.equal(m.of('girovo.page', 'draw').length, draws + 1);
    assert.deepEqual(m.asks.at(-1).input.surface, 'layer');
    const d = m.layer();
    sound(d);
    const f = field(d, label);
    const error = errorOf(d, label);
    return [f.attrs.value, error ? text(error.children[1]) : null, f.attrs['aria-invalid'] ?? false];
  };
  const FORMAT = 'Gib einen Betrag ein, zum Beispiel 250 oder 250,50.';
  const POSITIVE = 'Der Betrag muss größer als 0 sein.';
  const LARGE = 'Höchstens 999.999,99\u00a0€.';
  for (const [typed, shown, error] of [
    ['250', '250,00', null],
    ['250,5', '250,50', null],
    ['1.200', '1.200,00', null],
    ['1.000,50', '1.000,50', null],
    ['1000.5', '1.000,50', null],
    ['1,000.50', '1.000,50', null],
    [' 12,99 € ', '12,99', null],
    ['1.234.567', '1.234.567', LARGE],
    ['999999,99', '999.999,99', null],
    ['1000000', '1000000', LARGE],
    // A comma with three digits behind it could be either: refused, not guessed.
    ['1,200', '1,200', FORMAT],
    ['12,345', '12,345', FORMAT],
    ['1.00.0', '1.00.0', FORMAT],
    ['zwölf', 'zwölf', FORMAT],
    ['1e3', '1e3', FORMAT],
    ['0', '0', POSITIVE],
    ['0,004', '0,004', FORMAT],
    ['-5', '-5', POSITIVE],
    ['49,90-', '49,90-', POSITIVE],
    // Empty is no budget, and no complaint.
    ['', '', null],
    ['   ', '   ', null],
  ]) {
    assert.deepEqual(await leave('Gesundheit', typed), [shown, error, error !== null], JSON.stringify(typed));
  }

  // The complaint stands under its field, the field names it, and it is said with a glyph for the eye.
  await leave('Gesundheit', 'abc');
  let d = m.layer();
  const health = field(d, 'Gesundheit');
  const error = errorOf(d, 'Gesundheit');
  assert.deepEqual(health.attrs['aria-describedby'].split(' ').map((k) => byKey(d, k)), [error, within(fieldRow(d, 'Gesundheit'), 'bud-hint')[0]]);
  assert.deepEqual([text(error.children[0]), error.children[0].attrs['aria-hidden']], ['warning', true]);
  // The other fields have none.
  assert.equal(within({ children: d.body }, 'bud-error').length, 1);

  // Typing takes it away at once.
  let draws = m.of('girovo.page', 'draw').length;
  await m.inLayer(health.key, 'input', 'abc1');
  d = m.layer();
  assert.equal(m.of('girovo.page', 'draw').length, draws + 1);
  assert.deepEqual([field(d, 'Gesundheit').attrs.value, errorOf(d, 'Gesundheit'), field(d, 'Gesundheit').attrs['aria-invalid']], ['abc1', undefined, undefined]);
  // Every keystroke is answered with a drawing that says what the field held then. A field takes the newest
  // drawing's word once its newest keystroke is answered: were one left out, an older drawing would win over what is typed.
  for (const typed of ['1', '12', '120']) {
    draws = m.of('girovo.page', 'draw').length;
    await m.inLayer(health.key, 'input', typed);
    assert.equal(m.of('girovo.page', 'draw').length, draws + 1, typed);
    assert.deepEqual([m.asks.at(-1).method, field(m.layer(), 'Gesundheit').attrs.value], ['draw', typed]);
  }
  // Typed faster than the module answers: the last drawing is the last keystroke's.
  await Promise.all(['1', '12', '125'].map((typed) => m.page.event({ key: health.key, type: 'input', value: typed, surface: 'layer' })));
  assert.equal(field(m.layer(), 'Gesundheit').attrs.value, '125');
  await m.inLayer(health.key, 'input', '120');
  // What was typed last is what the next drawing holds.
  await leave('Lebensmittel', '310');
  assert.equal(field(m.layer(), 'Gesundheit').attrs.value, '120');
  // A field nobody has, or one told without a value: nothing breaks, and no figure is invented.
  const asked = m.asks.length;
  await m.inLayer('f:k99', 'change', '5');
  await m.inLayer('f', 'change', '5');
  await m.inLayer('f:groceries', 'change', '5');
  assert.equal(m.asks.length, asked);
  await m.inLayer(health.key, 'change');
  assert.equal(field(m.layer(), 'Gesundheit').attrs.value, '');
  // Nothing of all this was saved, and none of it took a press.
  assert.deepEqual(m.of('girovo.budgets', 'set'), []);
});

test('Speichern saves every budget in one call and closes the layer; with a field that is none, nothing is saved', async () => {
  const m = start();
  await m.opened();
  const key = (label) => field(m.layer(), label).key;
  await m.inLayer(key('Gesundheit'), 'change', '80');
  await m.inLayer(key('Restaurants'), 'change', '');
  // Typed and not left: Speichern reads it all the same.
  await m.inLayer(key('Hobby'), 'input', '0');
  await m.inLayer(key('Mobilität'), 'input', 'viel');
  let before = m.asks.length;
  await m.inLayer('save', 'click');
  // Every field that is no budget says so, nothing is saved, and the layer stays.
  assert.deepEqual(m.names(before), ['girovo.page draw']);
  let d = m.layer();
  sound(d);
  assert.equal(text(errorOf(d, 'Hobby').children[1]), 'Der Betrag muss größer als 0 sein.');
  assert.equal(text(errorOf(d, 'Mobilität').children[1]), 'Gib einen Betrag ein, zum Beispiel 250 oder 250,50.');
  assert.deepEqual([field(d, 'Hobby').attrs['aria-invalid'], field(d, 'Mobilität').attrs['aria-invalid'], field(d, 'Gesundheit').attrs['aria-invalid']], [true, true, undefined]);
  assert.equal(within({ children: d.body }, 'bud-error').length, 2);
  assert.deepEqual([field(d, 'Hobby').attrs.value, field(d, 'Mobilität').attrs.value], ['0', 'viel']);

  await m.inLayer(key('Hobby'), 'change', '45,5');
  await m.inLayer(key('Mobilität'), 'input', '1.200');
  before = m.asks.length;
  await m.inLayer('save', 'click');
  // One call that takes the press, whole cents by Girovo's own ids, an empty field left out. Then the layer closes.
  assert.deepEqual(m.names(before), ['girovo.budgets set', 'girovo.page close']);
  assert.deepEqual(m.of('girovo.budgets', 'set'), [{ budgets: { groceries: 30000, [HOBBY]: 4550, health: 8000, mobility: 120000 } }]);
  assert.deepEqual(m.of('girovo.page', 'close'), [{ surface: 'layer' }]);
  assert.deepEqual(m.of('girovo.page', 'toast'), []);
  // The tile is not drawn from what was typed: Girovo says the data changed, and the module reads it.
  before = m.asks.length;
  m.girovo.status = { ...STATUS, lines: [line('health', 'Gesundheit', 'ecg_heart', 8000, 1000, 'left', 7000)] };
  await m.page.changed({ what: 'data' });
  assert.deepEqual(m.names(before), ['girovo.budgets status', 'girovo.page draw']);
  assert.equal(text(state(m.tile(), 'Gesundheit')), '70,00\u00a0€ übrig');
  // The form is gone: what belonged to it does nothing more.
  before = m.asks.length;
  await m.inLayer('save', 'click');
  await m.inLayer('cancel', 'click');
  await m.inLayer(key('Hobby'), 'change', '7');
  assert.equal(m.asks.length, before);
  // Opened again it is read anew.
  m.girovo.form = { ...FORM, fields: FORM.fields.map((f) => ({ ...f, budget: f.id === 'health' ? 8000 : 0 })) };
  await m.click('edit');
  assert.deepEqual(all(m.layer()).filter((n) => n.tag === 'input').map((f) => f.attrs.value), ['', '', '', '80,00', '']);

  // Every field emptied: every budget goes.
  const cleared = start();
  await cleared.opened();
  for (const f of all(cleared.layer()).filter((n) => n.tag === 'input')) await cleared.inLayer(f.key, 'change', '');
  await cleared.inLayer('save', 'click');
  assert.deepEqual(cleared.of('girovo.budgets', 'set'), [{ budgets: {} }]);
  // A category whose id is a word every object knows is a budget like any other.
  const odd = start({ form: { ...FORM, fields: [{ id: '__proto__', label: 'Eigene', icon: 'sell', budget: 0, average: 0 }, { id: 'constructor', label: 'Bau', icon: 'sell', budget: 1500, average: 0 }] } });
  await odd.opened();
  await odd.inLayer(field(odd.layer(), 'Eigene').key, 'change', '20');
  await odd.inLayer('save', 'click');
  assert.deepEqual(Object.entries(odd.of('girovo.budgets', 'set')[0].budgets), [['__proto__', 2000], ['constructor', 1500]]);
});

test('Abbrechen and the layer\'s own close leave everything as it was', async () => {
  const m = start();
  await m.opened();
  await m.inLayer(field(m.layer(), 'Gesundheit').key, 'change', '80');
  let before = m.asks.length;
  await m.inLayer('cancel', 'click');
  assert.deepEqual(m.names(before), ['girovo.page close']);
  assert.deepEqual(m.of('girovo.page', 'close'), [{ surface: 'layer' }]);
  assert.deepEqual(m.of('girovo.budgets', 'set'), []);
  // Opened again it shows what Girovo holds, not what was typed.
  await m.click('edit');
  assert.equal(field(m.layer(), 'Gesundheit').attrs.value, '');

  // The X, Escape, a press beside it: Girovo says the layer is gone, and the module asks for nothing.
  await m.inLayer(field(m.layer(), 'Gesundheit').key, 'change', '90');
  before = m.asks.length;
  await m.page.changed({ what: 'layer', open: false });
  await m.inLayer('save', 'click');
  await m.inLayer(field(m.layer(), 'Gesundheit').key, 'change', '95');
  assert.equal(m.asks.length, before);
  await m.click('edit');
  assert.equal(m.of('girovo.page', 'layer').length, 3);
  assert.equal(field(m.layer(), 'Gesundheit').attrs.value, '');

  // Closed while its rows were still being read: nothing is drawn into a layer that is gone.
  const fast = start();
  await fast.page.open({ look: LOOK, view: VIEW });
  fast.girovo.presses = 1;
  const opening = fast.page.event({ key: 'edit', type: 'click' });
  await fast.page.changed({ what: 'layer', open: false });
  await opening;
  assert.equal(fast.layer(), undefined);
  // And the next press opens it as ever.
  await fast.click('edit');
  assert.equal(all(fast.layer()).filter((n) => n.tag === 'input').length, 5);
});

test('what Girovo refuses quietly is not said, what fails is', async () => {
  // The layer: refused, nothing is drawn into it and nothing said.
  for (const code of ['girovo.no-press', 'girovo.busy', 'girovo.page.not-open', 'girovo.signed-out']) {
    const m = start({ refuse: { 'girovo.page layer': code } });
    await m.opened();
    assert.deepEqual([m.layer(), m.of('girovo.page', 'toast'), m.of('girovo.page', 'close')], [undefined, [], []], code);
    // The next press can open it.
    m.girovo.refuse = {};
    await m.click('edit');
    assert.equal(m.layer().surface, 'layer');
  }
  const closed = start({ layer: false });
  await closed.opened();
  assert.deepEqual([closed.layer(), closed.of('girovo.page', 'toast')], [undefined, []]);
  const failing = start({ refuse: { 'girovo.page layer': 'girovo.page.failed' } });
  await failing.opened();
  assert.deepEqual([failing.layer(), failing.of('girovo.page', 'toast')], [undefined, [{ text: 'Das ließ sich nicht anzeigen.', tone: 'error' }]]);

  // The form's rows cannot be read: the layer has nothing to show and goes again.
  for (const data of [{ refuse: { 'girovo.budgets form': 'girovo.budgets.failed' } }, { form: null }, { form: { currency: 'EUR' } }]) {
    const unread = start(data);
    await unread.opened();
    assert.deepEqual([unread.layer(), unread.of('girovo.page', 'close'), unread.of('girovo.page', 'toast')], [undefined, [{ surface: 'layer' }], [{ text: 'Die Budgets ließen sich nicht lesen.', tone: 'error' }]]);
    unread.girovo.refuse = {};
    unread.girovo.form = FORM;
    await unread.click('edit');
    assert.equal(unread.layer().surface, 'layer');
  }
  const signedOut = start({ refuse: { 'girovo.budgets form': 'girovo.signed-out' } });
  await signedOut.opened();
  assert.deepEqual([signedOut.layer(), signedOut.of('girovo.page', 'toast')], [undefined, []]);

  // Saving: refused quietly, the layer stays with what was typed and nothing is said.
  for (const code of ['girovo.no-press', 'girovo.busy', 'girovo.page.not-open', 'girovo.signed-out']) {
    const m = start({ refuse: { 'girovo.budgets set': code } });
    await m.opened();
    await m.inLayer('save', 'click');
    assert.deepEqual([m.of('girovo.page', 'toast'), m.of('girovo.page', 'close')], [[], []], code);
    // The same press again, once Girovo takes it.
    m.girovo.refuse = {};
    await m.inLayer('save', 'click');
    assert.deepEqual(m.of('girovo.page', 'close'), [{ surface: 'layer' }]);
  }
  // A save that failed, or that Girovo says it did not keep: said, and the layer stays.
  for (const data of [{ refuse: { 'girovo.budgets set': 'girovo.budgets.failed' } }, { saved: false }]) {
    const m = start(data);
    await m.opened();
    await m.inLayer('save', 'click');
    assert.deepEqual([m.of('girovo.page', 'toast'), m.of('girovo.page', 'close')], [[{ text: 'Die Budgets ließen sich nicht speichern.', tone: 'error' }], []]);
  }
  // A press on Speichern that was never made: Girovo refuses, nothing is said, nothing closes.
  const unpressed = start();
  await unpressed.opened();
  await unpressed.page.event({ key: 'save', type: 'click', surface: 'layer' });
  assert.deepEqual([unpressed.of('girovo.budgets', 'set').length, unpressed.of('girovo.page', 'toast'), unpressed.of('girovo.page', 'close')], [1, [], []]);
});

test('no click asks for more than one thing that takes a press', async () => {
  const m = start();
  await m.page.open({ look: LOOK, view: VIEW });
  const pressed = async (act) => {
    const before = m.asks.length;
    await act();
    return m.names(before).filter((name) => PRESSED.has(name));
  };
  assert.deepEqual(await pressed(() => m.click(row(m.tile(), 'Hobby').key)), ['girovo.budgets show']);
  assert.deepEqual(await pressed(() => m.click('edit')), ['girovo.page layer']);
  // Typing and leaving a field are no press, and ask for none.
  assert.deepEqual(await pressed(() => m.inLayer(field(m.layer(), 'Gesundheit').key, 'input', '5')), []);
  assert.deepEqual(await pressed(() => m.inLayer(field(m.layer(), 'Gesundheit').key, 'change', '5')), []);
  assert.deepEqual(await pressed(() => m.inLayer('cancel', 'click')), []);
  assert.deepEqual(await pressed(() => m.click('edit')), ['girovo.page layer']);
  assert.deepEqual(await pressed(() => m.inLayer('save', 'click')), ['girovo.budgets set']);
  // What Girovo tells by itself asks for none either.
  assert.deepEqual(await pressed(() => m.page.changed({ what: 'data' })), []);
  assert.deepEqual(await pressed(() => m.page.changed({ what: 'view', view: { ...VIEW, month: null } })), []);
  assert.deepEqual(await pressed(() => m.page.changed({ what: 'look', look: ENGLISH })), []);
  m.girovo.status = { ...STATUS, month: null, coverage: null };
  await m.page.changed({ what: 'data' });
  assert.deepEqual(await pressed(() => m.click('month')), ['girovo.budgets showMonth']);
  // Nothing was refused for want of a press: the fake Girovo allows one call per click.
  assert.deepEqual(m.of('girovo.page', 'toast'), []);
  assert.equal(m.of('girovo.budgets', 'set').length, 1);
});

test('with amounts hidden no figure is in the tile, and the bars go too', async () => {
  const m = start();
  await m.page.open({ look: { ...LOOK, veiled: true }, view: VIEW });
  let d = m.tile();
  sound(d);
  // No digit stands anywhere in the drawing but in the kit's class names: not in a text, not in a label.
  for (const n of all(d)) {
    for (const child of n.children ?? []) if (typeof child === 'string') assert.ok(!/\d/.test(child), child);
    assert.ok(!/\d/.test(n.attrs?.['aria-label'] ?? ''));
    assert.ok(!/g-w-\d/.test(n.attrs?.class ?? ''));
  }
  assert.equal(within({ children: d.body }, 'g-track').length, 0);
  assert.equal(figures(d, 'Lebensmittel'), '\u2022\u2022\u2022\u2022\u2022\u00a0€ von \u2022\u2022\u2022\u2022\u2022\u00a0€');
  // The dots are a picture with a name; the words beside them are read as they stand.
  const dots = within(row(d, 'Lebensmittel'), 'bud-figures')[0].children.filter((c) => typeof c !== 'string');
  assert.deepEqual(dots.map((c) => [c.attrs.role, c.attrs['aria-label']]), Array(2).fill(['img', 'Betrag ausgeblendet']));
  // Whether a budget is over stays, in words: that is no amount.
  assert.equal(text(state(d, 'Hobby')), '\u2022\u2022\u2022\u2022\u2022\u00a0€ drüber');
  assert.ok(has(state(d, 'Hobby').children[0], 'g-tag--emphasis'));
  assert.equal(text(state(d, 'Restaurants')), 'Budget ausgeschöpft');
  assert.equal(text(state(d, 'Lebensmittel')), '\u2022\u2022\u2022\u2022\u2022\u00a0€ übrig');
  // In the form the average is hidden too. A field holds what the user set there, as in Girovo's own form.
  await m.click('edit');
  assert.equal(text(within(fieldRow(m.layer(), 'Lebensmittel'), 'bud-hint')[0]), 'bisher Ø \u2022\u2022\u2022\u2022\u2022\u00a0€ pro Monat');
  assert.ok(!JSON.stringify(m.layer()).includes('284'));

  // Shown again: both the tile and the open form are drawn anew.
  const before = m.asks.length;
  await m.page.changed({ what: 'look', look: LOOK });
  assert.deepEqual(m.names(before).sort(), ['girovo.page draw', 'girovo.page draw']);
  assert.equal(figures(m.tile(), 'Lebensmittel'), '212,40\u00a0€ von 300,00\u00a0€');
  assert.ok(bar(m.tile(), 'Lebensmittel'));
  assert.equal(text(within(fieldRow(m.layer(), 'Lebensmittel'), 'bud-hint')[0]), 'bisher Ø 284,50\u00a0€ pro Monat');
  // The whole range hidden: the budget's own figure is dots as well.
  const range = start({ status: { ...STATUS, month: null, coverage: null } });
  await range.page.open({ look: { ...LOOK, veiled: true }, view: { ...VIEW, month: null } });
  assert.equal(figures(range.tile(), 'Hobby'), '\u2022\u2022\u2022\u2022\u2022\u00a0€ pro Monat');
});

test('English is English: the words, the figures, and how an amount is typed', async () => {
  const m = start({ status: PARTIAL });
  await m.page.open({ look: ENGLISH, view: VIEW });
  let d = m.tile();
  sound(d);
  assert.equal(text(byKey(d, 'title')), 'Monthly budgets');
  assert.deepEqual([text(byKey(d, 'edit')), byKey(d, 'edit').attrs['aria-label']], ['editEdit', 'Edit monthly budgets']);
  assert.equal(text(within(d.body[0], 'bud-note')[0]), 'Only 12/11/2026 to 30/11/2026 loaded. Spending may be higher.');
  assert.equal(figures(d, 'Lebensmittel'), 'at least €212.40 of €300.00');
  assert.equal(text(state(d, 'Lebensmittel')), 'Amount left unknown');
  assert.equal(text(state(d, 'Hobby')), 'at least €40.00 over');
  assert.equal(text(within(row(d, 'Hobby'), 'g-sr')[0]), '. Show transactions');
  assert.match(said(d), /As in “Spending by category”: booked transactions only, refunds deducted, no internal transfers\./);

  m.girovo.status = STATUS;
  await m.page.changed({ what: 'data' });
  d = m.tile();
  assert.deepEqual([text(state(d, 'Lebensmittel')), text(state(d, 'Restaurants')), text(state(d, 'Hobby'))], ['€87.60 left', 'Budget used up', '€40.00 over']);
  m.girovo.status = { ...STATUS, month: { month: '2026-12', from: '2026-12-01', to: '2026-12-30' }, coverage: 'running' };
  await m.page.changed({ what: 'data' });
  assert.equal(text(within(m.tile().body[0], 'bud-note')[0]), 'The month is still running. As of 30/12/2026.');
  m.girovo.status = { ...STATUS, coverage: 'none' };
  await m.page.changed({ what: 'data' });
  assert.equal(text(within(m.tile().body[0], 'bud-note')[0]), 'No transactions are loaded for this month.');
  assert.equal(figures(m.tile(), 'Hobby'), '€50.00 a month');
  m.girovo.status = { ...STATUS, month: null, coverage: null };
  await m.page.changed({ what: 'view', view: { month: null, newest: '2026-12', scope: 'All accounts' } });
  d = m.tile();
  assert.equal(text(within(d.body[0], 'bud-note')[0]), 'Budgets are per month. Choose a month above.');
  assert.equal(text(byKey(d, 'month')), 'Show December 2026');
  m.girovo.status = { ...STATUS, lines: [] };
  await m.page.changed({ what: 'data' });
  assert.equal(said(m.tile()), 'Monthly budgetsSet budgets');

  await m.click('edit');
  assert.deepEqual(m.of('girovo.page', 'layer'), [{ title: 'Monthly budgets', description: 'How much do you want to spend at most each month? Empty means no budget.', size: 'md' }]);
  d = m.layer();
  sound(d);
  assert.deepEqual(all(d).filter((n) => n.tag === 'input').map((f) => [f.attrs['aria-label'], f.attrs.value]), [
    ['Budget for Lebensmittel per month', '300.00'],
    ['Budget for Restaurants per month', '100.00'],
    ['Budget for Hobby per month', '50.00'],
    ['Budget for Gesundheit per month', ''],
    ['Budget for Mobilität per month', '1,234.56'],
  ]);
  assert.equal(text(within(fieldRow(d, 'Lebensmittel', 'en'), 'bud-hint')[0]), 'so far €284.50 a month on average');
  assert.equal(text(within({ children: d.body }, 'bud-private')[0]), 'Encrypted on this computer. Your bank never sees them.');
  assert.deepEqual(d.foot.map((b) => text(b)), ['Cancel', 'Save']);
  // A point is the decimal sign and a comma groups thousands; the German way round is refused where it could be either.
  const health = field(d, 'Gesundheit', 'en').key;
  for (const [typed, shown, error] of [
    ['250.5', '250.50', null],
    ['1,200', '1,200.00', null],
    ['1,000.50', '1,000.50', null],
    ['1.000,50', '1,000.50', null],
    ['12,5', '12.50', null],
    ['1.200', '1.200', 'Enter an amount, for example 250 or 250.50.'],
    ['0', '0', 'The amount must be more than 0.'],
    ['1000000', '1000000', 'At most €999,999.99.'],
  ]) {
    await m.inLayer(health, 'change', typed);
    const f = field(m.layer(), 'Gesundheit', 'en');
    const li = fieldRow(m.layer(), 'Gesundheit', 'en');
    assert.deepEqual([f.attrs.value, within(li, 'bud-error')[0] ? text(within(li, 'bud-error')[0].children[1]) : null], [shown, error], typed);
  }
  await m.inLayer(health, 'change', '1,200');
  await m.inLayer('save', 'click');
  assert.deepEqual(m.of('girovo.budgets', 'set'), [{ budgets: { groceries: 30000, dining: 10000, [HOBBY]: 5000, health: 120000, mobility: 123456 } }]);
  const session = start({ form: { ...FORM, sessionOnly: true } });
  await session.opened(ENGLISH);
  assert.equal(text(within({ children: session.layer().body }, 'bud-private')[0]), 'Only for this session. Girovo isn’t saving anything right now.');
  // What Girovo could not do, in English.
  const failing = start({ refuse: { 'girovo.budgets set': 'girovo.budgets.failed', 'girovo.budgets show': 'girovo.budgets.failed' } });
  await failing.opened(ENGLISH);
  await failing.inLayer('save', 'click');
  await failing.click(row(failing.tile(), 'Hobby').key);
  assert.deepEqual(failing.of('girovo.page', 'toast').map((t) => t.text), ['The budgets couldn’t be saved.', 'That couldn’t be shown.']);
  const unread = start({ refuse: { 'girovo.budgets form': 'girovo.budgets.failed' } });
  await unread.opened(ENGLISH);
  assert.deepEqual(unread.of('girovo.page', 'toast').map((t) => t.text), ['The budgets couldn’t be read.']);
});

test('a tile that is closed draws nothing more, and an answer that comes late is dropped', async () => {
  const m = start();
  await m.opened();
  await m.page.close();
  const before = m.asks.length;
  await m.click('edit');
  await m.inLayer('save', 'click');
  await m.click('show:k1');
  await m.page.changed({ what: 'data' });
  await m.page.changed({ what: 'view', view: VIEW });
  await m.page.changed({ what: 'look', look: ENGLISH });
  assert.equal(m.asks.length, before);
  // Opened again it starts over: the budgets are read, and no form is open.
  await m.page.open({ look: LOOK, view: VIEW });
  assert.equal(rows(m.tile()).length, 5);
  await m.inLayer('save', 'click');
  assert.deepEqual(m.of('girovo.budgets', 'set'), []);
  // An open that does not say how Girovo looks is refused.
  await assert.rejects(m.page.open({}), (err) => err.code === 'tile.analysis.bad-input');

  // Closed while the budgets were read: nothing is drawn.
  const late = start();
  const opening = late.page.open({ look: LOOK, view: VIEW });
  await late.page.close();
  await opening;
  assert.deepEqual(late.of('girovo.page', 'draw'), []);
  // Two views told at once: one drawing, of the newer.
  const quick = start();
  await quick.page.open({ look: LOOK, view: VIEW });
  const draws = quick.of('girovo.page', 'draw').length;
  await Promise.all([
    quick.page.changed({ what: 'view', view: { ...VIEW, scope: 'Girokonto' } }),
    quick.page.changed({ what: 'view', view: { ...VIEW, scope: 'Tagesgeld' } }),
  ]);
  assert.equal(quick.of('girovo.page', 'draw').length, draws + 1);
  assert.equal(text(within(quick.tile().body[0], 'g-head-sub')[0]), 'Tagesgeld');
  // A drawing Girovo does not take breaks nothing.
  const refused = start({ refuse: { 'girovo.page draw': 'girovo.page.too-large' } });
  await refused.opened();
  await refused.inLayer('save', 'click');
  assert.deepEqual(refused.of('girovo.budgets', 'set').length, 1);
});
