import '@blocknote/core/fonts/inter.css';
import '@blocknote/shadcn/style.css';

// Renders already-serialized BlockNote HTML (see lib/blocknote-html.ts). Split
// out from CampaignBodyView because the serializer is async and server-only,
// while CampaignDetailView is a client component and can't host an async server
// component — that view receives pre-rendered HTML strings and uses this
// directly. Keeping the wrapper markup in one place means both paths produce
// byte-identical DOM.
//
// The CSS imports live here, on the one component that renders `bn-*` markup,
// so BlockNote's stylesheets load only on routes that show a body rather than
// site-wide. They previously sat in the deleted client-only impl.
export function CampaignBodyHtml({ html }: { html: string }) {
  if (!html) return null;

  // These wrapper classes reproduce the client editor's DOM exactly, because
  // src/styles/index.css and BlockNote's own stylesheet target them:
  //   BlockNoteView   → <div class="bn-root bn-container" data-color-scheme=…>
  //   the editor node → <div class="bn-editor bn-default-styles ProseMirror">
  // blocksToFullHTML emits only the inner .bn-block-group, so both wrappers
  // have to be added by hand. Dropping any one of them regresses something:
  //   .bn-container/.bn-editor/.ProseMirror → padding reset (index.css)
  //   .ProseMirror                          → body font size (index.css)
  //   .bn-editor                            → table borders (core style.css)
  //   .bn-default-styles                    → strips base h1-h6/p margins so
  //                                           headings inherit block sizing
  //
  // data-color-scheme is deliberately absent: the server can't know the theme
  // (next-themes stores it in localStorage). Dark mode is handled by the
  // `html.dark .campaign-body .bn-root` token block in index.css instead, which
  // needs no client JS and doesn't flash on first paint.
  return (
    <div className="campaign-body overflow-x-auto">
      <div className="bn-root bn-container">
        <div
          className="bn-editor bn-default-styles ProseMirror"
          // Not arbitrary HTML: BlockNote serializing its own validated block
          // JSON through the default schema, which has no raw-HTML block, and
          // bodies are authored only by admins and provisioned brand accounts.
          // Identical markup to what the client editor rendered before.
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
    </div>
  );
}
