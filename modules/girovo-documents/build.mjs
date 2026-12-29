// Builds the module's files (files/) from its sources and its libraries.
//
//   node build.mjs
//
// files/ is what the package brings, byte for byte, and it is committed: a
// release signs what lies there (../../scripts/sign.mjs) and builds nothing.
// So after a change to src/ or to a library's version, run this, look at the
// difference, and give the module a higher version (npm run prepare-release
// in the repository's root).
//
//   files/module.js        this module's script with pdf.js and Tesseract's caller
//   files/ocr/             Tesseract's worker, its core, German and English
//   files/pdf/             pdf.js's standard fonts and image decoders
//   files/icon.svg         its icon
//   files/NOTICES.txt      whose work this is, and under which licences
//   files/licenses/        the libraries' licence texts, and notices/third-party.txt
//                          for the works inside them that bring no file of their own

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILES = path.join(HERE, 'files');
const LIBRARIES = path.join(HERE, 'node_modules');

/** Library file → where it lies in the package. */
const COPIED = [
  ['tesseract.js/dist/worker.min.js', 'ocr/worker.min.js'],
  // The worker's first line points to this file by this name: the notices of what is bundled into it.
  ['tesseract.js/dist/worker.min.js.LICENSE.txt', 'ocr/worker.min.js.LICENSE.txt'],
  // One core: SIMD is in every engine Girovo runs in, and a folder would let Tesseract ask for a variant that is not here.
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'ocr/tesseract-core-simd-lstm.wasm.js'],
  // The LSTM models, as Tesseract's own server hands them out.
  ['@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz', 'ocr/deu.traineddata.gz'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'ocr/eng.traineddata.gz'],
  ['pdfjs-dist/wasm/openjpeg.wasm', 'pdf/wasm/openjpeg.wasm'],
  ['pdfjs-dist/wasm/jbig2.wasm', 'pdf/wasm/jbig2.wasm'],
  ['pdfjs-dist/wasm/LICENSE_OPENJPEG', 'pdf/wasm/LICENSE_OPENJPEG'],
  ['pdfjs-dist/wasm/LICENSE_PDFJS_OPENJPEG', 'pdf/wasm/LICENSE_PDFJS_OPENJPEG'],
  ['pdfjs-dist/wasm/LICENSE_JBIG2', 'pdf/wasm/LICENSE_JBIG2'],
  ['pdfjs-dist/wasm/LICENSE_PDFJS_JBIG2', 'pdf/wasm/LICENSE_PDFJS_JBIG2'],
  ['pdfjs-dist/LICENSE', 'licenses/pdfjs-dist.txt'],
  ['tesseract.js/LICENSE.md', 'licenses/tesseract.js.md'],
  ['tesseract.js-core/LICENSE', 'licenses/tesseract.js-core.txt'],
];

/** The libraries in the package, for NOTICES.txt. Each one's licence is the one its own package names. */
const LIBRARY_NOTES = [
  ['pdfjs-dist', 'PDF.js, Mozilla'],
  ['tesseract.js', 'Tesseract.js'],
  ['tesseract.js-core', 'Tesseract OCR, compiled to WebAssembly'],
  ['@tesseract.js-data/deu', 'Tesseract language data, German'],
  ['@tesseract.js-data/eng', 'Tesseract language data, English'],
];

const packageOf = (name) => JSON.parse(fs.readFileSync(path.join(LIBRARIES, name, 'package.json'), 'utf8'));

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
  define: { global: 'globalThis', 'process.env.NODE_ENV': '"production"', 'process.env.TESS_ENV': '"production"' },
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
});

for (const [from, to] of COPIED) {
  const target = path.join(FILES, to);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(LIBRARIES, from), target);
}
const fonts = path.join(LIBRARIES, 'pdfjs-dist', 'standard_fonts');
fs.mkdirSync(path.join(FILES, 'pdf', 'standard_fonts'), { recursive: true });
for (const name of fs.readdirSync(fonts).sort()) fs.copyFileSync(path.join(fonts, name), path.join(FILES, 'pdf', 'standard_fonts', name));

fs.copyFileSync(path.join(HERE, 'notices', 'third-party.txt'), path.join(FILES, 'licenses', 'third-party.txt'));
fs.copyFileSync(path.join(HERE, 'icon.svg'), path.join(FILES, 'icon.svg'));

const notices = [
  'Girovo Documents is made by MT-Media. It contains these works of others:',
  '',
  ...LIBRARY_NOTES.map(([name, what]) => `${what} (${name} ${packageOf(name).version}), ${packageOf(name).license}`),
  '',
  'The licence texts are in licenses/. Tesseract.js bundles smaller works of',
  'others into its worker: ocr/worker.min.js.LICENSE.txt names them. What else',
  'lies inside these files is named in licenses/third-party.txt.',
  'pdf.js brings the Liberation Sans and Foxit fonts (pdf/standard_fonts) and the',
  'OpenJPEG and JBIG2 decoders (pdf/wasm). Their licences lie beside them.',
  '',
].join('\n');
fs.writeFileSync(path.join(FILES, 'NOTICES.txt'), notices);

let total = 0;
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) walk(path.join(dir, entry.name));
    else total += fs.statSync(path.join(dir, entry.name)).size;
  }
};
walk(FILES);
console.log(`files/: module.js ${(fs.statSync(path.join(FILES, 'module.js')).size / 1024).toFixed(0)} KB, ${(total / 1024 / 1024).toFixed(1)} MB in all`);
