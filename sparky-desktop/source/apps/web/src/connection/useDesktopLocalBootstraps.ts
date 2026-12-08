import type { DesktopEnvironmentBootstrap } from "@sparky/contracts";
import { useEffect, useState } from "react";

import { readDesktopSecondaryBootstraps } from "./desktopLocal";

const DESKTOP_LOCAL_BOOTSTRAP_POLL_MS = 2_000;

function sameBootstraps(
  previous: ReadonlyArray<DesktopEnvironmentBootstrap>,
  next: ReadonlyArray<DesktopEnvironmentBootstrap>,
): boolean {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  return previous.every((entry, index) => JSON.stringify(entry) === JSON.stringify(next[index]));
}

/**
 * Reactively track the desktop's secondary local backends (e.g. a parallel WSL
 * backend). The bridge exposes no change event, so we re-read on an interval;
 * failed reads retain the latest successful snapshot, while a successful empty
 * read clears it. Use this instead of polling the bridge ad hoc so every
 * renderer consumer reads the same topology.
 */
export function useDesktopLocalBootstraps(): ReadonlyArray<DesktopEnvironmentBootstrap> {
  const [bootstraps, setBootstraps] = useState<ReadonlyArray<DesktopEnvironmentBootstrap>>(
    readDesktopSecondaryBootstraps,
  );

  useEffect(() => {
    // Keep the previous array when the topology is unchanged. The reader returns a
    // fresh array on every read, so without this each poll re-renders every consumer
    // (sidebar, command palette) even though nothing changed.
    const read = () => {
      const next = readDesktopSecondaryBootstraps();
      setBootstraps((previous) => (sameBootstraps(previous, next) ? previous : next));
    };
    read();
    const interval = setInterval(read, DESKTOP_LOCAL_BOOTSTRAP_POLL_MS);
    return () => clearInterval(interval);
  }, []);

  return bootstraps;
}
