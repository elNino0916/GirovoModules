// What every script here shares: where things lie, a module's manifest as
// Girovo's Core writes it, and the names a release goes by.
//
// A module is a folder in modules/:
//
//   modules/<id>/module.json     the manifest, without its files
//   modules/<id>/files/          what the package brings, byte for byte
//   modules/<id>/released.json   version → SHA-256 of that version's manifest
//
// A module that runs script of its own (kind "service") also holds the
// sources its files are built from: src/, package.json with its lock file
// and build.mjs, which writes files/ anew. files/ is committed all the same,
// and it is what gets packed and signed: the signing job installs nothing.
//
// One version is one content. released.json holds that to account: a version
// it names has to come out with exactly that manifest, here and in Core's own
// code, or nothing is signed.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Where the packages are released. Girovo fetches a package from this repository's releases and from nowhere else. */
export const REPOSITORY = 'elNino0916/GirovoModules';

export const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
export const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** A module's id as Core takes it. */
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** A version a release can be named after: three numbers and nothing else. */
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** The channels a list is made for, from channels.json: name → { key, secret }. */
export function channels(root = ROOT) {
  return readJson(path.join(root, 'channels.json'));
}

/** The public keys Girovo carries, by role, from keys.json. */
export function trustedKeys(root = ROOT) {
  return readJson(path.join(root, 'keys.json'));
}

/** The module folders, by name. */
export function moduleDirs(root = ROOT) {
  const dir = path.join(root, 'modules');
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(dir, entry.name, 'module.json')))
    .map((entry) => entry.name)
    .sort();
}

/** modules/<name>/module.json. */
export function readModule(name, root = ROOT) {
  const module = readJson(path.join(root, 'modules', name, 'module.json'));
  if (module.id !== name) throw new Error(`modules/${name}/module.json names the module ${module.id}`);
  if (!ID.test(name)) throw new Error(`${name} is no module id`);
  if (typeof module.version !== 'string' || !VERSION.test(module.version)) throw new Error(`${name}: "${module.version}" is no version (three numbers, like 1.0.1)`);
  if ('files' in module) throw new Error(`modules/${name}/module.json lists no files itself`);
  return module;
}

/** The files the module brings, as they go into its package: [{ inside, bytes }]. */
export function moduleFiles(name, root = ROOT) {
  const top = path.join(root, 'modules', name, 'files');
  const found = [];
  const walk = (dir, inside) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const at = inside ? `${inside}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), at);
      else if (entry.isFile()) found.push({ inside: at, bytes: fs.readFileSync(path.join(dir, entry.name)) });
      else throw new Error(`modules/${name}/files/${at} is neither a file nor a folder`);
    }
  };
  walk(top, '');
  if (!found.length) throw new Error(`modules/${name}/files is empty`);
  return found;
}

/** `value` with every object's keys in order, as Core writes a manifest. */
function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])]));
}

/** The module's manifest: module.json and the files it brings, as `gvm manifest` writes it. */
export function manifestOf(name, root = ROOT) {
  const module = readModule(name, root);
  const files = moduleFiles(name, root)
    .map(({ inside, bytes }) => ({ path: inside, sha256: sha256(bytes), size: bytes.length }))
    .sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
  return Buffer.from(`${JSON.stringify(sorted({ ...module, files }), null, 2)}\n`);
}

/**
 * The fields of module.json a channel's list repeats, so Girovo can offer a
 * module that is not installed yet: its name, what it does, what it offers
 * and which of the user's data it asks for, which Girovo shows before it
 * installs anything.
 */
export const LISTED = ['name', 'summary', 'provides', 'permissions'];

/** A module's icon is a small SVG among its files (Girovo: src-tauri/core/src/manifest.rs ICON_MAX_BYTES). */
export const ICON_MAX_BYTES = 16 * 1024;

/** The text of the icon module.json names, or null when it names none. */
export function iconOf(module, root = ROOT) {
  if (module.icon === undefined) return null;
  const file = path.join(root, 'modules', module.id, 'files', ...String(module.icon).split('/'));
  if (!/\.svg$/.test(String(module.icon)) || !fs.existsSync(file)) throw new Error(`${module.id}: the icon "${module.icon}" is no SVG among its files`);
  const bytes = fs.readFileSync(file);
  if (!bytes.length || bytes.length > ICON_MAX_BYTES) throw new Error(`${module.id}: the icon is larger than ${ICON_MAX_BYTES / 1024} KB`);
  const text = bytes.toString('utf8');
  // A drawing and nothing that acts: Girovo shows it as a picture, where none of this would run, and it is kept out all the same.
  if (!Buffer.from(text).equals(bytes) || !/^<svg[\s>]/.test(text) || /<script|<foreignObject|\son[a-z]+\s*=|href\s*=|url\s*\(|<!ENTITY|<\?xml-stylesheet|<style|<image|<use/i.test(text)) {
    throw new Error(`${module.id}: the icon is not a plain drawing (shapes only: no script, link, style or picture from elsewhere)`);
  }
  return text;
}

/** What the list says of the module beside its version and package, with its icon's own text. */
export function described(module, root = ROOT) {
  const says = Object.fromEntries(LISTED.filter((key) => module[key] !== undefined).map((key) => [key, module[key]]));
  const icon = iconOf(module, root);
  return icon === null ? says : { ...says, icon };
}

/**
 * The versions a channel takes back, from withdrawn.json: channel →
 * [{ id, version, security }]. One taken back for security is no longer run
 * by Girovo; any other is warned of. A version leaves the file again once
 * nobody should still be warned.
 */
export function withdrawn(channel, root = ROOT) {
  const file = path.join(root, 'withdrawn.json');
  const all = fs.existsSync(file) ? readJson(file) : {};
  const taken = all[channel] ?? [];
  if (!Array.isArray(taken)) throw new Error(`withdrawn.json: "${channel}" is no list`);
  const names = moduleDirs(root);
  return taken.map((entry) => {
    const keys = Object.keys(entry ?? {}).sort().join(',');
    if (keys !== 'id,security,version' || typeof entry.security !== 'boolean') throw new Error('withdrawn.json: an entry is { "id", "version", "security": true or false }');
    if (!names.includes(entry.id) || !released(entry.id, root)[entry.version]) throw new Error(`withdrawn.json: ${entry.id} ${entry.version} was never released here`);
    return { id: entry.id, version: entry.version, security: entry.security };
  });
}

const releasedPath = (name, root) => path.join(root, 'modules', name, 'released.json');

/** modules/<name>/released.json: version → SHA-256 of its manifest. */
export function released(name, root = ROOT) {
  const file = releasedPath(name, root);
  return fs.existsSync(file) ? readJson(file) : {};
}

export function writeReleased(name, versions, root = ROOT) {
  fs.writeFileSync(releasedPath(name, root), `${JSON.stringify(versions, null, '\t')}\n`);
}

/**
 * The module with its manifest, held to released.json: { module, manifest, digest }.
 * Throws when its version is not released, or was released with another manifest.
 */
export function held(name, root = ROOT) {
  const module = readModule(name, root);
  const manifest = manifestOf(name, root);
  const digest = sha256(manifest);
  const known = released(name, root)[module.version];
  if (!known) throw new Error(`${name} ${module.version} is not in modules/${name}/released.json`);
  if (known !== digest) {
    throw new Error(`${name} ${module.version} is not what modules/${name}/released.json names under that version: its files changed, so it needs a higher version`);
  }
  return { module, manifest, digest };
}

/** Whether version `a` is lower than `b`. */
export function lower(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let at = 0; at < 3; at += 1) if (x[at] !== y[at]) return x[at] < y[at];
  return false;
}

/**
 * Holds a module to what the channel's committed list published: the listed
 * version keeps its manifest, and no version below it is released after it.
 * released.json alone could be rewritten together with the files; the list
 * is what users' copies have already seen.
 */
export function notRewritten(name, channel, root = ROOT) {
  const { module, digest } = held(name, root);
  const listed = committedList(channel, root)?.modules?.find((m) => m.id === name);
  if (!listed) return;
  if (listed.version === module.version && listed.manifestSha256 !== digest) {
    throw new Error(`${name} ${module.version} is on the ${channel} channel with another manifest: a published version is not changed, it needs a higher one`);
  }
  if (lower(module.version, listed.version)) {
    throw new Error(`${name} ${module.version} is below ${listed.version}, which the ${channel} channel has already`);
  }
}

/**
 * What a change did to a module's released.json that it may not do: a line
 * of `before` that is gone or names another manifest in `after`. Returns the versions.
 */
export const rewritten = (before, after) => Object.keys(before).filter((version) => after[version] !== before[version]);

/** The release a version's package is an asset of. */
export const tagOf = (id, version) => `${id}-${version}`;
export const packageName = (id, version) => `${id}-${version}.gvm`;
/** Where Girovo fetches the package. */
export const packageUrl = (id, version) => `https://github.com/${REPOSITORY}/releases/download/${tagOf(id, version)}/${packageName(id, version)}`;
/** The file a module's signatures travel in between the jobs. */
export const signaturesName = (id, version) => `${id}-${version}.signatures.json`;

/** A channel's list and its signatures, as committed in lists/. */
export const listPath = (channel, root = ROOT) => path.join(root, 'lists', `${channel}.json`);
export const listSignaturesPath = (channel, root = ROOT) => path.join(root, 'lists', `${channel}.signatures.json`);

/** The channel's committed list, or null before its first. */
export function committedList(channel, root = ROOT) {
  const file = listPath(channel, root);
  return fs.existsSync(file) ? readJson(file) : null;
}

/** `--name value` from the command line, or null. */
export function arg(name, argv = process.argv) {
  const at = argv.indexOf(name);
  return at === -1 ? null : (argv[at + 1] ?? null);
}

/** Whether this file is the script being run. */
export const isMain = (url) => Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(url);
