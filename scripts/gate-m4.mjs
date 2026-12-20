import { execFileSync } from 'node:child_process'
import { localURL, set, admin } from './local-env.mjs'
import assert from 'node:assert/strict'
localURL()
const { budget, tokenCap, cap } = admin('sandboxes:status', {
  day: new Date().toISOString().slice(0, 10),
})
assert(
  tokenCap > 0 && cap > 0 && (budget?.commissions ?? 0) + 50 <= 600,
  'Check local daily allowances before running live trials',
)
assert.equal(admin('daytona:audit').count, 0)
try {
  set('QED_DRILLS', '1')
  for (const script of ['verify-m4', 'check-routes', 'drill-m4', 'verify-m4-web']) {
    execFileSync(process.execPath, ['scripts/' + script + '.mjs'], { stdio: 'inherit' })
  }
} finally {
  set('QED_DRILLS', '0')
  assert.equal(admin('daytona:audit').count, 0)
}
