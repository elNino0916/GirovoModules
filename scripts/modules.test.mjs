// Run with `npm test`. The tests that pack need Core's tool: set GVM to the
// built `gvm` program, as check.yml does; without it they are skipped.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { described, held, iconOf, lower, manifestOf, moduleDirs, packageUrl, readModule, released, rewritten, sha256, trustedKeys, withdrawn } from './lib.mjs';
import { nextList, packModules } from './pack.mjs';
import { nextVersion, prepare, withVersion } from './prepare.mjs';
import { LIST, PACKAGE, checkList, listText, signList, signPackages } from './sign.mjs';
import { bankList, banksText, difference, plain, summary, updateBanks } from './update-banks.mjs';

const NOW = 1_798_560_000;

/** A key file's text and its public half, made for the test. */
function testKey() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const seed = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32);
  const pub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
  return { text: JSON.stringify({ format: 'girovo-update-key', v: 1, publicKey: pub, secretKey: seed.toString('base64') }), pub, publicKey };
}

/** A repository of its own in a temporary folder: one module "demo-data" 1.0.0, released, and a channel "next" with `key`. */
function repo(t, key = testKey()) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'girovo-modules-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'modules', 'demo-data');
  fs.mkdirSync(path.join(dir, 'files', 'sub'), { recursive: true });
  fs.mkdirSync(path.join(root, 'lists'));
  fs.writeFileSync(path.join(dir, 'module.json'), `${JSON.stringify({ format: 'girovo-package', formatVersion: 1, id: 'demo-data', version: '1.0.0', kind: 'data', platform: 'any', name: { de: 'Probe', en: 'Demo' }, summary: { de: 'Zum Testen', en: 'For tests' }, publisher: { id: 'mt-media', name: 'MT-Media' }, requires: { core: '^1.0' } }, null, '\t')}\n`);
  fs.writeFileSync(path.join(dir, 'files', 'a.json'), '[1]\n');
  fs.writeFileSync(path.join(dir, 'files', 'sub', 'b.txt'), 'b\n');
  fs.writeFileSync(path.join(root, 'channels.json'), JSON.stringify({ next: { key: 'next', secret: 'TEST_KEY' } }));
  fs.writeFileSync(path.join(root, 'keys.json'), JSON.stringify({ next: key.pub }));
  fs.writeFileSync(path.join(dir, 'released.json'), JSON.stringify({ '1.0.0': sha256(manifestOf('demo-data', root)) }));
  return { root, dir, key };
}

/** A list as the packing job would hand it over, for the repository in `root`. */
function listFor(root, change = (list) => list) {
  const { module, digest } = held('demo-data', root);
  const list = {
    format: 'girovo-module-list',
    formatVersion: 1,
    channel: 'next',
    serial: 1,
    issued: NOW,
    modules: [{ id: 'demo-data', version: module.version, ...described(module, root), manifestSha256: digest, core: '^1.0', package: { url: packageUrl('demo-data', module.version), size: 300, sha256: 'ab'.repeat(32) } }],
  };
  return Buffer.from(`${JSON.stringify(change(list), null, 2)}\n`);
}

test('every module here is what its released.json names', () => {
  for (const name of moduleDirs()) held(name);
  // The bank directory's first version is the one Girovo 8's installer brought.
  assert.equal(released('girovo-bankdata-de')['1.0.0'], '96a9fd5069f0fa1a27e408e4b390545fc5b4cc5a547f76353530da5d1a376d75');
  for (const key of Object.values(trustedKeys())) assert.equal(Buffer.from(key, 'base64').length, 32);
});

test('a manifest lists the files in order, with sorted keys', (t) => {
  const { root } = repo(t);
  const manifest = JSON.parse(manifestOf('demo-data', root));
  assert.deepEqual(manifest.files.map((f) => f.path), ['a.json', 'sub/b.txt']);
  assert.deepEqual(Object.keys(manifest), Object.keys(manifest).slice().sort());
  assert.equal(manifest.files[0].sha256, sha256(Buffer.from('[1]\n')));
});

test('a package signature is over the released manifest and nothing else', (t) => {
  const { root, dir, key } = repo(t);
  const out = path.join(root, 'out');
  const [made] = signPackages({ channel: 'next', keyText: key.text, out, root, log: () => {} });
  const file = JSON.parse(fs.readFileSync(path.join(out, made.file), 'utf8'));
  const manifest = manifestOf('demo-data', root);
  assert.equal(file.manifestSha256, sha256(manifest));
  const sig = Buffer.from(file.signatures[0].sig, 'base64');
  assert.ok(crypto.verify(null, Buffer.concat([Buffer.from(PACKAGE), manifest]), key.publicKey, sig));
  // Not a signature for a list.
  assert.ok(!crypto.verify(null, Buffer.concat([Buffer.from(LIST), manifest]), key.publicKey, sig));

  // Changed files under a released version get none.
  fs.writeFileSync(path.join(dir, 'files', 'a.json'), '[2]\n');
  assert.throws(() => signPackages({ channel: 'next', keyText: key.text, out, root, log: () => {} }), /needs a higher version/);
});

test('only the key Girovo carries for the channel signs', (t) => {
  const { root } = repo(t);
  assert.throws(() => signPackages({ channel: 'next', keyText: testKey().text, out: path.join(root, 'out'), root, log: () => {} }), /not the next key/);
  assert.throws(() => signPackages({ channel: 'stable', keyText: testKey().text, out: path.join(root, 'out'), root, log: () => {} }), /no channel/);
});

test('a list is signed when it says what the repository says', (t) => {
  const { root, key } = repo(t);
  const bytes = listFor(root);
  const signatures = JSON.parse(signList({ bytes, channel: 'next', keyText: key.text, root, now: NOW + 60 }));
  assert.ok(crypto.verify(null, Buffer.concat([Buffer.from(LIST), bytes]), key.publicKey, Buffer.from(signatures.signatures[0].sig, 'base64')));
  assert.equal(signatures.manifestSha256, sha256(bytes));
});

test('a list that says anything else gets no signature', (t) => {
  const { root } = repo(t);
  const refused = (change, why) => assert.throws(() => checkList(listFor(root, change), { channel: 'next', root, now: NOW + 60 }), why);
  const entry = (change) => (list) => ({ ...list, modules: [change(list.modules[0])] });
  refused((l) => ({ ...l, channel: 'stable' }), /stable channel/);
  refused((l) => ({ ...l, serial: 2 }), /serial/);
  refused((l) => ({ ...l, serial: 0 }), /serial/);
  refused((l) => ({ ...l, issued: NOW - 4 * 86_400 }), /just now/);
  refused((l) => ({ ...l, issued: NOW + 3600 }), /just now/);
  refused((l) => ({ ...l, floor: {} }), /does not know/);
  refused((l) => ({ ...l, modules: [] }), /lists 0 modules/);
  refused(entry((m) => ({ ...m, id: 'other-data' })), /missing/);
  refused(entry((m) => ({ ...m, version: '1.0.1' })), /listed as 1.0.1/);
  refused(entry((m) => ({ ...m, manifestSha256: 'cd'.repeat(32) })), /another manifest/);
  refused(entry((m) => ({ ...m, core: '^2.0' })), /Core/);
  refused(entry((m) => ({ ...m, run: 'x' })), /does not know/);
  // Its name, what it does and what it offers are the manifest's, or the list is not signed.
  refused(entry((m) => ({ ...m, name: { de: 'Anders', en: 'Demo' } })), /another "name"/);
  refused(entry(({ summary, ...m }) => m), /another "summary"/);
  refused(entry((m) => ({ ...m, provides: { 'documents.read': '1.0.0' } })), /another "provides"/);
  refused(entry((m) => ({ ...m, package: { ...m.package, url: 'https://github.com/someone/else/releases/download/demo-data-1.0.0/demo-data-1.0.0.gvm' } })), /outside this repository/);
  refused(entry((m) => ({ ...m, package: { ...m.package, size: 0 } })), /size/);
  refused(entry((m) => ({ ...m, package: { ...m.package, sha256: 'AB'.repeat(32) } })), /SHA-256/);
  assert.throws(() => checkList(Buffer.from('nothing'), { channel: 'next', root, now: NOW }), /no JSON/);

  // Bytes that parse to the right values and still say more: a field twice
  // (JSON.parse keeps the last, another reader the first), a number spelled
  // another way, another layout.
  const good = listFor(root).toString();
  const written = (text) => assert.throws(() => checkList(Buffer.from(text), { channel: 'next', root, now: NOW + 60 }), /not written the way/);
  written(good.replace('"serial": 1,', '"serial": 7,\n  "serial": 1,'));
  written(good.replace('"modules": [', '"modules": [{ "id": "evil" }],\n  "modules": ['));
  written(good.replace('"url": "', '"url": "https://evil.example/x.gvm",\n        "url": "'));
  written(good.replace('"size": 300', '"size": 3e2'));
  written(good.replace('"formatVersion": 1', '"formatVersion": 1.0'));
  written(JSON.stringify(JSON.parse(good)));
  assert.throws(() => checkList(Buffer.from(`\ufeff${good}`), { channel: 'next', root, now: NOW + 60 }), /no JSON/);
  written(`${good}\n`);

  // After a committed list, only the next serial.
  fs.writeFileSync(path.join(root, 'lists', 'next.json'), JSON.stringify({ serial: 4, modules: [] }));
  refused((l) => l, /5 follows/);
  checkList(listFor(root, (l) => ({ ...l, serial: 5 })), { channel: 'next', root, now: NOW });
});

test('a published version is not signed again with other content', (t) => {
  const { root, dir, key } = repo(t);
  const out = path.join(root, 'out');
  const published = (version, manifestSha256) => fs.writeFileSync(path.join(root, 'lists', 'next.json'), JSON.stringify({ serial: 1, modules: [{ id: 'demo-data', version, manifestSha256 }] }));
  published('1.0.0', held('demo-data', root).digest);
  signPackages({ channel: 'next', keyText: key.text, out, root, log: () => {} });

  // The files and released.json rewritten together, under the published version.
  fs.writeFileSync(path.join(dir, 'files', 'a.json'), '[2]\n');
  fs.writeFileSync(path.join(dir, 'released.json'), JSON.stringify({ '1.0.0': sha256(manifestOf('demo-data', root)) }));
  assert.throws(() => signPackages({ channel: 'next', keyText: key.text, out, root, log: () => {} }), /published version is not changed/);

  // Nor a version below the published one.
  published('1.2.0', 'ef'.repeat(32));
  assert.throws(() => signPackages({ channel: 'next', keyText: key.text, out, root, log: () => {} }), /below 1.2.0/);
  assert.ok(lower('1.9.0', '1.10.0') && !lower('1.10.0', '1.9.0') && !lower('1.0.0', '1.0.0'));

  assert.deepEqual(rewritten({ '1.0.0': 'a', '1.0.1': 'b' }, { '1.0.0': 'a', '1.0.1': 'b', '1.0.2': 'c' }), []);
  assert.deepEqual(rewritten({ '1.0.0': 'a', '1.0.1': 'b' }, { '1.0.0': 'x', '1.0.2': 'c' }), ['1.0.0', '1.0.1']);
});

test('changed files get the next version and their line', (t) => {
  const { root, dir } = repo(t);
  assert.deepEqual(prepare(root), []);
  fs.writeFileSync(path.join(dir, 'files', 'a.json'), '[2]\n');
  assert.deepEqual(prepare(root), [{ id: 'demo-data', from: '1.0.0', version: '1.0.1' }]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'module.json'), 'utf8')).version, '1.0.1');
  assert.equal(released('demo-data', root)['1.0.1'], sha256(manifestOf('demo-data', root)));
  held('demo-data', root);
  assert.deepEqual(prepare(root), []);

  // A version set by hand only lacks its line.
  fs.writeFileSync(path.join(dir, 'module.json'), withVersion(fs.readFileSync(path.join(dir, 'module.json'), 'utf8'), '1.1.0'));
  assert.deepEqual(prepare(root), [{ id: 'demo-data', from: null, version: '1.1.0' }]);
  assert.equal(nextVersion('1.9.9'), '1.9.10');
});

test('the list is made anew only when something changed', (t) => {
  const { root } = repo(t);
  const { module, digest } = held('demo-data', root);
  const packed = [{ id: 'demo-data', version: module.version, described: described(module, root), digest, core: '^1.0', bytes: Buffer.from('package'), fresh: true }];
  const first = nextList(packed, { channel: 'next', root, now: NOW });
  assert.equal(first.serial, 1);
  assert.deepEqual(first.modules[0].name, { de: 'Probe', en: 'Demo' });
  assert.equal('provides' in first.modules[0], false);
  assert.equal(first.modules[0].package.size, 7);
  // What the packing job makes is what the signing job takes.
  checkList(Buffer.from(listText(first)), { channel: 'next', root, now: NOW });
  fs.writeFileSync(path.join(root, 'lists', 'next.json'), JSON.stringify(first));
  assert.equal(nextList(packed, { channel: 'next', root, now: NOW + 5 }), null);
  assert.equal(nextList([{ ...packed[0], bytes: Buffer.from('another') }], { channel: 'next', root, now: NOW }).serial, 2);
});

test('a module with script of its own is listed with what it offers', (t) => {
  const { root, dir } = repo(t);
  const file = path.join(dir, 'module.json');
  const module = { ...JSON.parse(fs.readFileSync(file, 'utf8')), kind: 'service', realm: 'worker', entry: { script: 'a.json' }, provides: { 'demo.say': '1.0.0' } };
  fs.writeFileSync(file, `${JSON.stringify(module, null, '\t')}\n`);
  fs.writeFileSync(path.join(dir, 'released.json'), JSON.stringify({ '1.0.0': sha256(manifestOf('demo-data', root)) }));
  const { digest } = held('demo-data', root);
  const list = nextList([{ id: 'demo-data', version: '1.0.0', described: described(readModule('demo-data', root)), digest, core: '^1.0', bytes: Buffer.from('package'), fresh: true }], { channel: 'next', root, now: NOW });
  assert.deepEqual(list.modules[0].provides, { 'demo.say': '1.0.0' });
  checkList(Buffer.from(listText(list)), { channel: 'next', root, now: NOW });
  // Left out of the list, it would not be offered: the list has to say it.
  const without = { ...list, modules: [(({ provides, ...rest }) => rest)(list.modules[0])] };
  assert.throws(() => checkList(Buffer.from(listText(without)), { channel: 'next', root, now: NOW }), /another "provides"/);
});

const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#123456"/></svg>\n';

/** The demo module with an icon and the data it asks for, released as 1.0.0 anew. */
function withIconAndData(root, dir, icon = ICON) {
  const file = path.join(dir, 'module.json');
  fs.writeFileSync(file, `${JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), icon: 'icon.svg', permissions: { data: ['bookings'] } })}\n`);
  fs.writeFileSync(path.join(dir, 'files', 'icon.svg'), icon);
  fs.writeFileSync(path.join(dir, 'released.json'), JSON.stringify({ '1.0.0': sha256(manifestOf('demo-data', root)) }));
}

test('the list brings a module\'s icon and the data it asks for, as its files and manifest say them', (t) => {
  const { root, dir, key } = repo(t);
  withIconAndData(root, dir);
  const module = readModule('demo-data', root);
  assert.deepEqual(described(module, root), { name: module.name, summary: module.summary, permissions: { data: ['bookings'] }, icon: ICON });
  const listed = (change) => listFor(root, (list) => {
    Object.assign(list.modules[0], described(module, root));
    change?.(list.modules[0]);
    // In the order the packing job writes an entry.
    const { id, version, name, summary, provides, permissions, icon, ...rest } = list.modules[0];
    list.modules[0] = { id, version, name, summary, provides, ...(permissions ? { permissions } : {}), ...(icon ? { icon } : {}), ...rest };
    return list;
  });
  assert.ok(signList({ bytes: listed(), channel: 'next', keyText: key.text, root, now: NOW }));
  const refused = (change, why) => assert.throws(() => checkList(listed(change), { channel: 'next', root, now: NOW }), why);
  refused((entry) => (entry.icon = ICON.replace('#123456', '#654321')), /another icon/);
  refused((entry) => delete entry.icon, /another icon/);
  refused((entry) => (entry.permissions = { data: ['bookings', 'accounts'] }), /another "permissions"/);
  refused((entry) => delete entry.permissions, /another "permissions"/);
});

test('an icon is a plain drawing', (t) => {
  const { root, dir } = repo(t);
  for (const bad of ['<svg><script>alert(1)</script></svg>', '<svg onload="x()"></svg>', '<svg><image href="https://example.org/x.png"/></svg>', '<svg><rect fill="url(#a)"/></svg>', '<svg><style>@import "x"</style></svg>', 'no drawing', `<svg>${'<g/>'.repeat(5000)}</svg>`]) {
    withIconAndData(root, dir, bad);
    assert.throws(() => iconOf(readModule('demo-data', root), root), /icon/, bad.slice(0, 40));
  }
  for (const name of moduleDirs()) assert.match(iconOf(readModule(name)) ?? '', /^<svg /, name);
});

test('a version is taken back by withdrawn.json, and by nothing else', (t) => {
  const { root, key } = repo(t);
  const taken = [{ id: 'demo-data', version: '1.0.0', security: true }];
  const listed = (change) => listFor(root, (list) => {
    change(list);
    return list;
  });
  // The packing job cannot take a version back on its own.
  assert.throws(() => checkList(listed((list) => (list.withdrawn = taken)), { channel: 'next', root, now: NOW }), /withdrawn\.json/);
  fs.writeFileSync(path.join(root, 'withdrawn.json'), JSON.stringify({ next: taken }));
  assert.deepEqual(withdrawn('next', root), taken);
  assert.deepEqual(withdrawn('nightly', root), []);
  assert.ok(signList({ bytes: listed((list) => (list.withdrawn = taken)), channel: 'next', keyText: key.text, root, now: NOW }));
  // Nor leave one out, or soften it.
  assert.throws(() => checkList(listed(() => {}), { channel: 'next', root, now: NOW }), /withdrawn\.json/);
  assert.throws(() => checkList(listed((list) => (list.withdrawn = [{ ...taken[0], security: false }])), { channel: 'next', root, now: NOW }), /withdrawn\.json/);
  // The list is made anew for it, and not again after.
  const { module, digest } = held('demo-data', root);
  const packed = [{ id: 'demo-data', version: module.version, described: described(module, root), digest, core: '^1.0', bytes: Buffer.from('package') }];
  const list = nextList(packed, { channel: 'next', root, now: NOW });
  assert.deepEqual(list.withdrawn, taken);
  fs.writeFileSync(path.join(root, 'lists', 'next.json'), listText(list));
  assert.equal(nextList(packed, { channel: 'next', root, now: NOW }), null);
  // Only what was released here can be taken back.
  for (const bad of [[{ id: 'demo-data', version: '9.9.9', security: true }], [{ id: 'other', version: '1.0.0', security: true }], [{ id: 'demo-data', version: '1.0.0' }], [{ id: 'demo-data', version: '1.0.0', security: true, note: 'x' }]]) {
    fs.writeFileSync(path.join(root, 'withdrawn.json'), JSON.stringify({ next: bad }));
    assert.throws(() => withdrawn('next', root), /withdrawn\.json/);
  }
});

test('the modules here that run script hold their sources and name a script they bring', () => {
  for (const name of moduleDirs()) {
    const module = readModule(name);
    if (module.kind !== 'service') continue;
    const dir = path.join(import.meta.dirname, '..', 'modules', name);
    assert.equal(module.realm, 'worker', name);
    assert.ok(fs.existsSync(path.join(dir, 'files', module.entry.script)), `${name} brings its script`);
    assert.ok(Object.keys(module.provides ?? {}).length > 0, `${name} offers something`);
    for (const source of ['build.mjs', 'package.json', 'package-lock.json', 'src']) assert.ok(fs.existsSync(path.join(dir, source)), `${name} holds ${source}`);
    // Exact versions: what is built is what the lock file names.
    const { devDependencies = {}, dependencies = {} } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    for (const [dep, version] of Object.entries({ ...devDependencies, ...dependencies })) assert.match(version, /^\d+\.\d+\.\d+$/, `${name}: ${dep} is pinned`);
  }
});

test('the bank directory from its sources', (t) => {
  const properties = [
    '10010010=Postbank|Berlin|PBNKDEFF100|24|hbci.postbank.de|https://hbci.postbank.de/banking/hbci.do|300|300|',
    '20000000=Ohne Zugang|Hamburg|XXXXDEFF|09||||',
    '30060601=Alte Genobank|Düsseldorf|GENODEF1|06|hbci.gad.de|https://hbci-pintan.gad.de/cgi-bin/hbciservlet|300|300|',
    '# a comment',
  ].join('\n');
  const legacy = [
    { blz: '10010010', pinTanURL: 'https://other.postbank.de/hbci/', name: 'Postbank' },
    { blz: '40000000', pinTanURL: 'https://bank.example/fints', name: 'Nur dort', location: 'Münster', bic: 'NURDDEFF' },
    { blz: '50000000', pinTanURL: 'https://hbci.fiducia.de/x', name: 'Tot' },
  ];
  const list = bankList(properties, legacy);
  assert.deepEqual(list.map((b) => b.blz), ['10010010', '30060601', '40000000', '50000000']);
  assert.equal(list[0].urlAlt, 'https://other.postbank.de/hbci');
  assert.equal(list[1].url, 'https://fints1.atruvia.de/cgi-bin/hbciservlet');
  assert.equal(list[3].url, 'https://fints2.atruvia.de/cgi-bin/hbciservlet');

  const changed = difference(list, [{ ...list[0], name: 'Postbank AG' }, list[1], { blz: '60000000', name: 'Neu', location: '', bic: '', url: 'https://neu.example/fints' }]);
  assert.deepEqual([changed.added.length, changed.removed.length, changed.changed.length], [1, 2, 1]);
  const text = summary(changed);
  assert.match(text, /### New \(1\)/);
  assert.match(text, /name: Postbank → Postbank AG/);

  // A name from the source cannot hide or reshape what follows it.
  const hostile = summary({ added: [{ blz: '70000000', name: 'Bank <!-- [x](https://evil.example) |*', location: '', bic: '', url: 'https://a.example/`' }], removed: [], changed: [] });
  assert.ok(!hostile.includes('<!--') && !hostile.includes('[x]('), hostile);
  assert.equal(plain('a\nb'), 'a b');
  // A long difference is cut and says so.
  const many = Array.from({ length: 900 }, (_, at) => ({ blz: String(10000000 + at), name: 'Bank '.repeat(12), location: 'Ort', bic: '', url: 'https://bank.example/fints' }));
  const long = summary({ added: many, removed: many, changed: [] });
  assert.ok(long.length < 65_536);
  assert.match(long, /and 750 more/);

  // A source that lost most banks writes nothing.
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'girovo-banks-')), 'banks.json');
  t.after(() => fs.rmSync(path.dirname(file), { recursive: true, force: true }));
  const own = bankList(properties);
  fs.writeFileSync(file, banksText(own));
  assert.equal(updateBanks(properties, { file, legacy: [] }), null);
  assert.throws(() => updateBanks('', { file, legacy: [] }), /broken source/);
  // The older data does not make up for a source that lost its banks.
  assert.throws(() => updateBanks(properties.split('\n')[0], { file, legacy: own.map((b) => ({ blz: b.blz, pinTanURL: b.url, name: b.name })) }), /broken source/);
  assert.equal(fs.readFileSync(file, 'utf8'), banksText(own));
  // A source with news is written, and says what changed.
  const news = updateBanks(`${properties}\n60000000=Neue Bank|Kiel|NEUEDEFF|00|x|https://neu.example/fints|300|300|`, { file, legacy: [] });
  assert.deepEqual(news.added.map((b) => b.blz), ['60000000']);
});

const GVM = process.env.GVM;

test('packed, signed and listed as Core reads it', { skip: GVM ? false : 'GVM is not set' }, (t) => {
  const { root, key } = repo(t);
  const out = path.join(root, 'out');
  const signatures = path.join(out, 'signatures');
  signPackages({ channel: 'next', keyText: key.text, out: signatures, root, log: () => {} });
  const packed = packModules({ gvm: GVM, channel: 'next', signatures, out, root, log: () => {} });
  assert.equal(packed.length, 1);
  assert.ok(packed[0].fresh);

  const now = Math.floor(Date.now() / 1000);
  const list = nextList(packed, { channel: 'next', root, now });
  const listFile = path.join(out, 'next.json');
  fs.writeFileSync(listFile, `${JSON.stringify(list, null, 2)}\n`);
  const signed = path.join(out, 'next.signatures.json');
  fs.writeFileSync(signed, signList({ bytes: fs.readFileSync(listFile), channel: 'next', keyText: key.text, root, now }));
  const verify = (channel) => spawnSync(GVM, ['list-verify', listFile, signed, '--channel', channel, '--key', `next=${key.pub}`], { encoding: 'utf8' });
  assert.match(verify('next').stdout, /list 1 of the next channel: 1 modules, signed by the next key/);
  assert.notEqual(verify('stable').status, 0);

  // A version released before is taken as released, and has to carry the released manifest.
  const before = path.join(root, 'released');
  fs.mkdirSync(before);
  fs.copyFileSync(path.join(out, 'packages', packed[0].file), path.join(before, packed[0].file));
  const again = packModules({ gvm: GVM, channel: 'next', signatures, released: before, out, root, log: () => {} });
  assert.equal(again[0].fresh, false);
  assert.deepEqual(again[0].bytes, packed[0].bytes);

  // Unsigned, as a pull request's check packs.
  packModules({ gvm: GVM, out: path.join(root, 'check'), root, log: () => {} });
});
