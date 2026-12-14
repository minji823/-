// Build i18n message bundles from the department's source CSVs.
//
// Input : i18n/source/*.csv  (columns: keys,한국어,영어,베트남어)
// Output: i18n/messages/{ko,en,vi}.json   (nested by the dotted `keys` column)
//
// Every sheet carries its dotted key in the first column, so mapping is
// order-independent. Duplicate keys across sheets are allowed as long as the
// Korean text agrees (dedup); a disagreement is reported as a conflict.
//
// NOTE: 약관·개인정보처리방침(terms/privacy) are NOT here — they need markdown
// formatting and are maintained separately as markdown under content/
//
// Re-run after any sheet update:  node i18n/build-messages.mjs

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'i18n', 'source');
const OUT_MSG = join(ROOT, 'i18n', 'messages');
const LOCALES = ['ko', 'en', 'vi'];

// --- minimal RFC-4180 CSV parser (quotes, escaped quotes, multiline fields) ---
function parseCsv(text) {
  const rows = [];
  let row = [],
    field = '',
    inQuotes = false;
  const s = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

// Data rows only (drop the "keys,한국어,영어,베트남어" header + blank lines).
function dataRows(file) {
  const rows = parseCsv(readFileSync(join(SRC, file), 'utf8')).filter((r) =>
    r.some((c) => c.trim() !== ''),
  );
  return rows.slice(1);
}

function setDeep(obj, dottedKey, value) {
  const parts = dottedKey.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    cur[parts[i]] ??= {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

// --- build ---
const bundles = { ko: {}, en: {}, vi: {} };
const seen = {}; // key -> ko text, to detect conflicting duplicates
const conflicts = [];
const errors = [];

function assign(key, ko, en, vi, origin) {
  if (key in seen && seen[key] !== ko) {
    conflicts.push(`${key}: "${seen[key]}" (earlier) vs "${ko}" (${origin})`);
  }
  seen[key] = ko;
  setDeep(bundles.ko, key, ko);
  setDeep(bundles.en, key, en);
  setDeep(bundles.vi, key, vi);
}

const files = readdirSync(SRC)
  .filter((f) => f.endsWith('.csv'))
  .sort();
for (const file of files) {
  dataRows(file).forEach((cols, i) => {
    const key = (cols[0] ?? '').trim();
    if (!key) {
      errors.push(`${file} row ${i + 1}: empty key`);
      return;
    }
    assign(key, cols[1] ?? '', cols[2] ?? '', cols[3] ?? '', `${file} row ${i + 1}`);
  });
}

if (errors.length) {
  console.error('BUILD FAILED:');
  errors.forEach((e) => console.error('  ' + e));
  process.exit(1);
}

mkdirSync(OUT_MSG, { recursive: true });
for (const loc of LOCALES) {
  writeFileSync(join(OUT_MSG, `${loc}.json`), JSON.stringify(bundles[loc], null, 2) + '\n');
}

// --- report ---
const countKeys = (obj) =>
  Object.values(obj).reduce((n, v) => n + (typeof v === 'object' ? countKeys(v) : 1), 0);
function missing(obj, path = '') {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    const p = path ? `${path}.${k}` : k;
    if (typeof v === 'object') out.push(...missing(v, p));
    else if (!String(v).trim()) out.push(p);
  }
  return out;
}

console.log(`\n=== i18n build report ===`);
console.log(`source files: ${files.length} (${files.join(', ')})`);
console.log(`UI message keys: ${countKeys(bundles.ko)}`);
for (const loc of ['en', 'vi']) {
  const miss = missing(bundles[loc]);
  console.log(`missing ${loc}: ${miss.length ? miss.join(', ') : 'none'}`);
}
console.log(`duplicate-key conflicts: ${conflicts.length ? '' : 'none'}`);
conflicts.forEach((c) => console.log('  ! ' + c));
console.log(`\nwrote i18n/messages/{${LOCALES.join(',')}}.json`);
