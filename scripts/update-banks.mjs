// Makes the bank directory anew: modules/girovo-bankdata-de/files/banks.json.
//
// Source: hbci4java's blz.properties, which the Hibiscus community keeps
// current. The older fints-institute-db npm data still lists many hosts from
// before the Atruvia merger; from it come only a second address where it
// differs and is not a known dead host (`urlAlt`, which Girovo tries when the
// first fails) and the few institutes hbci4java lacks.
//
// Usage:
//   node scripts/update-banks.mjs               fetches blz.properties from GitHub
//   node scripts/update-banks.mjs <path>        a local blz.properties

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, isMain } from './lib.mjs';

export const BANKS_FILE = path.join(ROOT, 'modules', 'girovo-bankdata-de', 'files', 'banks.json');
const SOURCE_URL = 'https://raw.githubusercontent.com/hbci4j/hbci4java/master/src/main/resources/blz.properties';
/** A source that lost many of its banks is broken, not news. */
const MIN_SHARE = 0.9;
/** GitHub takes a pull request's text up to 65,536 characters. */
const MAX_SUMMARY = 60_000;
const MAX_LINES = 150;

const DEAD_HOSTS = /fiducia\.de|gad\.de|dresdner-bank\.de|banking-dkb\.s-fints-pt-dkb\.de/i;

// Hosts shut down after mergers, with their successors: fiducia.de and gad.de
// no longer resolve and Atruvia serves their banks, dresdner-bank.de went to
// Commerzbank, and the regional Sparkasse gateways moved.
function fixUrl(url) {
  try {
    const u = new URL(url);
    if (/(^|\.)fiducia\.de$/i.test(u.hostname)) return 'https://fints2.atruvia.de/cgi-bin/hbciservlet';
    if (/(^|\.)gad\.de$/i.test(u.hostname)) return 'https://fints1.atruvia.de/cgi-bin/hbciservlet';
    if (/(^|\.)dresdner-bank\.de$/i.test(u.hostname)) return 'https://fints.commerzbank.de/fints';
    const spk = /^hbci-pintan-(rl|bw|rp)\.s-hbci\.de$/i.exec(u.hostname);
    if (spk) return `https://banking-${spk[1]}1.s-fints-pt-${spk[1]}.de/fints30`;
    return url;
  } catch {
    return url;
  }
}

/**
 * The directory from blz.properties' text and the older data's entries.
 * A line reads BLZ=name|city|BIC|checksum|hbciDomain|pinTanURL|hbciVersion|pinTanVersion|
 */
export function bankList(properties, legacy = []) {
  const banks = new Map();
  for (const line of properties.split(/\r?\n/)) {
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const blz = line.slice(0, eq);
    if (!/^\d{8}$/.test(blz)) continue;
    const [name, city, bic, , , url] = line.slice(eq + 1).split('|');
    const cleanUrl = (url || '').trim();
    if (!cleanUrl.startsWith('https://')) continue;
    banks.set(blz, { blz, name: (name || '').trim(), location: (city || '').trim(), bic: (bic || '').trim(), url: fixUrl(cleanUrl) });
  }
  for (const b of legacy) {
    if (!b.blz || !b.pinTanURL) continue;
    const url = fixUrl(b.pinTanURL).replace(/\/+$/, '');
    const entry = banks.get(b.blz);
    if (entry) {
      if (url !== entry.url.replace(/\/+$/, '') && !DEAD_HOSTS.test(url)) entry.urlAlt = url;
    } else if (!DEAD_HOSTS.test(url)) {
      banks.set(b.blz, { blz: b.blz, name: (b.name || '').trim(), location: (b.location || '').trim(), bic: b.bic || '', url });
    }
  }
  return [...banks.values()].sort((a, b) => a.blz.localeCompare(b.blz));
}

/** The file's text for a directory. */
export const banksText = (list) => `${JSON.stringify(list, null, 1)}\n`;

/** What changed between two directories: { added, removed, changed }, each a list of entries (changed: [before, after]). */
export function difference(before, after) {
  const old = new Map(before.map((b) => [b.blz, b]));
  const now = new Map(after.map((b) => [b.blz, b]));
  return {
    added: after.filter((b) => !old.has(b.blz)),
    removed: before.filter((b) => !now.has(b.blz)),
    changed: after.filter((b) => old.has(b.blz) && JSON.stringify(old.get(b.blz)) !== JSON.stringify(b)).map((b) => [old.get(b.blz), b]),
  };
}

/**
 * A value from the source as plain text in the pull request: what it says
 * is somebody else's, and must not hide or reshape the lines after it.
 */
export const plain = (value) =>
  String(value ?? 'none')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\`*_[\]|~]/g, '\\$&');

/** The difference as the pull request says it. A long one is cut, and says so: the changed file has all of it. */
export function summary({ added, removed, changed }) {
  const bank = (b) => `${plain(b.name)}${b.location ? `, ${plain(b.location)}` : ''} (${plain(b.blz)})`;
  const lines = [];
  const section = (title, entries, line) => {
    if (!entries.length) return;
    lines.push(`### ${title} (${entries.length})`, '', ...entries.slice(0, MAX_LINES).map(line));
    if (entries.length > MAX_LINES) lines.push(`- and ${entries.length - MAX_LINES} more, see the changed file`);
    lines.push('');
  };
  section('New', added, (b) => `- ${bank(b)}: ${plain(b.url)}`);
  section('Gone', removed, (b) => `- ${bank(b)}`);
  section('Changed', changed, ([was, is]) => {
    const fields = ['name', 'location', 'bic', 'url', 'urlAlt'].filter((f) => was[f] !== is[f]).map((f) => `${f}: ${plain(was[f])} → ${plain(is[f])}`);
    return `- ${bank(is)}: ${fields.join('; ')}`;
  });
  const text = lines.join('\n');
  return text.length > MAX_SUMMARY ? `${text.slice(0, text.lastIndexOf('\n', MAX_SUMMARY))}\n\nCut here, see the changed file.\n` : text;
}

/**
 * Makes the directory anew from `properties`. Returns the difference to the
 * file as it was, after writing the new one; null when nothing changed.
 */
export function updateBanks(properties, { file = BANKS_FILE, legacy = legacyData() } = {}) {
  const before = JSON.parse(fs.readFileSync(file, 'utf8'));
  const after = bankList(properties, legacy);
  // Counted without the older data, which would fill a broken source's gaps with its own addresses.
  const own = bankList(properties).length;
  if (own < before.length * MIN_SHARE) {
    throw new Error(`the source gives ${own} banks where the directory has ${before.length}: that is a broken source, nothing was written`);
  }
  const text = banksText(after);
  if (text === fs.readFileSync(file, 'utf8')) return null;
  fs.writeFileSync(file, text);
  return difference(before, after);
}

/** The older npm data, when it is installed (npm ci). */
export function legacyData() {
  try {
    return createRequire(import.meta.url)('fints-institute-db');
  } catch {
    throw new Error('fints-institute-db is not installed: run npm ci first, or the second addresses would all be dropped');
  }
}

export async function fetchProperties(local = null) {
  if (local) return fs.readFileSync(local, 'utf8');
  const res = await fetch(SOURCE_URL);
  if (!res.ok) throw new Error(`blz.properties: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer()).toString('utf8');
}

if (isMain(import.meta.url)) {
  try {
    const changed = updateBanks(await fetchProperties(process.argv[2] ?? null));
    console.log(changed ? summary(changed) : 'The bank directory is current.');
  } catch (err) {
    console.error(`update-banks: ${err.message}`);
    process.exit(1);
  }
}
