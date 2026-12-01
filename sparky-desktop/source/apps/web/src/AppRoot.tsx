import { RouterProvider } from "@tanstack/react-router";
import { useEffect } from "react";

import { useClientSettings } from "./hooks/useSettings";
import { getLanguageDirection } from "./language";
import { AccountAuthProvider } from "./account/AccountAuthProvider";
import { ElectronBrowserHost } from "./browser/ElectronBrowserHost";
import { PluginAuthorizationCardHost } from "./components/plugins/PluginAuthorizationCardHost";
import { PreviewAutomationHosts } from "./components/preview/PreviewAutomationHosts";
import { AppAtomRegistryProvider } from "./rpc/atomRegistry";
import type { AppRouter } from "./router";

function LanguageDocumentSync() {
  const language = useClientSettings((settings) => settings.language);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = getLanguageDirection(language);
  }, [language]);

  return null;
}

/**
 * Owns renderer-wide providers. The Electron browser host intentionally sits
 * outside the router so its webviews survive route transitions, but it must
 * share the same atom registry as routed UI.
 */
export function AppRoot({ router }: { readonly router: AppRouter }) {
  return (
    <AppAtomRegistryProvider>
      <AccountAuthProvider>
        <LanguageDocumentSync />
        <RouterProvider router={router} />
        <PluginAuthorizationCardHost />
      </AccountAuthProvider>
      <PreviewAutomationHosts />
      <ElectronBrowserHost />
    </AppAtomRegistryProvider>
  );
}
