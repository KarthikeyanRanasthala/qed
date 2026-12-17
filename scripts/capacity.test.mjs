import assert from 'node:assert/strict'
import test from 'node:test'
import { admit, sizes } from '../convex/capacity.ts'
const pool = () => Object.entries(sizes).map(([slot, cpu]) => ({ slot, cpu, state: 'free' }))
const outside = { name: 'unrelated', cpu: 1, owned: false }
test('all five slots count while creating, warm, leased or deleting, with no double charge for owned inventory', () => {
  const rows = pool(),
    inventory = []
  for (const [i, slot] of ['prove', 'prove', 'prove', 'evolve0', 'verify0'].entries()) {
    const job = 'job' + i
    const { peak, row } = admit(rows, inventory, slot, job, 0, 1)
    assert.equal(peak, [2, 4, 6, 8, 9][i])
    if (i === 4)
      assert.throws(() => admit(rows, [...inventory, outside], slot, job, 0, 1), /Insufficient CPU/)
    Object.assign(row, {
      name: row.slot,
      job,
      state: ['creating', 'warm', 'deleting', 'leased', 'leased'][i],
      expires: 300000,
    })
    if (i !== 0) inventory.push({ name: row.name, cpu: row.cpu, owned: true })
    assert.throws(() => admit(rows, inventory, row.slot, job, 0, 1))
  }
})
test('admission fails closed on stale, leaked, duplicate, ambiguous or unaccounted capacity', () => {
  const rows = pool()
  const attempt = (inventory = [], now = 1) => admit(rows, inventory, 'verify0', 'job', 0, now)
  assert.throws(() => attempt([], 15001))
  assert.throws(() => attempt([outside, outside]))
  assert.throws(() => attempt([{ ...outside, owned: true }]))
  assert.throws(() => attempt([{ ...outside, cpu: NaN }]))
  assert.throws(() => attempt([{ ...outside, cpu: 9 }]))
  rows[0].state = 'quarantined'
  assert.throws(() => attempt())
  rows[0].state = 'creating'
  rows[0].expires = 1
  assert.throws(() => attempt())
  rows[0] = rows[1]
  assert.throws(() => attempt())
})
