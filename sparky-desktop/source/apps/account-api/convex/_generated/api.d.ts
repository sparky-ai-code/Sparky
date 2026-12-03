/* eslint-disable */
/**
 * Generated `api` utility types. Matches the output of `convex codegen`.
 * @module
 */

import type * as accounts from "../accounts.js";
import type * as lib from "../lib.js";
import type * as teams from "../teams.js";

import type { ApiFromModules, FilterApi, FunctionReference } from "convex/server";

declare const fullApi: ApiFromModules<{
  accounts: typeof accounts;
  lib: typeof lib;
  teams: typeof teams;
}>;

/** A utility for referencing Convex functions in your app's public API. */
export declare const api: FilterApi<typeof fullApi, FunctionReference<any, "public">>;
export declare const internal: FilterApi<typeof fullApi, FunctionReference<any, "internal">>;

export declare const components: {};
