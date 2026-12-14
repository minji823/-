// Server-safe plain-text extraction from a BlockNote document (the rich-text
// JSON stored in Campaign.*Body fields). The authoring/render path uses the
// BlockNote React editor, which can't run server-side — so for things like
// alimtalk variable substitution we walk the block JSON directly.
//
// A block looks like: { type, props, content: InlineContent[], children: [] }
// where InlineContent is { type: 'text', text, styles } or a link node that
// nests its own `content` array. We collect text leaves, join inline content
// within a block, and join blocks with the given separator.

interface InlineNode {
  type?: string;
  text?: string;
  content?: InlineNode[];
}

interface BlockNode {
  content?: InlineNode[];
  children?: BlockNode[];
}

function inlineText(nodes: InlineNode[] | undefined): string {
  if (!nodes) return '';
  return nodes
    .map((n) => {
      if (typeof n.text === 'string') return n.text;
      // Link nodes nest their visible text under their own content array.
      if (Array.isArray(n.content)) return inlineText(n.content);
      return '';
    })
    .join('');
}

function blockTexts(blocks: BlockNode[]): string[] {
  const out: string[] = [];
  for (const block of blocks) {
    const text = inlineText(block.content).trim();
    if (text) out.push(text);
    if (Array.isArray(block.children) && block.children.length > 0) {
      out.push(...blockTexts(block.children));
    }
  }
  return out;
}

// Extract the per-block text lines from an (unknown-typed) BlockNote doc.
// Returns [] for null / non-array input so callers can fall back safely.
export function blockNoteToLines(doc: unknown): string[] {
  if (!Array.isArray(doc)) return [];
  return blockTexts(doc as BlockNode[]);
}

// Flatten a BlockNote doc to a single string. Defaults to ", " so list-style
// bodies (e.g. 제공 내역 bullets) render compactly on one alimtalk line.
export function blockNoteToPlainText(doc: unknown, separator = ', '): string {
  return blockNoteToLines(doc).join(separator);
}
