import { useCallback, useSyncExternalStore } from "react";

import { useAccountState } from "../account/AccountAuthProvider";
import { useRemoteTeamsStore } from "./remoteTeamsStore";
import { TEAMS_API_CONFIGURED, TEAMS_DEV_TOKEN_ENABLED, setDevTokenUserProvider } from "./teamsApi";
import { isValidUsername, normalizeUsername } from "./teamsModel";

/**
 * Who the current user is for Teams.
 *
 * - `clerk`: a real Sparky account. The username is the Clerk username; until
 *   the auth worker forwards it we fall back to a handle derived from the email.
 * - `preview`: DEV BUILDS ONLY. A per-tab stand-in identity so the invite and
 *   chat flows can be exercised with two tabs before the hosted backend
 *   exists. It is never available in production builds.
 */
export type TeamIdentity =
  | { readonly status: "signed-out" }
  | {
      readonly status: "signed-in";
      readonly source: "clerk" | "preview";
      readonly username: string;
      readonly email: string | null;
      /** True when the handle was derived rather than chosen in Clerk. */
      readonly usernameDerived: boolean;
      /**
       * `remote`: the hosted Teams API (when configured). `local`: the dev-only
       * in-browser store. Preview identities only go remote with a dev token helper.
       */
      readonly backend: "local" | "remote";
    };

export const PREVIEW_IDENTITY_KEY = "sparky:teams:preview-identity";
export const PREVIEW_IDENTITY_ENABLED = import.meta.env.DEV;

const listeners = new Set<() => void>();

function readPreview(): string | null {
  if (!PREVIEW_IDENTITY_ENABLED || typeof sessionStorage === "undefined") return null;
  const value = sessionStorage.getItem(PREVIEW_IDENTITY_KEY);
  return value && isValidUsername(value) ? normalizeUsername(value) : null;
}

export function setPreviewIdentity(username: string | null): void {
  if (!PREVIEW_IDENTITY_ENABLED) return;
  if (username === null) sessionStorage.removeItem(PREVIEW_IDENTITY_KEY);
  else sessionStorage.setItem(PREVIEW_IDENTITY_KEY, normalizeUsername(username));
  for (const listener of listeners) listener();
}

setDevTokenUserProvider(readPreview);

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function deriveHandleFromEmail(email: string | null): string | null {
  const local = email
    ?.split("@")[0]
    ?.toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");
  return local && isValidUsername(local) ? local : null;
}

export function useTeamIdentity(): TeamIdentity {
  const account = useAccountState();
  const preview = useSyncExternalStore(subscribe, readPreview, () => null);
  // The server verifies the username from the signed token; once it has told us,
  // that is the name membership is keyed on, whatever the client derived.
  const serverUsername = useRemoteTeamsStore((state) => state.serverUsername);

  if (account.status === "signed-in") {
    const email = account.user.primaryEmailAddress?.emailAddress ?? null;
    const clerkName = account.user.username ? normalizeUsername(account.user.username) : null;
    const backend = TEAMS_API_CONFIGURED ? "remote" : "local";
    const username =
      (backend === "remote" ? serverUsername : null) ??
      clerkName ??
      deriveHandleFromEmail(email) ??
      `user-${account.user.id.slice(-6).toLowerCase()}`;
    return {
      status: "signed-in",
      source: "clerk",
      username,
      email,
      usernameDerived: clerkName === null && serverUsername === null,
      backend,
    };
  }
  if (preview) {
    return {
      status: "signed-in",
      source: "preview",
      username: preview,
      email: null,
      usernameDerived: false,
      backend: TEAMS_API_CONFIGURED && TEAMS_DEV_TOKEN_ENABLED ? "remote" : "local",
    };
  }
  return { status: "signed-out" };
}

export function useSignedInUsername(): string | null {
  const identity = useTeamIdentity();
  return identity.status === "signed-in" ? identity.username : null;
}

export function usePreviewSignIn(): (username: string) => boolean {
  return useCallback((username: string) => {
    if (!isValidUsername(username)) return false;
    setPreviewIdentity(username);
    return true;
  }, []);
}
