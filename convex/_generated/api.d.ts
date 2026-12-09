/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as accessTokens from "../accessTokens.js";
import type * as explore from "../explore.js";
import type * as households from "../households.js";
import type * as http from "../http.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_dates from "../lib/dates.js";
import type * as lib_functions from "../lib/functions.js";
import type * as lib_ingredientLine from "../lib/ingredientLine.js";
import type * as lib_ingredientNames from "../lib/ingredientNames.js";
import type * as lib_lists from "../lib/lists.js";
import type * as lib_mcp from "../lib/mcp.js";
import type * as lib_oauth from "../lib/oauth.js";
import type * as lib_optional from "../lib/optional.js";
import type * as lib_rateLimits from "../lib/rateLimits.js";
import type * as lib_recipeImport from "../lib/recipeImport.js";
import type * as lib_seed from "../lib/seed.js";
import type * as lib_sharing from "../lib/sharing.js";
import type * as lib_shops from "../lib/shops.js";
import type * as lib_svix from "../lib/svix.js";
import type * as lib_tokens from "../lib/tokens.js";
import type * as lib_units from "../lib/units.js";
import type * as lib_validation from "../lib/validation.js";
import type * as links from "../links.js";
import type * as lists from "../lists.js";
import type * as mcp from "../mcp.js";
import type * as migrations from "../migrations.js";
import type * as plans from "../plans.js";
import type * as recipeImport from "../recipeImport.js";
import type * as recipes from "../recipes.js";
import type * as shops from "../shops.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  accessTokens: typeof accessTokens;
  explore: typeof explore;
  households: typeof households;
  http: typeof http;
  "lib/auth": typeof lib_auth;
  "lib/dates": typeof lib_dates;
  "lib/functions": typeof lib_functions;
  "lib/ingredientLine": typeof lib_ingredientLine;
  "lib/ingredientNames": typeof lib_ingredientNames;
  "lib/lists": typeof lib_lists;
  "lib/mcp": typeof lib_mcp;
  "lib/oauth": typeof lib_oauth;
  "lib/optional": typeof lib_optional;
  "lib/rateLimits": typeof lib_rateLimits;
  "lib/recipeImport": typeof lib_recipeImport;
  "lib/seed": typeof lib_seed;
  "lib/sharing": typeof lib_sharing;
  "lib/shops": typeof lib_shops;
  "lib/svix": typeof lib_svix;
  "lib/tokens": typeof lib_tokens;
  "lib/units": typeof lib_units;
  "lib/validation": typeof lib_validation;
  links: typeof links;
  lists: typeof lists;
  mcp: typeof mcp;
  migrations: typeof migrations;
  plans: typeof plans;
  recipeImport: typeof recipeImport;
  recipes: typeof recipes;
  shops: typeof shops;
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
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
