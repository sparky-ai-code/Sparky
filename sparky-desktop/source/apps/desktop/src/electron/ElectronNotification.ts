import type { DesktopAppBadgeInput, ScopedThreadRef } from "@sparky/contracts";
import { HostProcessPlatform } from "@sparky/shared/hostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as Electron from "electron";

import { NOTIFICATION_ACTIVATED_CHANNEL } from "../ipc/channels.ts";
import * as ElectronWindow from "./ElectronWindow.ts";

export interface ElectronNotificationInput {
  readonly title: string;
  readonly body: string;
  readonly threadRef?: ScopedThreadRef;
}

// Bounds on in-memory bookkeeping. Electron does not guarantee a `close` event
// for every notification, so the retention set is capped rather than trusted
// to drain on its own.
export const MAX_LIVE_NOTIFICATIONS = 50;
export const MAX_PENDING_ACTIVATIONS = 20;

export class ElectronNotification extends Context.Service<
  ElectronNotification,
  {
    readonly show: (input: ElectronNotificationInput) => Effect.Effect<void>;
    readonly setBadge: (input: DesktopAppBadgeInput) => Effect.Effect<void>;
    /** Thread notifications clicked since the renderer last asked. Drains the queue. */
    readonly takePendingActivations: Effect.Effect<ReadonlyArray<ScopedThreadRef>>;
  }
>()("@sparky/desktop/electron/ElectronNotification") {}

export const make = Effect.gen(function* () {
  const platform = yield* HostProcessPlatform;
  const electronWindow = yield* ElectronWindow.ElectronWindow;
  const runFork = Effect.runForkWith(yield* Effect.context<never>());

  // Native notifications are garbage-collected unless something holds them,
  // which silently drops their click handler. Hold each one until it closes,
  // fails, or is clicked, and evict the oldest if the set grows past the cap.
  const liveNotifications = new Set<Electron.Notification>();
  const retainNotification = (notification: Electron.Notification) => {
    liveNotifications.add(notification);
    if (liveNotifications.size > MAX_LIVE_NOTIFICATIONS) {
      const oldest = liveNotifications.values().next().value;
      if (oldest !== undefined) liveNotifications.delete(oldest);
    }
  };

  // Activations are queued, not broadcast. A click can arrive while no window
  // exists or while the renderer is reloading, and the next renderer to mount
  // drains the queue, so the click still opens its thread.
  const pendingActivations: Array<ScopedThreadRef> = [];

  const activateThread = (threadRef: ScopedThreadRef) =>
    Effect.gen(function* () {
      pendingActivations.push(threadRef);
      if (pendingActivations.length > MAX_PENDING_ACTIVATIONS) {
        pendingActivations.splice(0, pendingActivations.length - MAX_PENDING_ACTIVATIONS);
      }
      const main = yield* electronWindow.currentMainOrFirst;
      if (Option.isSome(main)) {
        yield* electronWindow.reveal(main.value);
        // Nudge only: the renderer reads the queue itself.
        yield* electronWindow.sendAll(NOTIFICATION_ACTIVATED_CHANNEL);
      }
    });

  return ElectronNotification.of({
    show: (input) =>
      Effect.sync(() => {
        if (!Electron.Notification.isSupported()) {
          return;
        }
        const notification = new Electron.Notification({
          title: input.title,
          body: input.body,
        });
        retainNotification(notification);
        const release = () => {
          liveNotifications.delete(notification);
        };
        notification.once("close", release);
        notification.once("failed", release);
        const threadRef = input.threadRef;
        if (threadRef !== undefined) {
          notification.once("click", () => {
            release();
            runFork(activateThread(threadRef));
          });
        }
        notification.show();
      }),
    setBadge: Effect.fn("desktop.electron.notification.setBadge")(function* (input) {
      // Badge count: macOS dock and Linux launchers. Windows ignores it.
      yield* Effect.sync(() => {
        Electron.app.setBadgeCount(input.count);
      });
      if (platform !== "win32") {
        return;
      }
      // Windows only shows a taskbar overlay icon, which needs an image.
      const main = yield* electronWindow.currentMainOrFirst;
      if (Option.isNone(main)) {
        return;
      }
      yield* Effect.sync(() => {
        const overlay =
          input.count === 0 || input.overlayDataUrl === null
            ? null
            : Electron.nativeImage.createFromDataURL(input.overlayDataUrl);
        main.value.setOverlayIcon(overlay, input.count === 0 ? "" : `${input.count} unread`);
      });
    }),
    takePendingActivations: Effect.sync(() => pendingActivations.splice(0)),
  });
});

export const layer = Layer.effect(ElectronNotification, make);
