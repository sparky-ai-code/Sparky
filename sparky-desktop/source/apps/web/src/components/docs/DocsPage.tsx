import * as Cause from "effect/Cause";
import { PlusIcon } from "lucide-react";
import type { DocSummary } from "@sparky/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { usePrimaryEnvironment } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand as useWebAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { DocsEditor, type DocsEnvironmentId, DocsStatusMessage } from "./DocsEditor";
import { createDocsUpdatedAtFormatter } from "./docsMarkdown";
import "./docs.css";

function formatCommandFailure(cause: Cause.Cause<unknown>, fallback: string): string {
  const error = Cause.squash(cause);
  return error instanceof Error && error.message.trim().length > 0 ? error.message : fallback;
}

export function DocsPage({ docId }: { readonly docId: string | null }) {
  const environment = usePrimaryEnvironment();
  const navigate = useNavigate();
  const environmentId = environment?.environmentId ?? null;

  if (environmentId === null) {
    return (
      <DocsStatusMessage>Connect to a Sparky environment to open documents.</DocsStatusMessage>
    );
  }

  const openDoc = (id: string | null) => {
    void navigate({ to: "/docs", search: id === null ? {} : { doc: id } });
  };

  return (
    <div className="docs-page flex h-full min-h-0 flex-col">
      {docId === null ? (
        <DocsList environmentId={environmentId} onOpen={(id) => openDoc(id)} />
      ) : (
        <DocsEditor
          environmentId={environmentId}
          docId={docId}
          onBack={() => openDoc(null)}
        />
      )}
    </div>
  );
}

function DocsList({
  environmentId,
  onOpen,
}: {
  readonly environmentId: DocsEnvironmentId;
  readonly onOpen: (id: string) => void;
}) {
  const docsQuery = useEnvironmentQuery(serverEnvironment.docsList({ environmentId, input: {} }));
  const createDoc = useWebAtomCommand(serverEnvironment.docsCreate, { reportFailure: false });
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const docs: readonly DocSummary[] = docsQuery.data?.docs ?? [];

  const create = async () => {
    setCreating(true);
    setActionError(null);
    const result = await createDoc({ environmentId, input: {} });
    setCreating(false);
    if (result._tag === "Failure") {
      setActionError(formatCommandFailure(result.cause, "Could not create a document."));
      return;
    }
    onOpen(result.value.id);
  };

  const loadError = docsQuery.error;
  const formatDocsUpdatedAt = createDocsUpdatedAtFormatter(new Date());

  return (
    <>
      <header className="flex items-center justify-between gap-4 border-b border-border px-6 py-4">
        <h1 className="docs-list-heading">Documents</h1>
        <Button size="sm" onClick={() => void create()} disabled={creating}>
          <PlusIcon className="size-4" aria-hidden="true" />
          New document
        </Button>
      </header>

      {actionError !== null || loadError !== null ? (
        <p role="alert" className="px-6 pt-4 text-sm text-destructive">
          {actionError ?? loadError}
        </p>
      ) : null}

      {docsQuery.isPending && docs.length === 0 ? (
        <p className="px-6 py-10 text-sm text-muted-foreground">Loading documents…</p>
      ) : null}

      {!docsQuery.isPending && docs.length === 0 && loadError === null ? (
        <p className="px-6 py-10 text-sm text-muted-foreground">
          No documents yet. Create one to start writing.
        </p>
      ) : null}

      <ul className="min-h-0 flex-1 overflow-y-auto">
        {docs.map((doc) => (
          <li key={doc.id} className="border-b border-border">
            <button
              type="button"
              onClick={() => onOpen(doc.id)}
              className="flex w-full items-baseline justify-between gap-6 px-6 py-3.5 text-left hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <span className="docs-list-title truncate">{doc.title}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {formatDocsUpdatedAt(doc.updatedAt)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
