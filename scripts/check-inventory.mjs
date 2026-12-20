import { slots as expectedSlots } from '../convex/capacity.ts'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { admin } from './local-env.mjs'
const file = 'artifacts/m3_inventory.json'
const report = JSON.parse(readFileSync(file))
// The verifier may have just left a bounded first-death warm reservation.
const until = Date.now() + 75000
while (
  admin('sandboxes:status', { day: new Date().toISOString().slice(0, 10) }).slots.some(
    (s) => s.state !== 'free',
  ) &&
  Date.now() < until
)
  await new Promise((resolve) => setTimeout(resolve, 1000))
const { count, running, cpu, states, hash } = admin('daytona:audit')
const { slots } = admin('sandboxes:status', { day: new Date().toISOString().slice(0, 10) })
assert.equal(hash, report.runnerSha256)
const freeSlots = slots.filter((s) => s.state === 'free').length
report.afterBrowser = { utc: new Date().toISOString(), count, running, cpu, states, freeSlots }
writeFileSync(file, JSON.stringify(report, null, 2) + '\n')
console.log({ count, running, cpu, freeSlots })
assert.equal(count, 0)
assert.equal(freeSlots, expectedSlots.length)
