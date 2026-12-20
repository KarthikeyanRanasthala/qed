# Q.E.D.

**Every attack has to prove you can survive it.**

**Play live:** [https://qed-eta.vercel.app](https://qed-eta.vercel.app)

Survive a twenty-second barrage. When a shot hits, your run freezes beside a witness that makes it through the same attack. Scrub the witness to find the turn you missed.

With the live referee connected, choose **Summon Personal Boss** beside **Retry** after one verified death or let the Architect start automatically after the second. It writes an attack around your movement. Follow the score as it arrives, see the proof or its counterexample, then try to beat it.

![A personal attack with the viable river, proof sheet and verified occupancy](artifacts/gallery_hero.png)

## Build Break gallery

Use [THERE WAS A WAY.](apps/web/artifacts/replay_lemma01.png) as the first [Build Break](https://buildbreak.sh) submission thumbnail. The 1.16 MB split replay shows the failed run beside its surviving witness. The [personal boss with its proof sheet](artifacts/gallery_hero.png) is the alternate at 1.23 MB. Both are below the 5 MB target.

## Local quickstart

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

## Live referee and personal boss

Local play always starts from the bundled score. The optional referee adds a shared record for everyone on the same Convex backend. In development, Vite reads the anonymous deployment’s public `CONVEX_URL`. Set `VITE_CONVEX_URL` explicitly to build a connected release. Without it, a release build is self-contained. A host serving connected builds must route `/r/*` to the app entry point.

After installing dependencies, build the fixed runner and keep this terminal open.

~~~sh
mise exec -- pnpm runner
CONVEX_AGENT_MODE=anonymous mise exec -- npx convex dev --typecheck enable
~~~

Start a local LiteLLM proxy with an OpenAI-compatible chat endpoint at `http://127.0.0.1:4000/v1`, tool streaming and the alias `anthropic/claude-sonnet-5-5`. Supply the upstream credential to the proxy separately. The string `local` authenticates only to that loopback service. The seed game works without it.

Use a fresh anonymous database for this release. Wild Rose, Pendulum and Jacquard have new proof hashes. The seeder refuses to replace existing certificates. Preserve any older database separately. In a second terminal, seed the twelve proofs and initialize the eight empty slots. Run the credential helper only for an account assigned to this deployment. It reads `DAYTONA_API_KEY` from the parent directory’s `.env`, writes it to the loopback backend over stdin and preserves the existing quota owner. The key stays outside the game, input logs and sandbox.

~~~sh
CONVEX_AGENT_MODE=anonymous mise exec -- pnpm exec convex run seed:install
mise exec -- pnpm exec node scripts/local-env.mjs
export CONVEX_AGENT_MODE=anonymous
mise exec -- pnpm exec convex env set LLM_BASE_URL http://127.0.0.1:4000/v1
mise exec -- pnpm exec convex env set ARCHITECT_MODEL anthropic/claude-sonnet-5-5
mise exec -- pnpm exec convex env set LLM_API_KEY local
mise exec -- pnpm exec convex env set QED_CPU_CAP 54000
mise exec -- pnpm exec convex env set QED_TOKEN_CAP 550000
mise exec -- pnpm dev
~~~

If the local Node worker started before the environment was configured, restart the anonymous Convex dev process so it picks up the settings.

The example caps allow paid US Daytona work and model calls. Adjust them for your account. The CPU cap measures lease vCPU-seconds per UTC day. The token cap includes reservations and conservative charges on incomplete responses. A missing CPU allowance prevents paid clears and personal proofs. Death replay still works in Convex. A missing model allowance keeps verified players on library attacks.

To reproduce M3 separately, run `mise exec -- pnpm verify:m3`. **This command uses real US Daytona resources.** Run it with Chrome installed, an empty sandbox inventory, and a disposable local database. It checks a fresh First Clear twice, so it needs two unengraved seeds in addition to Lemmas 01 and 11. Keep 11 unengraved for the invalid-log tests. It writes actual run records. It never clears prior results. Rebuild with `pnpm runner` after changing the engine or runner.

The internal calibration measures remote execution on a ready, network-blocked machine. It includes process startup, solving, exact witness replay, compression, artifact writes and the command round trip. Machine provisioning, runner upload, file download and independent host checks are separate. The [preflight](artifacts/m3_preflight.json) took 54 vCPU-seconds for a twelve-proof calibration. Using [Daytona’s published rates](https://www.daytona.io/pricing), that two-core, 2 GiB lease corresponds to about $0.001 for CPU and memory. This estimate uses the full lease duration, including deletion. Actual charges depend on provider metering.

The local harness sets `QED_CPU_CAP` to 3,600 vCPU-seconds per UTC day if unconfigured after calibration. Each reservation holds five minutes of its slot’s CPU budget until deletion is confirmed. Outside calibration, an absent or exhausted budget prevents provisioning. Use one quota owner per account and disable local access before enabling another deployment. After a first verified death the backend may hold one idle prover across the entire pool for up to 25 seconds. The next interactive commission can claim it. A quarantined slot still counts toward the nine-core ceiling while the other slots remain available. Every owner deletes its machine in a `finally` block. Failed cleanup keeps the slot unavailable until reconciliation. The [capacity tests](scripts/capacity.test.mjs) cover all eight slots and refusal of a tenth core.

[US prover comparison](artifacts/prover_cpu.json) used all twelve seeds on each machine. Warm p95 including remote execution was 1,141.33 ms on one vCPU and 1,035.24 ms on two. Run `mise exec -- node scripts/compare-provers.mjs` with an idle account to repeat it. The [ledger](convex/capacity.ts) now admits six single-core provers, one two-core clear verifier and one single-core evolution worker. The total is nine vCPUs. Stop jobs before resizing an existing pool.

The launch default is 54,000 vCPU-seconds per UTC day. Scaling the calibration above gives roughly $1/day for similar CPU and memory use. At 100 vCPU-seconds per visit that would cover about 540 visits. Actual capacity depends on retries, warm holds and visit length. Model tokens, storage and other services are separate.

### What gets verified

A browser keeps a random 256-bit capability locally. Convex stores its hash. Completed runs submit a bounded binary input log tied to a nonce, engine version and proof. Convex rejects malformed or misbound input logs before storage and sandbox allocation. Convex replays deaths inline from the certified score, checks the exact first collision and saves the verified result and 24 movement features together. It schedules the shared ranking write and any eligible Architect work in that transaction. The Proof Sheet shows the [top five verified runs](artifacts/proof_sheet_top5.png). Only claimed clears go to the Daytona verifier, which checks all 1,200 ticks against the stored timeline before Convex can engrave a First Clear. A verified run demonstrates legal inputs. It makes no claim about who entered them. Only verified results update the world feed, occupancy, rankings and First Clear plaque.

Global buckets allow 600 death submissions per minute with a burst of 120, and six claimed clears per minute with a burst of twelve. Each session can submit a burst of 12 runs across both kinds. Its bucket refills at 24 per minute, one submission every 2.5 seconds. If submission fails, **Retry submission** sends the original bytes and nonce. The tab retains these even after starting another round, until reload.

After a clear has been submitted, infrastructure failures leave the run pending. Automatic retries wait 5 seconds, 30 seconds, 2 minutes and 6 minutes. If the day’s CPU allowance is spent, the next attempt waits until at least midnight UTC. After automatic attempts run out, **Retry verification** resubmits the stored claim. Invalid replay verdicts remain final.

After every second verified death, or via **Summon Personal Boss** from the first death onward, a Mastra [Agent](convex/mastra/architect.ts) receives the occupancy and habit percentages, assigned family, recent motifs and up to 32 recent titles. Draft one starts streaming while Daytona provisions the machine. The agent chooses geometry, tempo and color balance. When a recent combination could recur, the [brief](convex/mastra/brief.ts) specifies an unused list of calls. A collision returns the emitted multiset and available choices. The [publisher](convex/commission.ts) still checks the current history and lease generation before accepting a proof. Publication checks title reuse again. It streams restricted JavaScript to a [proof tool](convex/mastra/tools/prove.ts). A [bounded interpreter](sandbox/interpret.mjs) reads the syntax tree inside a network-blocked sandbox. The browser displays the source as text and plays compiled data. Each draft must pass the survival, novelty and targeting checks. A failed proof returns its actual diagnostic for the next attempt.

Manual summons and automatic commissions share a bucket of 12 tokens per session. One token returns every five minutes, up to 12. The deployment admits 600 commissions per UTC day, including library selections. A denied summon shows the wait and the local time when both limits allow another attempt. It spends no tokens, creates no commission or worker reservation and schedules no timers.

An admitted commission without budget goes directly to library selection. At 20 seconds a pending commission also uses vector search to choose a fallback from proven or legendary attacks, excluding recent motifs. A personal proof completed between 20 and 25 seconds becomes available for the next round. The current run keeps its original score. When six workers are occupied, Convex immediately requests a vector match and keeps the personal job queued for up to 125 seconds. Its 25-second proof window starts when a worker takes it. **Play Personal Boss** offers the finished proof on the next replay. During the wait, the summon button shows the queue status. An optional [03:00 UTC workflow](convex/mastra/evolve.ts) runs only with `QED_EVOLVE=1` and idle capacity. It proposes at most one child per night and requires explicit review through [evolution:review](convex/evolution.ts) before promotion.

**Share replay** publishes a link to a verified run. A viewer sees the recorded path alongside the witness. The left side stops at a hit while the witness continues. Use **Revoke link** on the result or under **Shared replays** in the original browser. Revocation prevents future retrieval and closes connected viewers. It cannot recall a copy someone already saved.

The [referee report](artifacts/m3_verify.json), [inventory](artifacts/m3_inventory.json) and [browser checks](artifacts/m3_web.json) cover three proof batches, rejected logs, simultaneous clears, duplicate callback delivery, weighted profiles, the streamed selection, forced cleanup, disconnected startup, reconnection and shared playback. Chrome showed a retried death in both tabs after 56 ms and a verified clear after 19.300 s, including Daytona provisioning for the clear.

Run `mise exec -- node scripts/verify-launch.mjs` on a newly seeded local deployment **before** generating personal attacks. It creates synthetic sessions, temporarily constrains model spend, disables evolution and can provision one warm prover. The [launch check](artifacts/launch.json) found twelve real vector matches for each of three profiles with evolution off. All 17 simultaneous death submissions verified, with median 39.1 ms, p90 56 ms and maximum 110.9 ms from HTTP mutation dispatch to receipt on loopback. Use `--burst` to repeat just the concurrency check and preserve the timestamp of the original vector test.

## Personal boss verification

With the local backend, proxy, Chrome, fresh daily allowances and an empty Daytona inventory, run the following from the repository root. These commands use live resources, create synthetic rows, and rewrite the M4 evidence. Use a dedicated local deployment. The resilience test briefly lowers the model cap and restores it in a `finally` block.

~~~sh
mise exec -- pnpm verify:m4
mise exec -- pnpm exec node scripts/verify-m4-web.mjs interactions
~~~

The benchmark exits nonzero if a release target is missed. When all 30 results exist, you can still run the independent checks below against the same anonymous backend. Keep these test flags local. The browser checks use the regular live player path.

~~~sh
mise exec -- node scripts/check-routes.mjs
(
  set -e
  export CONVEX_AGENT_MODE=anonymous
  trap 'mise exec -- pnpm exec convex env set QED_DRILLS 0' EXIT
  mise exec -- pnpm exec convex env set QED_DRILLS 1
  mise exec -- node scripts/drill-m4.mjs
  mise exec -- node scripts/verify-summons.mjs
)
mise exec -- node scripts/verify-m4-web.mjs
mise exec -- node scripts/verify-m4-web.mjs interactions
~~~

The burst test needs room for 17 token reservations (255,000 tokens) and creates 17 new anonymous sessions. Run it with no other clients using the prover pool.

The [benchmark](scripts/verify-m4.mjs) runs ten rounds of three [profiles](scripts/profiles.mjs). Each profile now uses a single anonymous session for all ten rounds. The [rate-limit drill](scripts/drill-m4.mjs) exhausts a fresh session with 12 budget-limited library selections and checks that request 13 is denied. Time starts at dispatch to a warm prover. The report includes setup time separately. Failures count as infinite latency. Each accepted attack is independently parsed, solved, replayed, hashed and rescored locally.

### Timing update · 30 live commissions

**[Current cohort](artifacts/m4_architect.json)** — The Architect proved 28 of 30 attacks within three drafts, all in under 20 seconds. Warm median was 8.951 s and p90 was 15.095 s. The release targets are at least 27 personal proofs and warm p90 below 20 seconds. Each unsuccessful trial contributes infinite latency. Only personal proofs appear as successful tiles on the [contact sheet](artifacts/m4_architect_30.png).

| Measure | Result |
| --- | --- |
| First drafts and successful repairs | 20 first drafts, 8 repairs |
| Unique titles and families | 28 titles across 6 families |
| Mean favorite-quadrant danger and cosine lift | 1.762× and 1.235× |
| False witnesses, idle clears, held or tap clears, dual spirals | 0 each |
| Maximum idle hit, live shots, compressed river | Tick 260, 701 shots, 116,498 bytes |
| Model tokens reported or conservatively charged | 118,988 |

| Player | Personal proofs | Successful repairs | Quadrant lift | Cosine lift |
| --- | --- | --- | --- | --- |
| Bottom-left camper | 9/10 | 3 | 1.992× | 1.403× |
| Center weaver | 10/10 | 3 | 1.345× | 1.101× |
| Right-edge runner | 9/10 | 2 | 1.995× | 1.215× |

Two commissions missed the deadline. Trial 22 submitted invalid syntax and the next two attempts produced no tool call. Trial 24 failed the primary shot share, missed a tool call and reached publication after its deadline. The one repeated combination, in trial 23, received the exact collision report and proved on draft two in 12.120 s.

The [independent movement check](scripts/check-routes.mjs) uses the browser’s single-player loop. [All 1,200 routes](artifacts/launch_routes.json) collided across twelve seeds and 28 generated scores. It tests idle, a drag to center, eight held directions and five tap durations in four directions per score. All 28 personal attacks used both rose and amber. Reproduce this offline with `mise exec -- node scripts/check-routes.mjs`.

During the [initial burst](artifacts/summon_burst_initial.json), a failed create left one quarantined slot and five subsequent jobs encountered a busy pool. All eleven queued clients still received a vector match. The cleanup check timed out waiting for reconciliation, with zero machines in inventory. Queued workers now wait for a reservation before starting model work. Single-core workers request 1 GiB and CPU comparisons keep memory fixed at 2 GiB. The warm cohort above predates this adjustment.

In the [17 simultaneous summons](artifacts/summon_burst.json), 11 players received vector matches while queued. The slowest of those clients saw a playable score after 1.034 s on loopback. 17 personal scores eventually proved, including 11 saved for queued players. 14 drafts delivered source before the sandbox reported ready. Peak use was 7 vCPU. All eight slots were free after confirmed deletion.

### What changed for center weavers

The [earlier 25/30 cohort](https://github.com/KarthikeyanRanasthala/qed/blob/b6f5848255ab91cc5c0802d8b09b75bb8eb57c7e/artifacts/m4_architect.json) had infinite p90. Reviewing all five misses exposed conflicting instructions about where to put short-lived shots.

| Trial | What happened |
| --- | --- |
| 02 and 26 · Fan | Both aimed from the walls. All six drafts had surviving witnesses but missed the cosine threshold. Their best lifts were 0.823× and 0.955×. |
| 04 · Rose | This was a bottom-left camper. A ring hit at tick zero. The replacement timed out live and proved on local replay. |
| 20 · Curtain | First and last drafts had cosine lifts of 0.991× and 0.962×. The middle draft lost its path at tick 592. |
| 29 · Rose | A ring hit at tick zero. Draft two timed out. Draft three repeated trial 05’s combination of two petals and two rings. |

The [next cohort](https://github.com/KarthikeyanRanasthala/qed/blob/48a1e6e70713a17af59aec2f89b8cbd9a661f50f/artifacts/m4_architect.json) used fans inside the board, a long-lived curtain and a traveling shot to cross the idle player. Overall results fell to 23/30. Both center roses proved and the center total stayed at 6/10.

In the 23/30 cohort, center fans 08 and 29 and curtain 17 fell short of cosine lift on all three drafts. The fan repairs moved the origins toward the top left while still firing toward the top left, away from the middle. Vortex 26 ended with two spirals. Elsewhere, vortex 22 repeated a combination, fan 24 left Down-Right open and rose 28 timed out after repeating a combination. Daytona caught Left and Down-Left escapes in trial 16. A new ring closed both on draft two.

**Offline diagnosis, excluded from the benchmark.** Changing only fan lifetime to 110 ticks in the first drafts of 08 and 29 raised cosine lift from 0.998× and 0.988× to 1.039× and 1.038×. Firing the cross every 12 ticks instead of 24 in trial 17 raised lift from 0.982× to 1.008×. All three modified scores retained valid witnesses and stopped every held and tap route.

The [current brief](convex/mastra/brief.ts) asks for `life:110` on center fans and `every:12` on the rotating cross in center curtains. When a center draft has cosine lift from 0.95 up to but excluding 1, the [repair feedback](convex/mastra/tools/prove.ts) keeps aim centered and suggests adjusting local lifetimes or firing cadence. The proof, targeting, novelty and escape checks are unchanged.

**[Previous cohort](https://github.com/KarthikeyanRanasthala/qed/blob/ad82c6d22af5fda6dc1a51120894f858c8d0c2d2/artifacts/m4_architect.json) · 27/30 at 20.415 s p90.** Trial 08, Sable Quill Weather, used two 110-tick fans and proved on the first draft in 7.395 s with 1.106× cosine lift. Trial 17, Amber Loom Drizzle, lost every viable path at tick 265. Daytona returned the last surviving band along the bottom. The Architect moved one curtain to the bottom edge, widened its gap and kept the cross at 12 ticks. The second draft proved in 13.367 s from dispatch.

**Why that run missed the timing gate.** All three misses and the late proof involved repeated combinations of primitives. The [handler tests](scripts/handlers.test.mjs) exercised the new near-threshold repair hint. No live center draft triggered it in this cohort.

| Trial | Outcome |
| --- | --- |
| 19 · Vortex | An incomplete call and a second spiral were rejected. Draft three repeated trial 10’s combination. |
| 20 · Fan | Draft one repeated trial 08’s combination. Draft two left the idle player unharmed through tick 360. The final call timed out. |
| 21 · Curtain | Draft one repeated trial 12’s combination. Draft two missed the required primary share. The third lost all paths at tick 337. |
| 27 · Rose | The first draft repeated trial 18’s combination. A library fallback arrived at 20.007 s. The second draft proved at 20.415 s and was saved for the next round. |

Earlier results include the [nine-trial pilot](artifacts/launch_pilot.json) and the [28/30 cohort](artifacts/launch_unconstrained.json) with 20.101 s p90.

The [drills](artifacts/m4_drills.json) deliberately requested an opening collision. Daytona rejected the first draft at tick zero and proved the replacement. A disconnected model transport triggered vector selection at 20.019 s. An intentionally delayed proof arrived at 20.364 s and filled the next slot. In a separate [cold Chrome session](artifacts/launch_web_fallback.json), the player received a library attack from 24 vector matches at 20.019 s after two unsuccessful attempts. The test timed out waiting for personal source. An earlier Chrome run automatically played Velvet Comet Harbor. The current manual run produced Lanternfish Undertow after one death. The replay controls fit at widths of 320, 390, 841 and 1,440 px. The original three-per-hour policy denied the fourth request in that run. The [offline tests](scripts/handlers.test.mjs) cover the current 12-token bucket and its five-minute refill. A depleted token allowance returned a library score. Chrome also [cleared a generated attack](artifacts/m4_interactions.json), shared it, revoked the link and requested another score without interrupting active play. A [manual invocation of the nightly workflow](artifacts/m4_evolution.json) used only `evolve0` and left one child awaiting review. The feature is disabled again. See [synthesis](artifacts/m4_synthesis.png), the [new lemma](artifacts/m4_personal_lemma.png), [Chrome session](artifacts/m4_web.json) and [inventory](artifacts/m4_inventory.json).

## One-command cloud deploy

Public hosting and live native Anthropic access are pending. The [adapter tests](scripts/architect.test.mjs) inspect both request formats with a local transport. The live measurements above use LiteLLM. Confirm model access with the production account before relying on the requested model name.

Use a clean release checkout with the pinned dependencies installed. Stop the local backend and confirm zero machines before moving the same Daytona account. Choose a Convex production deployment and an existing static Vercel project, install and log in to the Vercel CLI, and inject these values into the release environment with a secret manager. Keep the same unique owner across redeployments. The release script defaults to 54,000 vCPU-seconds per UTC day. The example below explicitly increases this to 180,000 and sets a daily allowance of 2,500,000 model tokens. Choose both spending caps for your account independently of the 600-commission limit.

~~~dotenv
CONVEX_DEPLOY_KEY=<production-deploy-key>
VERCEL_ORG_ID=<team-id>
VERCEL_PROJECT_ID=<static-project-id>
DAYTONA_API_KEY=<daytona-key>
QED_OWNER=<persistent-random-uuid>
QED_CPU_CAP=180000
QED_TOKEN_CAP=2500000
LLM_BASE_URL=https://api.anthropic.com/v1
LLM_API_KEY=<anthropic-key>
ARCHITECT_MODEL=claude-sonnet-5-5
~~~

~~~sh
mise exec -- pnpm release:cloud
~~~

The [release command](scripts/deploy-cloud.mjs) checks native model access, builds the runner, passes server settings to the selected deployment over stdin, and disables drills and nightly evolution. It runs the installed equivalent of `npx convex deploy --cmd "pnpm --filter @qed/web run build" --cmd-url-env-var-name VITE_CONVEX_URL`, then `npx convex run seed:install` with the same production key. Only the public backend URL belongs in the client. The final [Vercel deployment](https://vercel.com/docs/cli/deploy) serves `apps/web/dist` with a rewrite for `/r/:shareId`. See the [Convex CLI](https://docs.convex.dev/cli) and [hosting guide](https://docs.convex.dev/production/hosting/vercel).

Use `mise exec -- pnpm release:cloud --dry-run` for a local static build with a placeholder URL. It skips credential checks and publication. After real deployment, open a fresh browser, summon beside **Retry** after one verified death, check automatic dispatch after two in a separate session, and open a shared replay in another session. Record the live URL and finish the human checks in [PLAN.md](PLAN.md) before submission.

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

A proof must start at (194, 386), stay in bounds, respect the 4 px speed limit and survive an exact float replay. A stationary player must be hit by tick 360. Certification also rejects survival by holding any of eight compass directions or tapping a cardinal direction for 12, 24, 36, 44 or 60 ticks and then staying still. It also checks a drag to the center followed by idle. These are specific reproducible shortcuts. Other stationary refuges may exist. The proof tool returns the exact surviving route to the Architect. A failed grid search can still leave room for a more precise dodge. The 8 px, 30 Hz visual river is a compressed illustration of the proof. The engine uses the full-resolution grid for certification.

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

All twelve current proofs passed on Node 24.17.0 and matched the US Daytona runner. All 336 keyboard shortcuts and 12 center drags collided. Turning Jacquard’s lower cross by one degree per volley removed its 44-tick rightward escape and center refuge. The 14,400 witness positions across these attacks also passed a second collision check directly against the shot equations. Every visual river measured below the 150,000-byte limit on the pinned runtime.

| Family | First cycle | Second cycle |
| --- | --- | --- |
| Rose | Lemma 01 · Wild Rose | Lemma 07 · Butterfly Lemma |
| Curtain | Lemma 02 · Sliding Doors | Lemma 08 · Tidal Lock |
| Fan | Lemma 03 · Pendulum | Lemma 09 · Counterpoint |
| Lattice | Lemma 04 · Four Corners | Lemma 10 · Jacquard |
| Orbital | Lemma 05 · Epicycles | Lemma 11 · Eclipse |
| Vortex | Lemma 06 · The Golden Mean | Lemma 12 · Event Horizon |

See [the scores](packages/qed-engine/src/lemmas.ts), [the prover](packages/qed-engine/src/proof.ts), [the visual codec](packages/qed-engine/src/artifacts.ts) and [the Build Break log](hackathon.md).
