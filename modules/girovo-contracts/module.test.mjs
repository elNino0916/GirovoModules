// The module as it is shipped: files/module.js, run the way Girovo's kernel
// runs it, a classic script that leaves `girovoModule` behind. Girovo is
// played by a few lines that answer what the module asks, keep count of the
// presses, and change their data when the module asks for a change.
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
const TODAY = '2026-12-30';
const NBSP = '\u00a0';
const MINUS = '\u2212';

// What a bank calls an account is the bank's to choose: an "@", a blank, a slash.
const GIRO = '1234567@50010517';
const TAGES = '7654 321/00';
const VISA = 'visa#4711';
const YEAR = { from: '2025-12-30', to: TODAY };
const QUARTER = { from: '2026-10-01', to: TODAY };

const account = (id, label, more = {}) => ({
  id, label, active: false, status: 'included', from: YEAR.from, to: YEAR.to, days: 366, thin: false, short: false, error: '', load: QUARTER, loadYear: null, ...more,
});
const ACCOUNTS = () => [
  account(GIRO, 'Girokonto', { active: true }),
  account(TAGES, 'Tagesgeld', { status: 'missing', from: '', to: '', days: 0, loadYear: YEAR }),
  account(VISA, 'Visa Classic', { from: QUARTER.from, to: QUARTER.to, days: 60, thin: true, short: true, loadYear: YEAR }),
];

const row = (id, name, amount, more = {}) => ({
  id, kind: amount > 0 ? 'income' : 'expense', name, bankName: '', ownName: '', initials: name.slice(0, 1), category: 'Abos', icon: 'subscriptions',
  rhythm: 'monatlich', account: '', currency: 'EUR', amount, variable: false, perYear: amount * 12, first: '2025-01-05', last: '2026-12-05', next: '2027-01-05',
  count: 24, due: 'expected', directDebit: false, creditorId: '', mandate: '', manual: false, rose: null, price: null, reminder: null,
  bookings: [{ day: '2026-12-05', amount, currency: 'EUR', category: null, icon: null }, { day: '2026-11-05', amount, currency: 'EUR', category: null, icon: null }],
  ...more,
});
const SALARY = () => row('c-1', 'Arbeit GmbH', 3184.27, { category: 'Einkommen', icon: 'work', next: TODAY });
const RENT = () => row('c-2', 'Hausverwaltung Nord', -950, { category: 'Wohnen', icon: 'home', next: '2027-01-02' });
const POWER = () => row('c-3', 'Stadtwerke', -84.6, { category: 'Energie', icon: 'bolt', variable: true, due: 'overdue', next: '2026-12-20', directDebit: true });
const NETFLIX = () => row('c-4', 'Netflix', -13.99, {
  bankName: 'NETFLIX INTERNATIONAL B.V.', ownName: 'Netflix', initials: 'N', account: 'Girokonto', directDebit: true, creditorId: 'DE98ZZZ09999999999', mandate: 'M-0815',
  price: { since: '2026-09-05', before: 12.99, by: 1, perYear: 12 }, reminder: { by: '2027-01-15', lead: 14, near: true },
  bookings: [
    { day: '2026-12-05', amount: -13.99, currency: 'EUR', category: null, icon: null },
    { day: '2026-11-05', amount: -13.99, currency: 'EUR', category: 'Freizeit', icon: 'stadium' },
    { day: '2026-10-05', amount: -13.99, currency: 'EUR', category: null, icon: null },
  ],
});
const GYM = () => row('c-5', 'Fitnesswelt', -29.9, { manual: true, due: 'missing', next: '2026-12-28', rose: { by: 2, before: -27.9 } });
const PAPER = () => row('c-6', 'Tageszeitung', -41, { due: 'ended', last: '2026-08-01' });
const SPOTIFY = () => row('c-7', 'Spotify', -10.99);

const LIST = (more = {}) => ({
  loading: false,
  basis: { from: YEAR.from, to: YEAR.to, accounts: 2, bookings: 420, longestDays: 366, shortestDays: 60, short: true },
  today: TODAY,
  incomplete: false,
  currency: 'EUR',
  totals: { perMonthIncome: 3184.27, perMonthExpense: 1078.49, perYearExpense: 12941.88 },
  otherCurrency: 1,
  unseen: 'Vierteljährliche und jährliche',
  income: [SALARY()],
  groups: [
    { id: 'housing', label: 'Wohnen & Energie', currency: 'EUR', perMonth: 1034.6, perYear: 12415.2, rows: [RENT(), POWER()] },
    { id: 'subscriptions', label: 'Abos & Mitgliedschaften', currency: 'EUR', perMonth: 43.89, perYear: 526.68, rows: [NETFLIX(), GYM()] },
  ],
  ended: [PAPER()],
  hidden: [SPOTIFY()],
  accounts: ACCOUNTS(),
  sessionOnly: false,
  ...more,
});
/** One account, read for a year, and nothing found in it. */
const BARE = (more = {}) => LIST({
  basis: { from: YEAR.from, to: YEAR.to, accounts: 1, bookings: 420, longestDays: 366, shortestDays: 366, short: false },
  totals: { perMonthIncome: 0, perMonthExpense: 0, perYearExpense: 0 }, otherCurrency: 0, unseen: '', income: [], groups: [], ended: [], hidden: [],
  accounts: [account(GIRO, 'Girokonto', { active: true })], ...more,
});

const CANDIDATES = [
  { id: 'b-1', day: '2026-12-12', name: 'ADAC', amount: -54, currency: 'EUR' },
  { id: 'b-2', day: '2026-12-03', name: '', amount: -7.5, currency: 'EUR' },
  { id: 'b-3', day: '2026-11-20', name: 'Zinsen', amount: 4.2, currency: 'EUR' },
];
const RHYTHMS = [{ id: 'monthly', label: 'Monatlich' }, { id: 'quarterly', label: 'Vierteljährlich' }, { id: 'yearly', label: 'Jährlich' }];
const PREVIEWS = { 'b-1': { name: 'ADAC', rhythm: 'yearly', rhythms: RHYTHMS, guessed: true, count: 2, first: '2025-12-12' }, 'b-3': { name: 'Zinsen', rhythm: 'monthly', rhythms: RHYTHMS, guessed: false, count: 1, first: '2026-11-20' } };

/** What takes a press of the user's: Girovo answers each only once per press. */
const PRESS = new Set([
  'girovo.page layer', 'girovo.bank load',
  ...['rename', 'hide', 'restore', 'remind', 'add', 'show', 'letterOut'].map((m) => `girovo.contracts ${m}`),
]);

/** The module, started, with a Girovo that answers from `data` and keeps what it was asked. */
function start(data = {}, globals = {}) {
  const context = vm.createContext({ ...globals });
  vm.runInContext(fs.readFileSync(path.join(HERE, 'files', 'module.js'), 'utf8'), context);
  const provided = {};
  const asks = [];
  const girovo = { list: LIST(), stored: {}, candidates: CANDIDATES, previews: PREVIEWS, refuse: {}, ...data };
  const state = { presses: 0, pressAsks: 0, most: 0, noPress: 0, dirty: false, layer: null, added: 0 };
  const rowsOf = () => [...girovo.list.income, ...girovo.list.groups.flatMap((g) => g.rows), ...girovo.list.ended, ...girovo.list.hidden];
  const answer = (contract, method, input) => {
    const name = `${contract} ${method}`;
    const pressed = PRESS.has(name);
    if (pressed) state.pressAsks += 1;
    const refused = girovo.refuse[name];
    if (refused) throw { code: refused, message: 'refused', retry: 'later' };
    if (pressed) {
      if (state.presses < 1) {
        state.noPress += 1;
        throw { code: 'girovo.no-press', message: 'nothing was pressed', retry: 'later' };
      }
      state.presses -= 1;
    }
    if (contract === 'girovo.page') {
      if (method === 'layer') {
        state.layer = input;
        return { open: true };
      }
      if (method === 'close' && input?.surface === 'layer') state.layer = null;
      if (method === 'draw' && input?.surface === 'layer') {
        if (!state.layer) throw { code: 'girovo.page.not-open', message: 'the layer is not open', retry: 'later' };
        // A drawing says whether a press beside the dialog closes it.
        state.keep = input.keep === true;
      }
      return null;
    }
    if (contract === 'girovo.storage') {
      if (girovo.stored === null) throw { code: 'girovo.storage.failed', message: 'no storage', retry: 'later' };
      if (method === 'get') return { value: girovo.stored[input.key] ?? null };
      if (method === 'set') {
        girovo.stored[input.key] = input.value;
        return { saved: true };
      }
    }
    if (contract === 'girovo.bank' && method === 'load') return { started: girovo.started ?? true };
    if (contract === 'girovo.contracts') {
      if (method === 'list') {
        if (!girovo.list) throw { code: 'girovo.contracts.failed', message: 'no list', retry: 'later' };
        return girovo.list;
      }
      if (method === 'candidates') return girovo.candidates.filter((c) => !input?.query || c.name.toLowerCase().includes(input.query.toLowerCase()));
      if (method === 'preview') return girovo.previews[input.booking] ?? null;
      if (method === 'letter') {
        // Girovo writes it only while the module has its layer open.
        if (!state.layer) throw { code: 'girovo.page.not-open', message: 'the layer is not open', retry: 'later' };
        return { text: `[Vor- und Nachname]\n\nKündigung ${input.id}\nKundennummer: ${input.customerNumber ?? '[bitte eintragen]'}\nzum ${input.end ?? 'nächstmöglichen Zeitpunkt'}` };
      }
      if (method === 'letterOut') return { done: girovo.done ?? true };
      if (method === 'show') return { shown: true };
      const found = rowsOf().find((r) => r.id === input.id);
      if (girovo.unsaved) return { saved: false };
      if (method === 'rename') {
        found.ownName = input.name;
        found.name = input.name || found.bankName || found.name;
      } else if (method === 'remind') found.reminder = input.reminder ? { ...input.reminder, near: false } : null;
      else if (method === 'hide') {
        for (const g of girovo.list.groups) g.rows = g.rows.filter((r) => r !== found);
        girovo.list.income = girovo.list.income.filter((r) => r !== found);
        girovo.list.ended = girovo.list.ended.filter((r) => r !== found);
        girovo.list.hidden.push(found);
      } else if (method === 'restore') {
        girovo.list.hidden = girovo.list.hidden.filter((r) => r !== found);
        girovo.list.groups.at(-1).rows.push(found);
      } else if (method === 'add') {
        state.added += 1;
        girovo.list.groups.at(-1).rows.push(row(`c-${8 + state.added}`, input.name || 'ADAC', -54, { manual: true, rhythm: input.rhythm }));
      } else throw { code: 'kernel.not-granted', message: name, retry: 'never' };
      // Girovo says that its data changed once the module's answer is in (see `after`).
      state.dirty = true;
      return { saved: true };
    }
    throw { code: 'kernel.not-granted', message: name, retry: 'never' };
  };
  const entry = vm.runInContext('girovoModule', context);
  entry.activate({
    self: { id: 'girovo-contracts', version: '0', realm: 'worker' },
    core: { api: '1.4.0' },
    provide: (name, methods) => (provided[name] = methods),
    host: {
      ask: async (contract, method, input) => {
        // Across the wall only plain data travels.
        const sent = input === undefined ? undefined : plain(input);
        asks.push({ contract, method, input: sent });
        // An answer the test holds back until it lets it go.
        await girovo.gate?.(`${contract} ${method}`, sent);
        return plain(answer(contract, method, sent) ?? null);
      },
    },
    files: { read: async () => new ArrayBuffer(0) },
    log: () => {},
  });
  const page = provided['page.payments@1.0.0'];
  const of = (contract, method) => asks.filter((a) => a.contract === contract && a.method === method).map((a) => a.input);
  const drawings = (surface) => of('girovo.page', 'draw').filter((d) => (d.surface === 'layer') === (surface === 'layer'));
  /** What was drawn last: the view, or the layer. */
  const view = () => drawings('place').at(-1);
  const layer = () => drawings('layer').at(-1);
  /** Girovo tells of a change of its data after the event that made it. */
  const after = async () => {
    state.most = Math.max(state.most, state.pressAsks);
    state.pressAsks = 0;
    state.presses = 0;
    if (!state.dirty) return;
    state.dirty = false;
    await page.changed({ what: 'data' });
  };
  /** A press: a click, or a pick from a list. It stands for one thing Girovo shows or changes. */
  const press = async (event) => {
    state.presses = 1;
    await page.event(event);
    await after();
  };
  const click = (key, surface) => press({ key, type: 'click', ...(surface ? { surface } : {}) });
  const tap = (key) => click(key, 'layer');
  /** Typing, and leaving a field: no press. */
  const type = async (key, value, kind = 'input') => {
    await page.event({ key, type: kind, value, surface: 'layer' });
    await after();
  };
  const pick = (key, value) => press({ key, type: 'change', value, surface: 'layer' });
  /** The short name a contract or an account has in the view's keys, found by what its element says. */
  const short = (prefix, label) => {
    const found = elements(view().body).find((n) => n.key?.startsWith(`${prefix}:`) && text(n).includes(label));
    assert.ok(found, `${prefix} ${label}`);
    return found.key.slice(prefix.length + 1);
  };
  const k = (what, label) => `${what}:${short(['load', 'year', 'retry'].includes(what) ? 'account' : 'item', label)}`;
  const toasts = () => of('girovo.page', 'toast');
  return { provided, page, asks, girovo, state, of, view, layer, drawings, click, tap, type, pick, press, k, toasts };
}

/** A started module with its view open. */
async function opened(data, look = LOOK, globals) {
  const m = start(data, globals);
  await m.page.open({ look });
  return m;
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
const said = (drawing) => text({ children: [...(drawing.body ?? []), ...(drawing.foot ?? [])] });
const all = (drawing) => elements([...(drawing.body ?? []), ...(drawing.foot ?? [])]);
const byKey = (drawing, key) => all(drawing).find((n) => n.key === key);
const byClass = (drawing, name) => all(drawing).filter((n) => new RegExp(`(^| )${name}( |$)`).test(n.attrs?.class ?? ''));
const within = (node, name) => elements([node]).filter((n) => new RegExp(`(^| )${name}( |$)`).test(n.attrs?.class ?? ''));
/** What a key may be made of (the app's lib/kernel/page-clean.ts): an element with another key sends no events. */
const KEY = /^[A-Za-z0-9_.:-]{1,120}$/;
/** What a drawing may be made of at all (the same file). */
const TAGS = new Set(['div', 'span', 'p', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'section', 'header', 'footer', 'label', 'button', 'input', 'select', 'option', 'strong', 'em', 'small', 'hr', 'br', 'dl', 'dt', 'dd']);
/** A drawing Girovo would draw as it stands: known elements, keys that fit and name one element each, nothing that leads anywhere. */
function sound(drawing) {
  const keys = all(drawing).map((n) => n.key).filter((key) => key !== undefined);
  for (const key of keys) assert.match(key, KEY);
  assert.equal(new Set(keys).size, keys.length, 'a key names one element');
  for (const n of all(drawing)) {
    assert.ok(TAGS.has(n.tag), n.tag);
    for (const name of Object.keys(n.attrs ?? {})) assert.ok(!/^(href|src|style|on)/.test(name), name);
    // What an attribute names by key is there.
    for (const ref of ['for', 'aria-controls', 'aria-labelledby', 'aria-describedby']) {
      if (n.attrs?.[ref]) assert.ok(keys.includes(n.attrs[ref]), `${ref} ${n.attrs[ref]}`);
    }
    if (n.on?.length) assert.ok(n.key, 'an element that reports has a key');
  }
  assert.ok(!/url\(|@import|https?:/.test(drawing.styles));
  // No long dash in what is said. A span of days keeps its own, as Girovo writes it.
  assert.ok(!/[\u2014]/.test(said(drawing)));
}

test('it offers what its manifest names and asks only for what its manifest names', async () => {
  const m = await opened();
  assert.deepEqual(Object.keys(m.provided), Object.entries(manifest.provides).map(([name, version]) => `${name}@${version}`));
  assert.deepEqual(Object.keys(m.page).sort(), ['changed', 'close', 'event', 'line', 'open']);
  await m.click('open:ended');
  await m.click(m.k('load', 'Tagesgeld'));
  await m.click(m.k('rename', 'Netflix'));
  const named = Object.keys(manifest.requires.contracts);
  for (const ask of m.asks) assert.ok(named.includes(ask.contract), ask.contract);
  assert.deepEqual([...new Set(m.asks.map((a) => a.contract))].sort(), [...named].sort());
  // The manifest names the data its contracts carry (the app's HOST_DATA), and no more.
  const carried = { 'girovo.page': [], 'girovo.contracts': ['contracts', 'bookings', 'accounts'], 'girovo.bank': ['accounts'], 'girovo.storage': [] };
  assert.deepEqual([...manifest.permissions.data].sort(), [...new Set(named.flatMap((name) => carried[name]))].sort());
  assert.equal(manifest.requires.contracts['girovo.page'], '^1.1');
  // The script ran in a context with no global at all: no fetch, no storage, no document, no timer.
});

test('opening draws the summary, the accounts it rests on, and the groups in their order', async () => {
  const m = await opened();
  const d = m.view();
  sound(d);
  assert.equal(d.surface, undefined);
  assert.equal(d.foot, undefined);
  // Rent and energy apart from everything else, the income, and the year with what a short history misses.
  const figures = byClass(d, 'ct-figure').map((f) => text(f));
  assert.deepEqual(figures, [
    `Wohnen & Energieca.1.035${NBSP}€pro Monat · 2${NBSP}Verträge`,
    `Übrige Fixkostenca.44${NBSP}€pro Monat · 2${NBSP}Verträge`,
    `Eingängeca.3.184${NBSP}€pro Monat · 1${NBSP}regelmäßiger Eingang`,
    `Fixkosten pro Jahrmind.12.942${NBSP}€Vierteljährliche und jährliche Zahlungen zeigt erst ein längerer Verlauf`,
  ]);
  assert.match(text(byClass(d, 'ct-basis')[0]), new RegExp(`^Umbuchungen und Bargeld nicht mitgezählt · 1${NBSP}Vertrag in anderer Währung nicht mitgerechnet$`));
  // Every account with what is in of it, and the way to more.
  assert.deepEqual(byClass(d, 'ct-account').map((a) => text(a)), [
    'Girokonto30.12.2025\u201330.12.2026',
    'Tagesgeldnicht enthaltenUmsätze laden für Tagesgeld',
    `Visa Classic01.10.\u201330.12.2026 · 60${NBSP}Tage Verlauf12 Monate laden für Visa Classic`,
  ]);
  assert.match(said(d), /Kann eine Freigabe erfordern\./);
  // The coverage list names the accounts: the notice about a short history is not drawn.
  assert.equal(byKey(d, 'history:a'), undefined);
  // An account's own id is in no key and nowhere else in the drawing.
  for (const id of [GIRO, TAGES, VISA, 'c-1', 'c-4']) assert.ok(!JSON.stringify(d).includes(id), id);
  // Income first, then the groups, the row that adds one, and the two lists behind their disclosures.
  assert.deepEqual(byClass(d, 'g-head').map((h) => text(h)), [
    `Regelmäßige Eingängeca. 3.184${NBSP}€ pro Monat`,
    `Wohnen & Energieca. 1.035${NBSP}€ pro Monat · ca. 12.415${NBSP}€ im Jahr · 2${NBSP}Verträge`,
    `Abos & Mitgliedschaftenca. 44${NBSP}€ pro Monat · ca. 527${NBSP}€ im Jahr · 2${NBSP}Verträge`,
  ]);
  assert.deepEqual(byClass(d, 'ct-cols').map((c) => text(c)), ['VertragNächster EingangBetragPro Jahr', 'VertragNächste BuchungBetragPro Jahr', 'VertragNächste BuchungBetragPro Jahr']);
  assert.deepEqual(byClass(d, 'ct-name').map((n) => text(n)), ['Arbeit GmbH', 'Hausverwaltung Nord', 'Stadtwerke', 'Netflix', 'Fitnesswelt']);
  assert.match(text(byKey(d, 'add')), /Vertrag hinzufügenAus einer Buchung, die Girovo übersehen hat/);
  assert.equal(byKey(d, 'add').attrs['aria-haspopup'], 'dialog');
  assert.deepEqual(['open:ended', 'open:hidden'].map((key) => [text(byKey(d, key)), byKey(d, key).attrs['aria-expanded']]), [
    ['Vermutlich beendet (1)Nicht in den Summenexpand_more', false],
    ['Ausgeblendet (1)Nicht in den Summenexpand_more', false],
  ]);
  // Closed, a list holds nothing.
  assert.deepEqual([byKey(d, 'list:ended').attrs.hidden, byKey(d, 'list:ended').children], [true, []]);
  // The order on the page.
  const order = said(d);
  const at = ['Fixkosten pro Jahr', 'Konten', 'Regelmäßige Eingänge', 'Wohnen & Energieca. 1.035', 'Abos & Mitgliedschaften', 'Vertrag hinzufügen', 'Vermutlich beendet', 'Ausgeblendet'].map((s) => order.indexOf(s));
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
  assert.ok(at.every((i) => i >= 0));
});

test('a row says who, how often, how much and when, in columns from 768 px and in lines below', async () => {
  const m = await opened();
  const d = m.view();
  const rowOf = (name) => byKey(d, m.k('row', name));
  // Today counts from Girovo's own day.
  assert.equal(text(rowOf('Arbeit GmbH')), [
    'A', 'Arbeit GmbH', `+3.184,27${NBSP}€`, 'monatlich', ` · ca. 38.211${NBSP}€ im Jahr`, ' · , Einkommen', 'Voraussichtlich am 30.12.2026', 'expand_more',
    'Nächster Eingang: 30.12.2026voraussichtlich, heute', `Betrag: +3.184,27${NBSP}€zuletzt 05.12.`, `Pro Jahr: 38.211${NBSP}€`,
  ].join(''));
  assert.match(text(rowOf('Hausverwaltung Nord')), /Nächste Buchung: 02\.01\.2027voraussichtlich, in 3 Tagen/);
  // One that varies is an estimate in whole euros, and one that is late says so.
  assert.match(text(rowOf('Stadtwerke')), new RegExp(`Stadtwerkeca\\. ${MINUS}85${NBSP}€monatlich`));
  assert.match(text(rowOf('Stadtwerke')), /Erwartet am 20\.12\.2026, noch nicht gebucht/);
  assert.match(text(rowOf('Stadtwerke')), /Nächste Buchung: schedule20\.12\.2026erwartet, noch nicht gebucht/);
  assert.match(text(rowOf('Fitnesswelt')), /Erwartet am 28\.12\.2026, noch nicht in den Umsätzen.*28\.12\.2026noch nicht in den Umsätzen/);
  // The account it is paid from where Girovo names one, the price that rose, the reminder, and what the user added.
  assert.match(text(rowOf('Netflix')), /monatlich.* · , Abos · Girokonto/);
  assert.deepEqual(within(rowOf('Netflix'), 'g-tag').map((t) => [text(t), t.attrs.class]), [
    [`Seit September 2026 +1,00${NBSP}€`, 'g-tag g-tag--emphasis'],
    ['notificationsKündbar bis 15.01.2027', 'g-tag g-tag--pending'],
  ]);
  assert.deepEqual(within(rowOf('Fitnesswelt'), 'g-tag').map((t) => text(t)), [`Betrag gestiegen +2,00${NBSP}€`, 'Von dir hinzugefügt']);
  // Money in is green, money out is not.
  assert.equal(within(rowOf('Arbeit GmbH'), 'ct-credit').length, 2);
  assert.equal(within(rowOf('Netflix'), 'ct-credit').length, 0);
  // A plate with letters: a module's page takes no picture.
  assert.deepEqual(within(rowOf('Netflix'), 'g-avatar').map((a) => [text(a), a.attrs['aria-hidden']]), [['N', true]]);
  // The columns and the menu are for 768 px and up, the amount on the name's line and the line of the day for below.
  const item = byKey(d, m.k('item', 'Netflix'));
  assert.equal(within(item, 'ct-wide').length, 5);
  assert.equal(within(item, 'ct-narrow').length, 3);
  assert.match(d.styles, /@media \(max-width: 767\.98px\) \{ \.ct-wide \{ display: none !important; \} \}/);
  assert.match(d.styles, /@media \(min-width: 768px\) \{ \.ct-narrow \{ display: none !important; \} \}/);
  const more = byKey(d, m.k('more', 'Netflix'));
  assert.deepEqual([more.attrs['aria-label'], more.attrs['aria-haspopup'], more.attrs['aria-expanded'], text(more)], ['Aktionen für Netflix', 'menu', false, 'more_horiz']);
});

test('pressing a row folds its details open: the bookings, what a dispute asks for, and what can be done', async () => {
  const m = await opened();
  const rowKey = m.k('row', 'Netflix');
  const detailKey = m.k('detail', 'Netflix');
  assert.deepEqual([byKey(m.view(), rowKey).attrs['aria-expanded'], byKey(m.view(), rowKey).attrs['aria-controls']], [false, detailKey]);
  assert.deepEqual([byKey(m.view(), detailKey).attrs.hidden, byKey(m.view(), detailKey).children], [true, []]);
  await m.click(rowKey);
  let d = m.view();
  sound(d);
  assert.equal(byKey(d, rowKey).attrs['aria-expanded'], true);
  const detail = byKey(d, detailKey);
  assert.equal(detail.attrs.hidden, false);
  assert.equal(text(within(detail, 'ct-detail-line')[0]), `Abos · 24 Buchungen seit 05.01.2025 · per Lastschrift · Girokonto · vorher 12,99${NBSP}€ · 12,00${NBSP}€ mehr im Jahr`);
  assert.equal(text(within(detail, 'ct-ids')[0]), 'Gläubiger-IDDE98ZZZ09999999999MandatsreferenzM-0815');
  // A booking filed under another category than the contract says so.
  assert.deepEqual(within(detail, 'ct-bookings')[0].children.map((li) => text(li)), [
    `05.12.2026${MINUS}13,99${NBSP}€`, `05.11.2026stadiumFreizeit${MINUS}13,99${NBSP}€`, `05.10.2026${MINUS}13,99${NBSP}€`,
  ]);
  const actions = within(detail, 'ct-actions')[0].children;
  assert.deepEqual(actions.map((b) => [b.key.split(':')[0], text(b), / ct-narrow/.test(b.attrs.class)]), [
    ['show', 'Umsätze anzeigen', false], ['rename', 'Umbenennen', true], ['remind', 'Kündigungsfrist ändern …', true], ['letter', 'Kündigungsschreiben', false], ['hide', 'Ausblenden', false],
  ]);
  // Income is not cancelled; one the user added is taken out; an amount that rose says what it was.
  await m.click(m.k('row', 'Arbeit GmbH'));
  await m.click(m.k('row', 'Fitnesswelt'));
  await m.click(m.k('row', 'Stadtwerke'));
  d = m.view();
  assert.deepEqual(within(byKey(d, m.k('detail', 'Arbeit GmbH')), 'ct-actions')[0].children.map((b) => text(b)), ['Umsätze anzeigen', 'Umbenennen', 'Ausblenden']);
  assert.deepEqual(within(byKey(d, m.k('detail', 'Fitnesswelt')), 'ct-actions')[0].children.map((b) => text(b)), ['Umsätze anzeigen', 'Umbenennen', 'Kündigungsfrist …', 'Kündigungsschreiben', 'Entfernen']);
  assert.equal(text(within(byKey(d, m.k('detail', 'Fitnesswelt')), 'ct-detail-line')[0]), `Abos · 24 Buchungen seit 05.01.2025 · vorher 27,90${NBSP}€`);
  assert.equal(text(within(byKey(d, m.k('detail', 'Stadtwerke')), 'ct-detail-line')[0]), 'Energie · 24 Buchungen seit 05.01.2025 · per Lastschrift · Betrag schwankt');
  assert.equal(within(byKey(d, m.k('detail', 'Stadtwerke')), 'ct-ids').length, 0);
  // Pressed again it folds shut, the others stay.
  await m.click(rowKey);
  d = m.view();
  assert.equal(byKey(d, rowKey).attrs['aria-expanded'], false);
  assert.equal(byKey(d, m.k('row', 'Stadtwerke')).attrs['aria-expanded'], true);
  // A key nobody has, or one of another kind: nothing happens.
  const drawn = m.asks.length;
  await m.click('row:k99');
  await m.click(`row:${m.k('load', 'Tagesgeld').split(':')[1]}`);
  await m.click('row:c-4');
  await m.page.event({ key: rowKey, type: 'change', value: 'x' });
  await m.page.event({ key: 'nothing', type: 'hover' });
  await m.page.event({});
  assert.equal(m.asks.length, drawn);
});

test('the menu is drawn in the page, one at a time, and goes on Escape, on the scrim and with a pick', async () => {
  const m = await opened();
  const more = m.k('more', 'Netflix');
  await m.click(more);
  let d = m.view();
  sound(d);
  assert.equal(byKey(d, more).attrs['aria-expanded'], true);
  const menu = byKey(d, m.k('menu', 'Netflix'));
  assert.deepEqual([menu.attrs.role, menu.attrs.class], ['menu', 'g-menu']);
  assert.deepEqual(menu.children.map((i) => [i.attrs.role, i.key.split(':')[0], text(i)]), [
    ['menuitem', 'm.show', 'receipt_longUmsätze anzeigen'],
    ['menuitem', 'm.rename', 'editUmbenennen'],
    ['menuitem', 'm.remind', 'notificationsKündigungsfrist ändern …'],
    ['menuitem', 'm.letter', 'descriptionKündigungsschreiben'],
    ['menuitem', 'm.hide', 'visibility_offAusblendenAus dieser Liste und den Summen nehmen'],
  ]);
  // The scrim stands before the menu and takes the press beside it.
  const anchor = all(d).find((n) => /g-menu-anchor/.test(n.attrs?.class ?? '') && n.children.length === 3);
  assert.deepEqual(anchor.children.map((c) => c.attrs.class), ['g-iconbutton', 'g-scrim', 'g-menu']);
  await m.click('scrim');
  assert.equal(byKey(m.view(), 'scrim'), undefined);
  assert.equal(byKey(m.view(), more).attrs['aria-expanded'], false);
  // Another row's menu takes its place; Escape closes it; Escape with nothing open draws nothing.
  await m.click(more);
  await m.click(m.k('more', 'Arbeit GmbH'));
  d = m.view();
  assert.equal(all(d).filter((n) => n.attrs?.role === 'menu').length, 1);
  assert.deepEqual(byKey(d, m.k('menu', 'Arbeit GmbH')).children.map((i) => text(i)), ['receipt_longUmsätze anzeigen', 'editUmbenennen', 'visibility_offAusblendenAus dieser Liste und den Summen nehmen']);
  await m.page.event({ key: '', type: 'escape' });
  assert.equal(all(m.view()).filter((n) => n.attrs?.role === 'menu').length, 0);
  // Escape names no element, with an empty key or with none.
  await m.click(more);
  await m.page.event({ type: 'escape' });
  assert.equal(all(m.view()).filter((n) => n.attrs?.role === 'menu').length, 0);
  const drawn = m.drawings('place').length;
  await m.page.event({ key: '', type: 'escape' });
  await m.click('scrim');
  assert.equal(m.drawings('place').length, drawn);
  // A pick closes the menu and does what it says. One the user added is taken out, in its own words.
  await m.click(m.k('more', 'Fitnesswelt'));
  assert.match(text(byKey(m.view(), m.k('menu', 'Fitnesswelt'))), /EntfernenAus Verträge & Abos nehmen\. Die Buchungen bleiben\./);
  await m.click(m.k('m.show', 'Fitnesswelt'));
  assert.deepEqual(m.of('girovo.contracts', 'show'), [{ id: 'c-5' }]);
  assert.equal(all(m.view()).filter((n) => n.attrs?.role === 'menu').length, 0);
  assert.equal(m.state.noPress, 0);
});

test('renaming: the dialog is Girovo\'s layer, the name is Girovo\'s to keep', async () => {
  const m = await opened();
  await m.click(m.k('more', 'Netflix'));
  await m.click(m.k('m.rename', 'Netflix'));
  assert.deepEqual(m.state.layer, { title: 'Umbenennen', description: 'Der Name in Girovo. Bei der Bank heißt es weiter NETFLIX INTERNATIONAL B.V.', size: 'sm' });
  let l = m.layer();
  sound(l);
  assert.equal(l.surface, 'layer');
  const field = byKey(l, 'f:name');
  assert.deepEqual([field.tag, field.attrs.value, field.attrs.placeholder, field.attrs.maxlength, field.on], ['input', 'Netflix', 'NETFLIX INTERNATIONAL B.V.', 70, ['input', 'change']]);
  assert.equal(all(l).find((n) => n.tag === 'label').attrs.for, 'f:name');
  assert.deepEqual(l.foot.map((b) => [b.key, text(b), b.attrs.class]), [
    ['x:reset', 'Name der Bank nehmen', 'g-button g-button--tertiary ct-first'], ['x:cancel', 'Abbrechen', 'g-button'], ['x:save', 'Speichern', 'g-button g-button--primary'],
  ]);
  // Typing draws nothing: the field is ahead of the module, and the module only keeps what it holds.
  const drawn = m.drawings('layer').length;
  await m.type('f:name', '  Netflix Familie ');
  assert.equal(m.drawings('layer').length, drawn);
  await m.tap('x:save');
  assert.deepEqual(m.of('girovo.contracts', 'rename'), [{ id: 'c-4', name: 'Netflix Familie' }]);
  // The write, then the layer closed, then what Girovo says changed is read and drawn.
  assert.equal(m.state.layer, null);
  const names = m.asks.map((a) => `${a.contract} ${a.method}`);
  assert.deepEqual(names.slice(names.lastIndexOf('girovo.contracts rename')), ['girovo.contracts rename', 'girovo.page close', 'girovo.contracts list', 'girovo.page draw']);
  assert.deepEqual(m.of('girovo.page', 'close').at(-1), { surface: 'layer' });
  assert.match(text(byKey(m.view(), m.k('row', 'Netflix Familie'))), /Netflix Familie/);
  // The bank's own name typed back in is the same as none, and so is the button that says so.
  await m.click(m.k('row', 'Netflix Familie'));
  await m.click(m.k('rename', 'Netflix Familie'));
  assert.equal(byKey(m.layer(), 'f:name').attrs.value, 'Netflix Familie');
  await m.type('f:name', 'NETFLIX INTERNATIONAL B.V.');
  await m.tap('x:save');
  assert.deepEqual(m.of('girovo.contracts', 'rename').at(-1), { id: 'c-4', name: '' });
  // One without a name of the user's own: the bank's name is the one shown, and there is nothing to take back.
  await m.click(m.k('row', 'Stadtwerke'));
  await m.click(m.k('rename', 'Stadtwerke'));
  assert.equal(m.state.layer.description, 'Der Name in Girovo. Bei der Bank heißt es weiter Stadtwerke.');
  assert.deepEqual(m.layer().foot.map((b) => b.key), ['x:cancel', 'x:save']);
  assert.deepEqual([byKey(m.layer(), 'f:name').attrs.value, byKey(m.layer(), 'f:name').attrs.placeholder], ['', 'Stadtwerke']);
  const writes = m.of('girovo.contracts', 'rename').length;
  await m.tap('x:cancel');
  assert.equal(m.state.layer, null);
  assert.equal(m.of('girovo.contracts', 'rename').length, writes);
  // With no dialog open its keys do nothing.
  const before = m.asks.length;
  await m.tap('x:save');
  await m.type('f:name', 'x');
  assert.equal(m.asks.length, before);
  assert.equal(m.state.noPress, 0);
  assert.deepEqual(m.toasts(), []);
});

test('the reminder: a day that is missing or past is said, a good one is kept with its lead', async () => {
  const m = await opened();
  await m.click(m.k('row', 'Fitnesswelt'));
  await m.click(m.k('remind', 'Fitnesswelt'));
  assert.deepEqual(m.state.layer, { title: 'Kündigungsfrist', description: 'Girovo erinnert dich, bevor du Fitnesswelt nicht mehr kündigen kannst.', size: 'sm' });
  let l = m.layer();
  sound(l);
  const by = () => byKey(m.layer(), 'f:by');
  assert.deepEqual([by().attrs.type, by().attrs.min, by().attrs.value, by().attrs['aria-describedby']], ['date', TODAY, '', 'f:by:note']);
  assert.equal(text(byKey(l, 'f:by:note')), 'Der letzte Tag, an dem deine Kündigung angekommen sein muss.');
  const leads = () => ['lead:7', 'lead:14', 'lead:30'].map((key) => [text(byKey(m.layer(), key)), byKey(m.layer(), key).attrs['aria-pressed']]);
  assert.deepEqual(leads(), [['1 Woche vorher', false], ['2 Wochen vorher', false], ['1 Monat vorher', true]]);
  assert.deepEqual(byClass(l, 'g-segmented').map((s) => [s.attrs.role, s.attrs['aria-label']]), [['group', 'Erinnern']]);
  assert.match(said(l), /Mit „Neue Umsätze melden“ auch als Benachrichtigung\./);
  // None yet: nothing to remove.
  assert.deepEqual(l.foot.map((b) => [b.key, text(b)]), [['x:cancel', 'Abbrechen'], ['x:save', 'Speichern']]);
  await m.tap('x:save');
  assert.deepEqual([text(byKey(m.layer(), 'f:by:note')), by().attrs['aria-invalid'], byKey(m.layer(), 'f:by:note').attrs.role], ['Gib den Tag an, bis zu dem du kündigen kannst.', true, 'alert']);
  await m.type('f:by', '2026-12-29');
  // A new day takes the line away again.
  assert.equal(text(byKey(m.layer(), 'f:by:note')), 'Der letzte Tag, an dem deine Kündigung angekommen sein muss.');
  await m.tap('x:save');
  assert.equal(text(byKey(m.layer(), 'f:by:note')), 'Dieser Tag ist schon vorbei.');
  assert.equal(by().attrs.value, '2026-12-29');
  await m.type('f:by', '2026-02-30', 'change');
  await m.tap('x:save');
  assert.equal(text(byKey(m.layer(), 'f:by:note')), 'Gib den Tag an, bis zu dem du kündigen kannst.');
  assert.deepEqual(m.of('girovo.contracts', 'remind'), []);
  // Today itself is still in time.
  await m.type('f:by', TODAY);
  await m.tap('lead:7');
  assert.deepEqual(leads().map((x) => x[1]), [true, false, false]);
  await m.tap('lead:9');
  assert.deepEqual(leads().map((x) => x[1]), [true, false, false]);
  await m.tap('x:save');
  assert.deepEqual(m.of('girovo.contracts', 'remind'), [{ id: 'c-5', reminder: { by: TODAY, lead: 7 } }]);
  assert.equal(m.state.layer, null);
  assert.match(text(byKey(m.view(), m.k('row', 'Fitnesswelt'))), /notificationsKündbar bis 30\.12\.2026/);
  // The one there is, is the one the dialog opens with, and it can be taken away.
  await m.click(m.k('more', 'Netflix'));
  await m.click(m.k('m.remind', 'Netflix'));
  assert.equal(by().attrs.value, '2027-01-15');
  assert.deepEqual(leads().map((x) => x[1]), [false, true, false]);
  assert.deepEqual(m.layer().foot.map((b) => [b.key, text(b)]), [['x:remove', 'Erinnerung entfernen'], ['x:cancel', 'Abbrechen'], ['x:save', 'Speichern']]);
  await m.tap('x:remove');
  assert.deepEqual(m.of('girovo.contracts', 'remind').at(-1), { id: 'c-4', reminder: null });
  assert.equal(m.state.layer, null);
  assert.ok(!/Kündbar bis 15\.01\.2027/.test(said(m.view())));
  // Income has neither a reminder nor a letter, whatever a key says.
  const before = m.asks.length;
  await m.click(`letter:${m.k('row', 'Arbeit GmbH').split(':')[1]}`);
  await m.click(`remind:${m.k('row', 'Arbeit GmbH').split(':')[1]}`);
  assert.equal(m.asks.length, before);
  assert.equal(m.state.noPress, 0);
});

test('the letter: Girovo writes it, the gaps are marked, and it leaves by Girovo\'s hand', async () => {
  const timers = [];
  const m = await opened({}, LOOK, { setTimeout: (run, ms) => timers.push({ run, ms }) });
  await m.click(m.k('row', 'Netflix'));
  await m.click(m.k('letter', 'Netflix'));
  assert.deepEqual(m.state.layer, { title: 'Kündigungsschreiben', description: 'An Netflix. Girovo schickt nichts ab.', size: 'md' });
  assert.deepEqual(m.of('girovo.contracts', 'letter'), [{ id: 'c-4' }]);
  // One drawing, once the letter is there.
  assert.equal(m.drawings('layer').length, 1);
  let l = m.layer();
  sound(l);
  const preview = () => byKey(m.layer(), 'preview');
  assert.deepEqual([preview().attrs.role, preview().attrs['aria-label'], preview().attrs.tabindex], ['region', 'Vorschau', '0']);
  assert.equal(text(preview()), '[Vor- und Nachname]\n\nKündigung c-4\nKundennummer: [bitte eintragen]\nzum nächstmöglichen Zeitpunkt');
  assert.deepEqual(within(preview(), 'ct-gap').map((g) => text(g)), ['[Vor- und Nachname]', '[bitte eintragen]']);
  assert.deepEqual([byKey(l, 'f:number').attrs.maxlength, byKey(l, 'f:end').attrs.type], [60, 'date']);
  assert.deepEqual(['f:number:note', 'f:end:note'].map((key) => text(byKey(l, key))), ['Steht auf Rechnungen und Briefen des Anbieters.', 'Leer lassen, wenn du es nicht weißt.']);
  assert.match(said(l), /Ergänze noch die Stellen in eckigen Klammern\./);
  assert.deepEqual(l.foot.map((b) => [b.key, text(b)]), [
    ['x:copy', 'content_copyText kopieren'], ['x:print', 'descriptionAls PDF sichern'], ['x:mail', 'mailAls E-Mail öffnen'], ['x:close', 'Schließen'],
  ]);
  // Typing reads nothing; leaving the field does, and the letter is drawn as it then reads.
  await m.type('f:number', ' K-4711 ');
  assert.equal(m.of('girovo.contracts', 'letter').length, 1);
  await m.type('f:number', ' K-4711 ', 'change');
  assert.deepEqual(m.of('girovo.contracts', 'letter').at(-1), { id: 'c-4', customerNumber: 'K-4711' });
  assert.match(text(preview()), /Kundennummer: K-4711/);
  assert.deepEqual(within(preview(), 'ct-gap').map((g) => text(g)), ['[Vor- und Nachname]']);
  await m.type('f:end', '2027-03-31');
  await m.type('f:end', '2027-03-31', 'change');
  assert.deepEqual(m.of('girovo.contracts', 'letter').at(-1), { id: 'c-4', customerNumber: 'K-4711', end: '2027-03-31' });
  assert.match(text(preview()), /zum 2027-03-31/);
  assert.deepEqual([byKey(m.layer(), 'f:number').attrs.value, byKey(m.layer(), 'f:end').attrs.value], [' K-4711 ', '2027-03-31']);
  // Each way out is one ask of Girovo's, with what the fields hold.
  await m.tap('x:print');
  await m.tap('x:mail');
  assert.deepEqual(m.of('girovo.contracts', 'letterOut'), [
    { id: 'c-4', customerNumber: 'K-4711', end: '2027-03-31', way: 'print' }, { id: 'c-4', customerNumber: 'K-4711', end: '2027-03-31', way: 'mail' },
  ]);
  assert.equal(m.state.layer.title, 'Kündigungsschreiben');
  // Copied is said on the button and to a screen reader, for a moment.
  await m.tap('x:copy');
  assert.equal(m.of('girovo.contracts', 'letterOut').at(-1).way, 'copy');
  assert.equal(text(byKey(m.layer(), 'x:copy')), 'checkText kopiert');
  assert.deepEqual(all(m.layer()).filter((n) => n.attrs?.['aria-live']).map((n) => [n.attrs['aria-live'], text(n)]), [['polite', 'Text kopiert']]);
  assert.deepEqual(timers.map((t) => t.ms), [1600]);
  timers[0].run();
  await new Promise((done) => setImmediate(done));
  assert.equal(text(byKey(m.layer(), 'x:copy')), 'content_copyText kopieren');
  // A field emptied again asks for the letter without it.
  await m.type('f:end', '', 'change');
  assert.deepEqual(m.of('girovo.contracts', 'letter').at(-1), { id: 'c-4', customerNumber: 'K-4711' });
  await m.tap('x:close');
  assert.equal(m.state.layer, null);
  assert.deepEqual(m.toasts(), []);
  assert.equal(m.state.noPress, 0);

  // A copy that did not work is said. Without a timer the page works as well.
  const failing = await opened({ done: false });
  await failing.click(failing.k('more', 'Netflix'));
  await failing.click(failing.k('m.letter', 'Netflix'));
  await failing.tap('x:copy');
  assert.deepEqual(failing.toasts(), [{ text: 'Kopieren nicht möglich', tone: 'error' }]);
  assert.equal(text(byKey(failing.layer(), 'x:copy')), 'content_copyText kopieren');
  const plainWorker = await opened();
  await plainWorker.click(plainWorker.k('more', 'Netflix'));
  await plainWorker.click(plainWorker.k('m.letter', 'Netflix'));
  await plainWorker.tap('x:copy');
  assert.equal(text(byKey(plainWorker.layer(), 'x:copy')), 'checkText kopiert');
  // What is typed next takes the word away again.
  await plainWorker.type('f:number', '1');
  assert.equal(text(byKey(plainWorker.layer(), 'x:copy')), 'content_copyText kopieren');
  // A letter that cannot be read is said, and no dialog stays open with nothing to send.
  const unread = await opened({ refuse: { 'girovo.contracts letter': 'girovo.contracts.failed' } });
  await unread.click(unread.k('more', 'Netflix'));
  await unread.click(unread.k('m.letter', 'Netflix'));
  assert.equal(unread.layer(), undefined);
  assert.equal(unread.state.layer, null);
  assert.deepEqual(unread.toasts(), [{ text: 'Das hat nicht geklappt.', tone: 'error' }]);
});

test('a second press while a dialog comes up asks for no second one, and a change Girovo did not make is said', async () => {
  let let_go = () => {};
  const held = new Promise((done) => { let_go = done; });
  const m = await opened({ gate: (name) => (name === 'girovo.page layer' ? held : undefined) });
  await m.click(m.k('more', 'Netflix'));
  m.state.presses = 2;
  const first = m.page.event({ key: m.k('m.rename', 'Netflix'), type: 'click' });
  const second = m.page.event({ key: m.k('m.rename', 'Netflix'), type: 'click' });
  let_go();
  await Promise.all([first, second]);
  assert.equal(m.of('girovo.page', 'layer').length, 1);
  assert.ok(byKey(m.layer(), 'f:name'), 'and the one dialog is drawn');

  // Girovo answers that it kept nothing: the dialog stays, and the user hears of it.
  const kept = await opened();
  await kept.click(kept.k('more', 'Netflix'));
  await kept.click(kept.k('m.rename', 'Netflix'));
  await kept.type('f:name', 'Filme');
  kept.girovo.refuse['girovo.contracts rename'] = undefined;
  kept.girovo.unsaved = true;
  await kept.tap('x:save');
  assert.ok(kept.state.layer, 'the dialog is still open');
  assert.deepEqual(kept.toasts(), [{ text: 'Das hat nicht geklappt.', tone: 'error' }]);
});

test('a reminder for a year Girovo does not take is not sent', async () => {
  const m = await opened();
  await m.click(m.k('more', 'Netflix'));
  await m.click(m.k('m.remind', 'Netflix'));
  await m.type('f:by', '2200-01-01', 'change');
  await m.tap('x:save');
  assert.equal(m.of('girovo.contracts', 'remind').length, 0, 'a year Girovo does not take is not sent');
  assert.ok(m.state.layer);
});

test('adding a contract: a booking is searched and picked, named and given its rhythm', async () => {
  const m = await opened();
  await m.click('add');
  assert.deepEqual(m.state.layer, { title: 'Vertrag hinzufügen', description: 'Wähle eine Buchung des Vertrags. Ähnliche vom selben Empfänger kommen dazu.', size: 'md' });
  assert.deepEqual(m.of('girovo.contracts', 'candidates'), [{}]);
  assert.equal(m.drawings('layer').length, 1);
  let l = m.layer();
  sound(l);
  const search = byKey(l, 'f:query');
  assert.deepEqual([search.attrs.type, search.attrs['aria-label'], search.attrs.placeholder, search.attrs.value, search.on], ['search', 'Buchungen durchsuchen', 'Buchungen durchsuchen', '', ['input']]);
  const picks = () => byClass(m.layer(), 'ct-pick');
  assert.deepEqual(picks().map((b) => text(b)), [`ADAC12.12.2026${MINUS}54,00${NBSP}€`, `Ohne Namen03.12.2026${MINUS}7,50${NBSP}€`, `Zinsen20.11.2026+4,20${NBSP}€`]);
  // A booking's own name is in no key.
  for (const c of CANDIDATES) assert.ok(!JSON.stringify(l).includes(c.id), c.id);
  assert.deepEqual(l.foot.map((b) => [b.key, text(b)]), [['x:cancel', 'Abbrechen']]);
  // The search asks Girovo, and what is typed stays in the field.
  await m.type('f:query', 'zin');
  assert.deepEqual(m.of('girovo.contracts', 'candidates').at(-1), { query: 'zin' });
  assert.deepEqual(picks().map((b) => text(b)), [`Zinsen20.11.2026+4,20${NBSP}€`]);
  assert.equal(byKey(m.layer(), 'f:query').attrs.value, 'zin');
  await m.type('f:query', 'nichts');
  assert.deepEqual(picks(), []);
  assert.match(said(m.layer()), /Keine passende Buchung\./);
  await m.type('f:query', ' ');
  assert.deepEqual(m.of('girovo.contracts', 'candidates').at(-1), {});
  assert.equal(picks().length, 3);
  // A pick turns the layer to the details: its new title takes the pick's press, the preview is read.
  await m.tap(picks()[0].key);
  assert.deepEqual(m.state.layer, { title: 'Als Vertrag merken', size: 'md' });
  assert.deepEqual(m.of('girovo.contracts', 'preview'), [{ booking: 'b-1' }]);
  l = m.layer();
  sound(l);
  assert.equal(text(byClass(l, 'ct-plate')[0]), `ADAC12.12.2026${MINUS}54,00${NBSP}€`);
  assert.deepEqual([byKey(l, 'f:name').attrs.value, byKey(l, 'f:name').attrs.maxlength], ['ADAC', 70]);
  const rhythm = byKey(l, 'f:rhythm');
  assert.deepEqual([rhythm.tag, rhythm.attrs.value, rhythm.on, rhythm.children.map((o) => [o.attrs.value, text(o)])], [
    'select', 'yearly', ['change'], [['monthly', 'Monatlich'], ['quarterly', 'Vierteljährlich'], ['yearly', 'Jährlich']],
  ]);
  assert.equal(text(byKey(l, 'f:rhythm:note')), 'Aus den Buchungen erkannt. Du kannst ihn ändern.');
  assert.match(said(l), /2 Buchungen gehören dazu, die erste am 12\.12\.2025\./);
  assert.deepEqual(l.foot.map((b) => [b.key, text(b)]), [['x:other', 'Andere Buchung'], ['x:cancel', 'Abbrechen'], ['x:save', 'Hinzufügen']]);
  // Back to the list, and to another booking: one whose rhythm is not read from the bookings.
  await m.tap('x:other');
  assert.equal(m.state.layer.title, 'Vertrag hinzufügen');
  assert.equal(byKey(m.layer(), 'f:query').attrs.value, '');
  await m.tap(picks()[2].key);
  assert.equal(byKey(m.layer(), 'f:rhythm:note'), undefined);
  assert.equal(byKey(m.layer(), 'f:rhythm').attrs['aria-describedby'], undefined);
  assert.match(said(m.layer()), /Bisher nur diese Buchung\./);
  // A booking without a name: Girovo finds no others, and there is nothing to add.
  await m.tap('x:other');
  await m.tap(picks()[1].key);
  assert.match(said(m.layer()), /Diese Buchung hat keinen Namen, daher findet Girovo keine weiteren\./);
  assert.deepEqual(m.layer().foot.map((b) => b.key), ['x:other', 'x:cancel']);
  await m.tap('x:save');
  assert.deepEqual(m.of('girovo.contracts', 'add'), []);
  // Named, given another rhythm, and added. Girovo says so itself: the module shows no note.
  await m.tap('x:other');
  await m.tap(picks()[0].key);
  await m.type('f:name', ' ADAC Mitgliedschaft ');
  await m.pick('f:rhythm', 'quarterly');
  await m.pick('f:rhythm', 'hourly');
  await m.tap('x:save');
  assert.deepEqual(m.of('girovo.contracts', 'add'), [{ booking: 'b-1', name: 'ADAC Mitgliedschaft', rhythm: 'quarterly' }]);
  assert.equal(m.state.layer, null);
  assert.deepEqual(m.toasts(), []);
  assert.match(text(byKey(m.view(), m.k('row', 'ADAC Mitgliedschaft'))), /Von dir hinzugefügt/);
  // The name left as the bank gives it is no name of the user's own.
  await m.click('add');
  await m.tap(picks()[2].key);
  await m.type('f:name', 'Zinsen ');
  await m.tap('x:save');
  assert.deepEqual(m.of('girovo.contracts', 'add').at(-1), { booking: 'b-3', name: '', rhythm: 'monthly' });
  // A pick that is not in the list (a key from elsewhere, an old one): nothing happens.
  await m.click('add');
  const before = m.asks.length;
  await m.tap('pick:k1');
  await m.tap('pick:k999');
  assert.equal(m.asks.length, before);
  assert.equal(m.state.noPress, 0);

  // A preview that cannot be read is said in the dialog, with the way back.
  const unread = await opened({ refuse: { 'girovo.contracts preview': 'girovo.contracts.failed' } });
  await unread.click('add');
  await unread.tap(byClass(unread.layer(), 'ct-pick')[0].key);
  assert.match(said(unread.layer()), /Das hat nicht geklappt\./);
  assert.deepEqual(unread.layer().foot.map((b) => b.key), ['x:other', 'x:cancel']);
});

test('hiding, bringing back and showing the bookings are Girovo\'s to do, and the view follows its data', async () => {
  const m = await opened();
  await m.click(m.k('more', 'Netflix'));
  const drawn = m.drawings('place').length;
  await m.click(m.k('m.hide', 'Netflix'));
  assert.deepEqual(m.of('girovo.contracts', 'hide'), [{ id: 'c-4' }]);
  // Girovo shows its own note with the way back: the module shows none.
  assert.deepEqual(m.toasts(), []);
  // The menu closed, then what changed: no drawing of the module's own guess in between.
  assert.equal(m.drawings('place').length, drawn + 2);
  assert.deepEqual(byClass(m.view(), 'ct-name').map((n) => text(n)), ['Arbeit GmbH', 'Hausverwaltung Nord', 'Stadtwerke', 'Fitnesswelt']);
  assert.match(text(byKey(m.view(), 'open:hidden')), /Ausgeblendet \(2\)/);
  await m.click('open:hidden');
  let d = m.view();
  sound(d);
  assert.equal(byKey(d, 'open:hidden').attrs['aria-expanded'], true);
  const hidden = byKey(d, 'list:hidden');
  assert.equal(hidden.attrs.hidden, false);
  assert.deepEqual(within(hidden, 'ct-hidden').map((r) => text(r)), [
    `SSpotify${MINUS}10,99${NBSP}€ · monatlichundoWieder anzeigen: Spotify`, `NNetflix${MINUS}13,99${NBSP}€ · monatlichundoWieder anzeigen: Netflix`,
  ]);
  await m.click(m.k('restore', 'Spotify'));
  assert.deepEqual(m.of('girovo.contracts', 'restore'), [{ id: 'c-7' }]);
  assert.match(text(byKey(m.view(), 'open:hidden')), /Ausgeblendet \(1\)/);
  assert.deepEqual(byClass(m.view(), 'ct-name').map((n) => text(n)).at(-1), 'Spotify');
  // A contract that is not hidden is not brought back, and a hidden one has no dialog.
  const before = m.asks.length;
  await m.click(`restore:${m.k('row', 'Spotify').split(':')[1]}`);
  await m.click(`rename:${m.k('restore', 'Netflix').split(':')[1]}`);
  assert.equal(m.asks.length, before);
  // An ended one is a row like the others, with what can be done with it.
  await m.click('open:ended');
  const ended = byKey(m.view(), 'list:ended');
  assert.match(text(ended), /^Zwei erwartete Buchungen sind ausgeblieben\./);
  assert.match(text(ended), /Zuletzt am 01\.08\.2026/);
  assert.match(text(byKey(m.view(), m.k('row', 'Tageszeitung'))), /Nächste Buchung: Zuletzt 01\.08\.2026/);
  await m.click(m.k('row', 'Tageszeitung'));
  await m.click(m.k('show', 'Tageszeitung'));
  await m.click(m.k('hide', 'Tageszeitung'));
  assert.deepEqual([m.of('girovo.contracts', 'show'), m.of('girovo.contracts', 'hide').at(-1)], [[{ id: 'c-6' }], { id: 'c-6' }]);
  // The last ended one gone, its disclosure is gone too.
  assert.equal(byKey(m.view(), 'open:ended'), undefined);
  assert.equal(m.state.noPress, 0);
  // What the user notes cannot be kept right now: said where the hidden ones are listed.
  const session = await opened({ list: LIST({ sessionOnly: true }), stored: { open: '{"hidden":true}' } });
  assert.match(text(byKey(session.view(), 'list:hidden')), /^Gilt nur für diese Sitzung\. Girovo speichert gerade nichts\./);
});

test('which of the two lists are open is kept, and the view works without that', async () => {
  const m = await opened({ stored: { open: '{"ended":true,"hidden":false}' } });
  assert.deepEqual(m.of('girovo.storage', 'get'), [{ key: 'open' }]);
  assert.deepEqual(['open:ended', 'open:hidden'].map((key) => byKey(m.view(), key).attrs['aria-expanded']), [true, false]);
  assert.equal(m.drawings('place').length, 1);
  await m.click('open:hidden');
  await m.click('open:ended');
  assert.deepEqual(m.of('girovo.storage', 'set'), [{ key: 'open', value: '{"ended":true,"hidden":true}' }, { key: 'open', value: '{"ended":false,"hidden":true}' }]);
  assert.deepEqual(['open:ended', 'open:hidden'].map((key) => byKey(m.view(), key).attrs['aria-expanded']), [false, true]);
  // Opened again, it is as it was left.
  await m.page.close();
  await m.page.open({ look: LOOK });
  assert.deepEqual(['open:ended', 'open:hidden'].map((key) => byKey(m.view(), key).attrs['aria-expanded']), [false, true]);
  // A note that is no such text, and a storage that fails: both lists closed, and they still open.
  for (const stored of [{ open: 'not json' }, { open: '[1]' }, { open: 'null' }, null]) {
    const broken = await opened({ stored });
    assert.deepEqual(['open:ended', 'open:hidden'].map((key) => byKey(broken.view(), key).attrs['aria-expanded']), [false, false]);
    await broken.click('open:ended');
    assert.equal(byKey(broken.view(), 'open:ended').attrs['aria-expanded'], true);
    assert.deepEqual(broken.toasts(), []);
  }
});

test('an account\'s Umsätze are asked of Girovo with the span the account carries', async () => {
  const m = await opened();
  await m.click(m.k('load', 'Tagesgeld'));
  await m.click(m.k('year', 'Visa Classic'));
  assert.deepEqual(m.of('girovo.bank', 'load'), [{ account: TAGES, from: QUARTER.from, to: QUARTER.to }, { account: VISA, from: YEAR.from, to: YEAR.to }]);
  // A button the account does not have asks nothing.
  await m.click(m.k('year', 'Girokonto'));
  await m.click(m.k('load', 'Girokonto'));
  await m.click(m.k('retry', 'Girokonto'));
  await m.click('history:a');
  assert.equal(m.of('girovo.bank', 'load').length, 2);
  // Girovo did not go to the bank (the user said no): nothing is said. A failure is.
  const declined = await opened({ started: false });
  await declined.click(declined.k('load', 'Tagesgeld'));
  assert.deepEqual(declined.toasts(), []);
  const failing = await opened({ refuse: { 'girovo.bank load': 'girovo.bank.bad-input' } });
  await failing.click(failing.k('load', 'Tagesgeld'));
  assert.deepEqual(failing.toasts(), [{ text: 'Die Umsätze ließen sich nicht laden.', tone: 'error' }]);
  // What the load brought comes as a change of the data: read anew, and what was open stays open.
  await m.click(m.k('row', 'Netflix'));
  m.girovo.list = LIST({ accounts: ACCOUNTS().map((a) => (a.id === TAGES ? account(TAGES, 'Tagesgeld', { status: 'loading', from: '', to: '', days: 0 }) : a)) });
  await m.page.changed({ what: 'data' });
  assert.match(text(byClass(m.view(), 'ct-account')[1]), /^Tagesgeldwird geladen …$/);
  assert.equal(byKey(m.view(), m.k('row', 'Netflix')).attrs['aria-expanded'], true);
  // A bank that gives no Umsätze for an account is named among others, with nothing to press.
  m.girovo.list = LIST({ accounts: [...ACCOUNTS(), account('depot', 'Depot', { status: 'unsupported', from: '', to: '', days: 0, load: null })] });
  await m.page.changed({ what: 'data' });
  assert.equal(text(byClass(m.view(), 'ct-account')[3]), 'DepotBank liefert keine Umsätze');
});

test('the states of the data: on its way, nothing loaded, an account that failed, nothing found', async () => {
  // Still on its way: one quiet line.
  let m = await opened({ list: LIST({ loading: true }) });
  sound(m.view());
  assert.deepEqual(m.view().body.map((n) => [n.attrs.role, text(n)]), [['status', 'Verträge werden erkannt …']]);
  // The list did not come at all.
  m = await opened({ list: null });
  assert.deepEqual(m.view().body.map((n) => [n.attrs.class, text(n)]), [['g-error', 'Die Verträge ließen sich nicht lesen.']]);
  // Later it does.
  m.girovo.list = LIST();
  await m.page.changed({ what: 'data' });
  assert.equal(byClass(m.view(), 'ct-name').length, 5);
  // And one that came once stays when the next reading fails.
  m.girovo.list = null;
  await m.page.changed({ what: 'data' });
  assert.equal(byClass(m.view(), 'ct-name').length, 5);

  // Nothing loaded: why, and the way to change it.
  const none = (accounts) => BARE({ basis: null, accounts });
  m = await opened({ list: none([account(GIRO, 'Girokonto', { active: true, status: 'missing', from: '', to: '', days: 0 })]) });
  sound(m.view());
  assert.equal(said(m.view()), 'Umsätze noch nicht geladenGirovo erkennt regelmäßige Zahlungen in deinen Umsätzen, direkt auf diesem Rechner. Das Laden von Girokonto kann eine Freigabe brauchen.Umsätze laden');
  assert.deepEqual([byKey(m.view(), 'basis').attrs.class, m.view().body[0].attrs['aria-label']], ['g-button g-button--primary g-button--xs', 'Verträge und Abos']);
  await m.click('basis');
  assert.deepEqual(m.of('girovo.bank', 'load'), [{ account: GIRO, from: QUARTER.from, to: QUARTER.to }]);
  // An account the bank gives no Umsätze for: nothing to press.
  m = await opened({ list: none([account('depot', 'Depot', { active: true, status: 'unsupported', from: '', to: '', days: 0, load: null })]) });
  assert.equal(said(m.view()), 'Umsätze noch nicht geladenGirovo erkennt regelmäßige Zahlungen in deinen Umsätzen, direkt auf diesem Rechner.');
  await m.click('basis');
  assert.deepEqual(m.of('girovo.bank', 'load'), []);
  // The account on view failed: the bank's reason, and once more.
  m = await opened({ list: none([account(GIRO, 'Girokonto', { active: true, status: 'failed', from: '', to: '', days: 0, error: 'Die Bank antwortet nicht.' })]) });
  assert.equal(said(m.view()), 'Laden fehlgeschlagenDie Bank antwortet nicht. Ohne Umsätze findet Girovo keine Verträge.Erneut versuchen');
  assert.equal(m.view().body[0].attrs.role, 'alert');
  await m.click('basis');
  assert.deepEqual(m.of('girovo.bank', 'load'), [{ account: GIRO, from: QUARTER.from, to: QUARTER.to }]);

  // One account among several failed: no sum is shown, and it says which and why.
  const failedOne = account(TAGES, 'Tagesgeld', { status: 'failed', from: '', to: '', days: 0, error: 'Zeitüberschreitung.' });
  m = await opened({ list: LIST({ incomplete: true, accounts: [account(GIRO, 'Girokonto', { active: true }), failedOne] }) });
  let d = m.view();
  sound(d);
  assert.equal(byClass(d, 'ct-figure').length, 0);
  assert.equal(text(byClass(d, 'g-alert')[0]), 'Laden fehlgeschlagen: TagesgeldZeitüberschreitung. Die Summen kommen, sobald die Umsätze dieses Kontos da sind.Erneut versuchen');
  assert.deepEqual(byClass(d, 'g-head-sub').map((h) => text(h)), [`1${NBSP}regelmäßiger Eingang`, `2${NBSP}Verträge`, `2${NBSP}Verträge`]);
  // The failed one is in the notice, the other is read in full: the list of accounts has nothing to offer.
  assert.equal(byClass(d, 'ct-account').length, 0);
  await m.click(all(d).find((n) => n.key?.startsWith('retry:')).key);
  assert.deepEqual(m.of('girovo.bank', 'load'), [{ account: TAGES, from: QUARTER.from, to: QUARTER.to }]);
  // Two that failed are each named on their button.
  m = await opened({ list: LIST({ incomplete: true, accounts: [account(GIRO, 'Girokonto', { active: true }), failedOne, account(VISA, 'Visa Classic', { status: 'failed', error: '' })] }) });
  assert.equal(text(byClass(m.view(), 'g-alert')[0]), 'Laden fehlgeschlagen: Tagesgeld und Visa ClassicZeitüberschreitung. Die Summen kommen, sobald die Umsätze dieser Konten da sind.Tagesgeld neu ladenVisa Classic neu laden');

  // Nothing found: no bookings at all is another finding than bookings without a rhythm.
  m = await opened({ list: BARE({ basis: { from: YEAR.from, to: YEAR.to, accounts: 1, bookings: 0, longestDays: 0, shortestDays: 0, short: true }, accounts: [account(GIRO, 'Girokonto', { active: true, short: false })] }) });
  d = m.view();
  sound(d);
  assert.equal(text(byClass(d, 'ct-empty')[0]), 'Keine Umsätze im geladenen ZeitraumGeladen: 30.12.2025\u201330.12.2026.');
  assert.equal(byClass(d, 'ct-empty')[0].attrs['aria-label'], 'Keine Verträge erkannt');
  assert.equal(byClass(d, 'ct-figure').length, 0);
  assert.equal(byClass(d, 'ct-basis').length, 0);
  assert.ok(byKey(d, 'add'));
  m = await opened({ list: BARE() });
  assert.equal(text(byClass(m.view(), 'ct-empty')[0]), 'Keine regelmäßigen Zahlungen erkanntIm Zeitraum 30.12.2025\u201330.12.2026 wiederholt sich keine Zahlung regelmäßig.');
  assert.equal(text(byClass(m.view(), 'ct-basis')[0]), 'Umbuchungen und Bargeld nicht mitgezählt');
  // Neither ended nor hidden ones: no disclosure, and no list of accounts for one that is read in full.
  assert.equal(byKey(m.view(), 'open:ended'), undefined);
  assert.equal(byKey(m.view(), 'open:hidden'), undefined);
  assert.equal(byClass(m.view(), 'ct-accounts').length, 0);
});

test('one account with a short history: what it misses, and the one button for a year', async () => {
  const shortGiro = account(GIRO, 'Girokonto', { active: true, from: QUARTER.from, to: QUARTER.to, days: 91, short: true, loadYear: YEAR });
  const basis = { from: QUARTER.from, to: QUARTER.to, accounts: 1, bookings: 80, longestDays: 91, shortestDays: 91, short: true };
  const m = await opened({ list: BARE({ basis, accounts: [shortGiro] }) });
  const d = m.view();
  sound(d);
  assert.match(text(byClass(d, 'ct-empty')[0]), /wiederholt sich keine Zahlung regelmäßig\. Ein längerer Zeitraum hilft oft\.$/);
  // Drawn twice, of which a width shows one: in the summary from 640 px, after the lists below.
  const notices = byClass(d, 'ct-notice');
  assert.deepEqual(notices.map((n) => [n.attrs.class, text(n)]), [
    ['ct-notice ct-sm', `Girokonto reicht 91${NBSP}Tage zurück.Umsätze für 12 Monate ladenKann eine Freigabe erfordern.`],
    ['ct-notice ct-sm-not', `Girokonto reicht 91${NBSP}Tage zurück.Umsätze für 12 Monate ladenKann eine Freigabe erfordern.`],
  ]);
  assert.equal(notices[1].attrs['aria-label'], 'Längerer Verlauf');
  assert.ok(said(d).indexOf('Keine regelmäßigen Zahlungen erkannt') < said(d).lastIndexOf('Girokonto reicht'));
  await m.click('history:a');
  await m.click('history:b');
  assert.deepEqual(m.of('girovo.bank', 'load'), [{ account: GIRO, ...YEAR }, { account: GIRO, ...YEAR }]);
  // A summary of one group, with nothing the history hides: the costs as one figure, an estimate.
  const one = await opened({ list: LIST({ unseen: '', income: [], groups: [LIST().groups[1]], accounts: [account(GIRO, 'Girokonto', { active: true })], otherCurrency: 0 }) });
  assert.deepEqual(byClass(one.view(), 'ct-figure').map((f) => [text(f), f.attrs.class]), [
    [`Fixkostenca.1.078${NBSP}€pro Monat · 2${NBSP}Verträge`, 'ct-figure'],
    ['EingängeKeine regelmäßigen erkanntim geladenen Verlauf', 'ct-figure'],
    [`Fixkosten pro Jahrca.12.942${NBSP}€hochgerechnet aus dem Rhythmus`, 'ct-figure ct-figure--wide'],
  ]);
  assert.equal(byClass(one.view(), 'ct-figures')[0].attrs.class, 'ct-figures');
});

test('each press stands for one thing Girovo shows or changes, and what Girovo holds back is not called a failure', async () => {
  // Every path that asks for something of Girovo's, pressed once each.
  const m = await opened({ stored: { open: '{"ended":true,"hidden":true}' } });
  const steps = [
    () => m.click(m.k('load', 'Tagesgeld')), () => m.click(m.k('year', 'Visa Classic')),
    () => m.click(m.k('row', 'Netflix')), () => m.click(m.k('show', 'Netflix')),
    () => m.click(m.k('rename', 'Netflix')), () => m.type('f:name', 'Kino'), () => m.tap('x:save'),
    () => m.click(m.k('more', 'Kino')), () => m.click(m.k('m.remind', 'Kino')), () => m.type('f:by', '2027-02-01'), () => m.tap('lead:30'), () => m.tap('x:save'),
    () => m.click(m.k('more', 'Kino')), () => m.click(m.k('m.letter', 'Kino')), () => m.type('f:number', '1', 'change'), () => m.tap('x:copy'), () => m.tap('x:print'), () => m.tap('x:mail'), () => m.tap('x:close'),
    () => m.click('add'), () => m.type('f:query', 'a'), () => m.tap(byClass(m.layer(), 'ct-pick')[0].key), () => m.tap('x:other'),
    () => m.tap(byClass(m.layer(), 'ct-pick')[0].key), () => m.pick('f:rhythm', 'monthly'), () => m.tap('x:save'),
    () => m.click(m.k('restore', 'Spotify')), () => m.click(m.k('more', 'Kino')), () => m.click(m.k('m.hide', 'Kino')),
    () => m.click('open:ended'), () => m.page.event({ key: '', type: 'escape' }),
  ];
  for (const step of steps) await step();
  assert.equal(m.state.most, 1, 'no press asked for two');
  assert.equal(m.state.noPress, 0, 'nothing asked without a press');
  assert.deepEqual(m.toasts(), []);
  for (const method of ['rename', 'remind', 'letterOut', 'add', 'restore', 'hide', 'show']) assert.ok(m.of('girovo.contracts', method).length > 0, method);

  // Typing and leaving a field are no press: nothing that takes one is asked for then.
  const typing = await opened();
  await typing.click(typing.k('more', 'Netflix'));
  await typing.click(typing.k('m.letter', 'Netflix'));
  typing.state.most = 0;
  await typing.type('f:number', '12');
  await typing.type('f:number', '12', 'change');
  await typing.type('f:end', '2027-01-01', 'change');
  await typing.page.changed({ what: 'look', look: { ...LOOK, theme: 'dark' } });
  await typing.page.changed({ what: 'data' });
  assert.equal(typing.state.most, 0);

  // Girovo holds back for a reason of its own: nothing is said, and a dialog stays as it is.
  for (const code of ['girovo.no-press', 'girovo.busy', 'girovo.page.not-open', 'girovo.signed-out']) {
    const refuse = Object.fromEntries([...PRESS].filter((name) => name !== 'girovo.page layer').map((name) => [name, code]));
    const quiet = await opened({ refuse, stored: { open: '{"hidden":true}' } });
    await quiet.click(quiet.k('load', 'Tagesgeld'));
    await quiet.click(quiet.k('restore', 'Spotify'));
    await quiet.click(quiet.k('row', 'Netflix'));
    await quiet.click(quiet.k('show', 'Netflix'));
    await quiet.click(quiet.k('hide', 'Netflix'));
    await quiet.click(quiet.k('rename', 'Netflix'));
    await quiet.type('f:name', 'Kino');
    await quiet.tap('x:save');
    await quiet.tap('x:reset');
    assert.equal(quiet.state.layer?.title, 'Umbenennen');
    assert.equal(byKey(quiet.layer(), 'f:name').attrs.value, 'Netflix');
    await quiet.tap('x:cancel');
    await quiet.click(quiet.k('remind', 'Netflix'));
    await quiet.tap('x:save');
    await quiet.tap('x:remove');
    assert.equal(quiet.state.layer?.title, 'Kündigungsfrist');
    await quiet.tap('x:cancel');
    await quiet.click(quiet.k('letter', 'Netflix'));
    await quiet.tap('x:copy');
    await quiet.tap('x:print');
    assert.equal(text(byKey(quiet.layer(), 'x:copy')), 'content_copyText kopieren');
    await quiet.tap('x:close');
    await quiet.click('add');
    await quiet.tap(byClass(quiet.layer(), 'ct-pick')[0].key);
    await quiet.tap('x:save');
    assert.equal(quiet.state.layer?.title, 'Als Vertrag merken');
    assert.deepEqual(quiet.toasts(), [], code);
    // A layer Girovo does not open leaves no dialog behind.
    const shut = await opened({ refuse: { 'girovo.page layer': code } });
    await shut.click('add');
    await shut.click(shut.k('more', 'Netflix'));
    await shut.click(shut.k('m.rename', 'Netflix'));
    assert.deepEqual([shut.drawings('layer').length, shut.toasts().length], [0, 0], code);
    const before = shut.asks.length;
    await shut.tap('x:save');
    assert.equal(shut.asks.length, before);
  }

  // A failure is said, in one plain line, and the dialog stays for another try.
  const refuse = Object.fromEntries([...PRESS].filter((name) => name.startsWith('girovo.contracts')).map((name) => [name, 'girovo.contracts.failed']));
  const failing = await opened({ refuse });
  await failing.click(failing.k('row', 'Netflix'));
  await failing.click(failing.k('hide', 'Netflix'));
  await failing.click(failing.k('show', 'Netflix'));
  await failing.click(failing.k('rename', 'Netflix'));
  await failing.tap('x:save');
  assert.equal(failing.state.layer?.title, 'Umbenennen');
  assert.deepEqual(failing.toasts(), Array(3).fill({ text: 'Das hat nicht geklappt.', tone: 'error' }));
  await failing.tap('x:cancel');
  await failing.click(failing.k('letter', 'Netflix'));
  await failing.tap('x:copy');
  await failing.tap('x:mail');
  assert.deepEqual(failing.toasts().slice(3), [{ text: 'Kopieren nicht möglich', tone: 'error' }, { text: 'Das hat nicht geklappt.', tone: 'error' }]);
  const noLayer = await opened({ refuse: { 'girovo.page layer': 'girovo.page.failed' } });
  await noLayer.click('add');
  assert.deepEqual(noLayer.toasts(), [{ text: 'Das hat nicht geklappt.', tone: 'error' }]);
  assert.equal(noLayer.drawings('layer').length, 0);
});

test('with amounts hidden no figure is on the page, in the view or in a dialog', async () => {
  const m = await opened({ stored: { open: '{"ended":true,"hidden":true}' } }, { ...LOOK, veiled: true });
  await m.click(m.k('row', 'Netflix'));
  await m.click(m.k('row', 'Fitnesswelt'));
  let d = m.view();
  sound(d);
  const amounts = byClass(d, 'ct-amount');
  assert.ok(amounts.length > 40);
  for (const a of amounts) {
    assert.deepEqual([a.attrs.role, a.attrs['aria-label'], text(a), a.attrs.class], ['img', 'Betrag ausgeblendet', `\u2022\u2022\u2022\u2022\u2022${NBSP}€`, 'ct-amount']);
  }
  // No amount of the data stands anywhere in the drawing, whole or rounded.
  const drawn = JSON.stringify(d.body);
  for (const figure of ['3.184', '3184', '13,99', '12,99', '1.035', '12.942', '12.415', '950', '29,90', '27,90', '10,99', '527', '85', '44']) assert.ok(!drawn.includes(figure), figure);
  // What is no amount is still said: days, counts, the words around a figure.
  assert.match(text(byKey(d, m.k('row', 'Netflix'))), new RegExp(`Seit September 2026 \u2022{5}${NBSP}€`));
  assert.match(text(byClass(d, 'ct-figure')[3]), /^Fixkosten pro Jahrmind\.\u2022{5}/);
  assert.match(said(d), /24 Buchungen seit 05\.01\.2025/);
  await m.click('add');
  for (const a of byClass(m.layer(), 'ct-amount')) assert.equal(a.attrs.role, 'img');
  assert.ok(!/54,00|7,50|4,20/.test(JSON.stringify([m.layer().body, m.layer().foot])));
  await m.tap(byClass(m.layer(), 'ct-pick')[0].key);
  assert.ok(!/54,00/.test(JSON.stringify([m.layer().body, m.layer().foot])));
  // Shown again, the view and the dialog are drawn with their figures.
  const before = [m.drawings('place').length, m.drawings('layer').length];
  await m.page.changed({ what: 'look', look: LOOK });
  assert.deepEqual([m.drawings('place').length, m.drawings('layer').length], [before[0] + 1, before[1] + 1]);
  assert.match(text(byKey(m.view(), m.k('row', 'Netflix'))), new RegExp(`${MINUS}13,99${NBSP}€`));
  assert.match(text(byClass(m.layer(), 'ct-plate')[0]), new RegExp(`${MINUS}54,00${NBSP}€`));
  // Only the look changed: Girovo's list is not asked for again.
  assert.equal(m.of('girovo.contracts', 'list').length, 1);
});

test('English is English, and a change of language reads Girovo\'s words anew', async () => {
  const english = () => LIST({
    unseen: 'Quarterly and yearly',
    income: [{ ...SALARY(), rhythm: 'monthly', category: 'Income' }],
    groups: [
      { ...LIST().groups[0], label: 'Housing & energy', rows: [{ ...RENT(), rhythm: 'monthly', category: 'Housing' }, { ...POWER(), rhythm: 'monthly', category: 'Energy' }] },
      { ...LIST().groups[1], label: 'Subscriptions', rows: [{ ...NETFLIX(), rhythm: 'monthly', category: 'Subscriptions' }, { ...GYM(), rhythm: 'monthly' }] },
    ],
  });
  const m = await opened({ stored: { open: '{"ended":true,"hidden":true}' } });
  await m.click(m.k('row', 'Netflix'));
  m.girovo.list = english();
  await m.page.changed({ what: 'look', look: ENGLISH });
  assert.equal(m.of('girovo.contracts', 'list').length, 2);
  const d = m.view();
  sound(d);
  assert.deepEqual(byClass(d, 'ct-figure').map((f) => text(f)), [
    `Housing & energyapprox.€1,035per month · 2${NBSP}contracts`,
    `Other fixed costsapprox.€44per month · 2${NBSP}contracts`,
    `Money inapprox.€3,184per month · 1${NBSP}regular incoming payment`,
    'Fixed costs per yearat least€12,942Quarterly and yearly payments only show in a longer history',
  ]);
  assert.deepEqual(byClass(d, 'ct-account').map((a) => text(a)), [
    'Girokonto30 Dec 2025\u2009\u2013\u200930 Dec 2026',
    'Tagesgeldnot includedLoad transactions for Tagesgeld',
    `Visa Classic1 Oct\u2009\u2013\u200930 Dec 2026 · 60${NBSP}days of history` + 'Load 12 months for Visa Classic',
  ]);
  assert.match(said(d), /May need approval\./);
  assert.deepEqual(byClass(d, 'g-head').map((h) => text(h)), [
    'Regular incoming paymentsapprox. €3,184 per month',
    `Housing & energyapprox. €1,035 per month · approx. €12,415 per year · 2${NBSP}contracts`,
    `Subscriptionsapprox. €44 per month · approx. €527 per year · 2${NBSP}contracts`,
  ]);
  assert.equal(text(byClass(d, 'ct-cols')[0]), 'ContractNext incoming paymentAmountPer year');
  assert.match(text(byKey(d, m.k('row', 'Arbeit GmbH'))), /Next incoming payment: 30\/12\/2026expected, todayAmount: \+€3,184\.27last on 5 Dec/);
  assert.match(text(byKey(d, m.k('row', 'Hausverwaltung Nord'))), /Expected on 02\/01\/2027.*expected, in 3 days/);
  assert.match(text(byKey(d, m.k('row', 'Stadtwerke'))), new RegExp(`approx\\. ${MINUS}€85monthly.*Expected on 20/12/2026, not booked yet`));
  assert.deepEqual(within(byKey(d, m.k('row', 'Netflix')), 'g-tag').map((t) => text(t)), ['Since September 2026 +€1.00', 'notificationsCancel by 15/01/2027']);
  assert.equal(text(within(byKey(d, m.k('detail', 'Netflix')), 'ct-detail-line')[0]), 'Subscriptions · 24 transactions since 05/01/2025 · by direct debit · Girokonto · previously €12.99 · €12.00 more per year');
  assert.deepEqual(within(byKey(d, m.k('detail', 'Netflix')), 'ct-actions')[0].children.map((b) => text(b)), ['Show transactions', 'Rename', 'Change notice period…', 'Cancellation letter', 'Hide']);
  assert.match(text(byKey(d, 'add')), /Add a contractFrom a transaction Girovo missed/);
  assert.match(text(byKey(d, 'open:ended')), /Probably ended \(1\)Not in the totals/);
  assert.match(text(byKey(d, 'list:hidden')), /undoShow again: Spotify/);
  // The dialogs.
  await m.click(m.k('rename', 'Netflix'));
  assert.deepEqual(m.state.layer, { title: 'Rename', description: 'The name in Girovo. Your bank still calls it NETFLIX INTERNATIONAL B.V.', size: 'sm' });
  assert.deepEqual(m.layer().foot.map((b) => text(b)), ['Use the bank\u2019s name', 'Cancel', 'Save']);
  await m.tap('x:cancel');
  await m.click(m.k('remind', 'Netflix'));
  assert.match(said(m.layer()), /Cancel byThe last day your cancellation must have arrived\.Remind me1 week before2 weeks before1 month before/);
  await m.tap('x:cancel');
  await m.click(m.k('letter', 'Netflix'));
  assert.deepEqual(m.layer().foot.map((b) => text(b)), ['content_copyCopy text', 'descriptionSave as PDF', 'mailOpen as email', 'Close']);
  // Back in German with the dialog open: the letter is read anew, and both are drawn.
  m.girovo.list = LIST();
  const letters = m.of('girovo.contracts', 'letter').length;
  await m.page.changed({ what: 'look', look: LOOK });
  assert.equal(m.of('girovo.contracts', 'letter').length, letters + 1);
  // The title over the dialog is Girovo's, and a new one takes a press: it stays as it was opened.
  assert.equal(m.state.layer.title, 'Cancellation letter');
  assert.equal(m.state.noPress, 0);
  assert.deepEqual(m.layer().foot.map((b) => text(b)), ['content_copyText kopieren', 'descriptionAls PDF sichern', 'mailAls E-Mail öffnen', 'Schließen']);
  assert.match(text(byKey(m.view(), 'add')), /Vertrag hinzufügen/);
  await m.tap('x:close');
  await m.page.changed({ what: 'look', look: ENGLISH });
  await m.click('add');
  assert.deepEqual(m.state.layer, { title: 'Add a contract', description: 'Choose one of the contract\u2019s transactions. Similar ones from the same payee are added.', size: 'md' });
  assert.equal(text(byClass(m.layer(), 'ct-pick')[1]), `Unnamed03/12/2026${MINUS}€7.50`);
  await m.tap(byClass(m.layer(), 'ct-pick')[0].key);
  assert.match(said(m.layer()), /NameFrequency.*Read from the transactions\. You can change it\.2 transactions belong to it, the first on 12\/12\/2025\.Another transactionCancelAdd$/);
});

test('the line for the row in Zahlungen: what was found and what it costs a year, and the row\'s glyph', async () => {
  const m = start();
  assert.deepEqual(plain(await m.page.line({ look: LOOK })), { text: `5 erkannt · Fixkosten pro Jahr mind. 12.942${NBSP}€`, icon: 'receipt_long' });
  assert.deepEqual(plain(await m.page.line({ look: ENGLISH })), { text: '5 found · fixed costs at least €12,942 a year', icon: 'receipt_long' });
  assert.deepEqual(plain(await m.page.line({ look: { ...LOOK, veiled: true } })), { text: `5 erkannt · Fixkosten pro Jahr mind. \u2022\u2022\u2022\u2022\u2022${NBSP}€`, icon: 'receipt_long' });
  // It is asked for while no page is open: it reads, and draws nothing.
  assert.deepEqual([...new Set(m.asks.map((a) => `${a.contract} ${a.method}`))], ['girovo.contracts list']);
  m.girovo.list = BARE();
  assert.deepEqual(plain(await m.page.line({ look: LOOK })), { text: 'Noch keine regelmäßigen Zahlungen erkannt', icon: 'receipt_long' });
  assert.deepEqual(plain(await m.page.line({ look: ENGLISH })), { text: 'No regular payments found yet', icon: 'receipt_long' });
  // Nothing to say while the list is on its way, without a basis, or when it does not come.
  for (const list of [LIST({ loading: true }), LIST({ basis: null }), null]) {
    m.girovo.list = list;
    assert.deepEqual(plain(await m.page.line({ look: LOOK })), { text: '', icon: 'receipt_long' });
  }
  assert.deepEqual(plain(await m.page.line({})), { text: '', icon: 'receipt_long' });
});

test('a view that is closed draws nothing more, and a dialog the user closed is gone', async () => {
  const m = await opened();
  await m.click(m.k('row', 'Netflix'));
  await m.click(m.k('rename', 'Netflix'));
  // The user closed the layer (the X, Escape, a press beside it): its keys do nothing from then on.
  await m.page.changed({ what: 'layer', open: false });
  let before = m.asks.length;
  await m.type('f:name', 'Kino');
  await m.tap('x:save');
  await m.page.changed({ what: 'look', look: LOOK });
  assert.equal(m.asks.length, before + 1);
  assert.deepEqual(m.asks.at(-1).input.surface, undefined);
  // The contract a dialog is about goes away while it is open: the layer is closed.
  await m.click(m.k('rename', 'Netflix'));
  m.girovo.list = LIST({ groups: [LIST().groups[0]] });
  await m.page.changed({ what: 'data' });
  assert.equal(m.state.layer, null);
  assert.deepEqual(m.of('girovo.page', 'close').at(-1), { surface: 'layer' });
  assert.deepEqual(byClass(m.view(), 'ct-name').map((n) => text(n)), ['Arbeit GmbH', 'Hausverwaltung Nord', 'Stadtwerke']);
  // While the list of bookings is open, a change of the data reads it anew.
  await m.click('add');
  m.girovo.candidates = CANDIDATES.slice(0, 1);
  await m.page.changed({ what: 'data' });
  assert.equal(byClass(m.layer(), 'ct-pick').length, 1);
  // A drawing Girovo does not take (the dialog went a moment ago, the page is too large) breaks nothing.
  m.girovo.refuse['girovo.page draw'] = 'girovo.page.not-open';
  await m.type('f:query', 'a');
  await m.page.changed({ what: 'data' });
  m.girovo.refuse['girovo.page draw'] = 'girovo.page.too-large';
  await m.page.changed({ what: 'look', look: LOOK });
  await m.click('open:hidden');
  delete m.girovo.refuse['girovo.page draw'];
  assert.deepEqual(m.toasts(), []);
  // Something Girovo tells that this view does not know is nothing to it.
  before = m.asks.length;
  await m.page.changed({ what: 'view', view: { month: null, newest: null, scope: '' } });
  await m.page.changed({});
  assert.equal(m.asks.length, before);

  await m.page.close();
  before = m.asks.length;
  await m.click('add');
  await m.tap('x:cancel');
  await m.page.changed({ what: 'data' });
  await m.page.changed({ what: 'look', look: ENGLISH });
  await m.page.event({ key: '', type: 'escape' });
  assert.equal(m.asks.length, before);
  // Opened again it starts fresh: nothing folded open, no dialog.
  await m.page.open({ look: LOOK });
  assert.ok(all(m.view()).filter((n) => n.key?.startsWith('row:')).every((n) => n.attrs['aria-expanded'] === false));
  await assert.rejects(() => m.page.open({}), (err) => err.code === 'page.payments.bad-input');
});

test('an answer that comes late is dropped: for an older search, a dialog that is closed, a view that is gone', async () => {
  /** Holds back the answers the test names until it lets them go. */
  const held = () => {
    const waiting = [];
    const gate = (match) => (name, input) => (match(name, input) ? new Promise((go) => waiting.push(go)) : undefined);
    return { waiting, gate, release: () => waiting.splice(0).forEach((go) => go()) };
  };
  const settle = () => new Promise((done) => setImmediate(done));

  // The search: what was typed first is answered last, and the list stays the one for what the field holds.
  let h = held();
  let m = await opened({ gate: h.gate((name, input) => name === 'girovo.contracts candidates' && input?.query === 'a') });
  await m.click('add');
  const first = m.type('f:query', 'a');
  await m.type('f:query', 'zin');
  const drawn = m.drawings('layer').length;
  h.release();
  await first;
  assert.equal(m.drawings('layer').length, drawn);
  assert.deepEqual(byClass(m.layer(), 'ct-pick').map((b) => text(b)), [`Zinsen20.11.2026+4,20${NBSP}€`]);
  assert.equal(byKey(m.layer(), 'f:query').attrs.value, 'zin');

  // The letter comes after the user closed the dialog: nothing is drawn into a layer that is gone.
  h = held();
  m = await opened({ gate: h.gate((name) => name === 'girovo.contracts letter') });
  await m.click(m.k('row', 'Netflix'));
  const opening = m.click(m.k('letter', 'Netflix'));
  await settle();
  await m.page.changed({ what: 'layer', open: false });
  h.release();
  await opening;
  assert.equal(m.drawings('layer').length, 0);
  const before = m.asks.length;
  await m.tap('x:copy');
  assert.equal(m.asks.length, before);

  // The list comes after the view closed: nothing is drawn. Opened again in between, only the new one draws.
  h = held();
  m = start({ gate: h.gate((name) => name === 'girovo.contracts list') });
  const gone = m.page.open({ look: LOOK });
  await settle();
  await m.page.close();
  h.release();
  await gone;
  assert.equal(m.drawings('place').length, 0);
  const old = m.page.open({ look: LOOK });
  await settle();
  const fresh = m.page.open({ look: ENGLISH });
  await settle();
  h.release();
  await Promise.all([old, fresh]);
  assert.equal(m.drawings('place').length, 1);
  assert.match(text(byKey(m.view(), 'add')), /Add a contract/);
});

test('a dialog with something typed in it stays open against a press beside it', async () => {
  const m = await opened();
  const layers = () => m.of('girovo.page', 'layer').length;
  await m.click(m.k('row', 'Fitnesswelt'));
  // The reminder: untouched, a press beside it closes it. A day typed or another lead holds it.
  await m.click(m.k('remind', 'Fitnesswelt'));
  assert.deepEqual([m.layer().keep, m.state.keep], [undefined, false]);
  let drawn = m.drawings('layer').length;
  await m.type('f:by', '2027-03-01');
  assert.deepEqual([m.layer().keep, m.state.keep, m.drawings('layer').length], [true, true, drawn + 1]);
  // The drawing repeats what the field holds, so Girovo leaves the field alone.
  assert.equal(byKey(m.layer(), 'f:by').attrs.value, '2027-03-01');
  // Said once, not with every letter; and every later drawing says it again.
  await m.type('f:by', '2027-03-02');
  assert.equal(m.drawings('layer').length, drawn + 1);
  await m.tap('lead:7');
  await m.page.changed({ what: 'look', look: { ...LOOK, theme: 'dark' } });
  await m.page.changed({ what: 'data' });
  assert.deepEqual([m.layer().keep, m.state.keep], [true, true]);
  await m.tap('x:cancel');
  await m.click(m.k('remind', 'Fitnesswelt'));
  assert.equal(m.state.keep, false);
  await m.tap('lead:14');
  assert.equal(m.state.keep, true);
  await m.tap('x:cancel');

  // The letter: held while a field holds something, let go when both are empty again.
  await m.click(m.k('letter', 'Fitnesswelt'));
  assert.equal(m.state.keep, false);
  drawn = m.drawings('layer').length;
  await m.type('f:number', 'K');
  assert.deepEqual([m.state.keep, m.drawings('layer').length], [true, drawn + 1]);
  await m.type('f:number', 'K-');
  assert.equal(m.drawings('layer').length, drawn + 1);
  await m.type('f:end', '2027-03-31', 'change');
  await m.type('f:number', '');
  assert.equal(m.state.keep, true);
  await m.type('f:end', '');
  assert.equal(m.state.keep, false);
  await m.type('f:end', '', 'change');
  assert.equal(m.state.keep, false);
  await m.tap('x:close');

  // Renaming and adding close with a press beside them, as the built-in dialogs do.
  await m.click(m.k('rename', 'Fitnesswelt'));
  await m.type('f:name', 'Studio');
  assert.equal(m.state.keep, false);
  await m.tap('x:cancel');
  await m.click('add');
  await m.type('f:query', 'a');
  await m.tap(byClass(m.layer(), 'ct-pick')[0].key);
  await m.type('f:name', 'Club');
  assert.equal(m.state.keep, false);
  // Holding a dialog is said with a drawing: it asks for no layer and takes no press.
  assert.equal(layers(), 6);
  assert.equal(m.state.noPress, 0);
  assert.equal(m.state.most, 1);
  assert.deepEqual(m.toasts(), []);
});
