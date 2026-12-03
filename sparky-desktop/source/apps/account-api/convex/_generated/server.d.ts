/* eslint-disable */
/**
 * Generated server helper types. Matches the output of `convex codegen`.
 * @module
 */

import {
  ActionBuilder,
  HttpActionBuilder,
  MutationBuilder,
  QueryBuilder,
  GenericActionCtx,
  GenericMutationCtx,
  GenericQueryCtx,
  GenericDatabaseReader,
  GenericDatabaseWriter,
  InternalMutationBuilder,
  InternalQueryBuilder,
  InternalActionBuilder,
} from "convex/server";
import type { DataModel } from "./dataModel.js";

/** Context for queries: read-only database access. */
export type QueryCtx = GenericQueryCtx<DataModel>;
/** Context for mutations: read-write database access. */
export type MutationCtx = GenericMutationCtx<DataModel>;
/** Context for actions. */
export type ActionCtx = GenericActionCtx<DataModel>;
export type DatabaseReader = GenericDatabaseReader<DataModel>;
export type DatabaseWriter = GenericDatabaseWriter<DataModel>;

export declare const query: QueryBuilder<DataModel, "public">;
export declare const internalQuery: InternalQueryBuilder<DataModel>;
export declare const mutation: MutationBuilder<DataModel, "public">;
export declare const internalMutation: InternalMutationBuilder<DataModel>;
export declare const action: ActionBuilder<DataModel, "public">;
export declare const internalAction: InternalActionBuilder<DataModel>;
export declare const httpAction: HttpActionBuilder;
