import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { admin } from './local-env.mjs'
import golden from '../packages/qed-engine/test/proofs.json' with { type: 'json' }
const report = { utc: new Date().toISOString(), batches: [] }
assert.equal(admin('daytona:audit').count, 0)
for (const useVerifier of [true, false]) {
  const batch = admin('daytona:calibrate', { useVerifier })
  assert.deepEqual(Object.fromEntries(batch.value.map((r) => [r.id, r.hash])), golden)
  const ms = batch.value.map((r) => r.ms).sort((a, b) => a - b)
  const timing = { p50: ms[Math.ceil(ms.length * 0.5) - 1], p95: ms[Math.ceil(ms.length * 0.95) - 1] }
  report.batches.push({ ...batch, ...timing })
  console.log(batch.cpu, 'vCPU', timing)
}
assert.deepEqual(report.batches.map((b) => b.cpu).sort(), [1, 2])
report.remaining = admin('daytona:audit').count
assert.equal(report.remaining, 0)
writeFileSync('artifacts/prover_cpu.json', JSON.stringify(report, null, 2) + '\n')
