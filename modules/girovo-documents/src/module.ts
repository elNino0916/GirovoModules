// Girovo's Documents module: reads invoices from PDFs and photos.
//
// It offers the contract documents.read (documents-read.ts). A PDF is drawn
// by pdf.js, its pages as pictures and the text inside it with every line's
// place, so a digital invoice needs no character recognition. A photo or a
// scan goes through Tesseract, in German and English.
//
// Girovo's kernel runs this script in a worker of its own (girovo.ts). The
// caller hands over a file's bytes; the module opens no file and reaches no
// network. Everything it needs beyond this script lies among its own files
// and comes through ctx.files: Tesseract's worker, its core and language
// data (ocr/), and pdf.js's standard fonts and image decoders (pdf/).

// pdf.js's build for older engines: the other one uses what WebKitGTK on many a Linux does not have yet.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as pdfParser from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { OEM, createWorker } from 'tesseract.js';
import type { Box, DocumentsRead, ImageTextInput, ImageTextOutput, PageText, PdfPagesInput, PdfPagesOutput } from './documents-read.ts';
import { fail, type Deactivate, type ModuleContext } from './girovo.ts';

/** The most pages drawn in one call, and the largest side: a caller's wish beyond is cut to it. */
const MAX_PAGES = 10;
const MAX_SIDE = 4000;
/** A file larger than this is no invoice. */
const MAX_FILE_BYTES = 64 * 1024 * 1024;
/**
 * pdf.js makes a picture inside a PDF smaller once it has more pixels than a
 * quarter of the second number (a scan at 1200 dpi is such a picture), and
 * leaves one out of the page that has more than the first.
 */
const MAX_PDF_IMAGE_PIXELS = 200_000_000;
const MAX_PDF_CANVAS_BYTES = 128 * 1024 * 1024;
/** A picture with more pixels is not read, and one with a longer side is made smaller before it is. */
const MAX_PICTURE_PIXELS = 200_000_000;
const OCR_SIDE = 4000;
/** A page's text runs beyond this many are left out: an invoice has a few hundred. */
const MAX_RUNS = 20_000;

let files: ModuleContext['files'];

// pdf.js starts a worker of its own for parsing unless its parser is at hand
// already. Here it is: this script is in a worker, and the parser runs in it.
(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfParser;

type Drawn = { canvas: OffscreenCanvas | null; context: OffscreenCanvasRenderingContext2D | null };

/** pdf.js's canvases, without a page to make them in. */
class Canvases {
  constructor(_options: unknown) {}
  create(width: number, height: number): Drawn {
    if (width <= 0 || height <= 0) throw new Error('Invalid canvas size');
    const canvas = new OffscreenCanvas(width, height);
    return { canvas, context: canvas.getContext('2d', { willReadFrequently: true }) };
  }
  reset({ canvas }: Drawn, width: number, height: number): void {
    if (!canvas) throw new Error('Canvas is not specified');
    if (width <= 0 || height <= 0) throw new Error('Invalid canvas size');
    canvas.width = width;
    canvas.height = height;
  }
  destroy(drawn: Drawn): void {
    if (!drawn.canvas) throw new Error('Canvas is not specified');
    drawn.canvas.width = drawn.canvas.height = 0;
    drawn.canvas = null;
    drawn.context = null;
  }
  getNoAlphaContext(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D | null {
    return canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  }
}

/** pdf.js's SVG filters need a document. Without one a page is drawn without them. */
class Filters {
  constructor(_options: unknown) {}
  addFilter(): string { return 'none'; }
  addHCMFilter(): string { return 'none'; }
  addAlphaFilter(): string { return 'none'; }
  addLuminosityFilter(): string { return 'none'; }
  addKnockoutFilter(): string { return 'none'; }
  addHighlightHCMFilter(): string { return 'none'; }
  addSelectionHCMFilter(): string { return 'none'; }
  addSelectionFilter(): string { return 'none'; }
  createSelectionStyle(): null { return null; }
  destroy(): void {}
}

/** Where pdf.js's standard fonts and image decoders lie among the module's files. */
const PDF_DATA: Record<string, string> = { standardFontDataUrl: 'pdf/standard_fonts/', wasmUrl: 'pdf/wasm/' };

/** What pdf.js would fetch from a server, read from the module's own files. */
class OwnFiles {
  constructor(_options: unknown) {}
  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const folder = PDF_DATA[kind];
    // A character map for Chinese, Japanese or Korean text: not among the files.
    if (!folder) throw new Error(`no ${kind} data`);
    return new Uint8Array(await files.read(`${folder}${filename}`));
  }
}

const said = (err: unknown): string => (err instanceof Error ? err.message : String(err));

async function pdfPages(input: PdfPagesInput): Promise<PdfPagesOutput> {
  if (!(input?.bytes instanceof ArrayBuffer)) fail('documents.unreadable', 'no file');
  if (input.bytes.byteLength > MAX_FILE_BYTES) fail('documents.unreadable', 'the file is too large');
  const wanted = Math.max(1, Math.min(MAX_PAGES, Math.floor(input.pages) || 1));
  const side = Math.max(200, Math.min(MAX_SIDE, Math.floor(input.side) || 2000));
  const task = pdfjs.getDocument({
    data: new Uint8Array(input.bytes),
    CanvasFactory: Canvases,
    FilterFactory: Filters,
    BinaryDataFactory: OwnFiles,
    standardFontDataUrl: PDF_DATA.standardFontDataUrl,
    wasmUrl: PDF_DATA.wasmUrl,
    // pdf.js asks this module for fonts and decoders, never a server.
    useWorkerFetch: false,
    // Letters are drawn from their outlines: loading a font into a page needs a page.
    disableFontFace: true,
    useSystemFonts: false,
    isOffscreenCanvasSupported: true,
    disableRange: true,
    disableStream: true,
    disableAutoFetch: true,
    maxImageSize: MAX_PDF_IMAGE_PIXELS,
    canvasMaxAreaInBytes: MAX_PDF_CANVAS_BYTES,
    verbosity: 0,
  } as Parameters<typeof pdfjs.getDocument>[0]);
  let doc: Awaited<typeof task.promise>;
  try {
    doc = await task.promise;
  } catch (err) {
    void task.destroy();
    const name = (err as { name?: string } | null)?.name;
    if (name === 'PasswordException') fail('documents.unreadable', 'the PDF needs a password');
    if (name === 'InvalidPDFException') fail('documents.unreadable', 'not a PDF');
    return fail('documents.read.failed', said(err));
  }
  try {
    const pages: PdfPagesOutput['pages'] = [];
    for (let n = 1; n <= Math.min(doc.numPages, wanted); n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: side / Math.max(base.width, base.height) });
      const canvas = new OffscreenCanvas(Math.round(viewport.width), Math.round(viewport.height));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no canvas');
      // White under the page: a PDF may leave its background transparent.
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: context, viewport } as unknown as Parameters<typeof page.render>[0]).promise;
      const image = await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
      const [width, height] = [canvas.width, canvas.height];
      // The picture is made: the canvas gives its memory back now, not when it is collected.
      canvas.width = canvas.height = 0;
      const content = await page.getTextContent();
      pages.push({ image, text: linesOf(content.items, viewport, width, height) });
      page.cleanup();
    }
    return { pages };
  } catch (err) {
    return fail('documents.read.failed', said(err));
  } finally {
    void task.destroy();
  }
}

type PdfItem = { str?: string; transform?: number[]; width?: number; height?: number };

/**
 * pdf.js's text runs gathered into lines: runs whose baselines lie within a
 * third of their height of each other are one line, read left to right, with
 * a space wherever the gap between two runs is wider than a narrow letter.
 * The box of each line is in the drawn page's pixels.
 */
function linesOf(items: unknown[], viewport: { transform: number[] }, width: number, height: number): PageText {
  type Run = { text: string; x: number; y: number; w: number; h: number };
  const runs: Run[] = [];
  for (const raw of items as PdfItem[]) {
    if (runs.length >= MAX_RUNS) break;
    if (!raw.str?.trim() || !raw.transform) continue;
    const [, , , , x, y] = pdfjs.Util.transform(viewport.transform, raw.transform) as number[];
    const scale = Math.hypot(viewport.transform[0], viewport.transform[1]);
    const h = Math.max(1, Math.hypot(raw.transform[2], raw.transform[3]) * scale);
    runs.push({ text: raw.str, x, y, w: (raw.width ?? 0) * scale, h });
  }
  runs.sort((a, b) => a.y - b.y || a.x - b.x);
  const groups: Run[][] = [];
  for (const run of runs) {
    // The runs come from the top down, so a run's line is among the last ones begun.
    let line: Run[] | undefined;
    for (let at = groups.length - 1; at >= 0 && at >= groups.length - 40; at--) {
      const g = groups[at];
      if (Math.abs(g[0].y - run.y) < Math.min(g[0].h, run.h) / 3) {
        line = g;
        break;
      }
    }
    if (line) line.push(run);
    else groups.push([run]);
  }
  const lines = groups
    .map((g) => {
      g.sort((a, b) => a.x - b.x);
      let text = '';
      let end = -Infinity;
      for (const run of g) {
        if (text && run.x - end > run.h * 0.2 && !text.endsWith(' ') && !run.text.startsWith(' ')) text += ' ';
        text += run.text;
        end = run.x + run.w;
      }
      let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const r of g) {
        left = Math.min(left, r.x);
        top = Math.min(top, r.y - r.h);
        right = Math.max(right, r.x + r.w);
        bottom = Math.max(bottom, r.y + r.h * 0.25);
      }
      return { text: text.replace(/\s+/g, ' ').trim(), box: [left, top, right, bottom] as Box };
    })
    .filter((l) => l.text)
    .sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
  return { text: lines.map((l) => l.text).join('\n'), lines, width, height };
}

/** Tesseract's files among the module's own, and the addresses its worker asks for them by. */
const OCR_HOST = 'https://module.invalid/ocr/';
const OCR_CORE = 'tesseract-core-simd-lstm.wasm.js';
const OCR_LANGUAGES = ['deu', 'eng'];

type Ocr = Awaited<ReturnType<typeof createWorker>>;
let ocr: Promise<Ocr> | null = null;

/**
 * Tesseract in a worker of its own, started the first time a picture is
 * read. Its worker asks for its core and its language data by address. The
 * addresses it is given lead nowhere: a few lines that run first in that
 * worker answer them with the module's own files.
 */
function loadOcr(): Promise<Ocr> {
  ocr ??= (async () => {
    // The addresses made here are needed until Tesseract is up, and given back then.
    const made: string[] = [];
    const address = (blob: Blob) => {
      made.push(URL.createObjectURL(blob));
      return made[made.length - 1];
    };
    const names = [OCR_CORE, ...OCR_LANGUAGES.map((code) => `${code}.traineddata.gz`)];
    // Read first, addresses after: a file that cannot be read leaves no address behind.
    const [scriptBytes, ...bytes] = await Promise.all([files.read('ocr/worker.min.js'), ...names.map((name) => files.read(`ocr/${name}`))]);
    const script = address(new Blob([scriptBytes], { type: 'text/javascript' }));
    const addresses = names.map((name, at) => address(new Blob([bytes[at]], { type: name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' })));
    const answers = Object.fromEntries(names.map((name, at) => [`${OCR_HOST}${name}`, addresses[at]]));
    const first = [
      `const own = ${JSON.stringify(answers)};`,
      'const fetched = self.fetch.bind(self);',
      'self.fetch = (address, init) => fetched(own[String(address)] ?? address, init);',
      'const imported = self.importScripts.bind(self);',
      'self.importScripts = (...addresses) => imported(...addresses.map((address) => own[String(address)] ?? address));',
      `importScripts(${JSON.stringify(script)});`,
    ].join('\n');
    // Tesseract keeps its worker to itself until it is up. Should it never come up, this is how it is ended.
    const scope = globalThis as unknown as { Worker: new (url: string | URL, options?: WorkerOptions) => Worker };
    const RealWorker = scope.Worker;
    let spawned: Worker | null = null;
    scope.Worker = function Watched(url: string | URL, options?: WorkerOptions) {
      spawned = new RealWorker(url, options);
      return spawned;
    } as unknown as typeof scope.Worker;
    try {
      return await new Promise<Ocr>((resolve, reject) => {
        let up = false;
        // Tesseract makes its worker before it waits for anything: the watch above is over when this call returns.
        const coming = createWorker(OCR_LANGUAGES, OEM.LSTM_ONLY, {
          workerPath: address(new Blob([first], { type: 'text/javascript' })),
          workerBlobURL: false,
          corePath: `${OCR_HOST}${OCR_CORE}`,
          langPath: OCR_HOST.slice(0, -1),
          gzip: true,
          // The language data is the module's own file: nothing to keep anywhere else.
          cacheMethod: 'none',
          // Without this Tesseract throws a failed job where nothing catches it, which ends the whole module.
          // A language or a start that fails is told here alone: Tesseract's own promise then never settles.
          errorHandler: (err: unknown) => {
            if (!up) reject(new Error(said(err)));
          },
        });
        scope.Worker = RealWorker;
        coming.then((reader) => {
          up = true;
          resolve(reader);
        }, (err) => reject(new Error(said(err))));
      });
    } catch (err) {
      (spawned as Worker | null)?.terminate();
      throw err;
    } finally {
      scope.Worker = RealWorker;
      for (const one of made) URL.revokeObjectURL(one);
    }
  })().catch((err) => {
    ocr = null;
    throw err;
  });
  return ocr;
}

/** Ends Tesseract's worker: the next picture starts a fresh one. */
async function endOcr(): Promise<void> {
  const running = ocr;
  ocr = null;
  await running?.then((reader) => reader.terminate()).catch(() => {});
}

/** One picture is read at a time: Tesseract's worker, once ended, answers none of the pictures it still held. */
let reading: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = reading.then(work, work);
  reading = mine.catch(() => {});
  return mine;
}

/**
 * A picture's size as its first bytes tell it, for the formats an engine
 * reads, or null where they do not tell. Looked at before the picture is
 * unpacked, which is what takes the memory.
 */
function sizeIn(bytes: ArrayBuffer): { width: number; height: number } | null {
  const b = new Uint8Array(bytes);
  const view = new DataView(bytes);
  const tag = (at: number, text: string) => b.length >= at + text.length && [...text].every((c, i) => b[at + i] === c.charCodeAt(0));
  try {
    if (tag(1, 'PNG') && tag(12, 'IHDR')) return { width: view.getUint32(16), height: view.getUint32(20) };
    if (tag(0, 'GIF8')) return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
    if (tag(0, 'BM') && view.getUint32(14, true) >= 40) return { width: Math.abs(view.getInt32(18, true)), height: Math.abs(view.getInt32(22, true)) };
    if (tag(0, 'RIFF') && tag(8, 'WEBP')) {
      if (tag(12, 'VP8X')) return { width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
      if (tag(12, 'VP8 ')) return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
      if (tag(12, 'VP8L')) return { width: 1 + (b[21] | ((b[22] & 0x3f) << 8)), height: 1 + ((b[22] >> 6) | (b[23] << 2) | ((b[24] & 0x0f) << 10)) };
      return null;
    }
    if (b[0] === 0xff && b[1] === 0xd8) {
      let at = 2;
      while (at + 9 < b.length) {
        if (b[at] !== 0xff) return null;
        const marker = b[at + 1];
        if (marker === 0xff) at += 1;
        else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) at += 2;
        else if (marker === 0xd9 || marker === 0xda) return null;
        else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
        else at += 2 + view.getUint16(at + 2);
      }
    }
  } catch {
    /* cut short: the engine says what it is */
  }
  return null;
}

async function imageText(input: ImageTextInput): Promise<ImageTextOutput> {
  if (!(input?.bytes instanceof ArrayBuffer)) fail('documents.unreadable', 'no file');
  if (input.bytes.byteLength > MAX_FILE_BYTES) fail('documents.unreadable', 'the file is too large');
  const told = sizeIn(input.bytes);
  if (told && told.width * told.height > MAX_PICTURE_PIXELS) fail('documents.unreadable', 'the picture is too large');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([input.bytes]));
  } catch {
    return fail('documents.unreadable', 'not a picture');
  }
  const { width, height } = bitmap;
  if (width < 1 || height < 1 || width * height > MAX_PICTURE_PIXELS) {
    bitmap.close();
    return fail('documents.unreadable', 'the picture is too large');
  }
  // Tesseract gets the picture as the engine drew it: upright as a viewer
  // shows a photo, in a format Tesseract reads whatever the file was, and no
  // larger than reading needs.
  const scale = Math.min(1, OCR_SIDE / Math.max(width, height));
  let picture: Blob;
  try {
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no canvas');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    picture = await canvas.convertToBlob({ type: 'image/png' });
    canvas.width = canvas.height = 0;
  } catch (err) {
    return fail('documents.read.failed', said(err));
  } finally {
    bitmap.close();
  }
  return inTurn(() => recognized(picture, width, height, scale));
}

/** The lines Tesseract reads on `picture`, which shows a picture of `width` × `height` at `scale`. */
async function recognized(picture: Blob, width: number, height: number, scale: number): Promise<ImageTextOutput> {
  let reader: Ocr;
  const mine = loadOcr();
  try {
    reader = await mine;
  } catch (err) {
    return fail('documents.read.failed', said(err), 'later');
  }
  try {
    const { data } = await reader.recognize(picture, {}, { blocks: true, text: true });
    const lines: PageText['lines'] = [];
    for (const block of data.blocks ?? []) {
      for (const paragraph of block.paragraphs) {
        for (const line of paragraph.lines) {
          const text = line.text.replace(/\s+/g, ' ').trim();
          // The boxes are told in the picture's own pixels, whatever size was read.
          if (text) lines.push({ text, box: [line.bbox.x0 / scale, line.bbox.y0 / scale, line.bbox.x1 / scale, line.bbox.y1 / scale] });
        }
      }
    }
    return { text: lines.length ? { text: lines.map((l) => l.text).join('\n'), lines, width, height } : null };
  } catch (err) {
    // A worker that failed at one picture is not trusted with the next.
    if (ocr === mine) await endOcr();
    return fail('documents.read.failed', said(err), 'later');
  }
}

export function activate(ctx: ModuleContext): Deactivate {
  files = ctx.files;
  const methods: DocumentsRead = { pdfPages, imageText };
  ctx.provide('documents.read@1.0.0', methods as unknown as Parameters<ModuleContext['provide']>[1]);
  return {
    dispose: endOcr,
  };
}
