import { useState } from "react";
import { Button } from "../ui/button";
import {
  acknowledge,
  allEntries,
  matches,
  MAX_CHATS,
  reasons,
  remind,
  review,
  saveFilter,
  type Chat,
  type Entry,
  type Filter,
  type Preferences,
  type Row,
} from "./catchUp";

type Update = (change: (previous: Preferences) => Preferences) => void;
const field = "h-8 min-w-0 rounded-lg border border-input bg-background px-2 text-xs";
const labels = {
  all: "All",
  question: "Questions",
  plan: "Plans ready",
  failure: "Failures",
  pending: "To review",
  reviewed: "Reviewed",
  due: "Due",
  later: "Later",
};
const kind = { question: "Question", plan: "Plan ready", failure: "Failed", result: "Result" };

function localMinute(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function ResultActions({ row, update }: { row: Row; update: Update }) {
  const [editing, setEditing] = useState(false);
  const [invalid, setInvalid] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button
        size="xs"
        variant="outline"
        onClick={() => update((s) => review(s, row.entry, !row.reviewed))}
      >
        {row.reviewed ? "Mark unreviewed" : "Mark reviewed"}
      </Button>
      <Button
        size="xs"
        variant="ghost"
        aria-expanded={editing}
        onClick={() => {
          setEditing(!editing);
          setInvalid(false);
        }}
      >
        {row.at === undefined ? "Remind me" : "Reschedule"}
      </Button>
      {row.at !== undefined && (
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            update((s) => remind(s, row.entry, null));
            setEditing(false);
          }}
        >
          {row.due ? "Dismiss" : "Cancel reminder"}
        </Button>
      )}
      {editing && (
        <form
          className="flex w-full flex-wrap items-center gap-2 pt-1"
          onSubmit={(event) => {
            event.preventDefault();
            const value = new FormData(event.currentTarget).get("at");
            const at = typeof value === "string" ? Date.parse(value) : NaN;
            if (!Number.isFinite(at) || at <= Date.now() || localMinute(new Date(at)) !== value) {
              setInvalid(true);
              return;
            }
            update((s) => remind(s, row.entry, at));
            setEditing(false);
          }}
        >
          <input
            type="datetime-local"
            max="9999-12-31T23:59"
            name="at"
            className={field}
            required
            aria-label="Remind me at local time"
            aria-invalid={invalid}
            defaultValue={localMinute(new Date(row.later ? row.at! : Date.now() + 3_600_000))}
          />
          <Button type="submit" size="xs">
            Save reminder
          </Button>
          <span className="w-full text-xs text-muted-foreground" role="status">
            {invalid
              ? "Choose a valid future local time."
              : "Returns here on this device. No alert or new run."}
          </span>
        </form>
      )}
    </div>
  );
}

function Filters({
  filter,
  onChange,
  chats,
  preferences,
  update,
}: {
  filter: Filter;
  onChange: (filter: Filter) => void;
  chats: readonly Chat[];
  preferences: Preferences;
  update: Update;
}) {
  const [name, setName] = useState("");
  const projects = new Map(
    chats.map((chat) => [chat.projectKey, chat.project + " · " + chat.environment]),
  );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <select
          className={field + " flex-1"}
          aria-label="Project"
          value={filter.project}
          onChange={(event) => onChange({ ...filter, project: event.target.value })}
        >
          <option value="">All projects</option>
          {filter.project && !projects.has(filter.project) && (
            <option value={filter.project}>Project unavailable</option>
          )}
          {[...projects].map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-xs">
          <input
            type="checkbox"
            checked={filter.changed}
            onChange={(event) => onChange({ ...filter, changed: event.target.checked })}
          />
          Since my last check
        </label>
        <Button size="xs" variant="ghost" onClick={() => onChange(allEntries)}>
          Reset
        </Button>
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by reason">
        {reasons.map((reason) => (
          <Button
            key={reason}
            size="xs"
            variant={filter.reason === reason ? "secondary" : "ghost"}
            aria-pressed={filter.reason === reason}
            onClick={() => onChange({ ...filter, reason })}
          >
            {labels[reason]}
          </Button>
        ))}
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground">
          Saved filters ({preferences.filters.length})
        </summary>
        <div className="mt-2 flex flex-wrap gap-1">
          {preferences.filters.map((saved) => (
            <span key={saved.name} className="inline-flex items-center">
              <Button size="xs" variant="outline" onClick={() => onChange(saved.filter)}>
                {saved.name}
              </Button>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={"Remove filter " + saved.name}
                onClick={() =>
                  update((s) => ({ ...s, filters: s.filters.filter((f) => f.name !== saved.name) }))
                }
              >
                ×
              </Button>
            </span>
          ))}
        </div>
        <form
          className="mt-1 flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            update((state) => saveFilter(state, name, filter));
            setName("");
          }}
        >
          <input
            className={field + " flex-1"}
            value={name}
            aria-label="Filter name"
            placeholder="Filter name"
            maxLength={48}
            required
            onChange={(event) => setName(event.target.value)}
          />
          <Button size="xs" variant="outline" type="submit" disabled={!name.trim()}>
            {preferences.filters.some((f) => f.name === name.trim())
              ? "Update filter"
              : "Save filter"}
          </Button>
        </form>
      </details>
    </div>
  );
}

export function CatchUpList(props: {
  rows: readonly Row[];
  chats: readonly Chat[];
  unavailable: readonly string[];
  pendingDetails: number;
  preferences: Preferences;
  update: Update;
  onOpen: (entry: Entry) => void;
}) {
  const { chats, rows, preferences, update } = props;
  const [filter, setFilter] = useState<Filter>(allEntries);
  const available = new Map(chats.map((chat) => [chat.key, chat]));
  const followed = new Set(preferences.followed);
  const shown = rows.filter((row) => matches(row, filter));
  const grouped = new Map<string, Row[]>();
  for (const row of shown) {
    const id = row.entry.chat.projectKey;
    const group = grouped.get(id);
    if (group) group.push(row);
    else grouped.set(id, [row]);
  }
  const pending = shown.filter((row) => row.pending);
  const next = pending[0];
  return (
    <div className="space-y-3">
      <Filters
        filter={filter}
        onChange={setFilter}
        chats={chats}
        preferences={preferences}
        update={update}
      />
      <div className="border-y border-border py-2 text-xs">
        <select
          className={field + " w-full"}
          aria-label="Follow a chat for results"
          disabled={followed.size >= MAX_CHATS || !chats.length}
          value=""
          onChange={(event) => {
            const id = event.target.value;
            if (!available.has(id)) return;
            update((s) =>
              s.followed.length >= MAX_CHATS || s.followed.includes(id)
                ? s
                : { ...s, followed: [...s.followed, id] },
            );
          }}
        >
          <option value="">
            Follow a chat for results ({followed.size}/{MAX_CHATS})
          </option>
          {chats
            .filter((chat) => !followed.has(chat.key))
            .map((chat) => (
              <option key={chat.key} value={chat.key}>
                {chat.project} · {chat.environment} · {chat.shell.title}
              </option>
            ))}
        </select>
        {preferences.followed.map((id) => {
          const chat = available.get(id);
          return (
            <div key={id} className="mt-1 flex items-center gap-1">
              <span className="flex-1 truncate">
                {chat ? (
                  <>
                    <bdi>{chat.project}</bdi> · <bdi>{chat.environment}</bdi> ·{" "}
                    <bdi>{chat.shell.title}</bdi>
                  </>
                ) : (
                  "Chat unavailable"
                )}
              </span>
              <Button
                size="xs"
                variant="ghost"
                onClick={() =>
                  update((s) => ({
                    ...s,
                    followed: s.followed.filter((key) => key !== id),
                  }))
                }
              >
                Unfollow
              </Button>
            </div>
          );
        })}
        {followed.size > 0 && (
          <p className="mt-1 text-muted-foreground">
            Only recent replies in loaded history appear. Unfollowing pauses their reminders.
          </p>
        )}
      </div>
      <div className="space-y-1 text-xs text-muted-foreground" role="status">
        {props.unavailable.length > 0 && (
          <p>Unavailable: {props.unavailable.join(", ")}. Their chats are excluded.</p>
        )}
        {props.pendingDetails > 0 && (
          <p>Waiting for current results from {props.pendingDetails} followed chats.</p>
        )}
        <p>
          {shown.length} of {rows.length} entries · {pending.length} to review
        </p>
        {!shown.length && (
          <p>
            {rows.length
              ? "No entries match. Reset filters or check Later."
              : "No entries in the available chats."}
          </p>
        )}
      </div>
      {shown.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {next && (
            <Button size="xs" onClick={() => props.onOpen(next.entry)}>
              Next unreviewed
            </Button>
          )}
          <Button
            size="xs"
            variant="outline"
            disabled={!shown.some((row) => row.changed)}
            onClick={() => update((s) => acknowledge(s, shown))}
          >
            Acknowledge shown
          </Button>
          <span className="w-full text-xs text-muted-foreground">
            Acknowledging changes doesn’t mark results reviewed.
          </span>
        </div>
      )}
      {[...grouped].map(([id, group]) => {
        const chat = group[0]!.entry.chat;
        return (
          <section key={id}>
            <h3 className="break-words text-sm font-semibold">
              <bdi>{chat.project}</bdi> · <bdi>{chat.environment}</bdi> ({group.length})
            </h3>
            <ul className="divide-y divide-border">
              {group.map((row) => {
                const { entry } = row;
                return (
                  <li key={entry.key} className="py-2">
                    <button
                      type="button"
                      className="block w-full rounded-md py-1 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => props.onOpen(entry)}
                    >
                      <span className="block break-words text-sm">
                        <bdi>{entry.chat.shell.title}</bdi> · {kind[entry.kind]}
                        {entry.kind === "result" &&
                          entry.ordinal !== undefined &&
                          " #" + entry.ordinal}
                        {entry.kind === "result" &&
                          (row.reviewed ? " · Reviewed" : " · Unreviewed")}{" "}
                        ↗
                      </span>
                      <time className="text-xs text-muted-foreground" dateTime={entry.time}>
                        {new Date(entry.time).toLocaleString()}
                      </time>
                      {row.at !== undefined && (
                        <span className="ml-2 text-xs font-medium">
                          {row.due ? "Reminder due" : "Later"} · {new Date(row.at).toLocaleString()}
                        </span>
                      )}
                    </button>
                    {entry.kind === "result" && <ResultActions row={row} update={update} />}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
