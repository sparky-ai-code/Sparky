import { scopeThreadRef, scopedThreadKey } from "@sparky/client-runtime/environment";
import { PrimaryConnectionTarget } from "@sparky/client-runtime/connection";
import type { EnvironmentCatalogState } from "@sparky/client-runtime/state/connections";
import type { EnvironmentThreadShell } from "@sparky/client-runtime/state/shell";
import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type ScopedThreadRef,
} from "@sparky/contracts";
import * as Option from "effect/Option";
import { Atom, AtomRegistry } from "effect/unstable/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";

import { createThreadTabShellsAtom } from "./threadTabShells";

const LOCAL = EnvironmentId.make("local");
const REMOTE = EnvironmentId.make("remote");
const localRef = scopeThreadRef(LOCAL, ThreadId.make("same-id"));
const remoteRef = scopeThreadRef(REMOTE, ThreadId.make("same-id"));
const otherRef = scopeThreadRef(LOCAL, ThreadId.make("other"));

function makeCatalog(...ids: EnvironmentId[]): EnvironmentCatalogState {
  return {
    isReady: true,
    entries: new Map(
      ids.map((environmentId) => [
        environmentId,
        {
          target: new PrimaryConnectionTarget({
            environmentId,
            label: environmentId,
            httpBaseUrl: "https://example.test",
            wsBaseUrl: "wss://example.test",
          }),
          profile: Option.none(),
        },
      ]),
    ),
  };
}

function makeShell(ref: ScopedThreadRef, title: string, hidden = false): EnvironmentThreadShell {
  return {
    id: ref.threadId,
    environmentId: ref.environmentId,
    projectId: ProjectId.make("test-project"),
    title,
    hidden,
    modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "test-model" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    latestTurn: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    archivedAt: null,
    session: null,
    latestUserMessageAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
  };
}

describe("open and recently closed thread tab shell subscriptions", () => {
  it("watches only the selected, environment-scoped refs and preserves identity on unrelated updates", () => {
    const registry = AtomRegistry.make();
    const catalog = Atom.make(makeCatalog(LOCAL, REMOTE));
    const shellFamily = Atom.family((_key: string) =>
      Atom.make<EnvironmentThreadShell | null>(null),
    );
    const shellForRef = vi.fn((ref: ScopedThreadRef) => shellFamily(scopedThreadKey(ref)));
    const local = makeShell(localRef, "Local");
    const remote = makeShell(remoteRef, "Remote");
    registry.set(shellFamily(scopedThreadKey(localRef)), local);
    registry.set(shellFamily(scopedThreadKey(remoteRef)), remote);

    const tabs = createThreadTabShellsAtom([localRef, remoteRef, localRef], catalog, shellForRef);
    const update = vi.fn();
    const initial = registry.get(tabs);
    let observed = initial;
    const stop = registry.subscribe(tabs, (value) => {
      if (value === observed) return;
      observed = value;
      update(value);
    });
    expect([...initial.values()]).toEqual([local, remote]);
    expect(shellForRef.mock.calls.flat()).toEqual([localRef, remoteRef]);

    registry.set(shellFamily(scopedThreadKey(otherRef)), makeShell(otherRef, "Background"));
    registry.set(catalog, makeCatalog(LOCAL, REMOTE));
    expect(registry.get(tabs)).toBe(initial);
    expect(update).not.toHaveBeenCalled();

    const renamed = { ...remote, title: "Renamed remote" };
    registry.set(shellFamily(scopedThreadKey(remoteRef)), renamed);
    expect([...registry.get(tabs).values()]).toEqual([local, renamed]);
    expect(update).toHaveBeenCalledTimes(1);
    stop();
  });

  it("resolves missing and cached shells when they become visible, but never shows a hidden worker", () => {
    const registry = AtomRegistry.make();
    const catalog = Atom.make(makeCatalog(LOCAL));
    const shellFamily = Atom.family((_key: string) =>
      Atom.make<EnvironmentThreadShell | null>(null),
    );
    const shellForRef = (ref: ScopedThreadRef) => shellFamily(scopedThreadKey(ref));
    const localKey = scopedThreadKey(localRef);
    const remoteKey = scopedThreadKey(remoteRef);
    const remote = makeShell(remoteRef, "Cached remote");
    const tabs = createThreadTabShellsAtom([localRef, remoteRef], catalog, shellForRef);
    const stop = registry.subscribe(tabs, () => {});

    registry.set(shellFamily(remoteKey), remote);
    registry.set(shellFamily(localKey), makeShell(localRef, "Hidden", true));
    expect(registry.get(tabs).size).toBe(0);

    const visible = makeShell(localRef, "Now visible");
    registry.set(shellFamily(localKey), visible);
    expect(registry.get(tabs).get(localKey)).toBe(visible);
    registry.set(catalog, makeCatalog(LOCAL, REMOTE));
    expect(registry.get(tabs).get(remoteKey)).toBe(remote);
    registry.set(catalog, makeCatalog(LOCAL));
    expect(registry.get(tabs).has(remoteKey)).toBe(false);
    registry.set(shellFamily(localKey), null);
    expect(registry.get(tabs).size).toBe(0);
    stop();
  });
});
