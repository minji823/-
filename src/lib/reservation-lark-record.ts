import type { Prisma } from '@prisma/client';

import type { ReservationLarkEntry, ReservationMessageKind } from '@/lib/domain';

// Demo build: reservation requests used to be written as records in a shared
// Lark (messenger) Base document that the reservation team works from. That
// integration is removed. Writing a record is simulated as a success so the
// request ledger and the admin screens behave as they do in production; no
// record link exists, so the "open record" link stays hidden.

export function isReservationTestMode(): boolean {
  return false;
}

export function toReservationLarkEntry(row: { recordUrl: string | null }): ReservationLarkEntry {
  return { recordUrl: row.recordUrl ?? undefined };
}

export const RESERVATION_LARK_ENTRY_SELECT = {
  recordUrl: true,
} satisfies Prisma.ReservationLarkRecordSelect;

export type ReservationRecordResult = { ok: true } | { ok: false; error: string };

export async function writeReservationRecord(_input: {
  applicationId: string;
  messageId: string;
  kind: ReservationMessageKind;
  managerOpenId: string | null;
}): Promise<ReservationRecordResult> {
  return { ok: true };
}
