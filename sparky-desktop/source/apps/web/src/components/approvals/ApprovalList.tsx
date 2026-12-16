import { ArrowUpRightIcon } from "lucide-react";
import { useState } from "react";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { ACTION_LABELS, filterInbox, type ApprovalRow, type ApprovalTarget } from "./inbox";

function Filter(props: {
  label: string;
  value: string;
  options: ReadonlyMap<string, string>;
  onChange: (value: string) => void;
}) {
  const options = [
    { value: "", label: props.label },
    ...Array.from(props.options, ([value, label]) => ({ value, label })),
  ];
  return (
    <Select
      items={options}
      value={props.value}
      onValueChange={(value) => props.onChange(value ?? "")}
    >
      <SelectTrigger size="sm" aria-label={props.label} className="min-w-0">
        <SelectValue />
      </SelectTrigger>
      <SelectPopup>
        {options.map(({ value, label }) => (
          <SelectItem key={value} value={value}>
            {label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

export function ApprovalList(props: {
  rows: ReadonlyArray<ApprovalRow>;
  offline: boolean;
  unverified: number;
  onOpen: (target: ApprovalTarget) => void;
}) {
  const [project, setProject] = useState("");
  const [action, setAction] = useState("");
  const projects = new Map(
    props.rows.map((row) => [row.projectKey, row.project + " · " + row.environment]),
  );
  const selected = projects.has(project) ? project : "";
  const matches = filterInbox(props.rows, selected, action);
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Filter label="All projects" options={projects} value={selected} onChange={setProject} />
        <Filter
          label="All actions"
          options={new Map(Object.entries(ACTION_LABELS))}
          value={action}
          onChange={setAction}
        />
      </div>
      <div role="status" className="mt-3 text-xs text-muted-foreground">
        {props.offline && <p>Some environments are not connected. Their requests are not shown.</p>}
        {props.unverified > 0 && (
          <p>
            Waiting for current details from {props.unverified}{" "}
            {props.unverified === 1 ? "worker" : "workers"}.
          </p>
        )}
        {matches.length === 0 && props.rows.length > 0 && <p>No requests match these filters.</p>}
        {!props.offline && props.unverified === 0 && !props.rows.length && (
          <p>No visible workers are waiting for approval.</p>
        )}
      </div>
      <ul className="divide-y divide-border">
        {matches.map((row) => (
          <li key={row.target.key}>
            <button
              type="button"
              onClick={() => props.onOpen(row.target)}
              className="flex w-full items-center gap-3 rounded-lg px-2 py-3 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="min-w-0 flex-1 space-y-1">
                <span className="block break-words text-sm font-medium">
                  <bdi>{row.worker}</bdi> · {ACTION_LABELS[row.kind]} #{row.position}
                </span>
                <span className="block break-words text-xs text-muted-foreground">
                  <bdi>{row.project}</bdi> · <bdi>{row.environment}</bdi> ·{" "}
                  <bdi>{row.branch ?? "Branch unavailable"}</bdi>
                </span>
                <time className="block text-xs text-muted-foreground" dateTime={row.createdAt}>
                  {new Date(row.createdAt).toLocaleString()}
                </time>
              </span>
              <span className="flex items-center gap-1 text-xs font-medium">
                Review <ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
