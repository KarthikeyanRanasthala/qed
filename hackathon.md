# Hackathon log

- **Project:** Q.E.D.
- **Event:** Build Break
- **What it does:** Players dodge a proven bullet pattern, compare their run with a surviving route and share verified replays.
- **Live app:** not deployed
- **Repo:** https://github.com/KarthikeyanRanasthala/qed
- **Frontend:** not deployed
- **Convex deployment:** not deployed
- **Components:** @convex-dev/workpool, @convex-dev/rate-limiter, @convex-dev/aggregate, @convex-dev/persistent-text-streaming
- **Partner stack:** convex, daytona
- **Convex features:** schema, indexes, realtime queries, mutations, actions, crons, scheduled functions, vector search, file storage
- **Auth:** Other (anonymous session capability)
- **AI models:** none
- **Started:** 2026-12-17T18:18:53Z
- **Last updated:** 2026-12-17T19:29:24Z

## Partner evidence

- **Convex:** The optional local backend stores proof files, streams library scores and updates verified records and First Clear plaques across clients (`convex/convex.config.ts`, `convex/schema.ts`, `convex/seed.ts`, `convex/commission.ts`, `convex/runs.ts`, `apps/web/src/live.tsx`).
- **Daytona:** The connected referee checks proofs and replays inputs in network-blocked US sandboxes, then deletes them (`convex/daytona.ts`, `convex/sandboxes.ts`, `sandbox/runner.mjs`, `sandbox/verifyRun.mjs`).

## Log

### 2026-12-17 - ad7be2c

Built a 60 Hz engine for eight bullet primitives and six composition families.
The prover searches a 4 px grid, replays each escape route against exact bullet
positions and rejects attacks that miss a stationary player for six seconds.
Added movement profiles and cosine targeting scores
(`packages/qed-engine/src/physics.ts`, `packages/qed-engine/src/score.ts`,
`packages/qed-engine/src/proof.ts`, `packages/qed-engine/src/profile.ts`).

### 2026-12-17 - 69c7408

Proved twelve seed lemmas and checked every witness with a second collision test.
All twelve hit an idle player by tick 198. The 8 px visual rivers compressed to
57,976–122,393 bytes. All twelve SHA-256 hashes matched on two Node versions
(`packages/qed-engine/src/lemmas.ts`, `packages/qed-engine/src/artifacts.ts`,
`packages/qed-engine/test/lemmas.test.mjs`, `packages/qed-engine/test/proofs.json`).

### 2026-12-17 - c583f93

Made all twelve seed lemmas playable locally. After a hit, the arena freezes the
player’s run beside the surviving route. Scrubbing moves the witness, the viable
cell count and the highlighted attack code together. Checked 20 input fixtures
in Chrome, Firefox and Safari (`apps/web/src/game.ts`, `apps/web/src/scene/arena.ts`,
`apps/web/src/Paper.tsx`, `apps/web/scripts/parity.mjs`).

### 2026-12-17 - 2b6bd42

Verified all twelve seed proofs in three US sandbox batches at 725.91 ms warm p95.
Two simultaneous clears earned one engraving. Three invalid logs earned none.
Two browser clients saw the results and replayed shared runs beside the witness.
The sandbox inventory was empty after forced failure and browser checks
(`scripts/verify-m3.mjs`, `apps/web/scripts/verify-live.mjs`, `artifacts/m3_verify.json`,
`artifacts/m3_web.json`, `artifacts/m3_inventory.json`).
