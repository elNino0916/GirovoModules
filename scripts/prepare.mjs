// Prepares a release for review (.github/workflows/prepare.yml, or by hand).
//
// A module whose files changed gets the next version and its line in
// released.json. Nothing is signed or published here: that happens when the
// change is merged into main (release.yml).
//
// Usage:
//   node scripts/prepare.mjs                    after changing a module's files by hand
//   node scripts/prepare.mjs --banks            makes the bank directory anew first
//   node scripts/prepare.mjs --banks <path>     the same from a local blz.properties
//   … --summary <file>                          writes what changed, for the pull request

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, arg, isMain, manifestOf, moduleDirs, readModule, released, sha256, writeReleased } from './lib.mjs';
import { fetchProperties, summary, updateBanks } from './update-banks.mjs';

/** The version after `version`: its last number counts up. */
export function nextVersion(version) {
  const [major, minor, patch] = version.split('.').map(Number);
  return `${major}.${minor}.${patch + 1}`;
}

/** module.json's text with another version, everything else as it stands. */
export function withVersion(text, version) {
  const changed = text.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`);
  if (changed === text || JSON.parse(changed).version !== version) throw new Error('module.json names its version in a way this script does not rewrite');
  return changed;
}

/**
 * Gives every module whose content is not released under its version a
 * version and a released.json line. Returns [{ id, from, version }] for
 * those it touched (from: null for a version that only lacked its line).
 */
export function prepare(root = ROOT) {
  const touched = [];
  for (const name of moduleDirs(root)) {
    const module = readModule(name, root);
    const versions = released(name, root);
    const digest = sha256(manifestOf(name, root));
    if (versions[module.version] === digest) continue;
    let version = module.version;
    let from = null;
    if (versions[version]) {
      // Released with other content: one version is one content.
      from = version;
      version = nextVersion(version);
      while (versions[version]) version = nextVersion(version);
      const file = path.join(root, 'modules', name, 'module.json');
      fs.writeFileSync(file, withVersion(fs.readFileSync(file, 'utf8'), version));
    }
    versions[version] = sha256(manifestOf(name, root));
    writeReleased(name, versions, root);
    touched.push({ id: name, from, version });
  }
  return touched;
}

if (isMain(import.meta.url)) {
  try {
    const lines = [];
    if (process.argv.includes('--banks')) {
      const given = arg('--banks');
      const changed = updateBanks(await fetchProperties(given && !given.startsWith('--') ? given : null));
      if (changed) lines.push('## Bank directory', '', summary(changed));
      console.log(changed ? `Bank directory: ${changed.added.length} new, ${changed.removed.length} gone, ${changed.changed.length} changed` : 'The bank directory is current.');
    }
    const touched = prepare();
    for (const { id, from, version } of touched) console.log(from ? `${id}: ${from} → ${version}` : `${id} ${version}: released.json now names it`);
    if (!touched.length) console.log('Nothing to release.');
    const out = arg('--summary');
    if (out) {
      const head = touched.map(({ id, from, version }) => `- ${id} ${from ? `${from} → ${version}` : version}`);
      fs.writeFileSync(out, [...head, '', ...lines, '', 'Merging this signs the packages and publishes them to the Next channel.', ''].join('\n'));
    }
    if (process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${touched.length > 0}\ntitle=${touched.map(({ id, version }) => `${id} ${version}`).join(', ')}\n`);
    }
  } catch (err) {
    console.error(`prepare: ${err.message}`);
    process.exit(1);
  }
}
