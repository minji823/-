import { revalidatePath } from 'next/cache';

// The same application/campaign rows are now rendered by several admin screens
// (/admin/dashboard previews, /admin/campaigns, /admin/applications,
// /admin/applicants/[campaignId]). Listing paths one by one means forgetting
// one every time a screen is added, so writes invalidate the whole /admin
// subtree instead.
//
// Note the 'layout' argument: bare revalidatePath('/admin') only invalidates
// the /admin redirect stub, not its children.
//
// Deliberately NOT a 'use server' module. Exports of such a module are Server
// Action candidates: today Next only issues an action ID once client code
// references one, so this was not reachable, but a single client import would
// turn it into an unguarded HTTP endpoint that purges the whole /admin cache.
// It is a plain helper called from guarded actions and the cron route, which
// is all it needs to be.
export async function revalidateAdminArea(): Promise<void> {
  revalidatePath('/admin', 'layout');
}
