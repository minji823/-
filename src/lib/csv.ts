// Minimal CSV writer for admin downloads (no dependency — the files are small
// and the format rules below are all we need).
//
// The output is meant to be double-clicked open in Excel, which drives three
// choices:
// - UTF-8 BOM up front. Without it Korean Excel decodes the file as CP949 and
//   every Hangul cell turns into mojibake.
// - CRLF row separators and every cell quoted, so multi-line bodies (문의 내용·
//   답변) stay inside one cell.
// - Formula-injection guard. Cells hold user-written text; one starting with
//   `=`, `+`, `-`, `@` (or tab/CR) would be evaluated as a formula when opened.
//   Prefixing a single quote makes Excel treat it as literal text.

const UTF8_BOM = '﻿';
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

function escapeCell(value: string): string {
  const safe = FORMULA_TRIGGER.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toCsv(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const lines = [header, ...rows].map((cells) => cells.map(escapeCell).join(','));
  return `${UTF8_BOM}${lines.join('\r\n')}\r\n`;
}

// Content-Disposition for a non-ASCII file name: `filename` carries an ASCII
// fallback for old clients, `filename*` (RFC 5987) the real Korean name.
export function csvAttachmentHeaders(fileName: string, asciiFallback: string): HeadersInit {
  return {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    // Inquiry bodies are personal content — never let a shared cache keep them.
    'Cache-Control': 'no-store',
  };
}
