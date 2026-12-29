// What a pull request is held to before it is merged (.github/workflows/check.yml),
// beside the tests and a trial packing.
//
//   node scripts/check.mjs history <base ref>
//     A released version stays what it was: no line of a released.json that
//     the base branch has is gone or changed.
//
//   node scripts/check.mjs releases
//     Prints "<tag> <package file>" for every module at its current version,
//     for the release job to look up what is released already.

import { spawnSync } from 'node:child_process';
import { isMain, moduleDirs, packageName, readModule, released, rewritten, tagOf } from './lib.mjs';

/** A module's released.json at `ref`, or {} where it did not exist yet. */
function releasedAt(ref, name) {
  const shown = spawnSync('git', ['show', `${ref}:modules/${name}/released.json`], { encoding: 'utf8' });
  return shown.status === 0 ? JSON.parse(shown.stdout) : {};
}

if (isMain(import.meta.url)) {
  try {
    const [, , command, ref] = process.argv;
    if (command === 'history' && ref) {
      for (const name of moduleDirs()) {
        const changed = rewritten(releasedAt(ref, name), released(name));
        if (changed.length) throw new Error(`modules/${name}/released.json no longer says what was released as ${changed.join(', ')}: a released version is not changed`);
      }
      console.log('Every released version is what it was.');
    } else if (command === 'releases') {
      for (const name of moduleDirs()) {
        const { version } = readModule(name);
        console.log(`${tagOf(name, version)} ${packageName(name, version)}`);
      }
    } else {
      throw new Error('usage: node scripts/check.mjs history <base ref>\n       node scripts/check.mjs releases');
    }
  } catch (err) {
    console.error(`check: ${err.message}`);
    process.exit(1);
  }
}
