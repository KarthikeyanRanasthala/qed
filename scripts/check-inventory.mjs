import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { admin } from './local-env.mjs'
const file = 'artifacts/m3_inventory.json'
const report = JSON.parse(readFileSync(file))
const { count, running, cpu, states, hash } = admin('daytona:audit')
const { slots } = admin('sandboxes:status', { day: new Date().toISOString().slice(0, 10) })
assert.equal(hash, report.runnerSha256)
const freeSlots = slots.filter((s) => s.state === 'free').length
report.afterBrowser = { utc: new Date().toISOString(), count, running, cpu, states, freeSlots }
writeFileSync(file, JSON.stringify(report, null, 2) + '\n')
console.log({ count, running, cpu, freeSlots })
assert.equal(count, 0)
assert.equal(freeSlots, 5)
