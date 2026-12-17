# Q.E.D.

**Every attack has to prove you can survive it.**

Survive a twenty-second barrage. When a shot hits, your run freezes beside a witness that makes it through the same attack. Scrub the witness to find the turn you missed.

![Wild Rose in the WebGL2 arena beside its proof sheet](apps/web/artifacts/hero_lemma01.png)

## Play locally

The [web game](apps/web/src) includes all twelve seed lemmas and runs without a server account, keys or a network connection after loading. Use [mise](https://mise.jdx.dev/) for Node 24.17.0 and pnpm 12.26.0.

~~~sh
mise trust mise.toml
mise install
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm dev
~~~

Open the Vite URL in a WebGL2 browser. Select a lemma from the paper. The opening plate previews a later tick. **Begin run**, the first movement key or a pointer press starts at tick zero. Sound starts muted.

| Control | Action |
| --- | --- |
| WASD, arrows, or drag | Move the white core. Only its 3 px radius counts for collisions. |
| Shift | Move at 1.7 px per tick for small adjustments. |
| Space or P | Pause or resume. Losing focus also pauses the run. |
| R | Retry immediately, including during impact. |
| Follow proof | Show the next 24 ticks of the witness while you play. |
| River | Toggle the cyan approximation of the viable region. Red means the prover can no longer certify a continuation. |
| Viable cells graph | Inspect any tick. Back returns to the saved run. On the split replay, only the witness moves. |

## Test and verify

~~~sh
mise exec -- pnpm build
mise exec -- pnpm test
mise exec -- pnpm prove
mise exec -- pnpm format:check
~~~

`pnpm prove` reports the first idle hit, peak live shots, narrowest horizontal run, measured float clearance, compressed river size and SHA-256 per lemma. Tests compare the [golden hashes](packages/qed-engine/test/proofs.json), check the grid and distance fields against scalar references, and exercise recorded inputs.

For [browser verification](apps/web/scripts/verify-webgl.mjs), install Google Chrome and the pinned Playwright browsers. The harness builds a separate verification entry, serves it on loopback, then closes the browsers and server. The production build omits the test entry and controller access.

~~~sh
mise exec -- pnpm --filter @qed/web exec playwright install firefox webkit
mise exec -- pnpm verify
~~~

On macOS, use `QED_SAFARI=1 mise exec -- pnpm verify` to also run the 20 fixtures in installed Safari. A local fixture tab closes itself when done. The test compares positions, grazes, outcomes and profiles with the Node reference. Browser runs rewrite the evidence files in [artifacts](apps/web/artifacts).

See the [split replay](apps/web/artifacts/replay_lemma01.png), [mobile layout](apps/web/artifacts/mobile_lemma01.png), [twelve peak frames](apps/web/artifacts/lemmas_12.png) and [verification report](apps/web/artifacts/m2_verify.json). Frame times come from consecutive animation frame timestamps during three complete keyboard clears after one warm-up. The harness uses cross-origin isolation to resolve the 16.7 ms target. The [initial measurements](apps/web/artifacts/m2_coarse.json) used Chrome’s coarser default clock.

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
