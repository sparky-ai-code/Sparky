import { RotateCcwIcon, XIcon } from "lucide-react";
import {
  Outlet,
  createFileRoute,
  redirect,
  useCanGoBack,
  useLocation,
  useNavigate,
} from "@tanstack/react-router";
import { useCallback, useState } from "react";

import { useClientSettings } from "../hooks/useSettings";
import { translate } from "../language";
import { useSettingsRestore } from "../components/settings/SettingsPanels";
import { SettingsSidebarNav } from "../components/settings/SettingsSidebarNav";
import { Button } from "../components/ui/button";
import { Dialog, DialogClose, DialogPopup, DialogTitle } from "../components/ui/dialog";
import { isFlashDroppedSettingsPath } from "../flash";

function RestoreDefaultsButton({ onRestored }: { onRestored: () => void }) {
  const { changedSettingLabels, restoreDefaults } = useSettingsRestore(onRestored);

  return (
    <Button
      size="xs"
      variant="outline"
      disabled={changedSettingLabels.length === 0}
      onClick={() => void restoreDefaults()}
    >
      <RotateCcwIcon className="mx-1 size-3.5" />
      Restore defaults
    </Button>
  );
}

function SettingsContentLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const canGoBack = useCanGoBack();
  const language = useClientSettings((settings) => settings.language);
  const t = (text: string) => translate(language, text);
  const [restoreSignal, setRestoreSignal] = useState(0);
  const showRestoreDefaults = location.pathname === "/settings/general";
  const handleRestored = () => setRestoreSignal((value) => value + 1);
  const closeSettings = useCallback(() => {
    if (canGoBack) {
      window.history.back();
      return;
    }
    void navigate({ to: "/" });
  }, [canGoBack, navigate]);

  // The dialog is open whenever a /settings route is mounted. Escape, the
  // backdrop click and the close button all report `open: false` here.
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeSettings();
      }}
    >
      <DialogPopup
        showCloseButton={false}
        className="h-[min(44rem,calc(100dvh-3rem))] max-w-5xl overflow-hidden p-0"
      >
        <div className="flex min-h-12 shrink-0 items-center gap-2 border-b border-border px-4 sm:px-5">
          <DialogTitle className="text-sm font-medium text-foreground">{t("Settings")}</DialogTitle>
          <div className="ms-auto flex items-center gap-2">
            {showRestoreDefaults ? <RestoreDefaultsButton onRestored={handleRestored} /> : null}
            <DialogClose aria-label={t("Close")} render={<Button size="icon-xs" variant="ghost" />}>
              <XIcon />
            </DialogClose>
          </div>
        </div>

        <div className="flex min-h-0 flex-1">
          <aside className="flex min-h-0 w-56 shrink-0 flex-col border-e border-border bg-card text-card-foreground">
            <SettingsSidebarNav pathname={location.pathname} />
          </aside>

          <div key={restoreSignal} className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
            <Outlet />
          </div>
        </div>
      </DialogPopup>
    </Dialog>
  );
}

function SettingsRouteLayout() {
  return <SettingsContentLayout />;
}

export const Route = createFileRoute("/settings")({
  beforeLoad: async ({ context, location }) => {
    if (
      context.authGateState.status !== "authenticated" &&
      context.authGateState.status !== "hosted-static"
    ) {
      throw redirect({ to: "/", replace: true });
    }

    if (location.pathname === "/settings" || isFlashDroppedSettingsPath(location.pathname)) {
      throw redirect({ to: "/settings/general", replace: true });
    }
  },
  component: SettingsRouteLayout,
});
