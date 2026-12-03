import type { GenericDatabaseReader, GenericDatabaseWriter } from "convex/server";
import { v } from "convex/values";

import type { DataModel } from "./_generated/dataModel.js";

export type Reader = { readonly db: GenericDatabaseReader<DataModel> };
export type Writer = { readonly db: GenericDatabaseWriter<DataModel> };

/** Every public function takes the same identity envelope from the worker. */
export const actorArgs = {
  workerSecret: v.string(),
  userId: v.string(),
  username: v.string(),
};

export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code: string;
      readonly message: string;
    };

/**
 * Expected failure. Thrown only BEFORE a function writes anything, so the
 * `attempt` wrapper can return it as data without leaving partial writes.
 */
export class Failure extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message?: string) {
    super(message ?? code);
    this.name = "Failure";
    this.status = status;
    this.code = code;
  }
}

/**
 * Returning (rather than throwing) keeps the error code and message intact for
 * the worker. Convex would otherwise flatten them into an opaque error string.
 */
export async function attempt<T>(run: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    if (error instanceof Failure) {
      return { ok: false, status: error.status, code: error.code, message: error.message };
    }
    throw error;
  }
}

/** Only the Sparky account worker holds this secret (a Convex env var + a worker secret). */
export function assertWorker(secret: string): void {
  const expected = process.env.WORKER_SHARED_SECRET;
  if (!expected || secret.length !== expected.length || secret !== expected) {
    throw new Error("Unauthorized: only the Sparky account worker can call this function.");
  }
}

export function iso(ms: number | null): string | null {
  return ms === null ? null : new Date(ms).toISOString();
}
