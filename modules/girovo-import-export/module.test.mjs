// The module as it is shipped: files/module.js, run the way Girovo's kernel
// runs it, a classic script that leaves `girovoModule` behind.
//
//   node --test module.test.mjs

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The contract the script offers, as the kernel would hold it. */
function offered() {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(HERE, 'files', 'module.js'), 'utf8'), context);
  const provided = {};
  const entry = vm.runInContext('girovoModule', context);
  entry.activate({ self: { id: 'girovo-import-export', version: '0', realm: 'worker' }, core: { api: '1.2.0' }, provide: (name, methods) => (provided[name] = methods), files: { read: async () => new ArrayBuffer(0) }, log: () => {} });
  return provided;
}

const { 'bookings.files@1.0.0': files } = offered();
/** What a call fails with: the contract's error is plain data. */
const failure = (fn) => {
  try {
    fn();
  } catch (err) {
    return err.code;
  }
  return null;
};
const plain = (value) => JSON.parse(JSON.stringify(value));

test('it offers what its manifest names, and nothing else', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(HERE, 'module.json'), 'utf8'));
  assert.deepEqual(Object.keys(offered()), Object.entries(manifest.provides).map(([name, version]) => `${name}@${version}`));
  assert.deepEqual(Object.keys(files).sort(), ['read', 'write']);
  // The script reaches for nothing: it ran in a context with no global at all.
});

test('a Sparkasse export: booked rows only, the account from the file', () => {
  const text = [
    '"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Glaeubiger ID";"Mandatsreferenz";"Kundenreferenz (End-to-End)";"Beguenstigter/Zahlungspflichtiger";"Kontonummer/IBAN";"BIC (SWIFT-Code)";"Betrag";"Waehrung";"Info"',
    '"DE02120300000000202051";"03.11.25";"03.11.25";"FOLGELASTSCHRIFT";"Abschlag November; Kunde 4711";"DE98ZZZ09999999999";"M-0001";"E2E-1";"Stadtwerke Musterstadt";"DE89370400440532013000";"COBADEFFXXX";"-84,50";"EUR";"Umsatz gebucht"',
    '"DE02120300000000202051";"04.11.25";"04.11.25";"GUTSCHRIFT";"Gehalt";"";"";"";"Arbeit GmbH";"DE75512108001245126199";"";"2.630,50";"EUR";"Umsatz gebucht"',
    '"DE02120300000000202051";"05.11.25";"05.11.25";"KARTENZAHLUNG";"Bäcker";"";"";"";"Bäckerei";"";"";"-3,20";"EUR";"Umsatz vorgemerkt"',
  ].join('\r\n');
  const { file } = plain(files.read({ text }));
  assert.equal(file.format, 'csv');
  assert.equal(file.account, 'DE02120300000000202051');
  assert.equal(file.skipped, 1);
  assert.deepEqual(file.bookings.map((b) => [b.entryDate, b.amount, b.remoteName, b.remoteIban, b.creditorId, b.mandateReference, b.e2eReference, b.currency]), [
    ['2025-11-03', -84.5, 'Stadtwerke Musterstadt', 'DE89370400440532013000', 'DE98ZZZ09999999999', 'M-0001', 'E2E-1', 'EUR'],
    ['2025-11-04', 2630.5, 'Arbeit GmbH', 'DE75512108001245126199', '', '', '', 'EUR'],
  ]);
  assert.equal(file.bookings[0].purpose, 'Abschlag November; Kunde 4711');
});

test('a payer and a payee column, an account summary above the header, debit and credit apart', () => {
  const dkb = ['"Girokonto";"DE02 1203 0000 0000 2020 51"', '', '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)"', '"03.11.25";"03.11.25";"Gebucht";"Max Mustermann";"REWE";"Einkauf";"Ausgang";"DE89370400440532013000";"-23,10"', '"04.11.25";"04.11.25";"Gebucht";"Arbeit GmbH";"Max Mustermann";"Gehalt";"Eingang";"DE75512108001245126199";"2.630,50"'].join('\n');
  const read = plain(files.read({ text: dkb })).file;
  assert.equal(read.account, 'DE02120300000000202051');
  assert.deepEqual(read.bookings.map((b) => [b.remoteName, b.amount]), [['REWE', -23.1], ['Arbeit GmbH', 2630.5]]);
  const split = ['Datum,Text,Soll,Haben', '2025-11-03,Miete,"1.200,00",', '2025-11-04,Gehalt,,"2.630,50"'].join('\n');
  assert.deepEqual(plain(files.read({ text: split })).file.bookings.map((b) => b.amount), [-1200, 2630.5]);
});

test('what is no CSV of bookings is said to be none, and a text too large is refused', () => {
  assert.equal(files.read({ text: 'Hallo Welt' }).file, null);
  assert.equal(files.read({ text: ':20:STARTUMS\r\n:25:12030000/202051\r\n:61:2511031103DR84,50NDDTNONREF' }).file, null);
  assert.equal(files.read({ text: 'a;b;c\n1;2;3\n03.11.2025;x;y' }).file, null);
  assert.equal(failure(() => files.read({ text: 42 })), 'bookings.files.bad-input');
  assert.equal(failure(() => files.read(null)), 'bookings.files.bad-input');
  assert.equal(failure(() => files.read({ text: { length: 1e9 } })), 'bookings.files.bad-input');
});

test('a table is written for the German Excel, and nothing in a cell runs there', () => {
  const { text } = files.write({
    format: 'csv',
    header: ['Konto', 'IBAN', 'Buchungstag', 'Name', 'Betrag', 'Referenz'],
    rows: [
      [['text', 'Giro'], ['id', 'DE02120300000000202051'], ['day', '2025-11-03'], ['text', '=HYPERLINK("http://x";"y")'], ['amount', -84.5], ['id', '000123456789']],
      [['text', 'Sag "Hallo"; und\r\ntschüss'], ['id', '=1+1'], ['day', 'morgen'], ['text', '-5 Grad'], ['amount', null], ['id', '']],
      [['text', '@SUM(A1)'], ['id', '1"+HYPERLINK("x")+"'], ['day', ''], ['text', '\tTab'], ['amount', 0.1 + 0.2], ['formula', '=2+2']],
    ],
  });
  assert.equal(text, '\uFEFF' + [
    'Konto;IBAN;Buchungstag;Name;Betrag;Referenz',
    'Giro;DE02120300000000202051;03.11.2025;"\'=HYPERLINK(""http://x"";""y"")";-84,50;"=""000123456789"""',
    '"Sag ""Hallo""; und\ntschüss";\'=1+1;;\'-5 Grad;;',
    '\'@SUM(A1);"1""+HYPERLINK(""x"")+""";;\'\tTab;0,30;\'=2+2',
    '',
  ].join('\r\n'));
  // A title is guarded like any text, and an amount that is no number leaves its cell empty.
  assert.equal(files.write({ format: 'csv', header: ['=A1'], rows: [[['amount', '=1+1']]] }).text, "\uFEFF'=A1\r\n\r\n");
});

test('a table that is none, or too large, is refused', () => {
  assert.equal(failure(() => files.write({ format: 'xlsx', header: [], rows: [] })), 'bookings.files.bad-input');
  assert.equal(failure(() => files.write({ format: 'csv', header: 'a', rows: [] })), 'bookings.files.bad-input');
  assert.equal(failure(() => files.write({ format: 'csv', header: [], rows: [1] })), 'bookings.files.bad-input');
  assert.equal(failure(() => files.write({ format: 'csv', header: new Array(201).fill('a'), rows: [] })), 'bookings.files.too-large');
  assert.equal(failure(() => files.write({ format: 'csv', header: [], rows: new Array(500_001).fill([]) })), 'bookings.files.too-large');
});

test('what it writes, it reads back', () => {
  const header = ['Buchungstag', 'Valuta', 'Name', 'IBAN', 'Verwendungszweck', 'Betrag', 'Währung', 'Mandatsreferenz'];
  const { text } = files.write({ format: 'csv', header, rows: [[['day', '2025-11-03'], ['day', '2025-11-04'], ['text', '=Böse GmbH'], ['id', 'DE89370400440532013000'], ['text', 'Zeile; mit "Zeichen"'], ['amount', -1234.5], ['text', 'EUR'], ['id', '000123']]] });
  const [booking] = plain(files.read({ text })).file.bookings;
  assert.deepEqual([booking.entryDate, booking.valueDate, booking.remoteName, booking.remoteIban, booking.purpose, booking.amount, booking.currency, booking.mandateReference], ['2025-11-03', '2025-11-04', '=Böse GmbH', 'DE89370400440532013000', 'Zeile; mit "Zeichen"', -1234.5, 'EUR', '000123']);
});
