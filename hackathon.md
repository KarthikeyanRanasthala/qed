# Hackathon log

- **Project:** Q.E.D.
- **Event:** Build Break
- **What it does:** Lets players dodge a proven bullet pattern and compare their run with a surviving route after a hit.
- **Live app:** not deployed
- **Repo:** https://github.com/KarthikeyanRanasthala/qed
- **Frontend:** not deployed
- **Convex deployment:** not deployed
- **Components:** none
- **Partner stack:** none yet
- **Convex features:** none yet
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-17T18:18:53Z
- **Last updated:** 2026-12-17T19:00:37Z

## Partner evidence

None yet.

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
