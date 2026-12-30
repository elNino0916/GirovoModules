// Builds the module's files (files/) from its sources.
//
//   node build.mjs
//
// files/ is what the package brings, byte for byte, and it is committed: a
// release signs what lies there (../../scripts/sign.mjs) and builds nothing.
// So after a change to src/, run this, look at the difference, and give the
// module a higher version (npm run prepare-release in the repository's root).
//
//   files/module.js   this module's script, with no library in it
//   files/icon.svg    its icon

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILES = path.join(HERE, 'files');

fs.rmSync(FILES, { recursive: true, force: true });
fs.mkdirSync(FILES, { recursive: true });

await esbuild.build({
  absWorkingDir: HERE,
  entryPoints: ['src/module.ts'],
  outfile: path.join(FILES, 'module.js'),
  bundle: true,
  // One classic script that leaves `girovoModule` on the worker's global: what Girovo's kernel runs.
  format: 'iife',
  globalName: 'girovoModule',
  platform: 'browser',
  // WebView2 on Windows, WebKitGTK on Linux.
  target: ['chrome111', 'safari16.4'],
  // The header words of banks' files are matched as written: no escapes in their place.
  charset: 'utf8',
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
});

fs.copyFileSync(path.join(HERE, 'icon.svg'), path.join(FILES, 'icon.svg'));

console.log(`files/: module.js ${(fs.statSync(path.join(FILES, 'module.js')).size / 1024).toFixed(0)} KB`);
