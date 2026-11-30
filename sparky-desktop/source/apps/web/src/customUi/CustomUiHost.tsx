import { useEffect } from "react";

import { usePrimarySettings } from "../hooks/useSettings";
import { applyCustomUi } from "./customUiRuntime";

/**
 * Keeps Sparky's custom CSS and JavaScript in sync with server settings. The server
 * pushes settings changes, so an edit made by the agent in a chat applies live.
 */
export function CustomUiHost() {
  const source = usePrimarySettings((settings) => settings.uiCustomization);
  useEffect(() => {
    applyCustomUi(source);
  }, [source]);
  return null;
}
