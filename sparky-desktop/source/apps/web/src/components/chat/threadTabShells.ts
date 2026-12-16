import { scopedThreadKey } from "@sparky/client-runtime/environment";
import type { EnvironmentCatalogState } from "@sparky/client-runtime/state/connections";
import type { EnvironmentThreadShell } from "@sparky/client-runtime/state/shell";
import type { ScopedThreadRef } from "@sparky/contracts";
import { Atom } from "effect/unstable/reactivity";

export function createThreadTabShellsAtom(
  refs: ReadonlyArray<ScopedThreadRef>,
  catalog: Atom.Atom<EnvironmentCatalogState>,
  shellForRef: (ref: ScopedThreadRef) => Atom.Atom<EnvironmentThreadShell | null>,
): Atom.Atom<ReadonlyMap<string, EnvironmentThreadShell>> {
  const uniqueRefs = new Map(refs.map((ref) => [scopedThreadKey(ref), ref]));
  let previous: ReadonlyMap<string, EnvironmentThreadShell> = new Map();

  return Atom.make((get) => {
    if (uniqueRefs.size === 0) return previous;
    const environments = get(catalog).entries;
    const next = new Map<string, EnvironmentThreadShell>();
    let same = true;
    for (const [key, ref] of uniqueRefs) {
      // The all-thread list excludes unregistered environments and hidden workers.
      if (!environments.has(ref.environmentId)) continue;
      const shell = get(shellForRef(ref));
      if (!shell || shell.hidden === true) continue;
      next.set(key, shell);
      if (previous.get(key) !== shell) same = false;
    }
    if (same && next.size === previous.size) return previous;
    previous = next;
    return previous;
  }).pipe(Atom.withLabel("web-thread-tab-shells"));
}
