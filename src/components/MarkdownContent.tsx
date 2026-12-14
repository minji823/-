import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

// Renders a markdown string with GitHub Flavored Markdown extensions inside
// the project's `prose` typography defaults. Used by /terms and /privacy
// (and any future static markdown page). No client-side state — server-only
// rendered for clean HTML + SEO.
//
// Tables wrap in an overflow-x-auto container so wide tables get a
// horizontal scrollbar instead of breaking the page layout. Only the header
// row (<th>) and the leftmost column (<td>:first-child) get nowrap — body
// cells in other columns wrap naturally for long content.
export function MarkdownContent({ children }: { children: string }) {
  return (
    <article className="prose max-w-none dark:prose-invert">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          table: ({ node: _node, ...props }) => (
            <div className="overflow-x-auto">
              <table
                className="[&_tbody_tr_td:first-child]:whitespace-nowrap [&_th]:whitespace-nowrap"
                {...props}
              />
            </div>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </article>
  );
}
