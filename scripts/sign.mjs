// Signs where the key is (.github/workflows/release.yml, the jobs "sign" and
// "sign-list").
//
// This script runs on Node alone, with what the repository holds: no npm
// package and no built program is near the key. It signs two things.
//
// A module's manifest. It is made from modules/<id>/ as Core makes it, held
// to the SHA-256 modules/<id>/released.json names for its version, and those
// bytes are signed. So the key signs only what a merged commit has released
// under a version. A version the channel's list has published already keeps
// its manifest: the same version with other content gets no signature.
//
// A channel's list. The list comes from the job that packed the packages,
// which is not trusted here: before the key touches it, every entry is held
// to the repository. It may only name the modules of this repository at
// their current versions, with the manifests released.json names and the
// addresses of this repository's releases, under the serial that follows the
// committed list's. What it says of a module's data and icon is what the
// module's manifest and files say, and the versions it takes back are the
// ones withdrawn.json names. The bytes have to be exactly the way this repository
// writes those values down, so nothing rides along that the check did not
// see: a field named twice, say, of which another reader takes the first.
// What the list says about a package's size and SHA-256 is
// the one thing taken on the packing job's word. That is safe to take: Core
// checks a fetched package against the signed manifest in its own right, so
// a wrong size or hash makes an update fail and cannot make a wrong package
// pass.
//
// Usage:
//   node scripts/sign.mjs packages --channel <name> --out <dir>
//   node scripts/sign.mjs list <list.json> --channel <name> --out <signatures.json>

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { LISTED, ROOT, arg, channels, committedList, held, iconOf, isMain, moduleDirs, notRewritten, packageUrl, sha256, signaturesName, trustedKeys, withdrawn } from './lib.mjs';

/** What a signature is made over, before the signed bytes (Girovo: src-tauri/core/src/sign.rs). */
export const PACKAGE = 'girovo-package/1\n';
export const LIST = 'girovo-module-list/1\n';
/** An Ed25519 secret key's 32 bytes as PKCS#8, which is what Node takes. */
const PKCS8 = Buffer.from('302e020100300506032b657004220420', 'hex');

export const LIST_FORMAT = 'girovo-module-list';
const MAX_LIST_BYTES = 256 * 1024;
const MAX_PACKAGE_BYTES = 64 * 1024 * 1024;
/** A list is signed soon after it was made: within the days an approval of the signing job may take. */
const MAX_AGE_SECONDS = 3 * 86_400;

/** The secret key in a plain key file's text, with its public half. */
export function openKey(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error('not a key file');
  }
  if (file?.format !== 'girovo-update-key' || file.v !== 1) throw new Error('not a Girovo signing key');
  if (typeof file.ciphertext === 'string') throw new Error('this key is password-protected: a plain key signs here');
  const seed = Buffer.from(String(file.secretKey ?? ''), 'base64');
  if (seed.length !== 32) throw new Error('the key file holds no key');
  const secret = crypto.createPrivateKey({ key: Buffer.concat([PKCS8, seed]), format: 'der', type: 'pkcs8' });
  const publicKey = crypto.createPublicKey(secret).export({ format: 'der', type: 'spki' }).subarray(-32);
  if (publicKey.toString('base64') !== file.publicKey) throw new Error('the key file does not hold the key it names');
  return { secret, publicKey };
}

/** The signatures file for `bytes` behind `prefix`, as Core reads it. */
export function signaturesFor(prefix, bytes, { secret, publicKey }) {
  const sig = crypto.sign(null, Buffer.concat([Buffer.from(prefix), bytes]), secret).toString('base64');
  const file = { format: 'girovo-signatures', formatVersion: 1, manifestSha256: sha256(bytes), signatures: [{ keyid: sha256(publicKey).slice(0, 16), alg: 'ed25519', sig }] };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** The channel's key from `keyText`, which has to be the key Girovo carries for that channel. */
export function channelKey(channel, keyText, root = ROOT) {
  const known = channels(root)[channel];
  if (!known) throw new Error(`${channel} is no channel of channels.json`);
  const key = openKey(keyText);
  if (key.publicKey.toString('base64') !== trustedKeys(root)[known.key]) throw new Error(`this is not the ${known.key} key Girovo carries`);
  return key;
}

/** Signs every module's manifest into `out`. Returns [{ id, version, file }]. */
export function signPackages({ channel, keyText, out, root = ROOT, log = console.log }) {
  const key = channelKey(channel, keyText, root);
  fs.mkdirSync(out, { recursive: true });
  return moduleDirs(root).map((name) => {
    const { module, manifest } = held(name, root);
    notRewritten(name, channel, root);
    const file = signaturesName(name, module.version);
    fs.writeFileSync(path.join(out, file), signaturesFor(PACKAGE, manifest, key));
    log(`  ${name} ${module.version}: signed for ${channel}`);
    return { id: name, version: module.version, file };
  });
}

/** A list as this repository writes it down: the one form that gets a signature. */
export const listText = (list) => `${JSON.stringify(list, null, 2)}\n`;

const fail = (detail) => {
  throw new Error(`the list does not get a signature: ${detail}`);
};

const onlyKeys = (object, allowed, what) => {
  if (object === null || typeof object !== 'object' || Array.isArray(object)) fail(`${what} is no object`);
  for (const key of Object.keys(object)) if (!allowed.includes(key)) fail(`${what} has the field "${key}", which this script does not know`);
};

/**
 * Holds a list to the repository before it is signed. `now` in seconds.
 * Returns the parsed list.
 */
export function checkList(bytes, { channel, root = ROOT, now = Math.floor(Date.now() / 1000) }) {
  if (bytes.length > MAX_LIST_BYTES) fail('it is larger than any list is');
  let list;
  try {
    list = JSON.parse(bytes.toString('utf8'));
  } catch {
    fail('it is no JSON');
  }
  onlyKeys(list, ['format', 'formatVersion', 'channel', 'serial', 'issued', 'modules', 'withdrawn'], 'the list');
  if (list.format !== LIST_FORMAT || list.formatVersion !== 1) fail('it is in another format');
  if (list.channel !== channel) fail(`it is the ${list.channel} channel's`);
  const before = committedList(channel, root)?.serial ?? 0;
  if (list.serial !== before + 1) fail(`its serial is ${list.serial}, and ${before + 1} follows the committed list`);
  if (!Number.isSafeInteger(list.issued) || list.issued > now + 300 || list.issued < now - MAX_AGE_SECONDS) fail('it was not made just now');
  if (!Array.isArray(list.modules)) fail('it lists no modules');

  const names = moduleDirs(root);
  if (list.modules.length !== names.length) fail(`it lists ${list.modules.length} modules, the repository has ${names.length}`);
  for (const name of names) {
    const entry = list.modules.find((m) => m?.id === name);
    if (!entry) fail(`${name} is missing`);
    onlyKeys(entry, ['id', 'version', ...LISTED, 'icon', 'manifestSha256', 'core', 'package'], name);
    const { module, digest } = held(name, root);
    notRewritten(name, channel, root);
    if (entry.version !== module.version) fail(`${name} is listed as ${entry.version}, the repository has ${module.version}`);
    if (entry.manifestSha256 !== digest) fail(`${name} ${module.version} is listed with another manifest`);
    const core = module.requires?.core;
    if (entry.core !== core) fail(`${name} is listed for Core "${entry.core}", its manifest says "${core}"`);
    // Its name, what it does and what it offers: as the manifest says them, or not at all.
    for (const key of LISTED) {
      if (JSON.stringify(entry[key]) !== JSON.stringify(module[key])) fail(`${name} is listed with another "${key}" than its manifest has`);
    }
    // Its icon: the text of the file its manifest names, or none.
    const icon = iconOf(module, root);
    if ((entry.icon ?? null) !== icon) fail(`${name} is listed with another icon than its files hold`);
    onlyKeys(entry.package, ['url', 'size', 'sha256'], `${name}'s package`);
    if (entry.package.url !== packageUrl(name, module.version)) fail(`${name}'s package lies outside this repository's releases`);
    if (!Number.isSafeInteger(entry.package.size) || entry.package.size < 1 || entry.package.size > MAX_PACKAGE_BYTES) fail(`${name}'s package has a size no package has`);
    if (typeof entry.package.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(entry.package.sha256)) fail(`${name}'s package gives no SHA-256`);
  }
  // The versions taken back: exactly those withdrawn.json names for the channel, in a merged commit.
  const taken = withdrawn(channel, root);
  if (JSON.stringify(list.withdrawn ?? []) !== JSON.stringify(taken) || (list.withdrawn !== undefined && !taken.length)) fail('it takes back other versions than withdrawn.json names');
  // Everything checked above is what JSON.parse made of the bytes. The key
  // signs the bytes, so they have to say that and nothing else.
  if (!bytes.equals(Buffer.from(listText(list)))) fail('it is not written the way this repository writes a list');
  return list;
}

/** The signatures for a channel's list, once it is held to the repository. */
export function signList({ bytes, channel, keyText, root = ROOT, now }) {
  const key = channelKey(channel, keyText, root);
  checkList(bytes, { channel, root, now });
  return signaturesFor(LIST, bytes, key);
}

if (isMain(import.meta.url)) {
  try {
    const [, , command, file] = process.argv;
    const channel = arg('--channel');
    const out = arg('--out');
    const usage = 'usage: node scripts/sign.mjs packages --channel <name> --out <dir>\n       node scripts/sign.mjs list <list.json> --channel <name> --out <signatures.json>';
    if (!channel || !out || (command !== 'packages' && command !== 'list')) throw new Error(usage);
    const secret = channels()[channel]?.secret;
    if (!secret) throw new Error(`${channel} is no channel of channels.json`);
    const keyText = process.env[secret];
    if (!keyText?.trim()) throw new Error(`${secret} holds no key`);
    if (command === 'packages') {
      console.log('› package signatures');
      signPackages({ channel, keyText, out: path.resolve(out) });
    } else {
      if (!file || file.startsWith('--')) throw new Error(usage);
      fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
      fs.writeFileSync(path.resolve(out), signList({ bytes: fs.readFileSync(file), channel, keyText }));
      console.log(`› the ${channel} list is signed`);
    }
  } catch (err) {
    console.error(`sign: ${err.message}`);
    process.exit(1);
  }
}
