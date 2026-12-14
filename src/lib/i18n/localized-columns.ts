import { Prisma } from '@prisma/client';

// Helpers for writing localized admin content to the per-locale DB columns.
// `ko` is the required base; `en`/`vi` are optional and stored as null when
// empty so reads fall back to ko (see pick-locale.ts).

// Required text column (ko base) — trimmed.
export function requiredText(v: string): string {
  return v.trim();
}

// Optional text column — trimmed value, or null when empty.
export function optionalText(v: string | undefined | null): string | null {
  const t = (v ?? '').trim();
  return t ? t : null;
}

// BlockNote block types that carry only inline text. Anything else (image,
// table, file, video, audio, …) counts as meaningful content even with no text.
const TEXT_BLOCK_TYPES = new Set([
  'paragraph',
  'heading',
  'quote',
  'bulletListItem',
  'numberedListItem',
  'checkListItem',
  'toggleListItem',
  'codeBlock',
]);

function blockHasContent(block: unknown): boolean {
  if (!block || typeof block !== 'object') return false;
  const b = block as { type?: unknown; content?: unknown; children?: unknown };
  // Non-text blocks (image/table/…) are meaningful regardless of text.
  if (typeof b.type === 'string' && !TEXT_BLOCK_TYPES.has(b.type)) return true;
  // Text blocks: meaningful only when inline content has non-whitespace text.
  const inline = Array.isArray(b.content) ? b.content : [];
  const text = inline
    .map((n) =>
      n && typeof (n as { text?: unknown }).text === 'string' ? (n as { text: string }).text : '',
    )
    .join('');
  if (text.trim() !== '') return true;
  // Nested children (e.g. list items).
  const kids = Array.isArray(b.children) ? b.children : [];
  return kids.some(blockHasContent);
}

// True when a BlockNote doc has no meaningful content — empty/undefined, or only
// empty/whitespace text blocks (e.g. the empty paragraph left after an admin
// types into a section then clears it). Media blocks (image/table/…) count as
// content and keep the doc non-empty.
export function isBlockDocEmpty(v: unknown): boolean {
  if (!Array.isArray(v) || v.length === 0) return true;
  return !v.some(blockHasContent);
}

// Optional BlockNote body column — the block JSON when it has meaningful content,
// else JSON null. Empty paragraphs / whitespace-only docs collapse to null so a
// section that was typed into then cleared disappears (see isBlockDocEmpty).
export function bodyColumn(v: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  return isBlockDocEmpty(v) ? Prisma.JsonNull : (v as Prisma.InputJsonValue);
}
