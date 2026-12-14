'use client';

import type { Block } from '@blocknote/core';
import { useCreateBlockNote } from '@blocknote/react';
import { BlockNoteView } from '@blocknote/shadcn';
import { useTheme } from 'next-themes';
import { useEffect, useRef } from 'react';

import '@blocknote/core/fonts/inter.css';
import '@blocknote/shadcn/style.css';

import { uploadCampaignImageAction } from '@/lib/actions/uploads';

export type CampaignBodyDoc = Block[];

// Notion-style editor for the campaign detail body. Output is BlockNote's
// native block JSON (lossless round-trip on re-edit). Images dropped or
// pasted are uploaded to Supabase Storage via uploadCampaignImageAction —
// keeping the editor itself unaware of the storage layer.
export function CampaignBodyEditor({
  initialContent,
  onChange,
}: {
  initialContent?: CampaignBodyDoc;
  onChange: (doc: CampaignBodyDoc) => void;
}) {
  const { resolvedTheme } = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);

  const editor = useCreateBlockNote({
    initialContent: initialContent && initialContent.length > 0 ? initialContent : undefined,
    uploadFile: async (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      const result = await uploadCampaignImageAction(fd);
      if (!result.ok) throw new Error(result.error);
      return result.url;
    },
  });

  // BlockNote renders <button> elements (+/slash menu/toolbar) without an
  // explicit `type` attribute. Inside a parent <form>, the HTML default
  // is type="submit", which means clicking any of them fires the form's
  // submit handler and triggers RHF / browser validation on the other
  // fields. Stamp type="button" on every button rendered inside the
  // editor as the DOM mutates, plus an initial sweep on mount.
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const stamp = () => {
      root.querySelectorAll('button:not([type])').forEach((btn) => {
        btn.setAttribute('type', 'button');
      });
    };
    stamp();
    const observer = new MutationObserver(stamp);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={containerRef}
      className="campaign-body-editor bg-background min-h-[300px] rounded-md border"
    >
      <BlockNoteView
        editor={editor}
        theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
        onChange={() => onChange(editor.document)}
      />
    </div>
  );
}
