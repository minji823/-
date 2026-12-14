import type { Block } from '@blocknote/core';

// Server-side BlockNote → HTML. The read-only views (캠페인 상세 본문, 공지,
// FAQ) used to mount a real BlockNote editor in the browser via
// next/dynamic({ ssr: false }), which meant none of that content existed in the
// server HTML — a crawler saw an empty page. `blocksToFullHTML` emits the same
// `bn-*` markup the editor renders, so the existing stylesheet applies to it
// unchanged (see CampaignBodyHtml for the wrapper classes it needs).
//
// The editor has no custom schema (CampaignBodyEditor passes only
// initialContent/uploadFile), so the server's default schema round-trips.

// Loaded through a *dynamic* import, and the package is listed in
// serverExternalPackages (next.config.ts). Both halves matter:
//
//   · static import → @blocknote/server-util pulls in @blocknote/react, which
//     calls React.createContext at module scope. That runs while Next collects
//     page data at build time, where `react` resolves to the react-server build
//     that has no createContext, and the build dies with "c.createContext is
//     not a function". A dynamic import inside this function only executes on a
//     request, so the module never loads during the build.
//   · serverExternalPackages → the package stays out of the bundle and Node
//     loads it at runtime under its own resolution, taking the "import"
//     condition. Its CJS build is broken by an interop bug (`require()` of it
//     throws "h.default.extend is not a function"), so the ESM build is the
//     only working one. Recheck on upgrade — verified against 0.57.0.
//
// Do NOT hide this specifier from the bundler (e.g. behind `new Function`).
// Next's output file tracing is what copies the package and its jsdom
// dependency into .next/standalone; with nothing referencing it in the emitted
// code, tracing skips it and production dies at runtime with
// "Cannot find package '@blocknote/server-util'" — the dev server never shows
// this, because there it resolves against the full node_modules tree.
async function loadServerEditor() {
  const { ServerBlockNoteEditor } = await import('@blocknote/server-util');
  return ServerBlockNoteEditor;
}

// Since 0.57 the server editor no longer brings its own DOM: without a document
// argument it falls back to the global one, which Node doesn't have, and every
// render fails with "ServerBlockNoteEditor requires a document with a window".
// getDocument() builds a JSDOM document without installing globals, and the
// package's README says to share one across editors — so it's created once per
// process. The /dom entry is a separate import (same tracing caveat as above)
// because it's the half that loads jsdom.
let serverDocument: Promise<Document> | undefined;
function loadServerDocument() {
  serverDocument ??= import('@blocknote/server-util/dom').then(({ getDocument }) => getDocument());
  return serverDocument;
}

// Minimal shape of the schema entry we read. The real type is generic over the
// whole block schema, which we deliberately don't pin down here — this function
// walks arbitrary stored JSON, not a statically known document.
type BlockSchemaEntry = { propSchema: Record<string, unknown> };

// Drops anything the editor's schema doesn't declare: unknown block types, and
// props the block's own propSchema has no entry for.
//
// Why this is needed: the serializer compares every prop against its schema
// default (`props[key] !== propSchema[key].default`) with no guard, so a single
// undeclared prop throws "Cannot read properties of undefined (reading
// 'default')" and — because this runs during the page's server render — turns
// the whole campaign/notice page into a 500.
//
// Stored docs genuinely can carry such props: block schemas differ per block
// (`image` has no textColor) and change across BlockNote versions. The old
// client-side view never surfaced this because ProseMirror silently discards
// unknown attributes when it parses content, so dropping them here restores
// exactly the behaviour the read-only view had before it moved to the server.
//
// Media URLs are also limited to http(s). Campaign bodies can be brand-authored,
// and the serializer copies an image/video/audio block's `url` into `src` as-is
// — `javascript:` included. Browsers don't execute that from a media src and the
// CSP's img-src/media-src would block it anyway, so this is defence in depth,
// not a live hole (2026-11 review). Inline links are already neutralised by the
// serializer (it empties a javascript: href).
const SAFE_URL = /^https?:\/\//i;

function sanitizeBlocks(blocks: Block[], blockSchema: Record<string, BlockSchemaEntry>): Block[] {
  return blocks.flatMap((block) => {
    const spec = blockSchema[block.type];
    if (!spec) return [];
    const props = Object.fromEntries(
      Object.entries(block.props ?? {})
        .filter(([key]) => key in spec.propSchema)
        .map(([key, value]) =>
          key === 'url' && typeof value === 'string' && value !== '' && !SAFE_URL.test(value)
            ? [key, '']
            : [key, value],
        ),
    );
    return [
      {
        ...block,
        props,
        children: block.children ? sanitizeBlocks(block.children, blockSchema) : [],
      } as Block,
    ];
  });
}

export async function blockNoteToFullHtml(doc: Block[]): Promise<string> {
  const [ServerBlockNoteEditor, domDocument] = await Promise.all([
    loadServerEditor(),
    loadServerDocument(),
  ]);
  // A fresh editor per call, deliberately. ServerBlockNoteEditor carries
  // mutable document state and blocksToFullHTML awaits internally, so one
  // module-level instance shared across concurrent requests could interleave
  // two documents — i.e. serve one campaign's body on another's page.
  // Measured ~8ms to create, ~14ms extra for a whole campaign page: cheap
  // insurance. Do not hoist this into a module-level singleton.
  const editor = ServerBlockNoteEditor.create({}, domDocument);
  const blockSchema = editor.editor.schema.blockSchema as unknown as Record<
    string,
    BlockSchemaEntry
  >;
  try {
    return await editor.blocksToFullHTML(sanitizeBlocks(doc, blockSchema));
  } catch (error) {
    // This runs inside the server render of public pages (캠페인 상세, 공지,
    // FAQ), so an unhandled throw here is a 500 on content that is otherwise
    // fine. sanitizeBlocks covers the known failure mode; anything left is a
    // bug we want to see in the logs, not on the visitor's screen — degrade to
    // an empty body (the caller then skips the section) and keep the page up.
    // Block types only: body content can quote user-submitted text.
    console.error('[blocknote] serialization failed', {
      blockTypes: [...new Set(doc.map((block) => block.type))],
      error,
    });
    return '';
  }
}
