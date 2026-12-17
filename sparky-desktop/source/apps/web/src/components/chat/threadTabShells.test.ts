import { scopeThreadRef, scopedThreadKey } from "@sparky/client-runtime/environment";
import { PrimaryConnectionTarget } from "@sparky/client-runtime/connection";
import type { EnvironmentCatalogState } from "@sparky/client-runtime/state/connections";
import type { EnvironmentThreadShell } from "@sparky/client-runtime/state/shell";
import { createEnvironmentThreadShellAtoms } from "@sparky/client-runtime/state/threads";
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

const makeSnapshot = (threads: ReadonlyArray<EnvironmentThreadShell>) => ({
  threads,
  projects: [],
  snapshotSequence: 1,
  updatedAt: "2026-01-01T00:00:00.000Z",
});

function makeHarness() {
  const registry = AtomRegistry.make();
  const catalog = Atom.make(makeCatalog(LOCAL, REMOTE));
  const input = Atom.family((_environmentId: EnvironmentId) => Atom.make(makeSnapshot([])));
  const { threadShellsAtom } = createEnvironmentThreadShellAtoms({
    catalogValueAtom: catalog,
    snapshotAtom: input,
  });
  return { registry, catalog, input, threadShellsAtom };
}

describe("open and recently closed thread tab shell projection", () => {
  it("preserves selected shell identities across unrelated work, reordering and duplicate tab refs", () => {
    const { registry, input, threadShellsAtom } = makeHarness();
    const local = makeShell(localRef, "Local");
    const remote = makeShell(remoteRef, "Remote");
    registry.set(input(LOCAL), makeSnapshot([local]));
    registry.set(input(REMOTE), makeSnapshot([remote]));

    const tabs = createThreadTabShellsAtom([localRef, remoteRef, localRef], threadShellsAtom);
    const update = vi.fn();
    const initial = registry.get(tabs);
    let observed = initial;
    const stop = registry.subscribe(tabs, (value) => {
      if (value === observed) return;
      observed = value;
      update(value);
    });
    expect([...initial.values()]).toEqual([local, remote]);

    const background = makeShell(otherRef, "Background");
    registry.set(input(LOCAL), makeSnapshot([local, background]));
    registry.set(input(LOCAL), makeSnapshot([background, local]));
    expect(registry.get(tabs)).toBe(initial);
    expect(update).not.toHaveBeenCalled();

    const renamed = { ...remote, title: "Renamed remote" };
    registry.set(input(REMOTE), makeSnapshot([renamed]));
    expect([...registry.get(tabs).values()]).toEqual([local, renamed]);
    expect(update).toHaveBeenCalledTimes(1);
    stop();
  });

  it("resolves missing and cached shells when they become visible, but never shows a hidden worker", () => {
    const { registry, catalog, input, threadShellsAtom } = makeHarness();
    registry.set(catalog, makeCatalog(LOCAL));
    const localKey = scopedThreadKey(localRef);
    const remoteKey = scopedThreadKey(remoteRef);
    const remote = makeShell(remoteRef, "Cached remote");
    const tabs = createThreadTabShellsAtom([localRef, remoteRef], threadShellsAtom);
    const stop = registry.subscribe(tabs, () => {});

    registry.set(input(REMOTE), makeSnapshot([remote]));
    registry.set(input(LOCAL), makeSnapshot([makeShell(localRef, "Hidden", true)]));
    expect(registry.get(tabs).size).toBe(0);

    const visible = makeShell(localRef, "Now visible");
    registry.set(input(LOCAL), makeSnapshot([visible]));
    expect(registry.get(tabs).get(localKey)).toEqual(visible);
    registry.set(catalog, makeCatalog(LOCAL, REMOTE));
    expect(registry.get(tabs).get(remoteKey)).toEqual(remote);
    registry.set(catalog, makeCatalog(LOCAL));
    expect(registry.get(tabs).has(remoteKey)).toBe(false);
    registry.set(input(LOCAL), makeSnapshot([]));
    expect(registry.get(tabs).size).toBe(0);
    stop();
  });
});
