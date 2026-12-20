import type { Doc } from './_generated/dataModel'
export const sizes = {
  prove0: 1,
  prove1: 1,
  prove2: 1,
  prove3: 1,
  prove4: 1,
  prove5: 1,
  verify0: 2,
  evolve0: 1,
} as const
export const slots = Object.keys(sizes)
export const proverCount = slots.filter((name) => name.startsWith('prove')).length
type Machine = { name: string; cpu: number; owned: boolean }
// Called inside the serializable reservation transaction. The inventory also
// includes stopped machines and CPU used outside this deployment's pool.
export function admit(
  rows: Doc<'sandboxes'>[],
  inventory: Machine[],
  slot: keyof typeof sizes | 'prove',
  job: string,
  seen: number,
  now: number,
) {
  if (!Number.isFinite(seen) || Math.abs(now - seen) > 15000) throw Error('Stale inventory')
  if (new Set(inventory.map((b) => b.name)).size !== inventory.length) throw Error('Ambiguous inventory')
  if (
    rows.length !== slots.length ||
    new Set(rows.map((r) => r.slot)).size !== slots.length ||
    rows.some(
      (r) =>
        r.cpu !== sizes[r.slot] ||
        (r.state !== 'free' &&
          (!r.name || !Number.isFinite(r.expires) || (r.state !== 'quarantined' && r.expires! <= now))),
    )
  )
    throw Error('Invalid pool')
  const row = rows.find((r) =>
    slot === 'prove' ? r.slot.startsWith('prove') && r.state === 'free' : r.slot === slot,
  )
  if (!row || row.state !== 'free' || rows.some((r) => r.job === job)) throw Error('Slot busy')
  let used = rows.reduce((n, r) => n + (r.state === 'free' ? 0 : r.cpu), 0)
  for (const box of inventory) {
    if (!Number.isInteger(box.cpu) || box.cpu < 1) throw Error('Unknown external capacity')
    const match = rows.find((r) => r.name === box.name && r.state !== 'free')
    if (box.owned && (!match || match.cpu !== box.cpu)) throw Error('Reconcile inventory first')
    if (!box.owned) used += box.cpu
  }
  const peak = used + row.cpu
  if (peak > 9) throw Error('Insufficient CPU')

  return { row, peak }
}
