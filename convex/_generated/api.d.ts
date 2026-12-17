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
import type * as feed from "../feed.js";
import type * as lemma from "../lemma.js";
import type * as library from "../library.js";
import type * as players from "../players.js";
import type * as runs from "../runs.js";
import type * as sandboxes from "../sandboxes.js";
import type * as seed from "../seed.js";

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
  feed: typeof feed;
  lemma: typeof lemma;
  library: typeof library;
  players: typeof players;
  runs: typeof runs;
  sandboxes: typeof sandboxes;
  seed: typeof seed;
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
