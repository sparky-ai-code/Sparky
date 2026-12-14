import { EnvironmentId } from "@sparky/contracts";
import {
  BearerConnectionCredential,
  BearerConnectionProfile,
  BearerConnectionRegistration,
  BearerConnectionTarget,
  ConnectionTransientError,
  RelayConnectionTarget,
  SshConnectionTarget,
} from "@sparky/client-runtime/connection";
import {
  EMPTY_CONNECTION_CATALOG_DOCUMENT,
  makeConnectionPauseWriter,
  registerConnectionInCatalog,
  removeConnectionFromCatalog,
} from "@sparky/client-runtime/platform";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { makeCatalogStore } from "./storage";

const bearer = new BearerConnectionTarget({
  environmentId: EnvironmentId.make("saved-bearer"),
  connectionId: "connection-1",
  label: "Desktop",
});

const original = registerConnectionInCatalog(
  {
    ...EMPTY_CONNECTION_CATALOG_DOCUMENT,
    targets: [
      new RelayConnectionTarget({ environmentId: EnvironmentId.make("relay"), label: "Relay" }),
      new SshConnectionTarget({
        environmentId: EnvironmentId.make("ssh"),
        label: "SSH",
        connectionId: "ssh-1",
      }),
    ],
  },
  new BearerConnectionRegistration({
    target: bearer,
    profile: new BearerConnectionProfile({
      environmentId: bearer.environmentId,
      connectionId: bearer.connectionId,
      label: bearer.label,
      httpBaseUrl: "https://example.test",
      wsBaseUrl: "wss://example.test",
    }),
    credential: new BearerConnectionCredential({ token: "test-credential" }),
  }),
);

function localCatalog() {
  let raw = JSON.stringify(original);
  return {
    read: Effect.sync(() => raw),
    write: (next: string) =>
      Effect.sync(() => {
        raw = next;
      }),
  };
}

describe("Saved connection pause", () => {
  it.effect(
    "round trips a pause through the v1 catalog without losing pairing or changing peers",
    () =>
      Effect.gen(function* () {
        const backend = localCatalog();
        const store = yield* makeCatalogStore(backend);
        const previous = yield* store.read;
        expect(previous.targets.every((target) => target.paused === undefined)).toBe(true);
        const paused = yield* makeConnectionPauseWriter(store)(bearer, true);
        const restored = yield* (yield* makeCatalogStore(backend)).read;
        expect(restored).toEqual({
          ...original,
          targets: [...original.targets.slice(0, 2), paused],
        });
        expect(restored.targets.filter((target) => target.paused)).toEqual([paused]);
      }),
  );

  it.effect("resumes only the requested route after two independent pauses", () =>
    Effect.gen(function* () {
      const backend = localCatalog();
      const store = yield* makeCatalogStore(backend);
      const [relay, ssh] = (yield* store.read).targets;
      const write = makeConnectionPauseWriter(store);
      const pausedRelay = yield* write(relay!, true);
      yield* write(ssh!, true);
      yield* write(pausedRelay, false);
      const restored = yield* (yield* makeCatalogStore(backend)).read;
      expect(
        restored.targets.filter((target) => target.paused).map((target) => target.environmentId),
      ).toEqual([ssh!.environmentId]);
      expect(restored.targets[0]?.paused).toBe(false);
    }),
  );

  it.effect("refuses a stale pause rather than resurrecting a forgotten connection", () =>
    Effect.gen(function* () {
      const store = yield* makeCatalogStore(localCatalog());
      yield* store.update((doc) => removeConnectionFromCatalog(doc, bearer));
      const error = yield* Effect.flip(makeConnectionPauseWriter(store)(bearer, true));
      expect(error.operation).toBe("set-connection-pause");
      expect(yield* store.read).toEqual(removeConnectionFromCatalog(original, bearer));
    }),
  );

  it.effect("does not publish or leak a failed local pause write", () =>
    Effect.gen(function* () {
      const store = yield* makeCatalogStore({
        read: localCatalog().read,
        write: () =>
          Effect.fail(
            new ConnectionTransientError({
              reason: "transport",
              detail: "Storage failure: sensitive details",
            }),
          ),
      });
      const error = yield* Effect.flip(makeConnectionPauseWriter(store)(bearer, true));
      expect(error.message).not.toContain("sensitive details");
      expect(yield* store.read).toEqual(original);
    }),
  );
});
