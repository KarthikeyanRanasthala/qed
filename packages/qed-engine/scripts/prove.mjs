import { lemmas, compile, solve, gzipRiver, proofHash } from '@qed/engine'

const report = []
for (const [i, { id, title, score }] of lemmas.entries()) {
  const events = compile(
    score,
    lemmas.slice(0, i).map((l) => l.score),
  )
  const p = solve(events)
  if (p.status !== 'PROVEN') throw Error(`${id}: ${p.status} ${p.reason ?? ''}`)
  report.push({
    id,
    title,
    family: score.family,
    shots: events.length,
    peak: p.peak,
    idleHit: p.idleHit,
    margin: p.verification.margin,
    narrowest: p.narrowest,
    riverBytes: (await gzipRiver(p.river)).length,
    sha256: await proofHash(p),
  })
}
console.log(JSON.stringify(report, null, 2))
