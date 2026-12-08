import { useState } from "react";
import { useAppData } from "../../app/context";
import { useLoad } from "../../app/useLoad";
import { Switch } from "../../design/ui";
import { t } from "../../strings";

/**
 * Settings › What makes what: whether every chat answer's cites are checked for support once the answer is done.
 * Off by default, since each check is one more turn of the person's own agent.
 */
export function CiteCheckSetting() {
  const { client } = useAppData();
  const kept = useLoad(() => client.citeChecking(), [client]);
  const [everyAnswer, setEveryAnswer] = useState<boolean | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const on = everyAnswer ?? kept.data?.everyAnswer ?? false;
  async function flip(next: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      setEveryAnswer((await client.setCiteChecking(next)).everyAnswer);
    } catch {
      setFailed(true);
    }
    setBusy(false);
  }
  return (
    <>
      <div className="card sx-row">
        <span className="sx-two">
          <b>{t("citeCheckSetting.everyAnswer")}</b>
          <span>{on ? t("citeCheckSetting.on") : t("citeCheckSetting.off")}</span>
        </span>
        <Switch checked={on} disabled={busy || (kept.loading && !kept.data)} label={t("citeCheckSetting.everyAnswer")} onChange={(next) => void flip(next)} />
      </div>
      {failed && (
        <p className="sx-banner warn" role="status">
          {t("citeCheckSetting.didntSave")}
        </p>
      )}
    </>
  );
}
