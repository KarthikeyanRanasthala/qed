# Q.E.D.

**Every attack has to prove you can survive it.**

This repository contains the first milestone of a bullet-hell game. The [TypeScript engine](packages/qed-engine/src) compiles twelve hand-authored attacks, finds an escape route for each, then plays every route back against the actual bullet positions. You can run the proofs locally. The playable arena and online services are still in [the plan](PLAN.md).

## Run the proofs

Use [mise](https://mise.jdx.dev/) to select Node 24.17.0 and pnpm 12.26.0. No service accounts or API keys are needed.

~~~sh
mise trust mise.toml
mise install
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm test
mise exec -- pnpm prove
~~~

`pnpm prove` prints a JSON report with the first idle hit, peak live shots, narrowest horizontal run, measured float clearance, compressed river size and SHA-256 for each lemma. `pnpm test` builds the package, checks the [golden hashes](packages/qed-engine/test/proofs.json) and runs independent replay and grid checks. `pnpm format:check` checks the source and tests.

## What the proof means

At 60 ticks per second, a run lasts 1,200 ticks. The prover works backward through a 96 × 112 grid of 4 px cells. At each tick it keeps safe positions that can reach another viable position by holding still or moving one cell along an axis. The search includes an extra 4 px of bullet clearance.

A proof must start at (194, 386), stay in bounds, respect the 4 px speed limit and survive an exact float replay. A stationary player must be hit by tick 360. A failed grid search can still leave room for a more precise dodge. The 8 px, 30 Hz visual river is a compressed illustration of the proof. The engine uses the full-resolution grid for certification.

~~~ts
import { compile, lemmas, proofHash, replay, solve } from '@qed/engine'

const events = compile(lemmas[0].score)
const proof = solve(events)
if (proof.status === 'PROVEN') {
  console.log(await proofHash(proof))
  console.log(replay(events, proof.path))
}
~~~

## Seed library

All twelve proofs passed on Node 24.17.0 and 26.14.0. The 14,400 witness positions across these attacks also passed a second collision check directly against the shot equations. Every visual river measured below the 150,000-byte limit on the pinned runtime.

| Family | First cycle | Second cycle |
| --- | --- | --- |
| Rose | Lemma 01 · Wild Rose | Lemma 07 · Butterfly Lemma |
| Curtain | Lemma 02 · Sliding Doors | Lemma 08 · Tidal Lock |
| Fan | Lemma 03 · Pendulum | Lemma 09 · Counterpoint |
| Lattice | Lemma 04 · Four Corners | Lemma 10 · Jacquard |
| Orbital | Lemma 05 · Epicycles | Lemma 11 · Eclipse |
| Vortex | Lemma 06 · The Golden Mean | Lemma 12 · Event Horizon |

See [the scores](packages/qed-engine/src/lemmas.ts), [the prover](packages/qed-engine/src/proof.ts), [the visual codec](packages/qed-engine/src/artifacts.ts) and [the Build Break log](hackathon.md).
