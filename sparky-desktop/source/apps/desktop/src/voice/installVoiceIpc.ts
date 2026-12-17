import { app, ipcMain, type IpcMainInvokeEvent } from "electron";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { ChildProcessSpawner } from "effect/unstable/process";
import { DESKTOP_HOST, getDesktopScheme } from "../electron/ElectronProtocol.ts";
import {
  VOICE_CANCEL_CHANNEL,
  VOICE_READY_CHANNEL,
  VOICE_TRANSCRIBE_CHANNEL,
} from "../ipc/channels.ts";
import { hasBundledVoice, transcribeBundledVoice } from "./hexDictation.ts";

function isComposerSender(event: IpcMainInvokeEvent, scheme: string): boolean {
  const frame = event.senderFrame;
  if (!frame || event.sender.getType() !== "window" || frame !== event.sender.mainFrame)
    return false;
  try {
    const url = new URL(frame.url);
    return (
      url.protocol === scheme + ":" && url.host === DESKTOP_HOST && !url.username && !url.password
    );
  } catch {
    return false;
  }
}

export const installVoiceIpc = Effect.fn("desktop.ipc.installVoice")(function* (
  isDevelopment: boolean,
) {
  const scheme = getDesktopScheme(isDevelopment);
  const path = yield* Path.Path;
  const context = yield* Effect.context<
    FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
  >();
  const run = Effect.runPromiseWith(context);
  const dir =
    !app.isPackaged && process.env.SPARKY_HEX_DEV_RESOURCES
      ? path.resolve(process.env.SPARKY_HEX_DEV_RESOURCES)
      : path.join(process.resourcesPath, "hex-dictation");
  let active: { senderId: number; controller: AbortController } | undefined;
  const dispose = () => {
    ipcMain.removeHandler(VOICE_READY_CHANNEL);
    ipcMain.removeHandler(VOICE_TRANSCRIBE_CHANNEL);
    ipcMain.removeHandler(VOICE_CANCEL_CHANNEL);
    active?.controller.abort();
  };
  yield* Effect.acquireRelease(
    Effect.sync(() => {
      ipcMain.handle(
        VOICE_READY_CHANNEL,
        (event) => isComposerSender(event, scheme) && run(hasBundledVoice(dir)),
      );
      ipcMain.handle(VOICE_TRANSCRIBE_CHANNEL, async (event, input: unknown) => {
        if (!isComposerSender(event, scheme))
          throw new Error("Dictation is only available in Sparky.");
        if (active) throw new Error("Another recording is being transcribed.");
        const job = { senderId: event.sender.id, controller: new AbortController() };
        active = job;
        const cancel = () => job.controller.abort();
        event.sender.once("destroyed", cancel);
        try {
          return await run(transcribeBundledVoice(dir, input), { signal: job.controller.signal });
        } finally {
          event.sender.removeListener("destroyed", cancel);
          if (active === job) active = undefined;
        }
      });
      ipcMain.handle(VOICE_CANCEL_CHANNEL, (event) => {
        if (isComposerSender(event, scheme) && active?.senderId === event.sender.id)
          active.controller.abort();
      });
    }),
    () => Effect.sync(dispose),
  );
});
