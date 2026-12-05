import { errorText, isApiError } from "../api/errors";
import type { SetupRow } from "../api/types";
import { useApi } from "../app/context";
import { useLoad } from "../app/useLoad";
import { OutlineButton } from "../design/Buttons";
import { Icon } from "../design/Icon";
import { t } from "../strings";

const MARK: Record<string, "check" | "alert" | "clock"> = { ok: "check", missing: "alert", waiting: "clock" };

/**
 * This list is shown on the agent step, and the voice is set up on the very next one, so a voice that is not set up yet
 * is not a problem here: it is grey and says where it is done, not red with a fix to read.
 */
const NEXT_STEP = () => t("setupCheck.nextStep");

function Row({ row }: { row: SetupRow }) {
  const later = row.id === "voice" && row.state === "missing" && row.optional === true;
  const state = later ? "waiting" : row.state;
  return (
    <li>
      <div className="fr-row">
        <span className={`fr-mark ${state}`}>
          <Icon name={MARK[state] ?? "clock"} />
        </span>
        <span className="fr-who">
          <b>{row.label}</b>
          <span>{later ? NEXT_STEP() : row.text}</span>
        </span>
        {state === "missing" && row.optional && <span className="fr-opt">{t("setupCheck.optional")}</span>}
      </div>
      {state === "missing" && row.detail && <p className="fr-detail">{row.detail}</p>}
    </li>
  );
}

/**
 * What this computer has and lacks, one row each (Node, ffmpeg, an agent, its sign-in, a voice), asked of the
 * launcher (cli/check.ts) each time, with Check again. Where there is no launcher to ask (the web app run alone,
 * or a launcher from before this check) there is nothing to show, so it shows nothing.
 */
export function SetupCheck({ again = 0 }: { again?: number }) {
  const client = useApi();
  const loaded = useLoad(() => client.setupCheck(), [client, again]);
  const rows = loaded.data?.rows;
  const none = isApiError(loaded.error, "phone_unavailable") || isApiError(loaded.error, "not_found");
  if (none && !rows) return null;
  return (
    <section className="fr-card fr-check" aria-labelledby="fr-check-h">
      <div className="fr-chead">
        <h2 id="fr-check-h">{t("setupCheck.title")}</h2>
        <OutlineButton onClick={() => void loaded.reload()} disabled={loaded.loading}>
          {loaded.loading ? t("setupCheck.checking") : t("setupCheck.checkAgain")}
        </OutlineButton>
      </div>
      {!rows && loaded.loading && (
        <p className="fr-line" role="status">
          {t("setupCheck.checkingComputer")}
        </p>
      )}
      {!rows && loaded.error !== undefined && (
        <p className="fr-line" role="alert">
          {errorText(loaded.error)}
        </p>
      )}
      {rows && (
        <ul className="fr-list" aria-label={t("setupCheck.title")}>
          {rows.map((row) => (
            <Row key={row.id} row={row} />
          ))}
        </ul>
      )}
    </section>
  );
}
