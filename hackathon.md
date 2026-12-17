# Hackathon log

- **Project:** Q.E.D.
- **Event:** Build Break
- **What it does:** Compiles bullet patterns and proves a survivable route by replaying it through a deterministic engine.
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
- **Last updated:** 2026-12-17T18:28:16Z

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
