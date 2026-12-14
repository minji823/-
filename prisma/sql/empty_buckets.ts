// Empties every storage bucket — part of the periodic demo reset. The seed data
// stores no files (its images are external URLs), so everything in a bucket was
// uploaded by a visitor. Buckets themselves stay; storage_buckets.ts recreates
// their settings idempotently anyway.
//
// Run via: pnpm db:reset:ci (or `tsx prisma/sql/empty_buckets.ts` with env set)

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;

if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SECRET_KEY in env.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const PAGE = 1000;

// Storage lists one folder level at a time; entries without an id are folders.
async function listFiles(bucket: string, prefix = ''): Promise<string[]> {
  const files: string[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .list(prefix, { limit: PAGE, offset });
    if (error) throw error;
    for (const entry of data) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id) files.push(path);
      else files.push(...(await listFiles(bucket, path)));
    }
    if (data.length < PAGE) break;
  }
  return files;
}

async function main() {
  const { data: buckets, error } = await supabase.storage.listBuckets();
  if (error) throw error;
  for (const bucket of buckets) {
    const files = await listFiles(bucket.name);
    for (let i = 0; i < files.length; i += PAGE) {
      const { error: removeError } = await supabase.storage
        .from(bucket.name)
        .remove(files.slice(i, i + PAGE));
      if (removeError) throw removeError;
    }
    console.log(`✓ ${bucket.name} — removed ${files.length} file(s)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
