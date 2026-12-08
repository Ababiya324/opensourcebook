import { createContext, useContext } from "react";
import type { ApiClient } from "../api/client";
import type { UpdateView } from "../api/types";
import { t } from "../strings";

/**
 * Updates inside the app: which version this copy is, whether a newer one is out, and "Update and restart". In the
 * desktop app the app itself keeps them (desktop/src/preload.cts); anywhere else on this computer the launcher does,
 * through the proxy (cli/updates.ts). Both answer the same `UpdateView`. A paired phone asks neither.
 */
export interface UpdatesSource {
  view: () => Promise<UpdateView>;
  check: () => Promise<UpdateView>;
  apply: () => Promise<UpdateView>;
  /** Check for updates automatically, on or off; absent where the source cannot keep it. */
  setAuto?: (on: boolean) => Promise<UpdateView>;
  /** Told of each change as it happens, when the source can say (the desktop app). */
  onChange?: (listener: (view: UpdateView) => void) => () => void;
}

type Bridge = { view?: unknown; check?: unknown; apply?: unknown; setAuto?: unknown; onChange?: unknown };

/** The desktop app's own updates, when the page is open in it; absent in a browser. */
export function desktopUpdates(): UpdatesSource | undefined {
  const u = (globalThis as { opensourcebook?: { updates?: Bridge } }).opensourcebook?.updates;
  if (!u || typeof u.view !== "function" || typeof u.check !== "function" || typeof u.apply !== "function") return undefined;
  const call = (f: unknown) => async () => {
    const view = (await (f as () => Promise<unknown>)()) as UpdateView | undefined;
    if (!view) throw new Error(t("updates.noAnswer"));
    return view;
  };
  return {
    view: call(u.view),
    check: call(u.check),
    apply: call(u.apply),
    ...(typeof u.setAuto === "function"
      ? {
          setAuto: async (on: boolean) => {
            const view = (await (u.setAuto as (on: boolean) => Promise<unknown>)(on)) as UpdateView | undefined;
            if (!view) throw new Error(t("updates.noAnswer"));
            return view;
          },
        }
      : {}),
    ...(typeof u.onChange === "function" ? { onChange: u.onChange as NonNullable<UpdatesSource["onChange"]> } : {}),
  };
}

/** The launcher's updates, through the proxy. */
export function launcherUpdates(client: ApiClient): UpdatesSource {
  return { view: () => client.updates(), check: () => client.checkUpdates(), apply: () => client.applyUpdate(), setAuto: (on) => client.setAutoUpdates(on) };
}

export interface Updates {
  /** What the source last said; undefined until it answers, and always on a phone. */
  view?: UpdateView;
  /** Why the source could not be asked, or why "Update and restart" could not start. */
  error?: unknown;
  /** Whether this page can ask at all: false on a paired phone. */
  here: boolean;
  check: () => Promise<void>;
  apply: () => Promise<void>;
  /** Check for updates automatically, on or off; undefined where it cannot be set. */
  setAuto?: (on: boolean) => Promise<void>;
}

const NONE: Updates = { here: false, check: async () => undefined, apply: async () => undefined };
export const UpdatesCtx = createContext<Updates>(NONE);

export function useUpdates(): Updates {
  return useContext(UpdatesCtx);
}

/** A newer version is out and the button at the top right shows. */
export function updateShown(view: UpdateView | undefined): boolean {
  return Boolean(view?.latest) && (view?.state === "available" || view?.state === "updating" || view?.state === "checking");
}

/** The last "Update and restart" did not finish. */
export function updateFailed(view: UpdateView | undefined): boolean {
  return view?.state !== "updating" && view?.run?.state === "failed";
}

/**
 * A reason this copy cannot update, as a short title and the rest: its first sentence when that is short and more
 * follows, else all of it with no title.
 */
export function splitReason(reason: string): { title?: string; rest: string } {
  const end = reason.search(/[.!?]\s/);
  if (end < 0 || end > 90) return { rest: reason };
  return { title: reason.slice(0, end), rest: reason.slice(end + 1).trim() };
}
