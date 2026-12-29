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
//
//   node scripts/check.mjs built
//     A module with a build.mjs is built anew from its sources and the
//     libraries its lock file names, and its files/ have to come out as they
//     are committed. No script of a library runs. Never in a job with a key.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, isMain, manifestOf, moduleDirs, packageName, readModule, released, rewritten, sha256, tagOf } from './lib.mjs';

function run(program, args, cwd) {
  // npm is a .cmd on Windows, which only a shell starts. The words are this script's own.
  const done = process.platform === 'win32'
    ? spawnSync([program, ...args].join(' '), { cwd, stdio: 'inherit', shell: true })
    : spawnSync(program, args, { cwd, stdio: 'inherit' });
  if (done.status !== 0) throw new Error(`${program} ${args.join(' ')} failed in ${path.relative(ROOT, cwd)}`);
}

/** The modules that are built from sources: those with a build.mjs. */
export const builtModules = (root = ROOT) => moduleDirs(root).filter((name) => fs.existsSync(path.join(root, 'modules', name, 'build.mjs')));

/** Builds a module anew and holds the result to what was there. */
export function rebuilt(name, root = ROOT) {
  const dir = path.join(root, 'modules', name);
  const committed = sha256(manifestOf(name, root));
  run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], dir);
  run('node', ['build.mjs'], dir);
  if (sha256(manifestOf(name, root)) !== committed) {
    throw new Error(`modules/${name}/files is not what its sources build: run "node build.mjs" there, look at the difference and commit it under a higher version`);
  }
}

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
    } else if (command === 'built') {
      for (const name of builtModules()) {
        rebuilt(name);
        console.log(`${name}: its files are what its sources build`);
      }
    } else if (command === 'releases') {
      for (const name of moduleDirs()) {
        const { version } = readModule(name);
        console.log(`${tagOf(name, version)} ${packageName(name, version)}`);
      }
    } else {
      throw new Error('usage: node scripts/check.mjs history <base ref>\n       node scripts/check.mjs releases\n       node scripts/check.mjs built');
    }
  } catch (err) {
    console.error(`check: ${err.message}`);
    process.exit(1);
  }
}
