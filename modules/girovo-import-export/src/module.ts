// Girovo's Import and export module: the files Umsätze travel in.
//
// It offers the contract bookings.files (bookings-files.ts): reading the CSV
// a bank's online banking exports, and writing Girovo's own CSV. A bank that
// changes its export is answered by a new version of this module, with no
// new Girovo.
//
// Girovo's kernel runs this script in a worker of its own (girovo.ts), behind
// a wall: it opens no file, keeps nothing between two calls and reaches no
// network. The caller hands over a file's text or a table, and gets back
// what was read or the text to save.

import { BOOKINGS_FILES, BOOKINGS_FILES_MAX_CHARS, BOOKINGS_FILES_MAX_ROWS, type ReadInput, type ReadOutput, type WriteInput, type WriteOutput } from './bookings-files.ts';
import { readCsv } from './csv-read.ts';
import { writeCsv } from './csv-write.ts';
import { fail, type ModuleContext } from './girovo.ts';

/** The most columns a table has: Girovo's export has twenty. */
const MAX_COLUMNS = 200;

/** Whether a text is a CSV with days in it at all: what Girovo's own look at a file asks, too. */
function looksLikeCsv(text: string): boolean {
  return /[;,\t]/.test(text.slice(0, 4096)) && /\d{1,2}\.\d{1,2}\.\d{2,4}|\d{4}-\d{2}-\d{2}/.test(text.slice(0, 64 * 1024));
}

function read(input: ReadInput): ReadOutput {
  const text = input?.text;
  if (typeof text !== 'string') fail('bookings.files.bad-input', 'read takes a file\'s text');
  if (text.length > BOOKINGS_FILES_MAX_CHARS) fail('bookings.files.too-large', 'the file is too large');
  if (!looksLikeCsv(text)) return { file: null };
  const file = readCsv(text);
  return { file: file.bookings.length || file.skipped ? file : null };
}

function write(input: WriteInput): WriteOutput {
  if (input?.format !== 'csv') fail('bookings.files.bad-input', 'this version writes CSV');
  const { header, rows } = input;
  if (!Array.isArray(header) || !Array.isArray(rows) || rows.some((row) => !Array.isArray(row))) fail('bookings.files.bad-input', 'write takes column titles and rows of cells');
  if (rows.length > BOOKINGS_FILES_MAX_ROWS || header.length > MAX_COLUMNS || rows.some((row) => row.length > MAX_COLUMNS)) fail('bookings.files.too-large', 'the table is too large');
  return { text: writeCsv(header, rows) };
}

export function activate(ctx: ModuleContext): void {
  ctx.provide(`${BOOKINGS_FILES}@1.0.0`, { read: read as never, write: write as never });
}
