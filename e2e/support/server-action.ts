import { readFileSync } from 'node:fs';
import type { APIRequestContext } from '@playwright/test';

// Calls a Next.js Server Action over HTTP the way the browser does, for
// scenarios the UI can't drive — e.g. OTP flows, where the real send step is
// blanked in E2E and the test seeds the verification row itself.
//
// Relies on two Next dev-server internals, so if Next changes them this helper
// (not the specs) is what needs updating:
//   - the action-ID manifest the dev server writes under the E2E build dir
//     (playwright.config.ts E2E_DIST_DIR). An action only appears there once a
//     page that imports it has been compiled — visit that page first.
//   - the RSC response: row `0:` names the result row (`"a":"$@1"`), and the
//     last line of that row is the action's return value. In dev the row also
//     carries debug lines (`1:D…`) first, hence "last".
const MANIFEST = '.next/e2e/dev/server/server-reference-manifest.json';

function actionId(file: string, exportedName: string): string {
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as {
    node: Record<string, { filename: string; exportedName: string }>;
  };
  const hit = Object.entries(manifest.node).find(
    ([, v]) => v.filename === file && v.exportedName === exportedName,
  );
  if (!hit) {
    throw new Error(
      `E2E: ${file}#${exportedName} 액션 ID가 없습니다. 이 액션을 쓰는 페이지를 먼저 여세요.`,
    );
  }
  return hit[0];
}

export async function callServerAction<T>(
  request: APIRequestContext,
  opts: {
    baseURL: string;
    // Page the action is posted to — any page that imports it.
    path: string;
    file: string;
    name: string;
    args: unknown[];
    headers?: Record<string, string>;
  },
): Promise<T> {
  const res = await request.post(opts.path, {
    headers: {
      'Next-Action': actionId(opts.file, opts.name),
      'Content-Type': 'text/plain;charset=UTF-8',
      Accept: 'text/x-component',
      Origin: opts.baseURL,
      ...opts.headers,
    },
    data: JSON.stringify(opts.args),
  });
  const text = await res.text();
  const lines = text.split('\n');
  const head = lines.find((line) => line.startsWith('0:'));
  const ref = head ? (JSON.parse(head.slice(2)) as { a?: string }).a : undefined;
  const rowId = ref?.startsWith('$@') ? ref.slice(2) : undefined;
  const row = rowId ? lines.filter((line) => line.startsWith(`${rowId}:`)).at(-1) : undefined;
  if (!row) {
    throw new Error(
      `E2E: 액션 응답을 해석하지 못했습니다 (${res.status()}): ${text.slice(0, 200)}`,
    );
  }
  return JSON.parse(row.slice(rowId!.length + 1)) as T;
}
