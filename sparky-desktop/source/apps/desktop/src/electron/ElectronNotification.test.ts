import { assert, describe, it } from "@effect/vitest";
import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@sparky/contracts";
import { HostProcessPlatform } from "@sparky/shared/hostProcess";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { beforeEach, vi } from "vite-plus/test";

import type * as Electron from "electron";

import { NOTIFICATION_ACTIVATED_CHANNEL } from "../ipc/channels.ts";

const mocks = vi.hoisted(() => {
  interface FakeNotification {
    readonly options: unknown;
    readonly show: ReturnType<typeof vi.fn>;
    readonly listeners: Map<string, () => void>;
  }
  const notifications: Array<FakeNotification> = [];
  const NotificationConstructor = vi.fn(function NotificationMock(options: unknown) {
    const listeners = new Map<string, () => void>();
    const instance: FakeNotification = {
      options,
      show: vi.fn(),
      listeners,
    };
    notifications.push(instance);
    return {
      show: instance.show,
      once: (event: string, listener: () => void) => {
        listeners.set(event, listener);
      },
    };
  });
  return {
    notifications,
    isSupportedMock: vi.fn(() => true),
    NotificationConstructor,
    setBadgeCountMock: vi.fn(),
    createFromDataURLMock: vi.fn((url: string) => ({ url })),
  };
});

vi.mock("electron", () => ({
  Notification: Object.assign(mocks.NotificationConstructor, {
    isSupported: mocks.isSupportedMock,
  }),
  app: { setBadgeCount: mocks.setBadgeCountMock },
  nativeImage: { createFromDataURL: mocks.createFromDataURLMock },
}));

import * as ElectronNotification from "./ElectronNotification.ts";
import * as ElectronWindow from "./ElectronWindow.ts";

const threadRef: ScopedThreadRef = {
  environmentId: "environment-1" as EnvironmentId,
  threadId: "thread-1" as ThreadId,
};

const mainWindow = {
  setOverlayIcon: vi.fn(),
};
const revealed: Array<unknown> = [];
const sent: Array<{ readonly channel: string; readonly args: ReadonlyArray<unknown> }> = [];

const makeWindowLayer = (hasMainWindow: boolean) =>
  Layer.succeed(ElectronWindow.ElectronWindow, {
    create: () => Effect.die("unexpected BrowserWindow creation"),
    main: Effect.succeed(Option.none()),
    currentMainOrFirst: Effect.succeed(
      hasMainWindow ? Option.some(mainWindow as unknown as Electron.BrowserWindow) : Option.none(),
    ),
    focusedMainOrFirst: Effect.succeed(Option.none()),
    setMain: () => Effect.void,
    clearMain: () => Effect.void,
    reveal: (window) =>
      Effect.sync(() => {
        revealed.push(window);
      }),
    sendAll: (channel, ...args) =>
      Effect.sync(() => {
        sent.push({ channel, args });
      }),
    destroyAll: Effect.void,
    syncAllAppearance: () => Effect.void,
  } satisfies ElectronWindow.ElectronWindow["Service"]);

const makeTestLayer = (platform: "win32" | "darwin", hasMainWindow = true) =>
  ElectronNotification.layer.pipe(
    Layer.provide(
      Layer.mergeAll(makeWindowLayer(hasMainWindow), Layer.succeed(HostProcessPlatform, platform)),
    ),
  );

// The click handler forks its work, so yield once to let that fiber run.
const waitForQueuedEffects = Effect.sleep(0);

describe("ElectronNotification", () => {
  beforeEach(() => {
    mocks.isSupportedMock.mockReset();
    mocks.isSupportedMock.mockReturnValue(true);
    mocks.notifications.length = 0;
    mocks.NotificationConstructor.mockClear();
    mocks.setBadgeCountMock.mockClear();
    mocks.createFromDataURLMock.mockClear();
    mainWindow.setOverlayIcon.mockClear();
    revealed.length = 0;
    sent.length = 0;
  });

  it.effect("shows supported native notifications", () =>
    Effect.gen(function* () {
      const notification = yield* ElectronNotification.ElectronNotification;
      yield* notification.show({ title: "Sparky", body: "Hello! How can I help?" });

      assert.deepEqual(mocks.NotificationConstructor.mock.calls, [
        [{ title: "Sparky", body: "Hello! How can I help?" }],
      ]);
      assert.equal(mocks.notifications[0]?.show.mock.calls.length, 1);
    }).pipe(Effect.provide(makeTestLayer("win32"))),
  );

  it.effect("does nothing when native notifications are unavailable", () => {
    mocks.isSupportedMock.mockReturnValue(false);
    return Effect.gen(function* () {
      const notification = yield* ElectronNotification.ElectronNotification;
      yield* notification.show({ title: "Sparky", body: "Hello! How can I help?" });

      assert.equal(mocks.NotificationConstructor.mock.calls.length, 0);
    }).pipe(Effect.provide(makeTestLayer("win32")));
  });

  it.effect("reveals the window and reports the thread when the notification is clicked", () =>
    Effect.gen(function* () {
      const notification = yield* ElectronNotification.ElectronNotification;
      yield* notification.show({ title: "Sparky", body: "Done", threadRef });

      mocks.notifications[0]?.listeners.get("click")?.();
      yield* waitForQueuedEffects;

      assert.equal(revealed.length, 1);
      // The window is nudged to drain the queue; the thread itself is queued.
      assert.deepEqual(sent, [{ channel: NOTIFICATION_ACTIVATED_CHANNEL, args: [] }]);
      assert.deepEqual(yield* notification.takePendingActivations, [threadRef]);
      assert.deepEqual(yield* notification.takePendingActivations, []);
    }).pipe(Effect.provide(makeTestLayer("win32"))),
  );

  it.effect("queues a click that arrives while no window exists, without nudging", () =>
    Effect.gen(function* () {
      const notification = yield* ElectronNotification.ElectronNotification;
      yield* notification.show({ title: "Sparky", body: "Done", threadRef });

      mocks.notifications[0]?.listeners.get("click")?.();
      yield* waitForQueuedEffects;

      assert.equal(revealed.length, 0);
      assert.deepEqual(sent, []);
      // The next renderer to mount drains the queue and opens the thread.
      assert.deepEqual(yield* notification.takePendingActivations, [threadRef]);
    }).pipe(Effect.provide(makeTestLayer("win32", false))),
  );

  it.effect("releases a notification once the OS reports it failed", () =>
    Effect.gen(function* () {
      const notification = yield* ElectronNotification.ElectronNotification;
      yield* notification.show({ title: "Sparky", body: "Done", threadRef });

      assert.equal(typeof mocks.notifications[0]?.listeners.get("failed"), "function");
    }).pipe(Effect.provide(makeTestLayer("win32"))),
  );

  it.effect("sets the app badge and the Windows taskbar overlay", () =>
    Effect.gen(function* () {
      const notification = yield* ElectronNotification.ElectronNotification;
      yield* notification.setBadge({ count: 2, overlayDataUrl: "data:image/png;base64,AAAA" });

      assert.deepEqual(mocks.setBadgeCountMock.mock.calls, [[2]]);
      assert.deepEqual(mocks.createFromDataURLMock.mock.calls, [["data:image/png;base64,AAAA"]]);
      assert.equal(mainWindow.setOverlayIcon.mock.calls.length, 1);
      assert.deepEqual(mainWindow.setOverlayIcon.mock.calls[0], [
        { url: "data:image/png;base64,AAAA" },
        "2 unread",
      ]);
    }).pipe(Effect.provide(makeTestLayer("win32"))),
  );

  it.effect("clears the taskbar overlay when nothing is unread", () =>
    Effect.gen(function* () {
      const notification = yield* ElectronNotification.ElectronNotification;
      yield* notification.setBadge({ count: 0, overlayDataUrl: null });

      assert.deepEqual(mocks.setBadgeCountMock.mock.calls, [[0]]);
      assert.deepEqual(mainWindow.setOverlayIcon.mock.calls[0], [null, ""]);
    }).pipe(Effect.provide(makeTestLayer("win32"))),
  );

  it.effect("keeps the taskbar overlay untouched outside Windows", () =>
    Effect.gen(function* () {
      const notification = yield* ElectronNotification.ElectronNotification;
      yield* notification.setBadge({ count: 3, overlayDataUrl: "data:image/png;base64,AAAA" });

      assert.deepEqual(mocks.setBadgeCountMock.mock.calls, [[3]]);
      assert.equal(mainWindow.setOverlayIcon.mock.calls.length, 0);
    }).pipe(Effect.provide(makeTestLayer("darwin"))),
  );
});
