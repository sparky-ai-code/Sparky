import { isAtomCommandInterrupted, squashAtomCommandFailure } from "@sparky/client-runtime/state/runtime";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";

import { Button } from "../ui/button";
import { toastManager } from "~/components/ui/toast";
import { usePrimaryEnvironment } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { cn } from "~/lib/utils";

import { WhiteboardCanvas } from "./WhiteboardCanvas";

function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function WhiteboardPage() {
  const environment = usePrimaryEnvironment();
  const environmentId = environment?.environmentId ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const listQuery = useEnvironmentQuery(
    environmentId === null ? null : serverEnvironment.whiteboardList({ environmentId, input: {} }),
  );
  const readQuery = useEnvironmentQuery(
    environmentId === null || selectedId === null
      ? null
      : serverEnvironment.whiteboardRead({ environmentId, input: { id: selectedId } }),
  );
  const createWhiteboard = useAtomCommand(serverEnvironment.whiteboardCreate, {
    reportFailure: false,
  });
  const deleteWhiteboard = useAtomCommand(serverEnvironment.whiteboardDelete, {
    reportFailure: false,
  });

  const whiteboards = listQuery.data?.whiteboards ?? [];
  const board = readQuery.data && readQuery.data.id === selectedId ? readQuery.data : null;

  const handleCreate = async () => {
    if (environmentId === null || creating) return;
    setCreating(true);
    try {
      const result = await createWhiteboard({ environmentId, input: {} });
      if (result._tag === "Success") {
        setSelectedId(result.value.id);
        listQuery.refresh();
        return;
      }
      if (!isAtomCommandInterrupted(result)) {
        const cause = squashAtomCommandFailure(result);
        toastManager.add({
          type: "error",
          title: "Unable to create whiteboard",
          description: cause instanceof Error ? cause.message : "The whiteboard could not be created.",
        });
      }
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: string, title: string) => {
    if (environmentId === null) return;
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return;
    const result = await deleteWhiteboard({ environmentId, input: { id } });
    if (result._tag === "Success") {
      if (selectedId === id) setSelectedId(null);
      listQuery.refresh();
      return;
    }
    if (!isAtomCommandInterrupted(result)) {
      const cause = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: "Unable to delete whiteboard",
        description: cause instanceof Error ? cause.message : "The whiteboard could not be deleted.",
      });
    }
  };

  return (
    <main className="flex min-h-0 flex-1 bg-background text-foreground">
      <aside className="flex w-60 shrink-0 flex-col border-r border-border bg-card">
        <div className="flex items-center justify-between px-3 py-2.5">
          <h1 className="text-sm font-medium">Whiteboards</h1>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="New whiteboard"
            title="New whiteboard"
            disabled={environmentId === null || creating}
            onClick={() => void handleCreate()}
          >
            <PlusIcon strokeWidth={1.5} />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {whiteboards.length === 0 && listQuery.data ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">No whiteboards yet.</p>
          ) : null}
          {whiteboards.map((entry) => {
            const isSelected = entry.id === selectedId;
            return (
              <div
                key={entry.id}
                className={cn(
                  "group flex items-center gap-1 rounded-md pr-1 transition-colors",
                  isSelected
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <button
                  type="button"
                  aria-current={isSelected ? "true" : undefined}
                  onClick={() => setSelectedId(entry.id)}
                  className="min-w-0 flex-1 px-2 py-1.5 text-left"
                >
                  <span className="block truncate text-sm">{entry.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {formatUpdatedAt(entry.updatedAt)}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${entry.title}`}
                  onClick={() => void handleDelete(entry.id, entry.title)}
                  className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
                >
                  <Trash2Icon className="size-3.5" strokeWidth={1.5} />
                </button>
              </div>
            );
          })}
        </div>
      </aside>

      <section className="relative min-w-0 flex-1">
        {environmentId !== null && board ? (
          <WhiteboardCanvas
            key={board.id}
            environmentId={environmentId}
            board={board}
            onSaved={listQuery.refresh}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <p className="text-sm text-muted-foreground">
              {selectedId === null
                ? "Select a whiteboard, or create a new one."
                : "Loading whiteboard."}
            </p>
            {selectedId === null ? (
              <Button variant="outline" size="sm" disabled={environmentId === null || creating} onClick={() => void handleCreate()}>
                New whiteboard
              </Button>
            ) : null}
          </div>
        )}
      </section>
    </main>
  );
}
