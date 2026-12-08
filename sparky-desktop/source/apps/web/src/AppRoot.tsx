import { RouterProvider } from "@tanstack/react-router";

import { AccountAuthProvider } from "./account/AccountAuthProvider";
import { ElectronBrowserHost } from "./browser/ElectronBrowserHost";
import { isFlash } from "./flash";
import { LanguageDocumentSync } from "./components/LanguageDocumentSync";
import { PluginAuthorizationCardHost } from "./components/plugins/PluginAuthorizationCardHost";
import { PreviewAutomationHosts } from "./components/preview/PreviewAutomationHosts";
import { AppAtomRegistryProvider } from "./rpc/atomRegistry";
import type { AppRouter } from "./router";

/**
 * Owns renderer-wide providers. The Electron browser host intentionally sits
 * outside the router so its webviews survive route transitions, but it must
 * share the same atom registry as routed UI.
 *
 * Sparky Flash skips the plugin authorization cards and preview automation
 * hosts. `isFlash` is a build-time constant, so both drop out of the Flash
 * bundle while the side-panel browser host stays.
 */
export function AppRoot({ router }: { readonly router: AppRouter }) {
  return (
    <AppAtomRegistryProvider>
      <AccountAuthProvider>
        <LanguageDocumentSync />
        <RouterProvider router={router} />
        {isFlash ? null : <PluginAuthorizationCardHost />}
      </AccountAuthProvider>
      {isFlash ? null : <PreviewAutomationHosts />}
      <ElectronBrowserHost />
    </AppAtomRegistryProvider>
  );
}
