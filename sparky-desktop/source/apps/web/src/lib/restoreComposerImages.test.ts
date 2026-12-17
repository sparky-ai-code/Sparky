import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { restoreComposerImagesFromAttachments } from "./restoreComposerImages";

function image(id: string, previewUrl?: string) {
  return { id, name: `${id}.png`, mimeType: "image/png", sizeBytes: 2, previewUrl };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("restoreComposerImagesFromAttachments", () => {
  it("overlaps two complete downloads, retains input order, and preserves bytes and metadata", async () => {
    const starts: string[] = [];
    const requests = new Map<string, (result: Response) => void>();
    const bodies = new Map<string, (result: Blob) => void>();
    vi.stubGlobal("fetch", (url: string) => {
      starts.push(url);
      return new Promise<Response>((resolve) => requests.set(url, resolve));
    });
    const operation = restoreComposerImagesFromAttachments([
      image("a", "a"),
      image("b", "b"),
      image("c", "c"),
    ]);
    const respond = (id: string) => {
      requests.get(id)!({
        ok: true,
        blob: () => new Promise<Blob>((resolve) => bodies.set(id, resolve)),
      } as Response);
    };
    const finishBody = (id: string, n: number) =>
      bodies.get(id)!(new Blob([Uint8Array.of(n, 255)]));

    expect(starts).toEqual(["a", "b"]);
    respond("a");
    respond("b");
    await vi.waitFor(() => expect(bodies.size).toBe(2));
    expect(starts).toEqual(["a", "b"]);
    finishBody("b", 14);
    await vi.waitFor(() => expect(starts).toEqual(["a", "b", "c"]));
    respond("c");
    await vi.waitFor(() => expect(bodies.size).toBe(3));
    finishBody("c", 15);
    finishBody("a", 13);

    const restored = await operation;
    try {
      expect(restored.map((entry) => entry.id)).toEqual(["a", "b", "c"]);
      expect(restored.map((entry) => [entry.file.name, entry.file.type, entry.sizeBytes])).toEqual([
        ["a.png", "image/png", 2],
        ["b.png", "image/png", 2],
        ["c.png", "image/png", 2],
      ]);
      for (const [index, entry] of restored.entries()) {
        expect(entry.previewUrl.startsWith("blob:")).toBe(true);
        expect(new Uint8Array(await entry.file.arrayBuffer())).toEqual(
          Uint8Array.of(13 + index, 255),
        );
      }
    } finally {
      for (const entry of restored) URL.revokeObjectURL(entry.previewUrl);
    }
  });

  it("skips missing, unavailable and failed previews without dropping successful images", async () => {
    const fetchPreview = vi.fn(async (url: string) => {
      if (url === "http-error") return new Response(null, { status: 410 });
      if (url === "failed") throw new Error("preview unavailable");
      return new Response(Uint8Array.of(1, 2));
    });
    vi.stubGlobal("fetch", fetchPreview);
    const restored = await restoreComposerImagesFromAttachments([
      image("missing"),
      image("bad", "http-error"),
      image("failed", "failed"),
      image("good", "good"),
    ]);
    try {
      expect(restored.map(({ id }) => id)).toEqual(["good"]);
      expect(fetchPreview.mock.calls.map(([url]) => url)).toEqual(["http-error", "failed", "good"]);
    } finally {
      for (const entry of restored) URL.revokeObjectURL(entry.previewUrl);
    }
  });

  it("waits for a failed response body's cancellation before starting another download", async () => {
    let finishCancel!: () => void;
    const cancelled = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishCancel = resolve;
        }),
    );
    const failedBody = new ReadableStream({ cancel: cancelled });
    let finishSecond!: (response: Response) => void;
    const second = new Promise<Response>((resolve) => {
      finishSecond = resolve;
    });
    const fetchPreview = vi.fn(async (url: string) => {
      if (url === "failed") return new Response(failedBody, { status: 410 });
      if (url === "second") return second;
      return new Response(Uint8Array.of(3, 4));
    });
    vi.stubGlobal("fetch", fetchPreview);

    const pending = restoreComposerImagesFromAttachments([
      image("failed", "failed"),
      image("second", "second"),
      image("third", "third"),
    ]);
    await vi.waitFor(() => expect(cancelled).toHaveBeenCalledOnce());
    expect(fetchPreview.mock.calls.map(([url]) => url)).toEqual(["failed", "second"]);
    finishCancel();
    await vi.waitFor(() =>
      expect(fetchPreview.mock.calls.map(([url]) => url)).toEqual(["failed", "second", "third"]),
    );
    finishSecond(new Response(Uint8Array.of(1, 2)));

    const restored = await pending;
    try {
      expect(restored.map(({ id }) => id)).toEqual(["second", "third"]);
    } finally {
      for (const entry of restored) URL.revokeObjectURL(entry.previewUrl);
    }
  });

  it("does not fetch when the message has no images", async () => {
    const fetchPreview = vi.fn();
    vi.stubGlobal("fetch", fetchPreview);
    await expect(restoreComposerImagesFromAttachments([])).resolves.toEqual([]);
    expect(fetchPreview).not.toHaveBeenCalled();
  });
});
