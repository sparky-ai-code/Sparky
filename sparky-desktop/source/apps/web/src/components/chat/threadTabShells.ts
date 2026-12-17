import { scopedThreadKey } from "@sparky/client-runtime/environment";
import type { EnvironmentThreadShell } from "@sparky/client-runtime/state/shell";
import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@sparky/contracts";
import { Atom } from "effect/unstable/reactivity";

export function createThreadTabShellsAtom(
  refs: ReadonlyArray<ScopedThreadRef>,
  shellList: Atom.Atom<ReadonlyArray<EnvironmentThreadShell>>,
): Atom.Atom<ReadonlyMap<string, EnvironmentThreadShell>> {
  const keysByEnvironment = new Map<EnvironmentId, Map<ThreadId, string>>();
  let knownCount = 0;
  for (const ref of refs) {
    let keys = keysByEnvironment.get(ref.environmentId);
    if (!keys) {
      keys = new Map();
      keysByEnvironment.set(ref.environmentId, keys);
    }
    if (keys.has(ref.threadId)) continue;
    keys.set(ref.threadId, scopedThreadKey(ref));
    knownCount += 1;
  }

  let previousShells: ReadonlyArray<EnvironmentThreadShell> | undefined;
  let previous: ReadonlyMap<string, EnvironmentThreadShell> = new Map();
  return Atom.make((get) => {
    if (knownCount === 0) return previous;
    const shells = get(shellList);
    if (shells === previousShells) return previous;
    previousShells = shells;
    const next = new Map<string, EnvironmentThreadShell>();
    let same = true;
    // The global list already excludes hidden workers and unregistered environments.
    // Depend on one atom, not every selected shell, to avoid update fan-out.
    for (const shell of shells) {
      const key = keysByEnvironment.get(shell.environmentId)?.get(shell.id);
      if (key === undefined) continue;
      next.set(key, shell);
      if (previous.get(key) !== shell) same = false;
      if (next.size === knownCount) break;
    }
    if (same && next.size === previous.size) return previous;
    previous = next;
    return previous;
  }).pipe(Atom.withLabel("web-thread-tab-shells"));
}
