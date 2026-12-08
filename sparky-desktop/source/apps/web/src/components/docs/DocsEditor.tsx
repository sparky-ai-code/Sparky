import { ArrowLeftIcon } from "lucide-react";
import * as Cause from "effect/Cause";
import { DOCS_MAX_MARKDOWN_CHARS, DOCS_MAX_TITLE_CHARS, type Doc } from "@sparky/contracts";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkGfm from "remark-gfm";

import { usePrimaryEnvironment } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand as useWebAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import {
  applyDocsFormat,
  type DocsFormatAction,
  type DocsSelection,
  insertDocsImage,
} from "./docsMarkdown";
import "./docs.css";

export type DocsEnvironmentId = NonNullable<
  ReturnType<typeof usePrimaryEnvironment>
>["environmentId"];

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const SAVE_DEBOUNCE_MS = 700;

const TOOLBAR_ACTIONS: ReadonlyArray<readonly [DocsFormatAction, string]> = [
  ["heading1", "Heading 1"],
  ["heading2", "Heading 2"],
  ["heading3", "Heading 3"],
  ["bold", "Bold"],
  ["italic", "Italic"],
  ["code", "Code"],
  ["bulletList", "Bullets"],
  ["orderedList", "Numbers"],
  ["quote", "Quote"],
  ["table", "Table"],
  ["divider", "Rule"],
];

// Markdown is rendered without raw HTML. The only extension is data: URLs for images, which the
// editor produces when an image is inserted. Links and other sources keep the default policy.
const docsSanitizeSchema = {
  ...defaultSchema,
  protocols: {
    ...defaultSchema.protocols,
    src: [...(defaultSchema.protocols?.src ?? []), "data"],
  },
};

type SaveStatus =
  | { readonly kind: "saved" }
  | { readonly kind: "saving" }
  | { readonly kind: "unsaved" }
  | { readonly kind: "error"; readonly message: string };

interface DocsDraft {
  readonly title: string;
  readonly markdown: string;
}

function formatCommandFailure(cause: Cause.Cause<unknown>, fallback: string): string {
  const error = Cause.squash(cause);
  return error instanceof Error && error.message.trim().length > 0 ? error.message : fallback;
}

function saveStatusLabel(status: SaveStatus): string {
  switch (status.kind) {
    case "saved":
      return "Saved";
    case "saving":
      return "Saving…";
    case "unsaved":
      return "Unsaved changes";
    case "error":
      return status.message;
  }
}

interface DocsEditorProps {
  readonly environmentId: DocsEnvironmentId;
  readonly docId: string;
  readonly onBack: () => void;
}

export function DocsEditor({ environmentId, docId, onBack }: DocsEditorProps) {
  const docQuery = useEnvironmentQuery(
    serverEnvironment.docsRead({ environmentId, input: { id: docId } }),
  );

  if (docQuery.data === null) {
    return (
      <DocsStatusMessage>
        {docQuery.error ?? (docQuery.isPending ? "Loading document…" : "Document not found.")}
      </DocsStatusMessage>
    );
  }

  // Keyed by document id so switching documents resets the local draft.
  return (
    <DocsWorkspace
      key={docQuery.data.id}
      environmentId={environmentId}
      doc={docQuery.data}
      onBack={onBack}
    />
  );
}

function DocsWorkspace({
  environmentId,
  doc,
  onBack,
}: {
  readonly environmentId: DocsEnvironmentId;
  readonly doc: Doc;
  readonly onBack: () => void;
}) {
  const [draft, setDraft] = useState<DocsDraft>({ title: doc.title, markdown: doc.markdown });
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ kind: "saved" });
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingRef = useRef<DocsDraft | null>(null);
  const timerRef = useRef<number | null>(null);
  const updateDoc = useWebAtomCommand(serverEnvironment.docsUpdate, { reportFailure: false });

  const persist = useCallback(
    async (next: DocsDraft) => {
      const result = await updateDoc({
        environmentId,
        input: { id: doc.id, title: next.title, markdown: next.markdown },
      });
      if (result._tag === "Failure") {
        setSaveStatus({
          kind: "error",
          message: formatCommandFailure(result.cause, "Could not save this document."),
        });
        return;
      }
      // A newer edit may have arrived while this save was in flight; it saves on its own timer.
      setSaveStatus(pendingRef.current === null ? { kind: "saved" } : { kind: "unsaved" });
    },
    [doc.id, environmentId, updateDoc],
  );

  const scheduleSave = useCallback(
    (next: DocsDraft) => {
      pendingRef.current = next;
      setSaveStatus({ kind: "unsaved" });
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        const pending = pendingRef.current;
        if (pending === null) return;
        pendingRef.current = null;
        setSaveStatus({ kind: "saving" });
        void persist(pending);
      }, SAVE_DEBOUNCE_MS);
    },
    [persist],
  );

  // Flush a pending edit when the editor unmounts, so leaving the page never drops typing.
  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const pending = pendingRef.current;
      if (pending !== null) {
        pendingRef.current = null;
        void persist(pending);
      }
    },
    [persist],
  );

  const [editError, setEditError] = useState<string | null>(null);

  const commitMarkdown = (next: DocsDraft): boolean => {
    if (next.markdown.length > DOCS_MAX_MARKDOWN_CHARS) {
      setEditError("This document is too large to add more content to.");
      return false;
    }
    setEditError(null);
    setDraft(next);
    scheduleSave(next);
    return true;
  };

  const readSelection = (): DocsSelection | null => {
    const element = textareaRef.current;
    return element ? { start: element.selectionStart, end: element.selectionEnd } : null;
  };

  const handleTitleChange = (value: string) => {
    commitMarkdown({ title: value.slice(0, DOCS_MAX_TITLE_CHARS), markdown: draft.markdown });
  };

  const handleMarkdownChange = (value: string) => {
    commitMarkdown({ title: draft.title, markdown: value });
  };

  const applyAction = (action: DocsFormatAction) => {
    const element = textareaRef.current;
    const selection = readSelection();
    if (!element || !selection) return;
    const result = applyDocsFormat(element.value, selection, action);
    if (!commitMarkdown({ title: draft.title, markdown: result.value })) return;
    requestAnimationFrame(() => {
      element.focus();
      element.setSelectionRange(result.selection.start, result.selection.end);
    });
  };

  const handleImageFile = (file: File) => {
    const element = textareaRef.current;
    if (!file.type.startsWith("image/")) {
      setEditError("Choose an image file.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setEditError("Images must be 4 MB or smaller.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : null;
      if (dataUrl === null) return;
      const current = element?.value ?? draft.markdown;
      const selection = readSelection() ?? { start: current.length, end: current.length };
      const altText = file.name.replace(/\.[^.]+$/, "");
      const result = insertDocsImage(current, selection, altText, dataUrl);
      commitMarkdown({ title: draft.title, markdown: result.value });
    };
    reader.onerror = () => setEditError("Could not read that image.");
    reader.readAsDataURL(file);
  };

  return (
    <div className="docs-workspace flex h-full min-h-0 flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-border px-4 py-2.5">
        <Button size="sm" variant="ghost" onClick={onBack}>
          <ArrowLeftIcon className="size-4" aria-hidden="true" />
          All documents
        </Button>
        <p role="status" aria-live="polite" className="truncate text-xs text-muted-foreground">
          {editError ?? saveStatusLabel(saveStatus)}
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-1 border-b border-border px-4 py-1.5">
        {TOOLBAR_ACTIONS.map(([action, label]) => (
          <Button
            key={action}
            size="xs"
            variant="ghost"
            onClick={() => applyAction(action)}
          >
            {label}
          </Button>
        ))}
        <Button size="xs" variant="ghost" onClick={() => fileInputRef.current?.click()}>
          Image
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) handleImageFile(file);
          }}
        />
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-2">
        <section className="flex min-h-0 flex-col gap-4 overflow-y-auto border-border px-6 py-6 md:border-r">
          <input
            aria-label="Document title"
            className="docs-title-input"
            placeholder="Untitled document"
            value={draft.title}
            onChange={(event) => handleTitleChange(event.target.value)}
          />
          <textarea
            ref={textareaRef}
            aria-label="Document source"
            className="docs-source"
            spellCheck
            value={draft.markdown}
            onChange={(event) => handleMarkdownChange(event.target.value)}
          />
        </section>

        <section className="min-h-0 overflow-y-auto px-6 py-6 md:px-10 md:py-8">
          <article className="docs-prose" aria-label="Document preview">
            <h1>{draft.title.trim().length > 0 ? draft.title : "Untitled document"}</h1>
            <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeSanitize, docsSanitizeSchema]]}>
              {draft.markdown}
            </ReactMarkdown>
          </article>
        </section>
      </div>
    </div>
  );
}

export function DocsStatusMessage({ children }: { readonly children: ReactNode }) {
  return (
    <div className="flex h-full items-center justify-center p-8 text-sm text-muted-foreground">
      {children}
    </div>
  );
}
