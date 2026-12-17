# Q.E.D.

**Every attack has to prove you can survive it.**

Survive a twenty-second barrage. When a shot hits, your run freezes beside a witness that makes it through the same attack. Scrub the witness to find the turn you missed.

With the live referee connected, die twice and the Architect writes a new attack around your movement. Follow the score as it arrives, see the proof or its counterexample, then try to beat it.

![A personal fan attack with the viable river, proof sheet and verified occupancy](artifacts/gallery_hero.png)

## Build Break gallery

Use [THERE WAS A WAY.](apps/web/artifacts/replay_lemma01.png) as the first [Build Break](https://buildbreak.sh) submission thumbnail. The 1.13 MB split replay shows the failed run beside its surviving witness. The [personal boss with its proof sheet](artifacts/gallery_hero.png) is the alternate at 1.19 MB. Both are below the 5 MB target.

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

In a second terminal, seed the twelve proofs and initialize the five empty slots. Run the credential helper only for an account assigned to this deployment. It reads `DAYTONA_API_KEY` from the parent directory’s `.env`, writes it to the loopback backend over stdin and preserves the existing quota owner. The key stays outside the game, input logs and sandbox.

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

The example caps allow paid US Daytona work and model calls. Adjust them for your account. The CPU cap measures lease vCPU-seconds per UTC day. The token cap includes reservations and conservative charges on incomplete responses. A missing CPU allowance disables verification. A missing model allowance keeps verified players on library attacks.

To reproduce M3 separately, run `mise exec -- pnpm verify:m3`. **This command uses real US Daytona resources.** Run it with Chrome installed, an empty sandbox inventory, and a disposable local database. It checks a fresh First Clear twice, so it needs two unengraved seeds in addition to Lemmas 01 and 11. Keep 11 unengraved for the invalid-log tests. It writes actual run records. It never clears prior results. Rebuild with `pnpm runner` after changing the engine or runner.

The internal calibration measures remote execution on a ready, network-blocked machine. It includes process startup, solving, exact witness replay, compression, artifact writes and the command round trip. Machine provisioning, runner upload, file download and independent host checks are separate. The [preflight](artifacts/m3_preflight.json) took 54 vCPU-seconds for a twelve-proof calibration. Using [Daytona’s published rates](https://www.daytona.io/pricing), that two-core, 2 GiB lease corresponds to about $0.001 for CPU and memory. This estimate uses the full lease duration, including deletion. Actual charges depend on provider metering.

The local harness sets `QED_CPU_CAP` to 3,600 vCPU-seconds per UTC day if unconfigured after calibration. Each reservation holds five minutes of its slot’s CPU budget until deletion is confirmed. Outside calibration, an absent or exhausted budget prevents provisioning. Use one quota owner per account and disable local access before enabling another deployment. After a first verified death the backend may hold one idle prover across the entire pool for up to 25 seconds. The next interactive commission can claim it. A quarantined slot still counts toward the nine-core ceiling while the other slots remain available. Every owner deletes its machine in a `finally` block. Failed cleanup keeps the slot unavailable until reconciliation. The [capacity tests](scripts/capacity.test.mjs) cover all five slots and refusal of a tenth core.

The launch default is 54,000 vCPU-seconds per UTC day. Scaling the calibration above gives roughly $1/day for similar CPU and memory use. At 100 vCPU-seconds per visit that would cover about 540 visits. Actual capacity depends on retries, warm holds and visit length. Model tokens, storage and other services are separate.

### What gets verified

A browser keeps a random 256-bit capability locally. Convex stores its hash. Completed runs submit a bounded binary input log tied to a nonce, engine version and proof. Convex rejects malformed or misbound input logs before storage and sandbox allocation. The global submission bucket refills at six runs per minute with a burst of twelve, alongside each player’s limit. The referee reconstructs every position, checks the first hit or the full clear and recomputes the fingerprint. A verified run demonstrates legal inputs. It makes no claim about who entered them. Only verified results update the world feed, occupancy, rankings and First Clear plaque.

Infrastructure failures leave the run pending. Automatic retries wait 5 seconds, 30 seconds, 2 minutes and 6 minutes. If the day’s CPU allowance is spent, the next attempt waits until at least midnight UTC. After automatic attempts run out, **Retry verification** resubmits the stored claim. Invalid replay verdicts remain final.

After every second verified death, or via **Summon personal lemma** after two deaths, a Mastra [Agent](convex/mastra/architect.ts) receives the occupancy and habit percentages, assigned family and recent motifs. It streams restricted JavaScript to a [proof tool](convex/mastra/tools/prove.ts). A [bounded interpreter](sandbox/interpret.mjs) reads the syntax tree inside a network-blocked sandbox. The browser displays the source as text and plays compiled data. Each draft must pass the survival, novelty and targeting checks. A failed proof returns its actual diagnostic for the next attempt.

A player gets up to three commissions per fixed hour. The deployment allows 150 per UTC day. At 20 seconds a vector search chooses a library fallback if needed. A personal proof completed between 20 and 25 seconds becomes available for the next round. The current run keeps its original score. An optional [03:00 UTC workflow](convex/mastra/evolve.ts) runs only with `QED_EVOLVE=1` and idle capacity. It proposes at most one child per night and requires explicit review through [evolution:review](convex/evolution.ts) before promotion.

**Share replay** publishes a link to a verified run. A viewer sees the recorded path alongside the witness. The left side stops at a hit while the witness continues. Use **Revoke link** on the result or under **Shared replays** in the original browser. Revocation prevents future retrieval and closes connected viewers. It cannot recall a copy someone already saved.

The [referee report](artifacts/m3_verify.json), [inventory](artifacts/m3_inventory.json) and [browser checks](artifacts/m3_web.json) cover three proof batches, rejected logs, simultaneous clears, duplicate callback delivery, weighted profiles, the streamed selection, forced cleanup, disconnected startup, reconnection and shared playback. Browser propagation times include sandbox creation and destruction. They measure the whole path from pending submission to the record appearing on both clients.

## Personal boss verification

With the local backend, proxy, Chrome, fresh daily allowances and an empty Daytona inventory, run the following from the repository root. These commands use live resources, create synthetic rows, and rewrite the M4 evidence. Use a dedicated local deployment. The resilience test briefly lowers the model cap and restores it in a `finally` block.

~~~sh
mise exec -- pnpm verify:m4
mise exec -- pnpm exec node scripts/verify-m4-web.mjs interactions
~~~

The [benchmark](scripts/verify-m4.mjs) runs ten rounds of three [profiles](scripts/profiles.mjs). Four anonymous trial sessions per profile carry the family bag and six-score history across the three-per-hour boundary. Time starts at dispatch to a warm prover. The report includes setup time separately. Failures count as infinite latency. Each accepted attack is independently parsed, solved, replayed, hashed and rescored locally.

| Local measurement | Result |
| --- | --- |
| Personal proofs in at most three attempts | 29/30 across all six families, 28 on draft one |
| Median and p90 from dispatch | 4.840 s and 7.653 s |
| Median and p90 adding measured setup | 11.899 s and 16.157 s |
| Mean favorite-quadrant danger and normalized cosine lift | 2.133× and 1.300× over the twelve-seed baselines |
| False witnesses, idle clears, dual spirals | 0 each |
| Maximum idle hit, live shots, compressed river | Tick 67, 419 shots, 108,660 bytes |
| Backend lease use and observed peak | 1,110 vCPU-seconds, 6 vCPU |

The [first cohort](artifacts/m4_first_cohort.json) achieved 28/30 and missed the 1.5× quadrant target at 1.476×. We tightened the cadence and pressure guidance, then ran [30 new trials](artifacts/m4_architect.json) against the same gates. Trial 22 timed out. The [contact sheet](artifacts/m4_architect_30.png) marks that empty cell and separately shows the successful repair drill. No library result contributes to these figures. Each trial’s top-level `peakFrame` is the independently measured peak. The original nested delivery field called `attack.peakFrame` recorded the narrowest tick and is now named `narrowestFrame` in the API.

The [drills](artifacts/m4_drills.json) deliberately requested an opening collision. Daytona rejected the first draft at tick zero and proved the replacement. A disconnected model transport triggered library selection at 20.014 s. A held proof arrived at 20.367 s and filled the next slot. The fourth request and the exhausted token allowance both returned library scores. Chrome also [cleared a generated attack](artifacts/m4_interactions.json), shared it, revoked the link and requested another score without interrupting active play. A [manual invocation of the nightly workflow](artifacts/m4_evolution.json) used only `evolve0` and left one child awaiting review. The feature is disabled again. See [synthesis](artifacts/m4_synthesis.png), the [new lemma](artifacts/m4_personal_lemma.png), [Chrome session](artifacts/m4_web.json) and [inventory](artifacts/m4_inventory.json).

## One-command cloud deploy

Public hosting and live native Anthropic access are pending. The [adapter tests](scripts/architect.test.mjs) inspect both request formats with a local transport. The live measurements above use LiteLLM. Confirm model access with the production account before relying on the requested model name.

Use a clean release checkout with the pinned dependencies installed. Stop the local backend and confirm zero machines before moving the same Daytona account. Choose a Convex production deployment and an existing static Vercel project, install and log in to the Vercel CLI, and inject these values into the release environment with a secret manager. Keep the same unique owner across redeployments. The release script defaults to the CPU allowance shown below. Set an explicit value to override it and choose the token allowance for your account.

~~~dotenv
CONVEX_DEPLOY_KEY=<production-deploy-key>
VERCEL_ORG_ID=<team-id>
VERCEL_PROJECT_ID=<static-project-id>
DAYTONA_API_KEY=<daytona-key>
QED_OWNER=<persistent-random-uuid>
QED_CPU_CAP=54000
QED_TOKEN_CAP=550000
LLM_BASE_URL=https://api.anthropic.com/v1
LLM_API_KEY=<anthropic-key>
ARCHITECT_MODEL=claude-sonnet-5-5
~~~

~~~sh
mise exec -- pnpm release:cloud
~~~

The [release command](scripts/deploy-cloud.mjs) checks native model access, builds the runner, passes server settings to the selected deployment over stdin, and disables drills and nightly evolution. It runs the installed equivalent of `npx convex deploy --cmd "pnpm --filter @qed/web run build" --cmd-url-env-var-name VITE_CONVEX_URL`, then `npx convex run seed:install` with the same production key. Only the public backend URL belongs in the client. The final [Vercel deployment](https://vercel.com/docs/cli/deploy) serves `apps/web/dist` with a rewrite for `/r/:shareId`. See the [Convex CLI](https://docs.convex.dev/cli) and [hosting guide](https://docs.convex.dev/production/hosting/vercel).

Use `mise exec -- pnpm release:cloud --dry-run` for a local static build with a placeholder URL. It skips credential checks and publication. After real deployment, open a fresh browser, verify a first death, summon after the second, and open a shared replay in another session. Record the live URL and finish the human checks in [PLAN.md](PLAN.md) before submission.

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
