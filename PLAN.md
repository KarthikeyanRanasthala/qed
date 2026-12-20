# Q.E.D. · Engineering plan

A boss writes an attack. Before it can fire, it must show one route through all 1,200 ticks. On impact, the player sees both runs side by side.

**Current boundary, 20 December 2026 UTC** — M4 runs locally with anonymous Convex, US Daytona and Mastra through LiteLLM. Verified deaths drive a live personal score, a bounded proof and optional repair. The [release guide](README.md#one-command-cloud-deploy) covers native Anthropic, production seeding and Vercel. Public deployment, native model access and human evaluation are pending.

## Contract between milestones

| Owner | Input | Output and invariant |
| --- | --- | --- |
| `packages/qed-engine` (M1) | A bounded `Score` and recent scores, or a validated timeline | Pure ESM. No Node imports, network, host RNG or dynamic evaluation. Physics ticks at 60 Hz independently of presentation. |
| `apps/web` (M2) | Compiled events, exact witness, counts, QER2 visual mask, expected proof hash | First input starts a local seed. A worker replays the witness and reconstructs the exact grid from events. The render thread never waits on a network tick. |
| `convex` (M3) | Authenticated session, input log, verified results | Authoritative run state, aggregate counts, artifact references, jobs, deadlines, world feed and first clears. |
| `sandbox` (M3–M4) | Versioned engine, bounded draft or replay bytes | A deterministic certificate, a counterexample or an error. Only the owner action has credentials. |
| `convex/mastra` (M4) | Profile, assigned family, previous results | Code, tool calls and measurable scores. The engine decides survival. |

### Proof and transport, implemented

- Coordinates are logical pixels in a 384 × 448 arena. Tick 0 starts at (194, 386), radius 3. The player can move at most 4 px per tick. Events use integer birth ticks, exclusive lifetimes, lookup-table degrees and closed-form displacement. The cap is 6,000 emitted and 800 alive. Collision includes tangency on discrete ticks.
- The 96 × 112 grid uses centers at `(4u + 2, 4v + 2)`. Exclude the outermost row and column on each side. Inflate each live bullet by 7 px. Store three 32-bit words per row. For each tick in reverse, intersect safety with stay, left, right, up or down from the next viable set. The last set equals last-tick safety. Three words per row × 112 × 1,200 × 4 gives 1,612,800 bytes for the exact kernel.
- Trace a witness from spawn with 24 ticks of lookahead. Prefer a six-cell inset when possible. Replay the witness against float positions, bounds, speed and exact radii. `PROVEN` establishes existence under these tick rules. `no-path` means a conservative grid search failed. Show the first empty forward frontier and the previous bounds. Avoid predicting unavoidable death. A stationary player must collide by tick 360 inclusive. The optional `allowIdle` escape hatch stays out of publication.
- `proofHash` covers canonical event tuples, witness, counts, narrowest horizontal run, danger features, peak, idle hit, float verification and little-endian exact words. Use `QED1` as the engine contract. Version any incompatible change. A proof hash identifies content. A server still has to verify the artifact's origin.
- `QER2` stores the even ticks only. An 8 px tile lights when at least three of its four grid cells are viable. Pack 48 × 56 bits per frame, XOR with the preceding frame, byte-RLE, then gzip. Reject a file larger than 150,000 bytes. The seed range measured on Node 24.17.0 is **57,976–122,393 bytes**. Keep compressed bytes binary in storage. The limit applies to this visual river alone. Display counts and route warnings always use the full proof.
- Serve events, counts + witness, and visual mask as separate immutable objects keyed by version and hash. Recheck the digest before trusting a reconstructed proof. Keep a previous known-good seed on decode or version failure. Disable certification UI until validation completes. Use `canJoin` only after a collision check on the current float position. A reachable viable center one tick ahead certifies a suffix.

## M2 · Three.js WebGL2 arena

**Choose Three.js 0.187.0**, one WebGL2 context, orthographic play plane, real 3D geometry for the monolith and shots. Its instancing and [UnrealBloomPass](https://threejs.org/docs/pages/UnrealBloomPass.html) give control of silhouettes, highlights and depth while gameplay remains in arena coordinates. Use Vite, TypeScript, a small React shell for the paper and HUD, and an imperative scene controller. Keep render state out of React.

### Composition and render passes

1. On desktop allocate roughly two thirds to the ink arena and one third to a cream typeset proof. Fit the 6∶7 arena without stretching. On mobile put the paper below the arena, with a compact strip visible during play. Transform pointer positions through the letterbox and invert the camera once. Reserve a shallow proscenium above y = 0 for the boss so no hazard vanishes behind its mesh.
2. A requestAnimationFrame accumulator consumes whole 1/60 s ticks. Only interpolate presentation. Pause on tab hide, loss of focus or context loss. Resume from the recorded tick with a fresh clock. Capture each input once per tick. WASD/arrows, pointer drag, Shift focus at 1.7 px/tick and R to retry work before any server connects.
3. Render the distant field, river surface and obsidian monolith to linear color. The monolith is a beveled, fractured prism with dark rough faces, a narrow rim and metallic flecks. UV-map an amber glyph atlas onto recessed faces. Pulse the matching `part` line on each volley. During synthesis separate the shards, rotate around their shared axis and illuminate real incoming text through the seams. A short, depth-faded additive light cone supplies the shafts. Keep this layer behind every gameplay shape.
4. Maintain four preallocated `InstancedMesh` batches. `crystal` is a rotating rose bipyramid, `needle` a tapered amber lance, `crescent` a beveled blade, `orb` a pulsing energy sphere. Use per-shot `color` overrides, `angle`, `spin`, birth and stable event index. Keep the opaque contact body at radius `r` with a bright edge. Elongation outside it uses translucent energy only. Draw velocity-aligned additive strips in one more batch. Cap trail length at 16 px and fade with age. Keep trails clear of the player core.
5. Draw emissive highlights to a half-resolution target with selective bloom. Start with strength 0.65, radius 0.35, threshold 1.1 in linear HDR. Enable tone mapping, composite, then output sRGB once. Render the player last with a separate unbloomed, antialiased 3 px bone-white core, dark keyline and 9 px halo shrinking to 6 in focus. Golden sparks fire once per bullet on entry to `0 < clearance ≤ 5`. Use a bounded particle pool.
6. Cap DPR at 2, reuse typed buffers and avoid per-shot scene nodes. On sustained frame misses lower bloom resolution, then trail samples and DPR. Preserve the core, river contour, shot geometry and tick rate. Without half-float support render an LDR emissive pass. On a missing WebGL2 device show explicit recovery instructions. Restore textures and buffers from CPU artifacts after context loss.

### River of Survival

The worker inflates QER2 into 600 R8 masks, then computes signed distances to the closest opposite cell on each side of the boundary. Pad outside the board as dry. Use two 1-D squared Euclidean distance transforms per dimension for inside/outside, retain signed distances in logical pixels, clamp to ±32 px, quantize to R8. Handle uniform frames explicitly. Upload just the two bracketing 48 × 56 textures, linear filtering, clamp-to-edge. Precompute a local width estimate from opposite banks. Advance the pair every second simulation tick.

The fragment shader interpolates signed distances in time and space. Set positive distance inside the river. Use `smoothstep(-w, w, d)` with `w = max(fwidth(d), 0.75)` for coverage and a thin exponential rim around zero. Derive the tangent from neighboring samples and advect two low-amplitude, differently scaled caustic waves along it. Their phase uses simulation time so freeze and scrub remain deterministic. Increase the cyan rim as local width falls below 24 px. Modulate luminance only, leaving the zero contour fixed. Cap opacity behind the player and keep a high-contrast outline for thin channels. A missing 8 px sample can hide a viable 4 px route. Draw the witness independently from exact coordinates, including through such pinches.

### Impact, proof sheet and sound

- On the first hit record the tick, input prefix and live state. Freeze for **80 ms**, spawn a radial refraction ring with seeded angular glass facets, then ease through 0.25× motion and a 1.12× zoom toward contact over 420 ms. Reduced motion uses a brief fade. R always interrupts. Use two scissored viewports and separate world cursors under **THERE WAS A WAY.** The left freezes at the actual collision, the right continues the witness. Render a cyan ribbon with distance-spaced speed chevrons. Support 1×, 2×, pause, seek and a 24-tick Follow mode.
- Paper is `#F4EFE3` with Latin Modern or KaTeX serif math, real selectable text and restrained red ink. Set a numbered lemma, quantified survival statement, exact margin, narrowest horizontal run at the witness and elapsed computation time if measured. Animate a physical **∎ Q.E.D.** stamp with slight rotation, ink texture and spring recoil only after successful replay. Show seed or library provenance explicitly.
- Tokenize escaped code as text nodes. Display real partial source, then a line diff of consecutive drafts with minus/plus glyphs and red/green ink. Link the counterexample tick to the strip. The 4 × 4 heatmap exposes occupancy percentages and keyboard labels. Plot the 1,200 exact counts as an accessible SVG range control. Scrubbing seeks world, witness and active line together. Label a slowed proof animation as a replay of computed counts. Separate globally viable counts from the forward failure frame at spawn.
- WebAudio starts silent. A single speaker button creates/resumes the context, toggles a ramped master gain and updates `aria-pressed`. Map floor(angle / 72) to pentatonic semitones [0, 2, 4, 7, 9] per part and birth tick. One chime per volley, 12 voices maximum. Use a short filtered noise crackle on graze, a descending 92→34 Hz sine on impact and two decaying inharmonic bell partials on stamp. Cancel scheduled voices on pause, seek, mute and retry. Use a compressor and short gain ramps to avoid clicks.


## M3 · Convex and the replay referee

### Local workflow verified on macOS arm64

On 2026-12-17 UTC I used the pinned Node runtime and a separate empty project, an isolated home, no deployment environment variables, no login and `convex@1.52.0`. The CLI rejected `dev --local` as deprecated. The following commands booted backend `precompiled-2026-12-17-eff3605` on loopback port 3210. No Docker service was needed.

~~~sh
# From a scratch directory using the repository's mise toolchain
npm init -y
npm install --no-fund --no-audit convex@1.52.0 typescript@5.9.3
CONVEX_AGENT_MODE=anonymous npx convex dev --once --typecheck disable
~~~

In that experiment a temporary mutation inserted a synthetic row, then `dev --once --run smoke:read` returned 1 on the next boot. Both commands used anonymous mode. I registered the four packages below, copied the built engine into this temporary project and ran a single default-runtime action computing the twelve proof hashes. All twelve matched [the golden file](packages/qed-engine/test/proofs.json). This checked component installation and engine interoperability. The experiment did not test application behavior or a cloud deployment.

The repository now pins all four components, the Convex client and the Daytona SDK. Build the runner before syncing. The CLI keeps credentials and local state in the ignored `.env.local` and `.convex/local` paths. The game maps the local public URL in development. See [the live workflow](README.md#live-referee) for the credential helper, spend cap and account isolation requirements.

~~~sh
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm runner
CONVEX_AGENT_MODE=anonymous mise exec -- npx convex dev --typecheck enable
~~~

For cloud, omit anonymous mode, authenticate and link a project once with `npx convex login` and configure production secrets in the target deployment. CI can instead supply a scoped production deploy key. Use **`npx convex deploy`** for the backend release. Separately build the web client against its public deployment URL, seed the new deployment and run the end-to-end gate before sharing it. Local rows, storage and secrets do not move automatically. See [Convex local deployments](https://docs.convex.dev/cli/local-deployments) and [CLI](https://docs.convex.dev/cli).

### Schema contract for `convex/schema.ts`

Use `defineSchema` with `defineTable` validators. In this notation `s`, `n` and `b` are `v.string()`, `v.float64()` and `v.boolean()`. `id(T)` means `v.id("T")`, `file` is `v.id("_storage")`, `?` means `v.optional`, arrays use `v.array`, objects use `v.object` and quoted alternatives are literal unions. Times are UTC milliseconds, frame numbers are zero-based integers, and day is UTC YYYY-MM-DD. Validate exact lengths, finite ranges, allowed transitions and integer fields again in mutations. Implicit `_id` and `_creationTime` omitted.

~~~text
family = "rose" | "curtain" | "fan" | "lattice" | "orbital" | "vortex"
vector = n[24]
proof = {frames:n, marginPx:n, closest:n, narrowest:n, narrowestFrame:n,
         peak:n, idleHit:n, riverBytes:n, elapsedMs:n}
failure = {reason:"no-path"|"idle"|"trivial-escape"|"syntax"|"budget"|"diversity"|"payload"|"replay"|"timeout",
           frame?:n, lastCount?:n, lastBounds?:n[4], detail:s}

players {sessionHash:s, handle:s, fingerprint:vector, samples:n, deaths:n,
         recent:id(attacks)[], current?:id(attacks), next?:id(attacks),
         bag?:family[], assigned?:family[], owner?:id(owners)}
  by_session(sessionHash)

attacks {number:n, title:s, family:family, motif:s, author:"seed"|"architect"|"evolve",
         owner?:id(players), parents:id(attacks)[], code:s, codeHash:s, version:s,
         proofHash:s, proof:proof, timeline:file, witness:file, counts:file, river:file,
         dangerVec:vector, matchVec:vector, status:"proven"|"review"|"legendary"|"retired"}
  by_number(number), by_hash(proofHash), by_code(codeHash), by_status(status)
  vector by_danger(vectorField=matchVec, dimensions=24, filterFields=[status,family])

runs {player:id(players), attack:id(attacks), nonce:s, version:s, proofHash:s,
      inputs:bytes|file, inputsHash:s, claimedFrames:n, claimedClear:b, verified:"pending"|"ok"|"failed",
      survivedFrames?:n, cleared?:b, verifiedAt?:n, failure?:s, shareId?:s}
  by_nonce(player,nonce), by_attack(attack,verified), by_player(player),
  by_verified(verified,verifiedAt), by_share(shareId)

firstClears {attack:id(attacks), player:id(players), run:id(runs), at:n}
  by_attack(attack)

owners {player:id(players), day:s, workId?:s, commission?:id(commissions), reserved:n,
        expires:n, ready?:n, done?:b, lease?:id(sandboxes), generation?:n}
  by_player(player), by_done(done), by_idle(commission,done,expires)

commissions {owner?:id(owners), player:id(players), nonce:s, family:family, profile:vector, draftCount:n,
             status:"queued"|"writing"|"proving"|"ready"|"library"|"failed",
             deadline:n, dispatched?:n, selected?:id(attacks), late?:id(attacks), lease?:id(sandboxes),
             history?:id(attacks)[], finished?:n, reason?:s, fallbackAt?:n, searched?:b}
  by_nonce(player,nonce), by_player(player), by_status(status,deadline)

drafts {commission:id(commissions), ordinal:n, streamId:s, nextChunk:n, firstChunk?:n, code:s,
        status:"writing"|"proving"|"proven"|"rejected"|"error", failure?:failure,
        counts?:file, countBytes?:bytes, elapsedMs?:n, targeting?:n, baseline?:n,
        lift?:n, quadrant?:n, quadrantLift?:n, novelty?:n, proofHash?:s}
  by_commission(commission,ordinal)

sandboxes {slot:"prove0"|"prove1"|"prove2"|"prove3"|"prove4"|"prove5"|"verify0"|"evolve0", cpu:n, generation:n,
           state:"free"|"creating"|"warm"|"leased"|"deleting"|"quarantined",
           name?:s, remoteId?:s, job?:s, expires?:n, lastUsed:n}
  by_slot(slot), by_expiry(state,expires)

budget {day:s, commissions:n, tokensReserved:n, tokensUsed:n, cpuSeconds:n, cpuReserved:n}
  by_day(day)
sequences {key:"lemma", next:n}
  by_key(key)
~~~

Only verified attacks enter `attacks`. Stage temporary uploads against a draft and promote them transactionally after checks. Discard unreferenced files after a grace period. Use a random 256-bit anonymous capability held locally and hash it server-side. Enforce session ownership in every user-facing handler, omit private data from feed queries and use opaque, revocable share IDs. Validate run size and ownership before upload, bind storage metadata to the session and keep share links opt-in. Never trust client-supplied metrics.

### Components, queries and transactions

The tested registration shape for `convex/convex.config.ts` is below. M3 uses the same component names.

~~~ts
import { defineApp } from "convex/server"
import workpool from "@convex-dev/workpool/convex.config.js"
import limiter from "@convex-dev/rate-limiter/convex.config.js"
import aggregate from "@convex-dev/aggregate/convex.config.js"
import streams from "@convex-dev/persistent-text-streaming/convex.config.js"

const app = defineApp()
app.use(workpool, { name: "proverPool" })
app.use(workpool, { name: "verifyPool" })
app.use(limiter)
app.use(aggregate)
app.use(streams)
export default app
~~~

- Instantiate `Workpool` clients at parallelism 6 and 1. Enqueue owner actions transactionally. Disable automatic retries on billable work, use idempotency keys and handle success, failure and cancellation in `onComplete`. Record real results in tables. An enqueue call returns a work ID.
- Each player has a 12-token commission bucket that refills by one every five minutes. The global limit and ledger allow 600 commissions per UTC day. Check both limits before charging either and show the later retry time on denial. Limit speculative warming to one idle reservation across the pool for an eligible player. Reserve the worst case token and CPU budget before provisioning. When a spend cap is unset or exhausted, use library mode. Set caps from measured rates in deployment config.
- Use `TableAggregate` partitioned by attack, with a key of [cleared, survivedFrames] over verified runs. On a verified death, transactionally schedule an idempotent insertion to avoid replaying physics under ranking contention. On a clear, insert on the transition to `ok`. Display the top five on the Proof Sheet. Query count by prefix for kills and clears, reverse order for survival rankings. `firstClears.by_attack` is read and inserted in the same mutation as the verified-clear transition. An index alone does not impose uniqueness. Race two clears and replay both callbacks to test it.
- Create one `PersistentTextStreaming.createStream` per draft. The scheduled Node action batches tool argument deltas by newline or 100 ms. An internal mutation checks `nextChunk` and stream ownership before `ctx.runMutation(components.persistentTextStreaming.lib.addChunk, {streamId, text, final})`, atomically advancing the cursor. Mark timeout/error explicitly. Pin this component-level API and test it on upgrade. Subscribe via `getStreamBody`. A disconnected reader can resume without triggering generation again.
- `boss.current`, `lemma.paper`, `commission.view` and `feed.recent` use reactive queries with bounded results. On death, submit a single run. A verified replay updates the heatmap using sample-weighted means and advances death counts. Unlock manual dispatch after the first verified death and dispatch automatically after each second death. Rate-limit denials create no rows or timers. Schedule `fallbackIfLate` at +20 s and reserve the selection with an atomic check, including a version and deadline check. Run the [vector search](https://docs.convex.dev/search/vector-search) in an action and revalidate each result inside the selecting mutation. Search `proven` and `legendary` candidates using `matchVector(profile)`, then filter recent motifs, re-rank and tie-break by lemma number. The client always has a bundled seed if the backend is offline. Late success can fill `next` once. It cannot change a run in progress.


### Daytona pool and verifier

Use `@daytonaio/sdk@0.242.0` in Node actions, US target. Pin a Linux snapshot by digest with Node 24.17.0, the built engine, a restricted parser and a fixed runner. Audit the snapshot inventory and CPU sizes before enabling traffic. No credentials in snapshots, files, worker environments or arguments. Keep the Daytona key exclusively in backend secrets. Set `networkBlockAll: true`, ephemeral lifetime and a three-minute auto-stop. Check actual target, isolation and CPU on arrival.

| Slots | vCPU | Scope |
| --- | ---: | --- |
| prove0–5 | 6 × 1 | One player per sandbox and up to three drafts within a commission |
| verify0 | 1 × 2 | Fresh sandbox for trusted-engine verification of claimed clears |
| evolve0 | 1 × 1 | At most one optional nightly batch, disabled during interactive saturation |
| Peak | **9** | Includes creation, warming and deletion in progress |

1. Precreate the eight fixed slot documents, with zero physical sandboxes. On first qualifying play, opportunistically enqueue one idle prover owner with a 25 s warm wait. The next interactive commission may claim it atomically. Only an owner can hold or close its reservation. In one mutation check the unique slot, generation, aggregate CPU in every non-free state, usage outside the pool and daily budget. Quarantine an ambiguous creation in its own slot and continue to charge its CPU. Refuse admission if inventory is stale, unaccounted for or the total would exceed nine. Coordinate every deployment through a single quota owner. Keep local live access disabled while production holds the account.
2. The owner reserves a unique name and generation before `daytona.create`. Mark warm only after checking the snapshot, SDK version and isolation. A mutation binds the commission to the owner. Stream the first draft while creating the sandbox. Only a bound, generation-matched lease can prove or publish a draft. Each attempt uses a fresh process and work directory. Expire unused reservations. During saturation, schedule a vector match immediately and preserve the queued personal commission. Start its separate 25 s proof window on dispatch. Expire undispatched requests after 125 s. No perpetual warm allocation.
3. Use SDK file upload/download, constant executable paths and fixed command strings. Enforce a 2 s CPU budget for interpreting an 8 KiB draft, 100,000 AST evaluation steps, 30,000 scheduling steps, 32 MiB worker heap and a separate wall timeout. A parent runner validates the emitted score, compiles it, solves it, replays it and writes bounded binary artifacts. The owner checks schema, sizes, hashes and independent replay before promotion. Failure includes sanitized diagnostics. Never forward environment data or stack dumps.
4. **Always delete in `finally`** around creation through completion, including cancellation, timeout and early return. Mark deleting and call [`daytona.delete(box, 60, true)`](https://www.daytona.io/docs/en/typescript-sdk/daytona/). If creation timed out, reconcile by unique name. Treat a missing delete acknowledgement as quarantined. Release CPU only after confirmed destruction. A minute reaper reconciles expired owned labels against the full paginated inventory, retries deletion and alerts on unresolved leaks. Never remove unrelated resources. Record reserved vs. actual CPU-seconds. Test zero residual inventory after both success and forced interruption.
5. For a replay, trust only the database's attack/version/hash. The client encodes a fixed header, nonce and RLE input runs (`u16 ticks, i16 dx, i16 dy, u8 focus` in little endian, deltas in sixteenths of a pixel). Quantize before calling `move` in both runtimes. Validate allowed flags, nonzero run lengths, axes in ±64, ≤1,199 movement ticks, exact byte length, at most 16 KiB and no trailing data. Start at tick 0, advance at 4 or 1.7 px/tick, check every collision and reconstruct samples. Convex replays a death inline from the server-certified score. The log must stop at the first hit. Keep the bytes private on the run. Send only claimed clears to Daytona. A clear requires all 1,200 frames and a successful exact `replay`. Reject a claim mismatch, wrong hash, duplicate nonce with different bytes or unsupported version. Store verified outcome and fingerprint in an idempotent mutation. Only accepted, complete clears may receive the first-clear engraving. Verification establishes a legal input sequence, without inferring human authorship from a replay.

## M4 · Mastra Architect

**Provider contract.** Use `@mastra/core@1.90.0` in the Node action with one `Agent` and a schema-bound [`prove` tool](https://mastra.ai/docs/agents/tools). In development `LLM_BASE_URL` defaults to `http://127.0.0.1:4000/v1`, `ARCHITECT_MODEL` to `anthropic/claude-sonnet-5-5`. Inject `LLM_API_KEY` server-side. The local adapter uses OpenAI-compatible chat and low reasoning effort. For the exact endpoint `https://api.anthropic.com/v1` select [the native Anthropic adapter](https://ai-sdk.dev/providers/ai-sdk-providers/anthropic), strip the leading provider prefix and use the model's supported low-effort option. Reject other endpoints unless explicitly configured by an operator. The endpoint is the only routing switch once each environment has a suitable credential and model access. Verify the production model identifier at preflight. A local proxy key alone grants no provider access. A cloud action cannot reach a developer loopback proxy.

**Composition.** Allocate a shuffled bag of six families per player using verified recent attacks, with one of each before repeating. Avoid the previous two families across bag boundaries. Supply an ordered brief with raw occupancy percentages, habits, hot quadrant, legal primitives, two contrasting examples, recent signatures and the required moving opening. The first named primitive below must contribute 25–95% of all emitted shots. Require at least one other primitive. Use engine defaults for shape/voice and send the family's style hint.

| Family | Allowed primitives, primary first | Visual direction | Seeds |
| --- | --- | --- | --- |
| rose | petal, ring, fan | Faceted flowers, mirrored lobes and contrasting halos | Wild Rose, Butterfly Lemma |
| curtain | curtain, rain, cross | Sliding windows and opposed side shutters | Sliding Doors, Tidal Lock |
| fan | fan, rain, ring | Pendular sweeps or two alternating quills | Pendulum, Counterpoint |
| lattice | cross, curtain, ring | Woven diagonal knots and mirrored anchors | Four Corners, Jacquard |
| orbital | orbit, ring, fan | Orbiting foci and crescent arcs | Epicycles, Eclipse |
| vortex | spiral, ring, rain | One turning core and a separate pulse | The Golden Mean, Event Horizon |

**Tool loop.** Ask for exactly one call per attempt with `{source: string}`. Stream the decoded source argument incrementally, preserving whitespace, without displaying reasoning or untrusted markup. The sandbox parses a restricted JavaScript score builder that may emit static part records, bounded arithmetic and oscillators. An allowlisted AST interpreter produces a `Score`. No dynamic imports, host access, arbitrary evaluation or callbacks into the server. The server supplies the family, player profile and up to 32 recent titles. The model chooses shot geometry and rhythm. Check the title against recent publications, including simple plural variants, in the publish transaction. The browser receives escaped text for display and compiled data to play. M1 includes the typed data compiler. The hostile-source interpreter belongs to M4.

1. Reject family mismatch, more than one spiral, a rapid rotating ring acting as a second spiral, or a repeated sorted primitive multiset among the last six scores. Check both before work and at publish to cover races.
2. Run `compile → solve → replay → proofHash → gzipRiver`. The policy gates include the tick-360 idle rule, eight held directions and 20 cardinal taps (12, 24, 36, 44 and 60 ticks) followed by idle, a drag to center followed by idle, actual witness clearance and the 150,000-byte limit. On a failure return exact reason, tick and last reachable bounds where available. For idle failure, ask for an earlier crossing of START. For an empty frontier, open a gap at the last surviving band. For excess payload, simplify background noise. A false witness is an engine incident. Quarantine and fall back immediately.
3. Record real rejected source, failing counts and a source diff with the next complete draft. Supply one unused call list when a recent combination could recur. Return the emitted multiset on a collision and pass the exact unused choices to the next Agent step. Stop on first accepted proof, three attempts or a 25 s hard deadline. For an unsaturated pool, at 20 s install `LIBRARY` once if no proof has arrived. A valid result during the last five seconds waits for the next round. No fabricated rejection or claim of a personal attack on fallback.
4. At 03:00 UTC an optional evolution workflow may propose up to ten children of proven parents under the same gates and budget. Give interactive work priority. Promote only after human review of novel silhouettes and successful verification. Recompute aggregates hourly and retire a lemma only after 200 verified runs and a kill rate below 5%, preserving its replay version.

### Scorers

- `fingerprint` returns 16 row-major occupancy fractions and eight overlapping rates. The rates track stillness under 0.5 px/tick, focus, sprint at least 3 px/tick, dominant horizontal and vertical motion, reversal, distance under 32 px to an edge, and time in the upper half. `dangerVec` starts with the exact fraction of inflated cell-ticks covered per region before clipping the walls. The last eight entries estimate exposure along matching 12-tick reference motions over 64 anchors every 12 ticks. They measure pressure and never enter the proof.
- The targeting scorer uses `matchVector` to normalize the spatial and behavioral blocks to norms 1 and 0.5 respectively. `targetingLift` divides the candidate cosine by the mean cosine against all twelve seeds for the same profile. Report a null lift for zero baseline. Keep a second, separate statistic for the spike comparison, the ratio of mean raw danger in the player's highest-occupancy 2 × 2 quadrant to the seed mean for that quadrant. Break ties in row-major order. Report both scores and require cosine lift above 1.0 for personal acceptance. The 1.5× cohort gate below applies to the quadrant metric.
- The novelty scorer rejects an existing proof hash and scores each candidate against the last six played patterns. For each pair compute 0.4 × multiset Jaccard distance on primitives + 0.4 × mean binary Jaccard distance on inflated hazard masks at ticks 240, 480, 720 and 960 + 0.2 × absolute difference in peak live count divided by 800. Treat two empty sets as identical. Use the minimum distance, or 1 with no history. Start with an acceptance floor of 0.20, evaluate against contact sheets and version any threshold change. Neither score can override a proof failure.

## Milestone gates

- [x] **M1 · Foundation.** Public workspace, byte-identical skill copies, locked clean install, strict TypeScript ESM, 30 tests on Node 24 and 26, independent scalar comparison of 12,902,400 bits, 12/12 proven hashes, no false witnesses, no idle clears and all QER2 payloads within budget. Anonymous Convex boot, persistence, component registration and isolated engine parity verified outside the repo.
- [x] **M2 · Playable art direction.** Ship the local twelve-lemma game, proof paper, controls, river, replay and audio. Snapshot each lemma at four fixed ticks, inspect at desktop, touch and 2× DPR. Require readable shape and player contrast at peak load. Target steady 60 fps with p95 frame time ≤16.7 ms on the reference hardware, measured over three complete runs after warm-up. Exercise shader compilation and context recovery in Chrome headless with WebGL2. Record GPU and browser versions. Check muted launch, keyboard navigation, reduced motion, retry during freeze and witness scrubbing. Replay 20 input fixtures identically in Chrome, Firefox and WebKit. [Measured on Apple M4 Pro](apps/web/artifacts/m2_verify.json) with Chrome 159.0.8154.113 at 1440 × 900, all three keyboard clears ran at 60.002 fps and 16.670 ms p95 using a 0.005 ms clock. See the [peak contact sheet](apps/web/artifacts/lemmas_12.png) and [verification instructions](README.md#test-and-verify).
- [x] **M3 · Convex and the replay referee.** Register and exercise all four components, seed storage idempotently, test two reactive clients, reconnects, transactional first-clear races, malformed logs and replay parity. Match 12/12 sandbox hashes, warm proof p95 ≤1.5 s including execution, peak ≤9 vCPU, zero orphaned sandboxes and zero forged clears. Measure resource costs before setting spend caps. [Three batches](artifacts/m3_verify.json) matched all twelve hashes with 988.21 ms nearest-rank warm p95 across 36 remote calls. The [launch checks](artifacts/launch.json) verified 17 simultaneous deaths in 34.9–110.9 ms and twelve vector results for each profile with evolution disabled. The [initial twelve-call check](artifacts/m3_preflight.json) missed the target with a 1,701.60 ms outlier. Two racing clears and two redelivered callbacks produced one engraving. Three invalid submissions produced zero. The backend gate consumed 263 measured lease vCPU-seconds with peak 2. The [inventory](artifacts/m3_inventory.json) was empty after the forced error and [browser checks](artifacts/m3_web.json).
- [x] **M4 · Personal boss and release preparation.** [30 live commissions](artifacts/m4_architect.json) covered three profiles. The Architect proved 28 of 30 attacks within three drafts, all in under 20 seconds. Warm median was 8.951 s and p90 was 15.095 s. The targets are ≥27/30 proofs, p50 ≤15 s and p90 <20 s. Both misses count as infinite latency. There were 28 unique titles, 8 successful repairs and no library substitutions. Mean favorite-quadrant lift was 1.762× against 1.5×. All six families passed with zero false witnesses, idle clears, dual spirals or [held and tap escapes](artifacts/launch_routes.json). In the [17 simultaneous summons](artifacts/summon_burst.json), 11 players received vector matches while queued. The slowest of those clients saw a playable score after 1.034 s on loopback. 17 personal scores eventually proved, including 11 saved for queued players. 14 drafts delivered source before the sandbox reported ready. Peak use was 7 vCPU. All eight slots were free after confirmed deletion. See the [previous failures and tuning notes](README.md#what-changed-for-center-weavers). [Drills](artifacts/m4_drills.json) covered counterexample repair, outage, a late proof, rate limit and budget fallback. [Chrome](artifacts/m4_web.json) resumed a live draft and played it. [Additional checks](artifacts/m4_interactions.json) verified a full personal clear, sharing, revocation and manual requests. The [gallery image](artifacts/gallery_hero.png) is under 5 MB. See [inventory](artifacts/m4_inventory.json) and [partner evidence](hackathon.md).
- [ ] **Public release and human checks.** Obtain blind ratings for at least ten screenshot-worthy patterns on the [sheet](artifacts/m4_architect_30.png). Observe five novice players and check whether at least four recognize the witness. Confirm native model access, deploy, verify the public URL, seed-only cold start and replay links, then update the release evidence. The local test suite and deployment dry run leave these checks open.
