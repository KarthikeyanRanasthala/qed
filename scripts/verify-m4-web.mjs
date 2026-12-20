import { setTimeout as delay } from 'node:timers/promises'
import { localURL, admin } from './local-env.mjs'
import { run } from '../apps/web/scripts/m4.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
import { slots as expectedSlots } from '../convex/capacity.ts'
import assert from 'node:assert/strict'
const url = localURL()
const mode = process.argv[2]
try {
  await run(url, mode)
} finally {
  if (mode !== 'gallery') {
    const file = 'artifacts/m4_inventory.json'
    const data = JSON.parse(readFileSync(file))
    // Publication and browser playback can precede the provider's confirmed deletion.
    const deadline = Date.now() + 75000
    while (
      admin('sandboxes:status', { day: new Date().toISOString().slice(0, 10) }).slots.some(
        (s) => s.state !== 'free',
      ) &&
      Date.now() < deadline
    )
      await delay(900)
    const { count, cpu, running, states, hash, image } = admin('daytona:audit')
    const { slots, budget } = admin('sandboxes:status', { day: new Date().toISOString().slice(0, 10) })
    data.final = {
      utc: new Date().toISOString(),
      count,
      cpu,
      running,
      states,
      hash,
      image,
      peak: budget.peak,
      free: slots.filter((s) => s.state === 'free').length,
    }
    writeFileSync(file, JSON.stringify(data, null, 2) + '\n')
    assert.equal(count, 0)
    assert.equal(data.final.free, expectedSlots.length)
  }
}
