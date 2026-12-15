import { Link } from "@tanstack/react-router";
import { ChevronDownIcon, CrownIcon, MessageSquareIcon, PlusIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { DraftId, useComposerDraftModelState } from "../../composerDraftStore";
import { CommanderIcon } from "../CommanderIcon";
import { buildThreadRouteParams } from "../../threadRoutes";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useThreadTabs, type ThreadTabItem } from "./ThreadTabsProvider";
import { getModelProviderPresentation } from "./providerIconUtils";
import {
  isCommanderTabImageDataUrl,
  resolveThreadTabIdentity,
  threadTabFocusIndex,
  type ThreadTabIdentity,
} from "./threadTabs.logic";
import "./ThreadTabs.css";

const NO_DRAFT = DraftId.make("");

function useTabIdentity(tab: ThreadTabItem): ThreadTabIdentity {
  const draft = useComposerDraftModelState(
    tab.target.kind === "draft" ? tab.target.draftId : NO_DRAFT,
  );
  return resolveThreadTabIdentity({
    routeKind: tab.target.kind,
    commanderIcon: tab.commanderIcon,
    serverModel: tab.serverModel,
    draftModel: draft.activeProvider
      ? draft.modelSelectionByProvider[draft.activeProvider]?.model
      : undefined,
  });
}

function TabIdentityGlyph({ identity }: { readonly identity: ThreadTabIdentity }) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const icon = identity.kind === "commander" ? identity.icon : null;
  const image = icon?.kind === "image" ? icon.dataUrl : null;
  const ProviderGlyph =
    identity.kind === "model"
      ? getModelProviderPresentation({ slug: identity.model })?.Icon
      : undefined;
  return (
    <span aria-hidden="true" className="thread-tab-glyph" data-thread-tab-identity={identity.kind}>
      {icon ? (
        image !== null && (failedImage === image || !isCommanderTabImageDataUrl(image)) ? (
          <CrownIcon className="size-5" aria-hidden="true" />
        ) : (
          <CommanderIcon
            icon={icon}
            className={image ? "size-[34px] shrink-0" : "size-5"}
            {...(image ? { onImageError: () => setFailedImage(image) } : {})}
          />
        )
      ) : ProviderGlyph ? (
        <ProviderGlyph className="size-5" aria-hidden="true" />
      ) : (
        <MessageSquareIcon className="size-[18px]" aria-hidden="true" />
      )}
    </span>
  );
}

function TabLink({ tab, selected }: { readonly tab: ThreadTabItem; readonly selected: boolean }) {
  const identity = useTabIdentity(tab);
  const description = identity.kind === "thread" ? undefined : identity.description;
  const title = tab.project ? `${tab.project} / ${tab.title}` : tab.title;
  const props = {
    preload: false as const,
    className:
      "thread-tab-link focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    "aria-label": tab.title,
    "aria-description": description,
    "aria-current": selected ? ("page" as const) : undefined,
    activeOptions: { exact: true },
    "data-thread-tab-link": "",
    children: (
      <>
        <TabIdentityGlyph identity={identity} />
        <span className="min-w-0 truncate">{tab.title}</span>
      </>
    ),
  };
  const link =
    tab.target.kind === "draft" ? (
      <Link {...props} to="/draft/$draftId" params={{ draftId: tab.target.draftId }} />
    ) : (
      <Link
        {...props}
        to="/$environmentId/$threadId"
        params={buildThreadRouteParams(tab.target.threadRef)}
      />
    );
  return (
    <Tooltip>
      <TooltipTrigger render={link} />
      <TooltipPopup side="bottom" className="max-w-80 whitespace-normal">
        <span className="block break-words">{title}</span>
        {description ? <span className="mt-1 block break-all">{description}</span> : null}
      </TooltipPopup>
    </Tooltip>
  );
}

export function ThreadTabsBar() {
  const state = useThreadTabs();
  const [overflowing, setOverflowing] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const plusRef = useRef<HTMLButtonElement>(null);
  const activeKey = state?.activeKey ?? null;
  const tabCount = state?.tabs.length ?? 0;

  useEffect(() => {
    const strip = stripRef.current;
    const list = listRef.current;
    if (!strip || !list) return;
    const update = () => {
      setOverflowing(strip.scrollWidth > strip.clientWidth + 1);
      strip
        .querySelector<HTMLElement>('[data-thread-current="true"]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    const resize = new ResizeObserver(update);
    resize.observe(strip);
    resize.observe(list);
    update();
    return () => resize.disconnect();
  }, [tabCount]);

  useEffect(() => {
    const strip = stripRef.current;
    const selected = strip?.querySelector<HTMLElement>('[data-thread-current="true"]');
    selected?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeKey, tabCount]);

  if (!state) return null;
  const { tabs, recentlyClosed, close, open, newChat } = state;

  async function closeTab(tab: ThreadTabItem) {
    await close(tab);
    window.requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return;
      const fallback = navRef.current?.querySelector<HTMLElement>(
        '[data-thread-current="true"] [data-thread-tab-link]',
      );
      (fallback ?? plusRef.current)?.focus({ preventScroll: true });
    });
  }

  function handleKeyboard(event: KeyboardEvent<HTMLUListElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!(event.target instanceof HTMLElement) || !event.target.matches("[data-thread-tab-link]"))
      return;
    const links = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>("[data-thread-tab-link]"),
    );
    const index = links.indexOf(event.target);
    if (index < 0) return;
    if (event.key === "Delete") {
      const tab = tabs[index];
      if (tab) {
        event.preventDefault();
        void closeTab(tab);
      }
      return;
    }
    const next = threadTabFocusIndex(
      event.key,
      index,
      links.length,
      getComputedStyle(event.currentTarget).direction === "rtl",
    );
    if (next === null) return;
    event.preventDefault();
    links[next]?.focus();
  }

  return (
    <nav ref={navRef} className="thread-tabs" aria-label="Thread tabs">
      <div className="thread-tab-scroll" ref={stripRef}>
        <ul ref={listRef} className="thread-tab-list" onKeyDown={handleKeyboard}>
          {tabs.map((tab) => (
            <li key={tab.key} className="thread-tab" data-thread-current={activeKey === tab.key}>
              <TabLink tab={tab} selected={activeKey === tab.key} />
              <button
                type="button"
                className="thread-tab-close focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                title={`Close ${tab.title} tab`}
                aria-label={`Close ${tab.title} tab`}
                onClick={() => void closeTab(tab)}
              >
                <XIcon className="size-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </div>
      <button
        ref={plusRef}
        type="button"
        className="thread-tab-tool thread-tab-new focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        title="New chat"
        aria-label="New chat"
        onClick={() => void newChat()}
      >
        <PlusIcon className="size-5" aria-hidden="true" />
      </button>
      {overflowing || recentlyClosed.length > 0 ? (
        <Menu>
          <MenuTrigger
            className="thread-tab-tool focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            title="Open and recently closed tabs"
            aria-label="Open and recently closed tabs"
          >
            <ChevronDownIcon className="size-4" aria-hidden="true" />
          </MenuTrigger>
          <MenuPopup align="start" className="w-64 max-w-[calc(100vw-2rem)]">
            {tabs.length > 0 && (
              <MenuGroup>
                <MenuGroupLabel>Open tabs</MenuGroupLabel>
                {tabs.map((tab) => (
                  <MenuItem
                    key={tab.key}
                    aria-current={activeKey === tab.key ? "page" : undefined}
                    onClick={() => void open(tab)}
                  >
                    <MessageSquareIcon aria-hidden="true" />
                    <span className="min-w-0 truncate">{tab.title}</span>
                  </MenuItem>
                ))}
              </MenuGroup>
            )}
            {tabs.length > 0 && recentlyClosed.length > 0 ? <MenuSeparator /> : null}
            {recentlyClosed.length > 0 && (
              <MenuGroup>
                <MenuGroupLabel>Recently closed</MenuGroupLabel>
                {recentlyClosed.map((tab) => (
                  <MenuItem
                    key={tab.key}
                    aria-label={`Reopen ${tab.title}`}
                    onClick={() => void open(tab)}
                  >
                    <MessageSquareIcon aria-hidden="true" />
                    <span className="min-w-0 truncate">{tab.title}</span>
                  </MenuItem>
                ))}
              </MenuGroup>
            )}
          </MenuPopup>
        </Menu>
      ) : null}
    </nav>
  );
}

/** Only the routed thread owns the workspace tabs, even when a second pane is open. */
export function ChatHeaderThreadTabs({
  workspaceTabKey,
  title,
  fallback,
}: {
  readonly workspaceTabKey: string;
  readonly title: string;
  readonly fallback: ReactNode;
}) {
  const state = useThreadTabs();
  if (
    state?.activeKey !== workspaceTabKey ||
    !state.tabs.some((tab) => tab.key === workspaceTabKey)
  ) {
    return fallback;
  }
  return (
    <>
      <h2 className="sr-only">{title}</h2>
      <ThreadTabsBar />
    </>
  );
}
