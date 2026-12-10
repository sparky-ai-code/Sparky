import { Globe, History } from "lucide-react";
import { useMemo, useState } from "react";

import { type BrowserRecentSite, useBrowserRecentSites } from "~/browser/browserRecents";
import { faviconUrlsForOrigin } from "~/lib/favicon";

function hostOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

/** Tries each favicon candidate in order, then falls back to a globe icon. */
function RecentSiteFavicon({ url }: { url: string }) {
  const candidates = useMemo(() => faviconUrlsForOrigin(url, 32), [url]);
  const [candidateIndex, setCandidateIndex] = useState(0);
  const src = candidates[candidateIndex];
  if (src === undefined) {
    return <Globe className="size-4 shrink-0 text-muted-foreground" aria-hidden />;
  }
  return (
    <img
      src={src}
      alt=""
      aria-hidden
      draggable={false}
      className="size-4 shrink-0 rounded-sm"
      onError={() => setCandidateIndex((index) => index + 1)}
    />
  );
}

function RecentSiteRow({
  site,
  onOpen,
}: {
  site: BrowserRecentSite;
  onOpen: (url: string) => void;
}) {
  const host = hostOf(site.url);
  return (
    <button
      type="button"
      onClick={() => onOpen(site.url)}
      className="flex w-full min-w-0 items-center gap-3 px-3 py-2.5 text-left transition hover:bg-accent/60"
    >
      <RecentSiteFavicon url={site.url} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm text-foreground">{site.title || host}</span>
        <span className="truncate text-xs text-muted-foreground">{host}</span>
      </span>
    </button>
  );
}

/** Last opened sites, most recent first. Renders nothing until a site has been opened. */
export function BrowserRecentsSection({ onOpenUrl }: { onOpenUrl: (url: string) => void }) {
  const sites = useBrowserRecentSites();
  if (sites.length === 0) return null;
  return (
    <section aria-labelledby="browser-recents-heading" className="flex flex-col gap-2">
      <div
        id="browser-recents-heading"
        className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wide text-muted-foreground"
      >
        <History className="size-3.5 shrink-0" aria-hidden />
        <span>Recents</span>
      </div>
      <ul className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70 bg-background">
        {sites.map((site) => (
          <li key={site.url}>
            <RecentSiteRow site={site} onOpen={onOpenUrl} />
          </li>
        ))}
      </ul>
    </section>
  );
}
