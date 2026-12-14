import type { Prisma } from '@prisma/client';

import type { ReservationSheetCategory, ReservationSheetEntry } from '@/lib/domain';
import { prisma } from '@/lib/prisma';

// Demo build: confirmed participations used to be appended to the operations
// team's reservation spreadsheet (Google Sheets), and removed again when they
// were cancelled. That integration is removed. The queue below is kept as is
// (it lives in our database), and "writing to the sheet" is simulated by moving
// the queued row straight to its finished state, so the admin screens show the
// same badges they show in production.

export function isReservationSheetConfigured(): boolean {
  return true;
}

export function toReservationSheetEntry(row: {
  status: ReservationSheetEntry['status'];
  error: string | null;
  syncedAt: Date | null;
  completedAt: Date | null;
}): ReservationSheetEntry {
  return {
    status: row.status,
    error: row.error ?? undefined,
    syncedAt: row.syncedAt?.toISOString(),
    completedAt: row.completedAt?.toISOString(),
  };
}

export const RESERVATION_SHEET_ENTRY_SELECT = {
  status: true,
  error: true,
  syncedAt: true,
  completedAt: true,
} satisfies Prisma.ReservationSheetRowSelect;

// Settles one application's queued row right away (after review or cancel).
export async function syncReservationSheetRow(applicationId: string): Promise<void> {
  const now = new Date();
  await prisma.reservationSheetRow.updateMany({
    where: { applicationId, status: 'pending_insert' },
    data: { status: 'synced', syncedAt: now, attemptedAt: now, error: null },
  });
  await prisma.reservationSheetRow.updateMany({
    where: { applicationId, status: 'pending_delete' },
    data: { status: 'deleted', syncedAt: now, attemptedAt: now, error: null, completedAt: null },
  });
}

// [검수 완료] — queue the row to be added. Called inside the caller's transaction.
export async function queueReservationSheetInsert(
  tx: Prisma.TransactionClient,
  applicationId: string,
  fields: {
    activityName: string | null;
    category: ReservationSheetCategory;
    itemName: string;
    numAdults: number;
    numChildren: number;
    numInfants: number;
  },
): Promise<void> {
  const data = {
    ...fields,
    status: 'pending_insert' as const,
    error: null,
    attemptedAt: null,
    completedAt: null,
  };
  await tx.reservationSheetRow.upsert({
    where: { applicationId },
    create: { applicationId, ...data },
    update: data,
  });
}

// The application was cancelled — queue its row for removal. Nothing to do if
// it was never added.
export async function queueReservationSheetDelete(applicationId: string): Promise<void> {
  await prisma.reservationSheetRow.updateMany({
    where: { applicationId, status: { in: ['pending_insert', 'synced'] } },
    data: { status: 'pending_delete', error: null, attemptedAt: null, completedAt: null },
  });
}

// The cancellation was withdrawn before the row was removed — bring it back.
export async function restoreReservationSheetRow(applicationId: string): Promise<void> {
  await prisma.reservationSheetRow.updateMany({
    where: { applicationId, status: 'pending_delete' },
    data: { status: 'pending_insert', error: null, attemptedAt: null },
  });
}
