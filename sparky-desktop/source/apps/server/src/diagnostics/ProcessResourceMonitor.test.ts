import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as ProcessResourceMonitor from "./ProcessResourceMonitor.ts";

describe("ProcessResourceMonitor", () => {
  it("coalesces timer and UI-triggered samples while allowing the next poll", () => {
    expect(ProcessResourceMonitor.shouldStartProcessResourceSample(0, 100_000)).toBe(true);
    expect(ProcessResourceMonitor.shouldStartProcessResourceSample(100_000, 100_001)).toBe(false);
    expect(ProcessResourceMonitor.shouldStartProcessResourceSample(100_000, 104_999)).toBe(false);
    expect(ProcessResourceMonitor.shouldStartProcessResourceSample(100_000, 105_000)).toBe(true);
    expect(ProcessResourceMonitor.shouldStartProcessResourceSample(100_000, 99_000)).toBe(true);
  });

  it("avoids continuous process enumeration when resource history is not being viewed", () => {
    expect(ProcessResourceMonitor.shouldSampleProcessResources(0, 100_000)).toBe(false);
    expect(ProcessResourceMonitor.shouldSampleProcessResources(100_000, 105_000)).toBe(true);
    expect(ProcessResourceMonitor.shouldSampleProcessResources(100_000, 160_000)).toBe(true);
    expect(ProcessResourceMonitor.shouldSampleProcessResources(100_000, 160_001)).toBe(false);
  });

  it("retains newest eligible arrivals across batches and clock adjustments", () => {
    const now = 10_000_000;
    const limit = 20_000;
    const threshold = now - 3_600_000;
    const sample = (pid: number, sampledAtMs: number) => ({
      sampledAt: DateTime.makeUnsafe(sampledAtMs),
      sampledAtMs,
      processKey: String(pid),
      pid,
      ppid: 0,
      command: "node",
      cpuPercent: 0,
      rssBytes: 0,
      depth: 0,
      isServerRoot: true,
    });
    const previous = Array.from({ length: limit }, (_, index) =>
      sample(index, index % 13 === 0 ? threshold - 1 : threshold),
    );
    const incoming = Array.from({ length: 5000 }, (_, index) =>
      sample(limit + index, index % 5 === 0 ? threshold - 1 : now - (index % 7)),
    );
    const before = previous.slice();
    const newBefore = incoming.slice();
    const expected = [...previous, ...incoming]
      .filter((entry) => entry.sampledAtMs >= threshold)
      .slice(-limit);
    const result = ProcessResourceMonitor.appendRetainedProcessSamples(previous, incoming, now);
    expect(result).toEqual(expected);
    expect(result.length).toBe(limit);
    expect(previous).toEqual(before);
    expect(incoming).toEqual(newBefore);
    expect(
      ProcessResourceMonitor.appendRetainedProcessSamples([], [sample(1, threshold)], now),
    ).toHaveLength(1);
    expect(
      ProcessResourceMonitor.appendRetainedProcessSamples([sample(1, threshold - 1)], [], now),
    ).toHaveLength(0);
  });

  it.effect("places a sample at the window end in the final resource bucket", () =>
    Effect.sync(() => {
      const readAt = DateTime.makeUnsafe("2026-05-05T10:00:20.000Z");
      const sampledAtMs = DateTime.toEpochMillis(readAt);
      const samples = ProcessResourceMonitor.collectMonitoredSamples({
        serverPid: 100,
        sampledAt: readAt,
        sampledAtMs,
        rows: [
          {
            pid: 100,
            ppid: 1,
            pgid: 100,
            status: "R",
            cpuPercent: 15,
            rssBytes: 1024,
            elapsed: "00:10",
            command: "sparky server",
          },
        ],
      });
      const result = ProcessResourceMonitor.aggregateProcessResourceHistory({
        samples,
        readAt,
        readAtMs: sampledAtMs,
        windowMs: 20_000,
        bucketMs: 10_000,
        lastFailure: null,
      });
      expect(result.buckets).toHaveLength(2);
      expect(result.buckets[0]?.maxCpuPercent).toBe(0);
      expect(result.buckets[1]?.maxCpuPercent).toBe(15);
    }),
  );

  it.effect("keeps the latest process sample when input history is out of order", () =>
    Effect.sync(() => {
      const early = DateTime.makeUnsafe("2026-05-05T10:00:00.000Z");
      const late = DateTime.makeUnsafe("2026-05-05T10:00:05.000Z");
      const row = {
        pid: 100,
        ppid: 1,
        pgid: 100,
        status: "R",
        cpuPercent: 10,
        rssBytes: 1_024,
        elapsed: "00:10",
        command: "sparky server",
      };
      const samples = [
        ...ProcessResourceMonitor.collectMonitoredSamples({
          serverPid: 100,
          rows: [{ ...row, cpuPercent: 20, rssBytes: 2_048 }],
          sampledAt: late,
          sampledAtMs: DateTime.toEpochMillis(late),
        }),
        ...ProcessResourceMonitor.collectMonitoredSamples({
          serverPid: 100,
          rows: [row],
          sampledAt: early,
          sampledAtMs: DateTime.toEpochMillis(early),
        }),
      ];
      const result = ProcessResourceMonitor.aggregateProcessResourceHistory({
        samples,
        readAt: late,
        readAtMs: DateTime.toEpochMillis(late),
        windowMs: 60_000,
        bucketMs: 10_000,
        lastFailure: null,
      });
      expect(result.topProcesses[0]?.currentCpuPercent).toBe(20);
      expect(result.topProcesses[0]?.maxRssBytes).toBe(2_048);
      expect(result.topProcesses[0]?.sampleCount).toBe(2);
    }),
  );

  it.effect("keeps out-of-order boundary samples in the same summary and bucket", () =>
    Effect.sync(() => {
      const sample = (sampledAtMs: number, cpuPercent: number) => ({
        sampledAt: DateTime.makeUnsafe(sampledAtMs),
        sampledAtMs,
        processKey: "1:node",
        pid: 1,
        ppid: 0,
        command: "node",
        cpuPercent,
        rssBytes: cpuPercent * 1024,
        depth: 0,
        isServerRoot: true,
      });
      const summary = ProcessResourceMonitor.aggregateProcessResourceHistory({
        samples: [
          sample(9_500, 20),
          sample(4_999, 5),
          sample(10_000, 30),
          sample(10_500, 40),
          sample(5_000, 10),
        ],
        readAt: DateTime.makeUnsafe(10_000),
        readAtMs: 10_000,
        windowMs: 5_000,
        bucketMs: 1_000,
        lastFailure: null,
      });
      expect(summary.retainedSampleCount).toBe(5);
      expect(summary.topProcesses[0]?.sampleCount).toBe(4);
      expect(summary.topProcesses[0]?.currentCpuPercent).toBe(40);
      expect(summary.totalCpuSecondsApprox).toBe(5);
      expect(summary.buckets.map((bucket) => bucket.avgCpuPercent)).toEqual([10, 0, 0, 0, 25]);
    }),
  );

  it.effect("samples the server root process and descendants", () =>
    Effect.sync(() => {
      const sampledAt = DateTime.makeUnsafe("2026-05-05T10:00:00.000Z");
      const samples = ProcessResourceMonitor.collectMonitoredSamples({
        serverPid: 100,
        sampledAt,
        sampledAtMs: DateTime.toEpochMillis(sampledAt),
        rows: [
          {
            pid: 100,
            ppid: 1,
            pgid: 100,
            status: "S",
            cpuPercent: 2,
            rssBytes: 1_000,
            elapsed: "01:00",
            command: "t3 server",
          },
          {
            pid: 101,
            ppid: 100,
            pgid: 100,
            status: "S",
            cpuPercent: 10,
            rssBytes: 2_000,
            elapsed: "00:20",
            command: "codex app-server",
          },
          {
            pid: 102,
            ppid: 101,
            pgid: 100,
            status: "R",
            cpuPercent: 50,
            rssBytes: 3_000,
            elapsed: "00:05",
            command: "rg needle",
          },
          {
            pid: 200,
            ppid: 1,
            pgid: 200,
            status: "R",
            cpuPercent: 99,
            rssBytes: 9_000,
            elapsed: "00:05",
            command: "unrelated",
          },
        ],
      });

      expect(samples.map((sample) => sample.pid)).toEqual([100, 101, 102]);
      expect(samples.map((sample) => sample.depth)).toEqual([0, 1, 2]);
      expect(samples[0]?.isServerRoot).toBe(true);
      expect(samples[1]?.isServerRoot).toBe(false);
    }),
  );

  it.effect("rolls samples up by process and CPU time", () =>
    Effect.sync(() => {
      const firstAt = DateTime.makeUnsafe("2026-05-05T10:00:00.000Z");
      const secondAt = DateTime.makeUnsafe("2026-05-05T10:00:05.000Z");
      const samples = [
        ...ProcessResourceMonitor.collectMonitoredSamples({
          serverPid: 100,
          sampledAt: firstAt,
          sampledAtMs: DateTime.toEpochMillis(firstAt),
          rows: [
            {
              pid: 100,
              ppid: 1,
              pgid: 100,
              status: "S",
              cpuPercent: 10,
              rssBytes: 1_000,
              elapsed: "01:00",
              command: "t3 server",
            },
          ],
        }),
        ...ProcessResourceMonitor.collectMonitoredSamples({
          serverPid: 100,
          sampledAt: secondAt,
          sampledAtMs: DateTime.toEpochMillis(secondAt),
          rows: [
            {
              pid: 100,
              ppid: 1,
              pgid: 100,
              status: "S",
              cpuPercent: 30,
              rssBytes: 2_000,
              elapsed: "01:05",
              command: "t3 server",
            },
          ],
        }),
      ];

      const result = ProcessResourceMonitor.aggregateProcessResourceHistory({
        samples,
        readAt: secondAt,
        readAtMs: DateTime.toEpochMillis(secondAt),
        windowMs: 60_000,
        bucketMs: 10_000,
        lastFailure: null,
      });

      expect(Option.isNone(result.error)).toBe(true);
      expect(result.topProcesses).toHaveLength(1);
      expect(result.topProcesses[0]?.avgCpuPercent).toBe(20);
      expect(result.topProcesses[0]?.maxCpuPercent).toBe(30);
      expect(result.topProcesses[0]?.cpuSecondsApprox).toBe(2);
      expect(result.totalCpuSecondsApprox).toBe(2);
      expect(result.buckets.some((bucket) => bucket.maxCpuPercent === 30)).toBe(true);
    }),
  );

  it.effect("keeps a process grouped when elapsed time drifts between samples", () =>
    Effect.sync(() => {
      const firstAt = DateTime.makeUnsafe("2026-05-05T10:00:00.400Z");
      const secondAt = DateTime.makeUnsafe("2026-05-05T10:00:05.900Z");
      const samples = [
        ...ProcessResourceMonitor.collectMonitoredSamples({
          serverPid: 100,
          sampledAt: firstAt,
          sampledAtMs: DateTime.toEpochMillis(firstAt),
          rows: [
            {
              pid: 100,
              ppid: 1,
              pgid: 100,
              status: "S",
              cpuPercent: 1,
              rssBytes: 1_000,
              elapsed: "01:00",
              command: "t3 server",
            },
          ],
        }),
        ...ProcessResourceMonitor.collectMonitoredSamples({
          serverPid: 100,
          sampledAt: secondAt,
          sampledAtMs: DateTime.toEpochMillis(secondAt),
          rows: [
            {
              pid: 100,
              ppid: 1,
              pgid: 100,
              status: "S",
              cpuPercent: 2,
              rssBytes: 2_000,
              elapsed: "01:06",
              command: "t3 server",
            },
          ],
        }),
      ];

      const result = ProcessResourceMonitor.aggregateProcessResourceHistory({
        samples,
        readAt: secondAt,
        readAtMs: DateTime.toEpochMillis(secondAt),
        windowMs: 60_000,
        bucketMs: 10_000,
        lastFailure: null,
      });

      expect(result.topProcesses).toHaveLength(1);
      expect(result.topProcesses[0]?.isServerRoot).toBe(true);
      expect(result.topProcesses[0]?.sampleCount).toBe(2);
      expect(result.topProcesses[0]?.maxRssBytes).toBe(2_000);
    }),
  );

  it.effect("returns all process summaries in the selected window", () =>
    Effect.sync(() => {
      const sampledAt = DateTime.makeUnsafe("2026-05-05T10:00:00.000Z");
      const samples = ProcessResourceMonitor.collectMonitoredSamples({
        serverPid: 100,
        sampledAt,
        sampledAtMs: DateTime.toEpochMillis(sampledAt),
        rows: [
          {
            pid: 100,
            ppid: 1,
            pgid: 100,
            status: "S",
            cpuPercent: 1,
            rssBytes: 1_000,
            elapsed: "01:00",
            command: "t3 server",
          },
          ...Array.from({ length: 35 }, (_, index) => ({
            pid: 200 + index,
            ppid: index === 0 ? 100 : 199 + index,
            pgid: 100,
            status: "S",
            cpuPercent: 35 - index,
            rssBytes: 2_000 + index,
            elapsed: "00:10",
            command: `worker ${index}`,
          })),
        ],
      });

      const result = ProcessResourceMonitor.aggregateProcessResourceHistory({
        samples,
        readAt: sampledAt,
        readAtMs: DateTime.toEpochMillis(sampledAt),
        windowMs: 60_000,
        bucketMs: 10_000,
        lastFailure: null,
      });

      expect(result.topProcesses).toHaveLength(36);
      expect(result.topProcesses.some((process) => process.command === "worker 34")).toBe(true);
    }),
  );

  it.effect("exposes bounded failure diagnostics while retaining the exact cause", () =>
    Effect.sync(() => {
      const readAt = DateTime.makeUnsafe("2026-05-05T10:00:00.000Z");
      const cause = new Error("stderr included credential=secret-value");
      const failure = new ProcessResourceMonitor.ProcessResourceSamplingError({
        failureTag: "ProcessDiagnosticsQueryFailedError",
        cause,
      });

      const result = ProcessResourceMonitor.aggregateProcessResourceHistory({
        samples: [],
        readAt,
        readAtMs: DateTime.toEpochMillis(readAt),
        windowMs: 60_000,
        bucketMs: 10_000,
        lastFailure: failure,
      });

      expect(failure.cause).toBe(cause);
      expect(Option.getOrThrow(result.error)).toEqual({
        failureTag: "ProcessDiagnosticsQueryFailedError",
        message: "Failed to sample process resources (ProcessDiagnosticsQueryFailedError).",
      });
      expect(Option.getOrThrow(result.error).message).not.toContain("secret-value");
    }),
  );
});
