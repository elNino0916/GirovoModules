// Packs the modules and makes a channel's list
// (.github/workflows/release.yml, the job "pack"; check.yml for a pull request).
//
// No key is here. Packing and checking are Girovo's own code, the `gvm` tool
// of its Core at the commit gvm.json names, so what leaves this repository
// is what the app reads.
//
// For every module: the manifest `gvm manifest` writes has to be the one this
// repository's own code makes, byte for byte, and the one released.json
// names. A version whose release exists already is not packed again: its
// released package is taken (--released <dir>, where the workflow put it) and
// has to carry that same manifest. A new version is packed with the
// signatures the signing job made and read back as the app will read it,
// with the channel's key.
//
// The list names every module at its current version, with its name, what
// it does, what it offers, the data it asks for and its icon, as its manifest
// and its files say them: that is how Girovo offers a module that is not
// installed yet. It also names the versions withdrawn.json takes back. When
// all that is what the committed list says already, there is nothing to publish.
//
// Usage:
//   node scripts/pack.mjs --gvm <program> --channel <name> --signatures <dir> --out <dir> [--released <dir>]
//   node scripts/pack.mjs --gvm <program> --check --out <dir>     unsigned, for a pull request
//
// Writes <out>/packages/<id>-<version>.gvm, and with --channel
// <out>/plan.json { changed, serial, release: [{ id, version, tag, file }] }
// and, when something changed, <out>/<channel>.json.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, arg, channels, committedList, described, held, isMain, moduleDirs, packageName, packageUrl, sha256, signaturesName, tagOf, trustedKeys, withdrawn } from './lib.mjs';
import { LIST_FORMAT, listText } from './sign.mjs';

function run(program, args) {
  const done = spawnSync(program, args, { cwd: ROOT });
  if (done.status !== 0) {
    throw new Error(`gvm ${args[0]}: ${(String(done.stderr || '') || String(done.stdout || '') || done.error?.message || '').trim()}`);
  }
  return done.stdout;
}

/**
 * Packs every module into <out>/packages. `channel` null packs unsigned.
 * Returns [{ id, version, described, digest, core, file, bytes, fresh }].
 */
export function packModules({ gvm, channel = null, signatures = null, released = null, out, root = ROOT, log = console.log }) {
  const role = channel ? channels(root)[channel]?.key : null;
  if (channel && !role) throw new Error(`${channel} is no channel of channels.json`);
  const keyArgs = role ? ['--key', `${role}=${trustedKeys(root)[role]}`] : ['--allow-unsigned'];
  const packages = path.join(out, 'packages');
  fs.rmSync(packages, { recursive: true, force: true });
  fs.mkdirSync(packages, { recursive: true });
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'girovo-modules-'));
  try {
    return moduleDirs(root).map((name) => {
      const { module, manifest, digest } = held(name, root);
      const dir = path.join(root, 'modules', name);
      const made = path.join(stage, `${name}.manifest.json`);
      run(gvm, ['manifest', path.join(dir, 'module.json'), path.join(dir, 'files'), '--out', made]);
      if (!fs.readFileSync(made).equals(manifest)) {
        throw new Error(`${name} ${module.version}: Core writes another manifest than this repository's scripts do`);
      }
      const file = path.join(packages, packageName(name, module.version));
      const before = released ? path.join(released, packageName(name, module.version)) : null;
      const fresh = !before || !fs.existsSync(before);
      if (fresh) {
        const args = ['pack', made, path.join(dir, 'files')];
        if (channel) {
          const given = path.join(signatures, signaturesName(name, module.version));
          if (!fs.existsSync(given)) throw new Error(`no signatures for ${name} ${module.version}`);
          args.push('--signatures', given);
        }
        run(gvm, [...args, '--out', file]);
      } else {
        fs.copyFileSync(before, file);
        if (sha256(run(gvm, ['show', file])) !== digest) {
          throw new Error(`the release ${tagOf(name, module.version)} holds a package with another manifest than released.json names`);
        }
      }
      // Read back as the app will read it.
      log(`  ${String(run(gvm, ['verify', file, ...keyArgs])).trim()}${fresh ? '' : ' (released before)'}`);
      return { id: name, version: module.version, described: described(module, root), digest, core: module.requires?.core, file: path.basename(file), bytes: fs.readFileSync(file), fresh };
    });
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

/** The list's entries for what was packed, in the form Core reads (src-tauri/core/src/list.rs). */
export function entriesFor(packed) {
  return packed.map(({ id, version, described: says = {}, digest, core, bytes }) => ({
    id,
    version,
    ...says,
    manifestSha256: digest,
    ...(core ? { core } : {}),
    package: { url: packageUrl(id, version), size: bytes.length, sha256: sha256(bytes) },
  }));
}

/**
 * The channel's next list for what was packed, or null when the committed
 * list says the same already. `now` in seconds.
 */
export function nextList(packed, { channel, root = ROOT, now = Math.floor(Date.now() / 1000) }) {
  const committed = committedList(channel, root);
  const modules = entriesFor(packed);
  // The versions taken back, named only while there are any.
  const taken = withdrawn(channel, root);
  if (committed && JSON.stringify(committed.modules) === JSON.stringify(modules) && JSON.stringify(committed.withdrawn ?? []) === JSON.stringify(taken)) return null;
  return { format: LIST_FORMAT, formatVersion: 1, channel, serial: (committed?.serial ?? 0) + 1, issued: now, modules, ...(taken.length ? { withdrawn: taken } : {}) };
}

if (isMain(import.meta.url)) {
  try {
    const gvm = arg('--gvm');
    const out = arg('--out');
    const check = process.argv.includes('--check');
    const channel = check ? null : arg('--channel');
    const signatures = arg('--signatures');
    if (!gvm || !out || (!check && (!channel || !signatures))) {
      throw new Error('usage: node scripts/pack.mjs --gvm <program> --channel <name> --signatures <dir> --out <dir> [--released <dir>]\n       node scripts/pack.mjs --gvm <program> --check --out <dir>');
    }
    console.log(`› packages${check ? ' (unsigned)' : ` for ${channel}`}`);
    const target = path.resolve(out);
    const packed = packModules({ gvm: path.resolve(gvm), channel, signatures: signatures && path.resolve(signatures), released: arg('--released') && path.resolve(arg('--released')), out: target });
    if (!check) {
      const list = nextList(packed, { channel });
      if (list) fs.writeFileSync(path.join(target, `${channel}.json`), listText(list));
      const release = packed.filter((p) => p.fresh).map(({ id, version, file }) => ({ id, version, tag: tagOf(id, version), file }));
      fs.writeFileSync(path.join(target, 'plan.json'), `${JSON.stringify({ changed: Boolean(list), serial: list?.serial ?? null, release }, null, 2)}\n`);
      console.log(list ? `› list ${list.serial} for ${channel}: ${release.length ? release.map((r) => r.tag).join(', ') : 'no new package'}` : `› the ${channel} list is current`);
    }
  } catch (err) {
    console.error(`pack: ${err.message}`);
    process.exit(1);
  }
}
