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

// Last year is the one a summary opens on.
const Y = new Date().getFullYear() - 1;
const LOOK = { theme: 'light', lang: 'de', locale: 'de-DE', veiled: false };

// What a bank calls an account is the bank's to choose: an "@", a blank, a slash.
const GIRO = '1234567@50010517';
const TAGES = '7654 321/00';
const ACCOUNTS = [
  { id: GIRO, label: 'Girokonto', iban: 'DE02120300000000202051', bookings: true, loaded: { from: `${Y}-01-01`, to: `${Y}-12-31` } },
  { id: 'depot', label: 'Depot', iban: '7001', bookings: false, loaded: null },
  { id: TAGES, label: 'Tagesgeld', iban: 'DE89370400440532013000', bookings: true, loaded: { from: `${Y}-06-01`, to: `${Y}-12-31` } },
];
const CATEGORIES = [
  { id: 'income', label: 'Einkommen', direction: 'in', custom: false, neutral: false, icon: 'work' },
  { id: 'transfer', label: 'Umbuchung', direction: null, custom: false, neutral: true, icon: 'sync_alt' },
  { id: 'groceries', label: 'Lebensmittel', direction: 'out', custom: false, neutral: false, icon: 'shopping_basket' },
  { id: 'health', label: 'Gesundheit', direction: 'out', custom: false, neutral: false, icon: 'ecg_heart' },
  { id: 'insurance', label: 'Versicherungen', direction: 'out', custom: false, neutral: false, icon: 'umbrella' },
  { id: 'taxes', label: 'Steuern', direction: 'out', custom: false, neutral: false, icon: 'account_balance' },
  { id: 'c_spenden', label: 'Spenden', direction: 'out', custom: true, neutral: false, icon: 'sell' },
];
const booking = (key, account, day, amount, name, category, more = {}) => ({
  key, account, day, valueDay: day, amount, currency: 'EUR', name, iban: 'DE75512108001245126199', purpose: `Zweck ${key}`, category, note: '', ...more,
});
const BOOKINGS = [
  booking('b1', GIRO, `${Y}-03-04`, -40, 'UNICEF Deutschland', 'c_spenden', { note: 'Quittung liegt bei' }),
  booking('b2', GIRO, `${Y}-07-01`, -100, 'Praxis Dr. Beispiel', 'health', { parts: [{ category: 'health', amount: -70 }, { category: 'groceries', amount: -30 }] }),
  booking('b3', GIRO, `${Y}-02-10`, -212.4, '=HYPERLINK("https://example.org")', 'insurance'),
  booking('b4', TAGES, `${Y}-09-09`, 55.5, 'Finanzamt', 'taxes'),
  booking('b5', GIRO, `${Y}-05-05`, -12, 'Supermarkt', 'groceries'),
  booking('b6', GIRO, `${Y}-08-08`, -9, 'Apotheke Zuerich', 'health', { currency: 'CHF' }),
  booking('b7', GIRO, `${Y - 1}-12-30`, -80, 'Zahnarzt', 'health'),
  booking('b8', GIRO, `${Y}-01-15`, 3000, 'Arbeit GmbH', 'income'),
  booking('b9', 'depot', `${Y}-04-04`, -500, 'Depot', 'taxes'),
];
const RECEIPTS = [{ id: 'r1', booking: 'b1', name: 'Quittung.pdf' }, { id: 'r2', booking: 'b3', name: 'Police.pdf' }, { id: 'r3', booking: 'b5', name: 'Bon.jpg' }];

/** The module, started, with a Girovo that answers from `data` and keeps what it was asked. */
function start(data = {}) {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(HERE, 'files', 'module.js'), 'utf8'), context);
  const provided = {};
  const asks = [];
  const girovo = { accounts: ACCOUNTS, categories: CATEGORIES, bookings: BOOKINGS, receipts: RECEIPTS, saved: true, ...data };
  const answer = (contract, method, input) => {
    const refused = girovo.refuse?.[`${contract} ${method}`];
    if (refused) throw { code: refused, message: 'refused', retry: 'later' };
    if (contract === 'girovo.bookings' && method === 'accounts') return { accounts: girovo.accounts };
    if (contract === 'girovo.bookings' && method === 'categories') return { categories: girovo.categories };
    if (contract === 'girovo.bookings' && method === 'bookings') return { bookings: girovo.bookings.filter((b) => b.day >= input.from && b.day <= input.to) };
    if (contract === 'girovo.receipts' && method === 'names') return { receipts: girovo.receipts.filter((r) => input.bookings.includes(r.booking)) };
    if (contract === 'girovo.receipts' && method === 'zip') {
      if (girovo.unreadable) throw { code: 'girovo.receipts.unreadable', message: 'a receipt could not be read', retry: 'later' };
      return { saved: girovo.saved };
    }
    if (contract === 'girovo.files' && method === 'save') return { saved: girovo.saved };
    if (contract === 'girovo.bank' && method === 'load') return { started: true };
    if (contract === 'girovo.print' && method === 'sheet') return { started: true };
    if (contract === 'girovo.page') return null;
    throw { code: 'kernel.not-granted', message: `${contract} ${method}`, retry: 'never' };
  };
  const entry = vm.runInContext('girovoModule', context);
  entry.activate({
    self: { id: 'girovo-taxyear', version: '0', realm: 'worker' },
    core: { api: '1.3.0' },
    provide: (name, methods) => (provided[name] = methods),
    host: {
      ask: async (contract, method, input) => {
        // Across the wall only plain data travels.
        const sent = input === undefined ? undefined : plain(input);
        asks.push({ contract, method, input: sent });
        return plain(answer(contract, method, sent));
      },
    },
    files: { read: async () => new ArrayBuffer(0) },
    log: () => {},
  });
  const page = provided['page.analysis@1.0.0'];
  const of = (contract, method) => asks.filter((a) => a.contract === contract && a.method === method).map((a) => a.input);
  const drawing = () => of('girovo.page', 'draw').at(-1);
  /** The key of a tick or of an account's load button, found the way a user finds it: by what it says. */
  const key = (kind, label) => `${kind}:${shortOf(drawing(), kind === 'load' ? 'account' : kind, label)}`;
  return { provided, page, asks, girovo, of, drawing, key };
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
const byKey = (drawing, key) => elements([...drawing.body, ...(drawing.foot ?? [])]).find((n) => n.key === key);
const rowOf = (drawing, key) => elements(drawing.body).find((n) => n.tag === 'li' && n.key === key);
/** What a key may be made of (the app's lib/kernel/page-clean.ts): an element with another key sends no events. */
const KEY = /^[A-Za-z0-9_.:-]{1,120}$/;
const ticks = (drawing, kind) => elements(drawing.body).filter((n) => n.tag === 'input' && n.key?.startsWith(`${kind}:`));
const shortOf = (drawing, kind, label) => ticks(drawing, kind).find((n) => n.attrs['aria-label'] === label)?.key.split(':')[1];
const tick = (drawing, kind, label) => ticks(drawing, kind).find((n) => n.attrs['aria-label'] === label);
const row = (drawing, kind, label) => rowOf(drawing, `${kind[0]}:${shortOf(drawing, kind, label)}`);
const loadOf = (drawing, label) => byKey(drawing, `load:${shortOf(drawing, 'account', label)}`);

test('it offers what its manifest names, asks only for what its manifest names, and reaches for nothing', async () => {
  const m = start();
  assert.deepEqual(Object.keys(m.provided), Object.entries(manifest.provides).map(([name, version]) => `${name}@${version}`));
  assert.deepEqual(Object.keys(m.page).sort(), ['changed', 'close', 'event', 'open']);
  await m.page.open({ look: LOOK });
  await m.page.event({ key: 'csv', type: 'click' });
  await m.page.event({ key: 'zip', type: 'click' });
  await m.page.event({ key: m.key('load', 'Tagesgeld'), type: 'click' });
  await m.page.event({ key: 'pdf', type: 'click' });
  const named = Object.keys(manifest.requires.contracts);
  for (const ask of m.asks) assert.ok(named.includes(ask.contract), ask.contract);
  assert.deepEqual([...new Set(m.asks.map((a) => a.contract))].sort(), [...named].sort());
  // The script ran in a context with no global at all: no fetch, no storage, no document.
});

test('opening draws the year, the accounts with Umsätze and the categories with their sums', async () => {
  const m = start();
  await m.page.open({ look: LOOK });
  const d = m.drawing();
  const year = byKey(d, 'year');
  assert.equal(year.attrs.value, String(Y));
  assert.deepEqual(year.children.map((o) => o.attrs.value), [...new Set([new Date().getFullYear(), Y, Y - 1])].map(String));
  // A Depot has no Umsätze and is not offered.
  assert.deepEqual(ticks(d, 'account').map((n) => [n.attrs['aria-label'], n.attrs.checked]), [['Girokonto', true], ['Tagesgeld', true]]);
  assert.match(text(row(d, 'account', 'Girokonto')), /Girokonto.*Ganzes Jahr geladen/);
  assert.match(text(row(d, 'account', 'Tagesgeld')), new RegExp(`Tagesgeld.*Nur 01\\.06\\.${Y} bis 31\\.12\\.${Y} geladen.*Ganzes Jahr laden`));
  assert.ok(!loadOf(d, 'Girokonto') && loadOf(d, 'Tagesgeld'));
  // Every key is one Girovo takes, and names one element: an account's own id is in none of them.
  const keys = elements([...d.body, ...d.foot]).map((n) => n.key).filter((k) => k !== undefined);
  for (const k of keys) assert.match(k, KEY);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(!JSON.stringify(d).includes(GIRO) && !JSON.stringify(d).includes(TAGES));
  // A tick is named by its line and described by what stands under it.
  const giro = tick(d, 'account', 'Girokonto');
  assert.equal(text(byKey(d, giro.attrs['aria-describedby'])), 'Ganzes Jahr geladen');
  // Spending first, then money in; a neutral category is not listed. The usual ones and the user's own are picked.
  assert.deepEqual(
    ticks(d, 'category').map((n) => [n.attrs['aria-label'], n.attrs.checked]),
    [['Lebensmittel', false], ['Gesundheit', true], ['Versicherungen', true], ['Steuern', true], ['Spenden', true], ['Einkommen', false]],
  );
  // A split booking counts with its share, a foreign currency not at all, last year's not in this one.
  assert.match(text(row(d, 'category', 'Gesundheit')), /Gesundheit1 Umsatzmind\.\u221270,00\u00a0€/);
  assert.match(text(row(d, 'category', 'Lebensmittel')), /2 Umsätze.*\u221242,00\u00a0€/);
  assert.match(text(row(d, 'category', 'Steuern')), /\+55,50\u00a0€/);
  assert.match(text({ children: d.body }), /1 Umsatz in Fremdwährung nicht enthalten\./);
  assert.match(text({ children: d.body }), /2 Belege kommen mit ins ZIP\./);
  assert.match(text({ children: d.body }), new RegExp(`Für ${Y} fehlen Umsätze`));
  assert.deepEqual(d.foot.map((b) => [b.key, b.attrs.disabled]), [['csv', false], ['zip', false], ['pdf', false]]);
  // Nothing in the drawing leads anywhere.
  for (const n of elements([...d.body, ...d.foot])) {
    assert.ok(!['a', 'img', 'iframe', 'script', 'form', 'link'].includes(n.tag), n.tag);
    for (const name of Object.keys(n.attrs ?? {})) assert.ok(!/^(href|src|style|on)/.test(name), name);
  }
  assert.ok(!/url\(|@import|https?:/.test(d.styles));
});

test('what the user ticks and picks is what the next drawing shows', async () => {
  const m = start();
  await m.page.open({ look: LOOK });
  await m.page.event({ key: m.key('category', 'Gesundheit'), type: 'change', checked: false });
  await m.page.event({ key: m.key('category', 'Lebensmittel'), type: 'change', checked: true });
  let d = m.drawing();
  assert.equal(tick(d, 'category', 'Gesundheit').attrs.checked, false);
  assert.equal(tick(d, 'category', 'Lebensmittel').attrs.checked, true);
  assert.match(text({ children: d.body }), /3 Belege kommen mit ins ZIP\./);

  // Without the account that is only partly loaded the year is whole: no "mind.", no warning.
  await m.page.event({ key: m.key('account', 'Tagesgeld'), type: 'change', checked: false });
  d = m.drawing();
  assert.equal(tick(d, 'account', 'Tagesgeld').attrs.checked, false);
  assert.ok(!loadOf(d, 'Tagesgeld'));
  assert.ok(!/mind\.|fehlen Umsätze/.test(text({ children: d.body })));
  assert.ok(!/55,50/.test(text(row(d, 'category', 'Steuern'))));

  await m.page.event({ key: m.key('account', 'Girokonto'), type: 'change', checked: false });
  d = m.drawing();
  assert.match(text({ children: d.body }), /Wähle mindestens ein Konto\./);
  assert.deepEqual(d.foot.map((b) => b.attrs.disabled), [true, true, true]);

  // Another year: its own bookings, its own receipts.
  await m.page.event({ key: m.key('account', 'Girokonto'), type: 'change', checked: true });
  await m.page.event({ key: m.key('category', 'Gesundheit'), type: 'change', checked: true });
  const drawnBefore = m.of('girovo.page', 'draw').length;
  await m.page.event({ key: 'year', type: 'change', value: String(Y - 1) });
  // One drawing, made once the year's receipts are known.
  assert.equal(m.of('girovo.page', 'draw').length, drawnBefore + 1);
  d = m.drawing();
  assert.equal(byKey(d, 'year').attrs.value, String(Y - 1));
  assert.match(text(row(d, 'category', 'Gesundheit')), /1 Umsatz.*\u221280,00\u00a0€/);
  assert.deepEqual(m.of('girovo.receipts', 'names').at(-1), { bookings: ['b7'] });
  // A year that is not offered, a key nobody has: nothing happens.
  const before = m.asks.length;
  await m.page.event({ key: 'year', type: 'change', value: '1066' });
  await m.page.event({ key: 'category:k99', type: 'change', checked: true });
  await m.page.event({ key: 'category:health', type: 'change', checked: true });
  await m.page.event({ key: `account:${GIRO}`, type: 'change', checked: false });
  await m.page.event({ key: 'load:k98', type: 'click' });
  // A category's short name is none of an account: it loads nothing.
  await m.page.event({ key: `load:${m.key('category', 'Gesundheit').split(':')[1]}`, type: 'click' });
  assert.equal(m.asks.length, before);
});

test('a load is asked of Girovo, for the account and the year', async () => {
  const m = start();
  await m.page.open({ look: LOOK });
  await m.page.event({ key: m.key('load', 'Tagesgeld'), type: 'click' });
  assert.deepEqual(m.of('girovo.bank', 'load'), [{ account: TAGES, from: `${Y}-01-01`, to: `${Y}-12-31` }]);
  // What Girovo read comes as a change of the data: the module reads anew and keeps what was chosen.
  await m.page.event({ key: m.key('category', 'Steuern'), type: 'change', checked: false });
  m.girovo.accounts = ACCOUNTS.map((a) => (a.id === TAGES ? { ...a, loaded: { from: `${Y}-01-01`, to: `${Y}-12-31` } } : a));
  await m.page.changed({ what: 'data' });
  const d = m.drawing();
  assert.ok(!loadOf(d, 'Tagesgeld'));
  assert.equal(tick(d, 'category', 'Steuern').attrs.checked, false);
  assert.ok(!/mind\./.test(text({ children: d.body })));
  // Girovo did not start it for a reason of its own (nothing pressed, something else in front): nothing is said.
  const quiet = start({ refuse: { 'girovo.bank load': 'girovo.busy' } });
  await quiet.page.open({ look: LOOK });
  await quiet.page.event({ key: quiet.key('load', 'Tagesgeld'), type: 'click' });
  assert.deepEqual(quiet.of('girovo.page', 'toast'), []);
  const failing = start({ refuse: { 'girovo.bank load': 'girovo.bank.bad-input' } });
  await failing.page.open({ look: LOOK });
  await failing.page.event({ key: failing.key('load', 'Tagesgeld'), type: 'click' });
  assert.deepEqual(failing.of('girovo.page', 'toast'), [{ text: 'Die Umsätze ließen sich nicht laden.', tone: 'error' }]);
});

test('the CSV: one row per line, a share where a booking is split, nothing a spreadsheet would run', async () => {
  const m = start();
  await m.page.open({ look: LOOK });
  await m.page.event({ key: 'csv', type: 'click' });
  const [file] = m.of('girovo.files', 'save');
  assert.equal(file.name, `Steuerjahr_${Y}.csv`);
  assert.equal(file.type, 'text/csv');
  const lines = file.text.replace(/^\uFEFF/, '').split('\r\n');
  assert.equal(lines[0], 'Kategorie;Buchungstag;Wertstellung;Konto;Name;Verwendungszweck;Betrag;Gesamtbetrag (aufgeteilt);Notiz;Belege');
  assert.deepEqual(lines.slice(1, -1), [
    `Versicherungen;10.02.${Y};10.02.${Y};DE02120300000000202051;"'=HYPERLINK(""https://example.org"")";Zweck b3;-212,40;;;${Y}-02-10 =HYPERLINK(_https_example.org_) Police.pdf`,
    `Gesundheit;01.07.${Y};01.07.${Y};DE02120300000000202051;Praxis Dr. Beispiel;Zweck b2;-70,00;-100,00;;`,
    `Spenden;04.03.${Y};04.03.${Y};DE02120300000000202051;UNICEF Deutschland;Zweck b1;-40,00;;Quittung liegt bei;${Y}-03-04 UNICEF Deutschland Quittung.pdf`,
    `Steuern;09.09.${Y};09.09.${Y};DE89370400440532013000;Finanzamt;Zweck b4;55,50;;;`,
  ]);
  assert.deepEqual(m.of('girovo.page', 'toast'), [{ text: 'Jahresübersicht als CSV gespeichert', tone: 'success' }]);
  // A save the user called off says nothing.
  const quiet = start({ saved: false });
  await quiet.page.open({ look: LOOK });
  await quiet.page.event({ key: 'csv', type: 'click' });
  assert.deepEqual(quiet.of('girovo.page', 'toast'), []);
  // One Girovo refused because nothing was pressed says nothing either; one that failed is said.
  const unpressed = start({ refuse: { 'girovo.files save': 'girovo.no-press' } });
  await unpressed.page.open({ look: LOOK });
  await unpressed.page.event({ key: 'csv', type: 'click' });
  assert.deepEqual(unpressed.of('girovo.page', 'toast'), []);
  const failing = start({ refuse: { 'girovo.files save': 'girovo.files.failed' } });
  await failing.page.open({ look: LOOK });
  await failing.page.event({ key: 'csv', type: 'click' });
  assert.deepEqual(failing.of('girovo.page', 'toast'), [{ text: 'Die Datei ließ sich nicht speichern.', tone: 'error' }]);
  // Nothing to write: nothing is asked.
  const empty = start({ bookings: [] });
  await empty.page.open({ look: LOOK });
  await empty.page.event({ key: 'csv', type: 'click' });
  await empty.page.event({ key: 'zip', type: 'click' });
  await empty.page.event({ key: 'pdf', type: 'click' });
  assert.deepEqual(empty.asks.filter((a) => ['girovo.files', 'girovo.print'].includes(a.contract) || a.method === 'zip'), []);
});

test('the ZIP: the CSV as text and the receipts by name, put together by Girovo', async () => {
  const m = start();
  await m.page.open({ look: LOOK });
  await m.page.event({ key: 'zip', type: 'click' });
  const [zip] = m.of('girovo.receipts', 'zip');
  assert.equal(zip.name, `Steuerjahr_${Y}_Belege.zip`);
  assert.deepEqual(zip.texts.map((t) => t.name), [`Steuerjahr_${Y}.csv`]);
  // Oldest booking first.
  assert.deepEqual(zip.receipts, [
    { id: 'r2', name: `${Y}-02-10 =HYPERLINK(_https_example.org_) Police.pdf` },
    { id: 'r1', name: `${Y}-03-04 UNICEF Deutschland Quittung.pdf` },
  ]);
  // Busy while Girovo packs, and free again after.
  const busy = m.of('girovo.page', 'draw').map((d) => d.foot[1].attrs['aria-busy']);
  assert.deepEqual(busy.slice(-2), [true, false]);
  // The other two ways out wait with it: Girovo shows one thing at a time.
  assert.deepEqual(m.of('girovo.page', 'draw').slice(-2).map((d) => d.foot.map((b) => b.attrs.disabled)), [[true, true, true], [false, false, false]]);
  const failing = start({ unreadable: true });
  await failing.page.open({ look: LOOK });
  await failing.page.event({ key: 'zip', type: 'click' });
  assert.deepEqual(failing.of('girovo.page', 'toast'), [{ text: 'Die Belege ließen sich nicht lesen. Kein ZIP erstellt.', tone: 'error' }]);

  // One file kept with two bookings is in the ZIP once for each, under each booking's day, and each CSV row names its own.
  const shared = start({
    bookings: [...BOOKINGS, booking('b10', GIRO, `${Y}-04-01`, -40, 'UNICEF Deutschland', 'c_spenden')],
    receipts: [...RECEIPTS, { id: 'r1', booking: 'b10', name: 'Quittung.pdf' }],
  });
  await shared.page.open({ look: LOOK });
  assert.match(text({ children: shared.drawing().body }), /3 Belege kommen mit ins ZIP\./);
  await shared.page.event({ key: 'zip', type: 'click' });
  const [both] = shared.of('girovo.receipts', 'zip');
  assert.deepEqual(both.receipts, [
    { id: 'r2', name: `${Y}-02-10 =HYPERLINK(_https_example.org_) Police.pdf` },
    { id: 'r1', name: `${Y}-03-04 UNICEF Deutschland Quittung.pdf` },
    { id: 'r1', name: `${Y}-04-01 UNICEF Deutschland Quittung.pdf` },
  ]);
  const rows = both.texts[0].text.split('\r\n').filter((l) => l.startsWith('Spenden;'));
  assert.deepEqual(rows.map((l) => l.split(';').at(-1)), [`${Y}-03-04 UNICEF Deutschland Quittung.pdf`, `${Y}-04-01 UNICEF Deutschland Quittung.pdf`]);
});

test('the PDF: a sheet Girovo prints, then the page closes', async () => {
  const m = start();
  await m.page.open({ look: LOOK });
  await m.page.event({ key: 'pdf', type: 'click' });
  const [sheet] = m.of('girovo.print', 'sheet');
  assert.equal(sheet.file, `Steuerjahr_${Y}`);
  assert.equal(sheet.title, 'Jahresübersicht');
  assert.deepEqual(sheet.facts, [{ label: 'Jahr', value: String(Y) }]);
  assert.deepEqual([sheet.from, sheet.to, sheet.lead], [`${Y}-01-01`, `${Y}-12-31`, `Umsätze ${Y} nach Kategorien`]);
  assert.deepEqual(sheet.accounts, [
    { id: GIRO, note: 'Enthaltene Tage: ganzes Jahr' },
    { id: TAGES, note: `Enthaltene Tage: nur 01.06.${Y} bis 31.12.${Y}` },
  ]);
  assert.deepEqual(sheet.overview.rows, [
    { label: 'Versicherungen', count: 1, amount: -212.4 },
    { label: 'Gesundheit', count: 1, amount: -70 },
    { label: 'Spenden', count: 1, amount: -40 },
    { label: 'Steuern', count: 1, amount: 55.5 },
  ]);
  const health = sheet.groups.find((g) => g.heading === 'Gesundheit');
  assert.deepEqual(health, {
    heading: 'Gesundheit', totalLabel: 'Summe der Kategorie', total: -70,
    rows: [{ day: `${Y}-07-01`, name: 'Praxis Dr. Beispiel', purpose: 'Zweck b2', iban: 'DE75512108001245126199', amount: -70, note: 'Anteil von \u2212100,00' }],
  });
  assert.equal(sheet.notes.length, 3);
  assert.equal(sheet.end, 'Ende der Jahresübersicht (4 Umsätze)');
  assert.deepEqual(m.asks.slice(-2).map((a) => `${a.contract} ${a.method}`), ['girovo.print sheet', 'girovo.page close']);
  // A sheet Girovo could not make is said, and the page stays.
  const failing = start({ refuse: { 'girovo.print sheet': 'girovo.print.bad-input' } });
  await failing.page.open({ look: LOOK });
  await failing.page.event({ key: 'pdf', type: 'click' });
  assert.deepEqual(failing.of('girovo.page', 'toast'), [{ text: 'Das PDF ließ sich nicht erstellen.', tone: 'error' }]);
  assert.deepEqual(failing.of('girovo.page', 'close'), []);
});

test('with amounts hidden no figure is on the page, and English is English', async () => {
  const m = start();
  await m.page.open({ look: { ...LOOK, veiled: true } });
  let d = m.drawing();
  const all = JSON.stringify(d);
  for (const figure of ['70,00', '212,40', '55,50', '40,00']) assert.ok(!all.includes(figure), figure);
  // No digit stands in any figure of the page.
  const figures = elements(d.body).filter((n) => /\bg-money\b/.test(n.attrs?.class ?? ''));
  assert.equal(figures.length, 6);
  for (const f of figures) assert.ok(!/\d/.test(text(f)), text(f));
  assert.match(text(row(d, 'category', 'Gesundheit')), /\u2022{5}\u00a0€/);
  // The dots are a picture with a name; "mind." beside them is read as it stands.
  const dots = elements(row(d, 'category', 'Gesundheit').children).find((n) => n.attrs?.role === 'img');
  assert.deepEqual([dots.attrs['aria-label'], /\u2022/.test(text(dots)), /mind/.test(text(dots))], ['Betrag ausgeblendet', true, false]);
  await m.page.changed({ what: 'look', look: { theme: 'dark', lang: 'en', locale: 'en-GB', veiled: false } });
  d = m.drawing();
  assert.match(text(row(d, 'category', 'Gesundheit')), /1 transactionat least\u2212€70\.00/);
  assert.match(text(row(d, 'account', 'Tagesgeld')), new RegExp(`Only 01/06/${Y} to 31/12/${Y} loaded`));
  assert.deepEqual(d.foot.map((b) => text(b)), ['As CSV', 'With receipts as ZIP', 'As PDF']);
});

test('a page that is closed draws nothing more, and one that cannot read says so', async () => {
  const m = start();
  await m.page.open({ look: LOOK });
  await m.page.close();
  const drawn = m.of('girovo.page', 'draw').length;
  await m.page.event({ key: m.key('category', 'Gesundheit'), type: 'change', checked: false });
  await m.page.changed({ what: 'data' });
  assert.equal(m.of('girovo.page', 'draw').length, drawn);
  // Opened again it starts from the usual picks.
  await m.page.open({ look: LOOK });
  assert.equal(tick(m.drawing(), 'category', 'Gesundheit').attrs.checked, true);

  // The page says why nothing is listed, and nothing about choosing from lists that are not there.
  const broken = start({ bookings: null });
  await broken.page.open({ look: LOOK });
  const said = text({ children: broken.drawing().body });
  assert.match(said, /Die Umsätze ließen sich nicht lesen\./);
  assert.ok(!/Wähle mindestens/.test(said));
  assert.deepEqual(broken.drawing().foot.map((b) => b.attrs.disabled), [true, true, true]);
  // Read once and then not again: what was read stays, without the line.
  const later = start();
  await later.page.open({ look: LOOK });
  later.girovo.bookings = null;
  await later.page.changed({ what: 'data' });
  assert.ok(!/ließen sich nicht lesen/.test(text({ children: later.drawing().body })));
  assert.equal(tick(later.drawing(), 'category', 'Gesundheit').attrs.checked, true);
});
