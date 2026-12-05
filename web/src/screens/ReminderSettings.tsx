import { useState } from "react";
import { reminderState, setReminders, type ReminderState } from "../app/reminders";
import { Switch } from "../design/ui";
import { t } from "../strings";

/** What a browser that can't remind says, and what to do. */
const CANNOT = (): Partial<Record<ReminderState, string>> => ({
  blocked: t("reminderSettings.blocked"),
  unsupported: t("reminderSettings.unsupported"),
});

/** Turning this device's daily reminder of stages due on or off. */
export function ReminderSettings() {
  const [state, setState] = useState<ReminderState>(() => reminderState());
  const [busy, setBusy] = useState(false);
  async function flip(on: boolean) {
    setBusy(true);
    setState(await setReminders(on));
    setBusy(false);
  }
  const cannot = CANNOT()[state];
  return (
    <>
      <div className="card sx-row">
        <span className="sx-two">
          <b>{t("reminderSettings.daily")}</b>
          <span>{t("reminderSettings.dailyHint")}</span>
        </span>
        <Switch checked={state === "on"} disabled={busy || cannot !== undefined} label={t("reminderSettings.daily")} onChange={(on) => void flip(on)} />
      </div>
      {cannot && (
        <p className={`sx-banner${state === "blocked" ? " warn" : ""}`} role="status">
          {cannot}
        </p>
      )}
    </>
  );
}
