import { isAtomCommandInterrupted, squashAtomCommandFailure } from "@sparky/client-runtime/state/runtime";
import type { SpreadsheetCells, SpreadsheetSnapshot, SpreadsheetUpdateInput } from "@sparky/contracts";
import { DownloadIcon, PlusIcon, UploadIcon } from "lucide-react";
import { type ChangeEvent, useRef, useState } from "react";

import { toastManager } from "~/components/ui/toast";
import { usePrimaryEnvironment } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { cn } from "~/lib/utils";

import { Button } from "../ui/button";
import { csvRowsToSheet, parseCsv, serializeCsv, sheetToCsvRows } from "./csv";
import { SpreadsheetGrid } from "./SpreadsheetGrid";
import {
  type GridPosition,
  type GridSelection,
  cellKey,
  formatSummaryNumber,
  selectionKeys,
  summarizeSelection,
} from "./spreadsheetModel";

const ORIGIN: GridPosition = { row: 1, column: 1 };
const ORIGIN_SELECTION: GridSelection = { anchor: ORIGIN, active: ORIGIN };

function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
}

/** Empty strings clear a cell, so they are removed from the sparse map. */
function applyCellChanges(
  cells: SpreadsheetCells,
  changes: Readonly<Record<string, string>>,
): SpreadsheetCells {
  const next: Record<string, string> = { ...cells };
  for (const [key, value] of Object.entries(changes)) {
    if (value === "") {
      delete next[key];
    } else {
      next[key] = value;
    }
  }
  return next;
}

function csvFileName(title: string): string {
  const cleaned = title.replace(/[\\/:*?"<>|]+/g, " ").trim();
  return `${cleaned.length > 0 ? cleaned : "spreadsheet"}.csv`;
}

export function SpreadsheetPage() {
  const environment = usePrimaryEnvironment();
  const environmentId = environment?.environmentId ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selection, setSelection] = useState<GridSelection>(ORIGIN_SELECTION);
  const [creating, setCreating] = useState(false);
  // Snapshots returned by the server after each successful write, keyed by id.
  const [savedSheets, setSavedSheets] = useState<Record<string, SpreadsheetSnapshot>>({});
  const savedRef = useRef<Record<string, SpreadsheetSnapshot>>({});
  // Saves run one at a time, so each write starts from the snapshot the previous write returned.
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const fileInputRef = useRef<HTMLInputElement>(null);

  const listQuery = useEnvironmentQuery(
    environmentId === null ? null : serverEnvironment.spreadsheetList({ environmentId, input: {} }),
  );
  const readQuery = useEnvironmentQuery(
    environmentId === null || selectedId === null
      ? null
      : serverEnvironment.spreadsheetRead({ environmentId, input: { id: selectedId } }),
  );
  const createSpreadsheet = useAtomCommand(serverEnvironment.spreadsheetCreate, {
    reportFailure: false,
  });
  const updateSpreadsheet = useAtomCommand(serverEnvironment.spreadsheetUpdate, {
    reportFailure: false,
  });

  const spreadsheets = listQuery.data?.spreadsheets ?? [];
  const fetched = readQuery.data && readQuery.data.id === selectedId ? readQuery.data : null;
  const sheet =
    (selectedId === null ? undefined : savedSheets[selectedId]) ?? fetched;

  const selectSheet = (id: string) => {
    setSelectedId(id);
    setSelection(ORIGIN_SELECTION);
  };

  const runSave = (
    base: SpreadsheetSnapshot,
    build: (current: SpreadsheetSnapshot) => Omit<SpreadsheetUpdateInput, "id">,
  ) => {
    if (environmentId === null) return;
    const id = base.id;
    saveQueueRef.current = saveQueueRef.current.then(async () => {
      const current = savedRef.current[id] ?? base;
      const result = await updateSpreadsheet({
        environmentId,
        input: { id, ...build(current) },
      });
      if (result._tag === "Success") {
        savedRef.current = { ...savedRef.current, [id]: result.value };
        setSavedSheets(savedRef.current);
        listQuery.refresh();
        return;
      }
      if (!isAtomCommandInterrupted(result)) {
        const cause = squashAtomCommandFailure(result);
        toastManager.add({
          type: "error",
          title: "Unable to save spreadsheet",
          description: cause instanceof Error ? cause.message : "The spreadsheet could not be saved.",
        });
      }
    });
  };

  const commitCells = (changes: Record<string, string>) => {
    if (sheet === null) return;
    runSave(sheet, (current) => ({ cells: applyCellChanges(current.cells, changes) }));
  };

  const commitTitle = (title: string) => {
    if (sheet === null) return;
    const trimmed = title.trim();
    if (trimmed === sheet.title) return;
    runSave(sheet, () => ({ title: trimmed }));
  };

  const handleCreate = async () => {
    if (environmentId === null || creating) return;
    setCreating(true);
    try {
      const result = await createSpreadsheet({ environmentId, input: {} });
      if (result._tag === "Success") {
        savedRef.current = { ...savedRef.current, [result.value.id]: result.value };
        setSavedSheets(savedRef.current);
        selectSheet(result.value.id);
        listQuery.refresh();
        return;
      }
      if (!isAtomCommandInterrupted(result)) {
        const cause = squashAtomCommandFailure(result);
        toastManager.add({
          type: "error",
          title: "Unable to create spreadsheet",
          description: cause instanceof Error ? cause.message : "The spreadsheet could not be created.",
        });
      }
    } finally {
      setCreating(false);
    }
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file === undefined || sheet === null) return;
    const parsed = csvRowsToSheet(parseCsv(await file.text()));
    if (!parsed.ok) {
      toastManager.add({
        type: "error",
        title: "Unable to import CSV",
        description: parsed.message,
      });
      return;
    }
    if (!window.confirm(`Replace the contents of "${sheet.title}" with ${file.name}?`)) return;
    const { cells, rowCount, columnCount } = parsed;
    runSave(sheet, () => ({ cells, rowCount, columnCount }));
    setSelection(ORIGIN_SELECTION);
  };

  const handleExport = () => {
    if (sheet === null) return;
    const csv = serializeCsv(sheetToCsvRows(sheet.cells, sheet.values));
    // The byte order mark tells Excel to read the file as UTF-8.
    const url = URL.createObjectURL(
      new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = csvFileName(sheet.title);
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const activeKey = cellKey(selection.active);
  const summary =
    sheet === null ? null : summarizeSelection(selectionKeys(selection), sheet.values);

  return (
    <main className="flex min-h-0 flex-1 bg-background text-foreground">
      <aside className="flex w-60 shrink-0 flex-col border-r border-border bg-card">
        <div className="flex items-center justify-between px-3 py-2.5">
          <h1 className="text-sm font-medium">Spreadsheets</h1>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="New spreadsheet"
            title="New spreadsheet"
            disabled={environmentId === null || creating}
            onClick={() => void handleCreate()}
          >
            <PlusIcon strokeWidth={1.5} />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {spreadsheets.length === 0 && listQuery.data ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">No spreadsheets yet.</p>
          ) : null}
          {spreadsheets.map((entry) => {
            const isSelected = entry.id === selectedId;
            return (
              <button
                key={entry.id}
                type="button"
                aria-current={isSelected ? "true" : undefined}
                onClick={() => selectSheet(entry.id)}
                className={cn(
                  "flex w-full min-w-0 flex-col rounded-md px-2 py-1.5 text-left transition-colors",
                  isSelected
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <span className="block truncate text-sm">{entry.title}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {formatUpdatedAt(entry.updatedAt)}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        {sheet !== null ? (
          <>
            <header className="flex items-center gap-2 border-b border-border px-3 py-2">
              <input
                key={`${sheet.id}:${sheet.title}`}
                aria-label="Spreadsheet title"
                defaultValue={sheet.title}
                onBlur={(event) => commitTitle(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
                className="min-w-0 flex-1 bg-transparent text-sm font-medium outline-none"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadIcon strokeWidth={1.5} />
                Import CSV
              </Button>
              <Button variant="outline" size="sm" onClick={handleExport}>
                <DownloadIcon strokeWidth={1.5} />
                Export CSV
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(event) => void handleImportFile(event)}
              />
            </header>

            <div className="flex items-center gap-3 border-b border-border px-3 py-1.5 text-xs">
              <span className="w-12 shrink-0 tabular-nums text-muted-foreground">{activeKey}</span>
              <span className="min-w-0 flex-1 truncate text-foreground">
                {sheet.cells[activeKey] ?? ""}
              </span>
            </div>

            <div className="flex min-h-0 flex-1 flex-col">
              <SpreadsheetGrid
                key={sheet.id}
                rowCount={sheet.rowCount}
                columnCount={sheet.columnCount}
                cells={sheet.cells}
                values={sheet.values}
                selection={selection}
                onSelectionChange={setSelection}
                onCommit={commitCells}
              />
            </div>

            <footer className="flex items-center gap-4 border-t border-border px-3 py-1.5 text-xs tabular-nums text-muted-foreground">
              <span>{selectionKeys(selection).length} selected</span>
              {summary !== null && summary.numericCount > 0 ? (
                <>
                  <span>Sum {formatSummaryNumber(summary.sum)}</span>
                  <span>Average {formatSummaryNumber(summary.average ?? 0)}</span>
                  <span>Count {summary.numericCount}</span>
                </>
              ) : null}
            </footer>
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <p className="text-sm text-muted-foreground">
              {selectedId === null
                ? "Select a spreadsheet, or create a new one."
                : "Loading spreadsheet."}
            </p>
            {selectedId === null ? (
              <Button
                variant="outline"
                size="sm"
                disabled={environmentId === null || creating}
                onClick={() => void handleCreate()}
              >
                New spreadsheet
              </Button>
            ) : null}
          </div>
        )}
      </section>
    </main>
  );
}
