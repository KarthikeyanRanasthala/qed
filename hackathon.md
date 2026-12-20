# Hackathon log

- **Project:** Q.E.D.
- **Event:** Build Break
- **What it does:** Players dodge a boss that writes proven attacks around their movement, compare escape routes and share verified replays.
- **Live app:** https://qed-eta.vercel.app
- **Repo:** https://github.com/KarthikeyanRanasthala/qed
- **Frontend:** https://qed-eta.vercel.app
- **Convex deployment:** https://reminiscent-raven-850.convex.cloud
- **Components:** @convex-dev/workpool, @convex-dev/rate-limiter, @convex-dev/aggregate, @convex-dev/persistent-text-streaming
- **Partner stack:** convex, daytona, mastra
- **Convex features:** schema, indexes, realtime queries, mutations, actions, crons, scheduled functions, vector search, file storage
- **Auth:** Other (anonymous session capability)
- **AI models:** claude-sonnet-5-5
- **Started:** 2026-12-17T18:18:53Z
- **Last updated:** 2026-12-20T16:05:00Z

## Partner evidence

- **Convex:** Production deployment (`reminiscent-raven-850.convex.cloud`) replays deaths inline, streams drafts, stores proofs, serves immediate vector matches during bursts and ranks verified runs (`convex/convex.config.ts`, `convex/schema.ts`, `convex/commission.ts`, `convex/runs.ts`, `apps/web/src/live.tsx`).
- **Daytona:** Six US prover slots share a nine-vCPU cap with replay and evolution. Isolated sandboxes interpret restricted scores, prove survival and verify claimed clears before deletion (`convex/daytona.ts`, `convex/capacity.ts`, `convex/sandboxes.ts`, `sandbox/interpret.mjs`, `sandbox/runner.mjs`, `sandbox/verifyRun.mjs`).
- **Mastra:** The Architect streams scores via native Anthropic (`claude-sonnet-5-5`) during sandbox setup, requests unused combinations, calls the prover and revises rejected drafts using counterexamples. Nightly evolution is off by default (`QED_EVOLVE=0`) (`convex/mastra/architect.ts`, `convex/mastra/brief.ts`, `convex/mastra/provider.ts`, `convex/mastra/tools/prove.ts`, `convex/mastra/evolve.ts`, `convex/evolution.ts`, `scripts/deploy-cloud.mjs`).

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

### 2026-12-17 - 676f2ae

Proved 29 of 30 personal commissions locally, with 4.840 s median and 7.653 s
p90 from warm dispatch. Mean danger in the favorite quadrant was 2.133× the
seed baseline. Verified a repair, stream resume, a shared clear and fallback.
All five slots were free after cleanup. Public deployment remains pending
(`scripts/verify-m4.mjs`, `artifacts/m4_architect.json`, `artifacts/m4_drills.json`,
`artifacts/m4_web.json`, `artifacts/m4_interactions.json`, `artifacts/m4_inventory.json`).

### 2026-12-17 - 608d001

Finishing a run while the Architect writes now preserves a distinct personal attack.
Malformed logs stop before allocation. The referee retries transient failures.
Only one idle prover waits for a commission. All 58 offline tests passed.
Checked replay previews and proof labels in Chrome
(`convex/commission.ts`, `convex/runs.ts`, `scripts/handlers.test.mjs`,
`apps/web/scripts/verify-webgl.mjs`).

### 2026-12-19 - eb06744

Convex verified 17 simultaneous deaths in 34–138 ms locally. Players can summon after one death.
All twelve seed proofs matched Daytona. No held direction or short tap cleared a certified score in the checks.
Mastra produced 25 personal proofs in 30 trials, including 5 successful repairs. Five misses made p90 infinite.
The Proof Sheet shows the top five verified runs. All sandbox slots were free after testing
(`artifacts/launch.json`, `artifacts/m3_verify.json`, `artifacts/launch_routes.json`,
`artifacts/m4_architect.json`, `artifacts/proof_sheet_top5.png`, `artifacts/m4_inventory.json`).

### 2026-12-19 - 52b0b2a

Adjusted how the Mastra Architect aims fans and curtains for players who weave through the center.
Local Convex trials with Daytona proved 23 of 30 attacks, including nine repairs. Center weavers stayed at 6 of 10.
Warm median was 11.308 s. Seven misses made p90 infinite. Mean favorite-quadrant danger reached 1.851× the seed baseline.
No held direction or short tap survived any certified attack. Peak use was 8 vCPU and no sandboxes remained
(`convex/mastra/brief.ts`, `artifacts/m4_architect.json`, `artifacts/m4_architect_30.png`,
`artifacts/launch_routes.json`, `artifacts/m4_inventory.json`).

### 2026-12-20 - 7cd2871

The Mastra Architect now keeps aim centered during close targeting repairs and adjusts shot timing.
Daytona proved the first 15 of 30 commissions, including four repairs. All 15 matched the saved Convex results.
Warm p90 was 15.282 s for those 15 only. The full benchmark is unfinished.
No held or tap route survived in 324 checks. All five slots were free and the sandbox inventory was empty
(`convex/mastra/brief.ts`, `convex/mastra/tools/prove.ts`, `artifacts/m4_timing_15.json`,
`artifacts/m4_timing_routes_15.json`, `artifacts/m4_inventory.json`).

### 2026-12-20 - 96c21ed

Resumed the Mastra benchmark at trial 16 after matching all 15 saved commissions in Convex.
Daytona proved 27 of 30 attacks with ten repairs. Center weavers improved from six to nine proofs in ten trials.
Warm median was 9.143 s. Warm p90 was 20.415 s including three misses, 415 ms over the release limit.
All 468 held and tap routes collided. Both daily peaks stayed below nine vCPU and no sandboxes remained
(`scripts/verify-m4.mjs`, `artifacts/m4_architect.json`, `artifacts/m4_architect_30.png`,
`artifacts/launch_routes.json`, `artifacts/m4_inventory.json`).

### 2026-12-20 - c5fd809

Closed Jacquard’s center and 44-tick shortcuts. All 1,200 tested routes collided. Chrome showed Summon beside Retry on desktop and mobile.
US Daytona matched all 12 seed hashes. Mastra proved 28 of 30 attacks with warm p90 of 15.095 s, counting both misses as infinite.
After one slot entered quarantine, we made queued jobs wait for a reservation. In the repeat burst, all 17 proved and local Convex saved all 11 queued proofs.
Peak usage was seven vCPUs and no sandboxes remained (`packages/qed-engine/src/lemmas.ts`, `apps/web/src/live.tsx`, `convex/commission.ts`,
`convex/mastra/architect.ts`, `artifacts/m3_verify.json`, `artifacts/m4_architect.json`, `artifacts/launch_routes.json`,
`artifacts/m4_interactions.json`, `artifacts/summon_burst.json`, `artifacts/m4_inventory.json`).

### 2026-12-20 - 5cbeb3b

Deployed the Convex production backend (`reminiscent-raven-850.convex.cloud`), seeded all twelve proofs and published the static WebGL2 client on Vercel (`https://qed-eta.vercel.app`) with `/r/:shareId` SPA rewrites and X/OpenGraph card metadata.
Verified end-to-end in signed-out headless Chrome: inline death verification, shareable replay playback and live revocation across two isolated browser contexts, and a live personal boss commission (`Lantern Drizzle`) streamed from native Anthropic (`claude-sonnet-5-5`) and proven in US Daytona (271 ms proof, 8.29 s end-to-end, zero console or page errors) (`apps/web/index.html`, `scripts/deploy-cloud.mjs`, `convex/mastra/provider.ts`).
