import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { api } from '../convex/_generated/api.js'
import { compile, decodeInputs, encodeInputs, lemmas, reconstruct } from '@qed/engine'
import golden from '../packages/qed-engine/test/proofs.json' with { type: 'json' }
import { player, submission, client, status, waitFor } from './replay-case.mjs'
import { localURL, set, admin } from './local-env.mjs'

localURL()
mkdirSync('artifacts', { recursive: true })
const write = (path, data) =>
  writeFileSync('artifacts/m3_' + path + '.json', JSON.stringify(data, null, 2) + '\n')
const ledger = () => admin('sandboxes:status', { day: new Date().toISOString().slice(0, 10) })
const audit = (number) => admin('attacks:audit', { number })
const paper = (number) => client.query(api.lemma.paper, { number })
const send = (s) => client.mutation(api.runs.submit, s, { skipQueue: true })
const inventory = {},
  report = { utc: new Date().toISOString() }
const checkpoint = () => write('verify', report)
function clean(stage) {
  const { count, cpu, states, running, snapshotCount, snapshotCpu, image, hash } = admin('daytona:audit')
  Object.assign(inventory, { snapshotCount, snapshotCpu, image, runnerSha256: hash })
  inventory[stage] = { count, cpu, states, running }
  write('inventory', inventory)
  assert.equal(count, 0)
  assert(ledger().slots.every((s) => s.state === 'free'))
}
async function main() {
  const first = admin('seed:install'),
    before = admin('library:audit'),
    repeat = admin('seed:install')
  assert.equal(first.total, 12)
  assert.equal(repeat.created, 0)
  assert.deepEqual(admin('library:audit'), before)
  assert.equal(before.files, 48)
  assert(before.valid)
  report.storage = before
  const initial = ledger()
  clean('before')
  const catalog = await client.query(api.lemma.list, {})
  const free = []
  for (const a of catalog.slice(1).reverse()) {
    if (a.number > 12 || a.number === 11) continue
    if (!(await paper(a.number)).first) free.push(a.number)
  }
  if (free.length < 2 || (await paper(11)).first)
    throw Error('Use a fresh anonymous local database for first-clear races')
  console.log('Checking 12 proofs in US Daytona')
  const batches = Array.from({ length: 3 }, () => admin('daytona:calibrate'))
  for (const batch of batches) {
    assert.deepEqual(
      batch.value.map((r) => r.id),
      lemmas.map((l) => l.id),
    )
    for (const row of batch.value) assert.equal(row.hash, golden[row.id])
  }
  const value = batches.flatMap((b) => b.value)
  const p95 = value.map((s) => s.ms).sort((a, b) => a - b)[Math.ceil(value.length * 0.95) - 1]
  report.proofs = { p95, batches }
  clean('afterProofs')
  checkpoint()
  console.log('Parity 12/12, warm p95', p95, 'ms')

  if (!ledger().cap) set('QED_CPU_CAP', '3600')
  const [solo, race] = free,
    invalid = 11
  const a = await player(),
    b = await player()
  const legit = await submission(a.token, solo)
  const run = await send(legit)
  assert.equal(await send(legit), run)
  await assert.rejects(send({ ...legit, inputs: legit.inputs.slice(0, -1) }))
  await assert.rejects(send({ ...legit, proofHash: '0'.repeat(64) }))
  await assert.rejects(send({ ...legit, version: 'QED2' }))
  await assert.rejects(send({ ...legit, inputs: new ArrayBuffer(16385) }))
  const verified = await status(legit)
  assert.equal(verified.verified, 'ok')
  assert.equal(verified.survivedFrames, 1200)
  assert.equal((await paper(solo)).first?.handle, a.handle)
  const owner = { token: a.token, nonce: legit.nonce }
  const shareId = await client.mutation(api.runs.share, { ...owner, enabled: true })
  assert.deepEqual((await client.query(api.attacks.lookupByShare, { shareId })).inputs, legit.inputs)
  await assert.rejects(
    client.mutation(api.runs.share, { token: b.token, nonce: legit.nonce, enabled: false }),
  )
  await client.mutation(api.runs.share, { ...owner, enabled: false })
  assert.equal(await client.query(api.attacks.lookupByShare, { shareId }), null)
  report.legitimate = { number: solo, ...verified, engravings: audit(solo).engravings, revoked: true }
  checkpoint()
  console.log('Verified clear, nonce binding and revocation passed')
  const forged = {
    ...(await submission(b.token, invalid, true)),
    claimedClear: true,
    claimedFrames: 1200,
  }
  // Valid envelope and claimed duration, but stationary input cannot clear the attack.
  forged.inputs = encodeInputs(
    Array(1199).fill({ dx: 0, dy: 0, focus: false }),
    forged.nonce,
    forged.proofHash,
  )
  const corrupt = await submission(b.token, invalid)
  new Uint8Array(corrupt.inputs)[60] = 2
  const truncated = await submission(b.token, invalid)
  truncated.inputs = truncated.inputs.slice(0, -1)
  for (const malformed of [corrupt, truncated]) {
    await assert.rejects(send(malformed))
    assert.equal(await client.query(api.runs.status, { token: b.token, nonce: malformed.nonce }), null)
  }
  await send(forged)
  const failure = await status(forged)
  assert(failure.verified === 'failed' && failure.failure === 'invalid replay')
  assert.equal(audit(invalid).engravings, 0)
  assert.equal((await client.query(api.players.me, { token: b.token })).samples, 0)
  report.invalid = {
    number: invalid,
    forged: failure.verified,
    corrupt: 'rejected before queue',
    truncated: 'rejected before queue',
    engravings: 0,
  }
  console.log('Rejected false clear, bad flag, truncated log')
  checkpoint()
  const pair = await Promise.all([a, b].map((p) => submission(p.token, race)))
  const ids = await Promise.all(pair.map(send))
  const settled = await Promise.all(pair.map(status))
  assert(settled.every((r) => r.verified === 'ok' && r.cleared))
  const counts = audit(race)
  for (const run of ids) admin('runs:settle', admin('runs:receipt', { run }))
  assert.deepEqual(audit(race), counts)
  admin('attacks:rollup', { cursor: null })
  const audited = audit(race)
  assert.equal(audited.clears, 2)
  assert.equal(audited.engravings, 1)
  assert.equal(audited.checkpoint, 2)
  report.race = { number: race, ...audited, redeliveries: 2 }
  console.log('Two concurrent claims and two redeliveries, one engraving')
  checkpoint()
  const inputs = [pair[1]]
  for (const n of [1, 2]) {
    const death = await submission(b.token, n, true)
    await send(death)
    assert.equal((await status(death)).verified, 'ok')
    inputs.push(death)
  }
  const { fingerprint, samples, deaths } = await client.query(api.players.me, { token: b.token })
  let total = 0
  const sums = new Array(24).fill(0)
  for (const s of inputs) {
    const r = reconstruct(
      compile(lemmas[s.number - 1].score),
      decodeInputs(s.inputs, s.nonce, s.proofHash),
    )
    total += r.samples.length
    r.fingerprint.forEach((v, i) => (sums[i] += v * r.samples.length))
  }
  assert.equal(deaths, 2)
  assert.equal(samples, total)
  assert(fingerprint.every((v, i) => Math.abs(sums[i] / total - v) < 1e-10))
  const view = await waitFor(async () => {
    const c = await client.query(api.commission.view, { token: b.token })
    return (c?.status === 'library' || c?.status === 'ready') && c
  })
  const next = await client.query(api.boss.current, { token: b.token })
  assert.equal(view.selected, next.next.number)
  if (view.status === 'ready') {
    assert.equal(view.stream, 'done')
    assert.equal(view.draft, 'proven')
    assert.equal(view.attack.source, view.source)
  } else assert(['seed', 'evolve', 'architect'].includes(view.attack.author))
  await waitFor(() => ledger().slots.every((s) => s.state === 'free'))
  report.profile = {
    deaths,
    samples,
    dimensions: fingerprint.length,
    stream: view.stream,
    recertified: view.draft,
    selected: view.selected,
  }
  checkpoint()
  console.log('Weighted profile and commission selection passed')
  clean('afterRuns')
  const forced = admin('daytona:forcedError')
  assert(forced.reached && forced.count === 0)
  report.forcedCleanup = forced
  clean('afterForcedError')
  const end = ledger()
  assert.equal(end.budget.cpuReserved, 0)
  assert(end.budget.peak <= 9)
  report.usage = {
    cap: end.cap,
    vCPUSeconds: end.budget.cpuSeconds - (initial.budget?.cpuSeconds ?? 0),
    reserved: end.budget.totalReserved - (initial.budget?.totalReserved ?? 0),
    peak: end.budget.peak,
    capacity: end.slots.reduce((n, s) => n + s.cpu, 0),
  }
  assert.equal(report.usage.capacity, 9)
  checkpoint()
  assert(p95 <= 1500)
}
try {
  await main()
} catch (e) {
  console.error(
    'Verification failed',
    String(e.message)
      .replace(/[a-f0-9]{24,}/gi, '[redacted]')
      .slice(0, 240),
  )
  process.exitCode = 1
} finally {
  clean('final')
}
