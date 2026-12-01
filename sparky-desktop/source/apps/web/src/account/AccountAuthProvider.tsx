import { setManagedRelaySession } from "@sparky/client-runtime/relay";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { appAtomRegistry } from "../rpc/atomRegistry";
import {
  clearAccountSession,
  createAccountSession,
  loadAccountSessionToken,
  loadPersistedAccountSessionToken,
  retryPendingAccountSessionRevocation,
} from "./accountWorkerSession";
import {
  clerkAuthFrameUrl,
  clerkAuthOrigin,
  clerkExternalAuthUrl,
  exchangeClerkBrowserCode,
  isClerkFrameMessage,
  restoreClerkSession,
  setActiveClerkTokenReader,
  type ClerkFrameMessage,
  type ClerkSession,
  type ClerkUser,
} from "./clerkRuntime";

type AccountState =
  | { readonly status: "loading"; readonly user: null; readonly session: null }
  | {
      readonly status: "signed-out";
      readonly user: null;
      readonly session: null;
    }
  | {
      readonly status: "signed-in";
      readonly user: ClerkUser;
      readonly session: ClerkSession;
    }
  | {
      readonly status: "error";
      readonly user: null;
      readonly session: null;
      readonly error: string;
    };

interface AccountContextValue {
  readonly account: AccountState;
}

const AccountContext = createContext<AccountContextValue>({
  account: {
    status: "loading",
    user: null,
    session: null,
  },
});
const TOKEN_REQUEST_TIMEOUT_MS = 5_000;
let tokenRequestSequence = 0;

function tokenExpiresWithin(token: string, seconds: number): boolean {
  try {
    const payload = token.split(".")[1];
    if (!payload) return true;
    const normalized = payload.replaceAll("-", "+").replaceAll("_", "/");
    const json = atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4));
    const exp = (JSON.parse(json) as { readonly exp?: unknown }).exp;
    return typeof exp !== "number" || exp <= Math.floor(Date.now() / 1000) + seconds;
  } catch {
    return true;
  }
}

export function useAccountState(): AccountState {
  return useContext(AccountContext).account;
}

function makeRequestId(): string {
  tokenRequestSequence += 1;
  return `clerk-token-${tokenRequestSequence}`;
}

export function AccountAuthProvider({ children }: { readonly children: ReactNode }) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const latestTokenRef = useRef<string | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  // The Clerk session whose account token has been persisted for restore on the
  // next launch.
  const persistedSessionIdRef = useRef<string | null>(null);
  const pendingTokenRequestsRef = useRef(
    new Map<
      string,
      { readonly resolve: (token: string | null) => void; readonly timeout: number }
    >(),
  );
  const pendingExternalStateRef = useRef<string | null>(null);
  const externalSessionRef = useRef(false);
  const restoringSessionRef = useRef(true);
  const [state, setState] = useState<AccountState>({
    status: "loading",
    user: null,
    session: null,
  });

  const readToken = useCallback(async (): Promise<string | null> => {
    const frameWindow = iframeRef.current?.contentWindow;
    let frameToken: string | null = null;
    if (frameWindow) {
      const requestId = makeRequestId();
      frameToken = await new Promise<string | null>((resolve) => {
        const timeout = window.setTimeout(() => {
          pendingTokenRequestsRef.current.delete(requestId);
          resolve(null);
        }, TOKEN_REQUEST_TIMEOUT_MS);
        pendingTokenRequestsRef.current.set(requestId, { resolve, timeout });
        frameWindow.postMessage(
          { source: "sparky-clerk-host", type: "request-token", requestId },
          clerkAuthOrigin(),
        );
      });
    }
    if (frameToken && !tokenExpiresWithin(frameToken, 15)) {
      latestTokenRef.current = frameToken;
      return frameToken;
    }

    const savedAccountSessionToken = loadAccountSessionToken();
    if (savedAccountSessionToken) {
      const restored = await restoreClerkSession(savedAccountSessionToken).catch(() => null);
      if (restored) {
        latestTokenRef.current = restored.token;
        activeSessionIdRef.current = restored.sessionId;
        return restored.token;
      }
    }
    return frameToken ?? latestTokenRef.current;
  }, []);

  useEffect(() => {
    let active = true;
    let releaseFrameReadiness: (() => void) | null = null;
    const frameReadiness = new Promise<void>((resolve) => {
      releaseFrameReadiness = resolve;
    });
    const signalFrameReadiness = () => {
      releaseFrameReadiness?.();
      releaseFrameReadiness = null;
    };
    void retryPendingAccountSessionRevocation();

    const clearAccount = () => {
      if (externalSessionRef.current || restoringSessionRef.current) return;
      latestTokenRef.current = null;
      activeSessionIdRef.current = null;
      persistedSessionIdRef.current = null;
      setActiveClerkTokenReader(null);
      setManagedRelaySession(appAtomRegistry, null);
      if (active) {
        setState({
          status: "signed-out",
          user: null,
          session: null,
        });
      }
      void clearAccountSession().catch(() => undefined);
    };

    const applySession = (
      message: Extract<ClerkFrameMessage, { readonly type: "session" }>,
      options: { readonly existingAccountSessionToken?: string | null } = {},
    ) => {
      latestTokenRef.current = message.token;
      activeSessionIdRef.current = message.sessionId;
      const user: ClerkUser = {
        id: message.user.id,
        primaryEmailAddress: message.user.email ? { emailAddress: message.user.email } : null,
      };
      const session: ClerkSession = {
        id: message.sessionId,
        getToken: readToken,
      };

      setActiveClerkTokenReader(readToken);
      setManagedRelaySession(appAtomRegistry, {
        accountId: user.id,
        readAccountToken: readToken,
      });
      setState({
        status: "signed-in",
        user,
        session,
      });

      // A restored session already has a persisted account token, so there is
      // nothing to store again.
      if (options.existingAccountSessionToken) return;
      if (persistedSessionIdRef.current === message.sessionId) return;
      void createAccountSession(message.token)
        .then(() => {
          if (!active || activeSessionIdRef.current !== message.sessionId) return;
          persistedSessionIdRef.current = message.sessionId;
        })
        .catch(() => {
          // The signed-in state stays in place for this run. The account must
          // sign in again on the next launch because no token was stored.
        });
    };

    const startExternalAuth = () => {
      const openExternal = window.desktopBridge?.openExternal;
      if (typeof openExternal !== "function") {
        setState({
          status: "error",
          user: null,
          session: null,
          error: "Browser sign-in is only available in Sparky Desktop.",
        });
        return;
      }
      const state = window.crypto.randomUUID();
      pendingExternalStateRef.current = state;
      void openExternal(clerkExternalAuthUrl(state))
        .then((opened) => {
          if (opened === false) throw new Error("Sparky could not open the default browser.");
        })
        .catch((error: unknown) => {
          pendingExternalStateRef.current = null;
          setState({
            status: "error",
            user: null,
            session: null,
            error:
              error instanceof Error ? error.message : "Sparky could not open the default browser.",
          });
        });
    };

    const handleExternalCallback = (callbackUrl: string) => {
      let parsed: URL;
      try {
        parsed = new URL(callbackUrl);
      } catch {
        return;
      }
      const code = parsed.searchParams.get("code");
      const callbackState = parsed.searchParams.get("state");
      const expectedState = pendingExternalStateRef.current;
      if (
        parsed.pathname !== "/clerk-callback" ||
        !code ||
        !callbackState ||
        !expectedState ||
        callbackState !== expectedState
      ) {
        setState({
          status: "error",
          user: null,
          session: null,
          error: "The browser sign-in callback was invalid or expired.",
        });
        return;
      }
      pendingExternalStateRef.current = null;
      void exchangeClerkBrowserCode(code)
        .then((result) => {
          if (result.state !== expectedState) {
            throw new Error("The browser sign-in state did not match the request.");
          }
          externalSessionRef.current = true;
          applySession({
            source: "sparky-clerk-frame",
            type: "session",
            token: result.token,
            sessionId: result.sessionId,
            user: result.user,
          });
        })
        .catch((error: unknown) => {
          setState({
            status: "error",
            user: null,
            session: null,
            error:
              error instanceof Error
                ? error.message
                : "The browser sign-in could not be completed.",
          });
        });
    };

    const onMessage = (event: MessageEvent<unknown>) => {
      if (!active || event.origin !== clerkAuthOrigin()) return;
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (!isClerkFrameMessage(event.data)) return;
      const message = event.data;

      if (message.type === "token") {
        const pending = pendingTokenRequestsRef.current.get(message.requestId);
        if (!pending) return;
        pendingTokenRequestsRef.current.delete(message.requestId);
        window.clearTimeout(pending.timeout);
        if (message.token) latestTokenRef.current = message.token;
        pending.resolve(message.token);
        return;
      }

      if (message.type === "signed-out") {
        clearAccount();
        return;
      }

      if (message.type === "ready") {
        signalFrameReadiness();
        return;
      }

      if (message.type === "external-auth") {
        startExternalAuth();
        return;
      }

      if (message.type === "error") {
        signalFrameReadiness();
        if (activeSessionIdRef.current === null) {
          setState({ status: "error", user: null, session: null, error: message.message });
        }
        return;
      }

      if (message.type === "session") {
        applySession(message);
      }
    };

    window.addEventListener("message", onMessage);
    const removeClerkCallback = window.desktopBridge?.onClerkCallback?.(handleExternalCallback);
    const restoreAttempt = loadPersistedAccountSessionToken().then(async (savedAccountToken) => {
      if (!savedAccountToken) return { restored: null, savedAccountToken: null };
      try {
        const restored = await restoreClerkSession(savedAccountToken);
        if (restored === null) await clearAccountSession(savedAccountToken);
        return { restored, savedAccountToken };
      } catch {
        // Keep the saved token so a later launch can retry the restore.
        return { restored: null, savedAccountToken };
      }
    });
    void restoreAttempt
      .then(async ({ restored, savedAccountToken }) => {
        if (!active) return;
        if (!restored) {
          await Promise.race([
            frameReadiness,
            new Promise<void>((resolve) => window.setTimeout(resolve, 5_000)),
          ]);
          if (activeSessionIdRef.current === null) {
            setState({ status: "signed-out", user: null, session: null });
          }
          return;
        }
        externalSessionRef.current = true;
        // The saved account token already represents this Clerk session. Reuse
        // it rather than issuing another session on every app launch, while the
        // Worker refresh endpoint provides a fresh short-lived Clerk JWT for
        // account and relay requests.
        applySession(
          {
            source: "sparky-clerk-frame",
            type: "session",
            token: restored.token,
            sessionId: restored.sessionId,
            user: restored.user,
          },
          { existingAccountSessionToken: savedAccountToken },
        );
      })
      .catch((error: unknown) => {
        if (!active) return;
        setState({
          status: "error",
          user: null,
          session: null,
          error:
            error instanceof Error ? error.message : "Saved Sparky session could not be restored.",
        });
      })
      .finally(() => {
        restoringSessionRef.current = false;
      });
    return () => {
      active = false;
      window.removeEventListener("message", onMessage);
      removeClerkCallback?.();
      setActiveClerkTokenReader(null);
      for (const pending of pendingTokenRequestsRef.current.values()) {
        window.clearTimeout(pending.timeout);
        pending.resolve(null);
      }
      pendingTokenRequestsRef.current.clear();
    };
  }, [readToken]);

  const contextValue = useMemo(() => ({ account: state }), [state]);
  const authFrame = (
    <iframe
      ref={iframeRef}
      title="Sparky account session"
      src={clerkAuthFrameUrl()}
      sandbox="allow-forms allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-scripts"
      aria-hidden="true"
      className="pointer-events-none fixed left-0 top-0 size-px border-0 opacity-0"
    />
  );

  // Keep the Clerk frame mounted in the background so it can restore or report
  // the signed-in account.
  return (
    <AccountContext.Provider value={contextValue}>
      {children}
      {authFrame}
    </AccountContext.Provider>
  );
}
