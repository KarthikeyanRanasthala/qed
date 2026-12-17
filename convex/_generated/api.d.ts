/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as attacks from "../attacks.js";
import type * as boss from "../boss.js";
import type * as capacity from "../capacity.js";
import type * as commission from "../commission.js";
import type * as components_ from "../components.js";
import type * as crons from "../crons.js";
import type * as daytona from "../daytona.js";
import type * as evolution from "../evolution.js";
import type * as feed from "../feed.js";
import type * as lemma from "../lemma.js";
import type * as library from "../library.js";
import type * as mastra_architect from "../mastra/architect.js";
import type * as mastra_bag from "../mastra/bag.js";
import type * as mastra_brief from "../mastra/brief.js";
import type * as mastra_evolve from "../mastra/evolve.js";
import type * as mastra_provider from "../mastra/provider.js";
import type * as mastra_scorers from "../mastra/scorers.js";
import type * as mastra_stream from "../mastra/stream.js";
import type * as mastra_tools_prove from "../mastra/tools/prove.js";
import type * as players from "../players.js";
import type * as runs from "../runs.js";
import type * as sandboxes from "../sandboxes.js";
import type * as seed from "../seed.js";
import type * as trials from "../trials.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  attacks: typeof attacks;
  boss: typeof boss;
  capacity: typeof capacity;
  commission: typeof commission;
  components: typeof components_;
  crons: typeof crons;
  daytona: typeof daytona;
  evolution: typeof evolution;
  feed: typeof feed;
  lemma: typeof lemma;
  library: typeof library;
  "mastra/architect": typeof mastra_architect;
  "mastra/bag": typeof mastra_bag;
  "mastra/brief": typeof mastra_brief;
  "mastra/evolve": typeof mastra_evolve;
  "mastra/provider": typeof mastra_provider;
  "mastra/scorers": typeof mastra_scorers;
  "mastra/stream": typeof mastra_stream;
  "mastra/tools/prove": typeof mastra_tools_prove;
  players: typeof players;
  runs: typeof runs;
  sandboxes: typeof sandboxes;
  seed: typeof seed;
  trials: typeof trials;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  proverPool: import("@convex-dev/workpool/_generated/component.js").ComponentApi<"proverPool">;
  verifyPool: import("@convex-dev/workpool/_generated/component.js").ComponentApi<"verifyPool">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
  aggregate: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"aggregate">;
  persistentTextStreaming: import("@convex-dev/persistent-text-streaming/_generated/component.js").ComponentApi<"persistentTextStreaming">;
};
