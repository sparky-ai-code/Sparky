import { type KeyboardEvent, type MouseEvent, useEffect, useRef, useState } from "react";

import { cn } from "../../lib/utils";
import {
  type GridPosition,
  type GridSelection,
  cellKey,
  clampPosition,
  columnLabel,
  isNumericText,
  selectionBounds,
  selectionKeys,
} from "./spreadsheetModel";

export interface SpreadsheetGridProps {
  readonly rowCount: number;
  readonly columnCount: number;
  /** Raw input per cell, as the user typed it. */
  readonly cells: Readonly<Record<string, string>>;
  /** Display text per cell, computed by the server. */
  readonly values: Readonly<Record<string, string>>;
  readonly selection: GridSelection;
  readonly onSelectionChange: (selection: GridSelection) => void;
  /** Receives every changed cell in one call. An empty string clears the cell. */
  readonly onCommit: (changes: Record<string, string>) => void;
}

interface EditSession {
  readonly key: string;
  readonly initialValue: string;
  readonly selectAll: boolean;
}

type Move = { readonly row: number; readonly column: number };
const NO_MOVE: Move = { row: 0, column: 0 };

function CellEditor({
  initialValue,
  selectAll,
  onFinish,
}: {
  readonly initialValue: string;
  readonly selectAll: boolean;
  readonly onFinish: (draft: string | null, move: Move, refocus: boolean) => void;
}) {
  const [draft, setDraft] = useState(initialValue);
  const doneRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (input === null) return;
    if (selectAll) {
      input.select();
    } else {
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }, [selectAll]);

  // Enter, Tab, Escape, and blur can all fire for one edit. Only the first one counts.
  const finish = (value: string | null, move: Move, refocus: boolean) => {
    if (doneRef.current) return;
    doneRef.current = true;
    onFinish(value, move, refocus);
  };

  return (
    <input
      ref={inputRef}
      autoFocus
      aria-label="Cell value"
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => finish(draft, NO_MOVE, false)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          finish(draft, { row: event.shiftKey ? -1 : 1, column: 0 }, true);
        } else if (event.key === "Tab") {
          event.preventDefault();
          finish(draft, { row: 0, column: event.shiftKey ? -1 : 1 }, true);
        } else if (event.key === "Escape") {
          event.preventDefault();
          finish(null, NO_MOVE, true);
        }
      }}
      className="h-full w-full bg-background px-2 font-[inherit] text-[13px] text-foreground outline-none ring-1 ring-inset ring-primary"
    />
  );
}

export function SpreadsheetGrid({
  rowCount,
  columnCount,
  cells,
  values,
  selection,
  onSelectionChange,
  onCommit,
}: SpreadsheetGridProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const activeCellRef = useRef<HTMLTableCellElement>(null);
  const dragging = useRef(false);
  const [editing, setEditing] = useState<EditSession | null>(null);

  const bounds = selectionBounds(selection);
  const active = selection.active;
  const rows = Array.from({ length: rowCount }, (_, index) => index + 1);
  const columns = Array.from({ length: columnCount }, (_, index) => index + 1);

  useEffect(() => {
    activeCellRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active.row, active.column]);

  useEffect(() => {
    const stopDragging = () => {
      dragging.current = false;
    };
    window.addEventListener("mouseup", stopDragging);
    return () => window.removeEventListener("mouseup", stopDragging);
  }, []);

  const moveTo = (position: GridPosition, extend: boolean) => {
    const target = clampPosition(position, rowCount, columnCount);
    onSelectionChange(
      extend ? { anchor: selection.anchor, active: target } : { anchor: target, active: target },
    );
  };

  const startEditing = (key: string, initialValue: string, selectAll: boolean) => {
    setEditing({ key, initialValue, selectAll });
  };

  const finishEditing = (
    session: EditSession,
    value: string | null,
    move: Move,
    refocus: boolean,
  ) => {
    setEditing(null);
    if (value !== null && value !== (cells[session.key] ?? "")) {
      onCommit({ [session.key]: value });
    }
    if (move.row !== 0 || move.column !== 0) {
      moveTo({ row: active.row + move.row, column: active.column + move.column }, false);
    }
    if (refocus) {
      requestAnimationFrame(() => containerRef.current?.focus());
    }
  };

  const clearSelection = () => {
    const changes: Record<string, string> = {};
    for (const key of selectionKeys(selection)) {
      if (cells[key] !== undefined) changes[key] = "";
    }
    if (Object.keys(changes).length > 0) onCommit(changes);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (editing !== null) return;
    const activeKey = cellKey(active);
    const step = (row: number, column: number) => {
      event.preventDefault();
      moveTo({ row: active.row + row, column: active.column + column }, event.shiftKey);
    };
    switch (event.key) {
      case "ArrowUp":
        return step(-1, 0);
      case "ArrowDown":
        return step(1, 0);
      case "ArrowLeft":
        return step(0, -1);
      case "ArrowRight":
        return step(0, 1);
      case "Tab":
        event.preventDefault();
        moveTo({ row: active.row, column: active.column + (event.shiftKey ? -1 : 1) }, false);
        return;
      case "Enter":
      case "F2":
        event.preventDefault();
        startEditing(activeKey, cells[activeKey] ?? "", true);
        return;
      case "Delete":
      case "Backspace":
        event.preventDefault();
        clearSelection();
        return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      startEditing(activeKey, event.key, false);
    }
  };

  const onCellMouseDown = (event: MouseEvent<HTMLTableCellElement>, position: GridPosition) => {
    if (event.button !== 0) return;
    dragging.current = true;
    if (event.shiftKey) {
      onSelectionChange({ anchor: selection.anchor, active: position });
    } else {
      onSelectionChange({ anchor: position, active: position });
    }
  };

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      aria-label="Spreadsheet cells"
      onKeyDown={onKeyDown}
      className="relative min-h-0 flex-1 overflow-auto bg-background outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <table className="border-separate border-spacing-0 select-none">
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky top-0 left-0 z-30 h-7 w-12 min-w-12 border-r border-b border-border bg-muted"
            />
            {columns.map((column) => {
              const highlighted = column >= bounds.columnStart && column <= bounds.columnEnd;
              return (
                <th
                  key={column}
                  scope="col"
                  className={cn(
                    "sticky top-0 z-20 h-7 min-w-24 border-r border-b border-border bg-muted px-2 text-center text-[11px] font-medium tracking-wide",
                    highlighted ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {columnLabel(column)}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const rowHighlighted = row >= bounds.rowStart && row <= bounds.rowEnd;
            return (
              <tr key={row}>
                <th
                  scope="row"
                  className={cn(
                    "sticky left-0 z-10 h-7 w-12 min-w-12 border-r border-b border-border bg-muted px-2 text-right text-[11px] font-normal tabular-nums",
                    rowHighlighted ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {row}
                </th>
                {columns.map((column) => {
                  const position = { row, column };
                  const key = cellKey(position);
                  const display = values[key] ?? "";
                  const isActive = active.row === row && active.column === column;
                  const isSelected =
                    row >= bounds.rowStart &&
                    row <= bounds.rowEnd &&
                    column >= bounds.columnStart &&
                    column <= bounds.columnEnd;
                  const isEditing = editing?.key === key;
                  const numeric = isNumericText(display);
                  const isError = display.startsWith("#");
                  return (
                    <td
                      key={column}
                      ref={isActive ? activeCellRef : undefined}
                      data-cell={key}
                      onMouseDown={(event) => onCellMouseDown(event, position)}
                      onMouseEnter={() => {
                        if (dragging.current) {
                          onSelectionChange({ anchor: selection.anchor, active: position });
                        }
                      }}
                      onDoubleClick={() => startEditing(key, cells[key] ?? "", false)}
                      className={cn(
                        "relative h-7 min-w-24 max-w-64 border-r border-b border-border p-0 align-middle text-[13px] tabular-nums",
                        isSelected && "bg-primary/10",
                      )}
                    >
                      {isEditing && editing !== null ? (
                        <CellEditor
                          initialValue={editing.initialValue}
                          selectAll={editing.selectAll}
                          onFinish={(value, move, refocus) =>
                            finishEditing(editing, value, move, refocus)
                          }
                        />
                      ) : (
                        <div
                          className={cn(
                            "h-7 truncate px-2 leading-7",
                            numeric ? "text-right" : "text-left",
                            isError ? "text-destructive" : "text-foreground",
                          )}
                        >
                          {display}
                        </div>
                      )}
                      {isActive ? (
                        <span
                          aria-hidden
                          className="pointer-events-none absolute inset-0 ring-2 ring-inset ring-primary"
                        />
                      ) : null}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
