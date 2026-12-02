import type { ProviderDriverKind, RuntimeMode } from "@sparky/contracts";

export interface RuntimeModePresentation {
  readonly label: string;
  readonly description: string;
  readonly confirmation: string;
}

const SPARKY_RUNTIME_MODE_PRESENTATION: Record<RuntimeMode, RuntimeModePresentation> = {
  "approval-required": {
    label: "Supervised",
    description: "Ask before commands and file changes.",
    confirmation:
      "Enable Full access? This lets the model run commands and make file changes without asking first. Destructive actions, including deleting or overwriting files, could happen.",
  },
  "auto-accept-edits": {
    label: "Auto-accept edits",
    description: "Auto-approve edits, ask before other actions.",
    confirmation: "",
  },
  "full-access": {
    label: "Full access",
    description: "Allow commands and edits without prompts.",
    confirmation:
      "Enable Full access? This lets the model run commands and make file changes without asking first. Destructive actions, including deleting or overwriting files, could happen.",
  },
};

const CLAUDE_CODE_RUNTIME_MODE_PRESENTATION: Record<RuntimeMode, RuntimeModePresentation> = {
  "approval-required": {
    label: "Default",
    description: "Use Claude Code's default permission prompts.",
    confirmation: "",
  },
  "auto-accept-edits": {
    label: "Accept edits",
    description: "Automatically accept file edits; prompt for other actions.",
    confirmation: "",
  },
  "full-access": {
    label: "Bypass permissions",
    description: "Allow Claude Code to bypass permission prompts.",
    confirmation:
      "Enable Bypass permissions? Claude Code can run commands and make file changes without asking first. Destructive actions, including deleting or overwriting files, could happen.",
  },
};

export function getRuntimeModePresentation(
  mode: RuntimeMode,
  provider: ProviderDriverKind,
): RuntimeModePresentation {
  return provider === "claudeCode"
    ? CLAUDE_CODE_RUNTIME_MODE_PRESENTATION[mode]
    : SPARKY_RUNTIME_MODE_PRESENTATION[mode];
}

export function getRuntimeModeGroupLabel(provider: ProviderDriverKind): string {
  return provider === "claudeCode" ? "Permissions" : "Access";
}
