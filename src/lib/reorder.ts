// DnD reorder actions receive the full list of ids in their new order. They
// only renumber when that list is exactly the rows currently in the DB — if
// another tab added or removed one meanwhile, a partial renumber would leave
// the missing row out of step, so the action asks for a refresh instead.
export function isSameIdSet(ids: readonly string[], rows: readonly { id: string }[]): boolean {
  const set = new Set(ids);
  return set.size === ids.length && ids.length === rows.length && rows.every((r) => set.has(r.id));
}
