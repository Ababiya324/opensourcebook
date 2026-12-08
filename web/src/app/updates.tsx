import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { UpdateView } from "../api/types";
import { useApi } from "./context";
import { onThisComputer } from "./thisComputer";
import { desktopUpdates, launcherUpdates, UpdatesCtx, type Updates, type UpdatesSource } from "./updatesSource";

/** How often the page asks again: often while a look or an update runs, else now and then for what the background look found. */
const QUICK_MS = 2_000;
const NOW_AND_THEN_MS = 10 * 60_000;

/**
 * Asks the source once a page load, and again now and then (often while a look or an update runs). When an update
 * the person started finishes and Open Sourcebook answers as the new version, the page loads again from it.
 */
export function UpdatesProvider({ children, source, reload = () => window.location.reload() }: { children: ReactNode; source?: UpdatesSource; reload?: () => void }) {
  const client = useApi();
  // The desktop app's own updates are there from the start; the launcher's only once the proxy says this is this computer.
  const [from, setFrom] = useState<UpdatesSource | undefined>(() => source ?? desktopUpdates());
  const [view, setView] = useState<UpdateView>();
  const [error, setError] = useState<unknown>();
  // The version in place when "Update and restart" was pressed, to know when the new one answers.
  const startedFrom = useRef<string | undefined>(undefined);
  const latest = useRef({ reload, view });
  useEffect(() => {
    latest.current = { reload, view };
  });

  const known = Boolean(from);
  useEffect(() => {
    if (known) return;
    let live = true;
    void onThisComputer().then((yes) => live && yes && setFrom(launcherUpdates(client)));
    return () => {
      live = false;
    };
  }, [client, known]);

  const heard = useCallback((next: UpdateView) => {
    setView(next);
    setError(undefined);
    if (startedFrom.current !== undefined && next.state !== "updating") {
      if (next.current !== startedFrom.current) {
        startedFrom.current = undefined;
        latest.current.reload();
      } else if (next.run?.state === "failed") {
        startedFrom.current = undefined;
      }
    }
  }, []);

  const ask = useCallback(async () => {
    if (!from) return;
    try {
      const next = await from.view();
      heard(next);
    } catch (e) {
      // While it updates Open Sourcebook is stopped for a while: that is not a failure to show.
      if (startedFrom.current === undefined) setError(e);
    }
  }, [from, heard]);

  useEffect(() => {
    if (!from) return;
    from.view().then(heard, (e: unknown) => setError(e));
    return from.onChange?.(heard);
  }, [from, heard]);

  const state = view?.state;
  const failedAt = view?.run?.state === "failed" ? view.run.at : undefined;
  useEffect(() => {
    if (!from) return;
    void failedAt;
    const busy = state === "checking" || state === "updating" || startedFrom.current !== undefined;
    // The desktop app says each change itself; asking is only for a page that is not told.
    if (from.onChange && !busy) return;
    const timer = setInterval(() => void ask(), busy ? QUICK_MS : NOW_AND_THEN_MS);
    return () => clearInterval(timer);
  }, [from, state, failedAt, ask]);

  const check = useCallback(async () => {
    if (!from) return;
    setError(undefined);
    try {
      const next = await from.check();
      heard(next);
    } catch (e) {
      setError(e);
    }
  }, [from, heard]);

  const apply = useCallback(async () => {
    if (!from) return;
    setError(undefined);
    const before = latest.current.view?.current;
    try {
      const next = await from.apply();
      if (next.state === "updating") startedFrom.current = before;
      heard(next);
    } catch (e) {
      setError(e);
    }
  }, [from, heard]);

  const setAuto = useCallback(
    async (on: boolean) => {
      if (!from?.setAuto) return;
      setError(undefined);
      try {
        heard(await from.setAuto(on));
      } catch (e) {
        setError(e);
      }
    },
    [from, heard],
  );

  const value = useMemo<Updates>(
    () => ({ ...(view ? { view } : {}), ...(error !== undefined ? { error } : {}), here: Boolean(from), check, apply, ...(from?.setAuto ? { setAuto } : {}) }),
    [view, error, from, check, apply, setAuto],
  );
  return <UpdatesCtx.Provider value={value}>{children}</UpdatesCtx.Provider>;
}
