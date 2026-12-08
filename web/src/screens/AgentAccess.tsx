import type { OpenKeep, Provider } from "../api/types";
import { Icon } from "../design/Icon";
import { Switch } from "../design/ui";
import { t, type StringKey } from "../strings";
import "./access.css";

const KEEPS: Record<OpenKeep, StringKey> = {
  tools: "agentAccess.tools",
  folder: "agentAccess.keepFolder",
  skills: "agentAccess.skills",
  longAnswers: "agentAccess.longAnswers",
  pictures: "agentAccess.pictures",
};

/**
 * What an agent may do when it makes something, on this computer. Held by a lock (its own, or Open Sourcebook's): one
 * quiet line, as it has everything already. Held by nothing: the switch for full access, off until the person turns it
 * on, with what is limited while it is off and what on means. Nothing for an agent the engine says neither of.
 */
export function AgentAccess({ provider: p, busy, onChange }: { provider: Provider; busy?: boolean; onChange: (open: boolean) => void }) {
  if (p.held)
    return (
      <p className="aa-held">
        <span className="aa-lock" aria-hidden="true">
          <Icon name="lock" />
        </span>
        {t(p.held === "box" ? "agentAccess.heldBox" : "agentAccess.heldOwn")}
      </p>
    );
  const s = p.openSwitch;
  if (!s) return null;
  const name = p.label;
  const keeps = s.keeps.map((k) => t(KEEPS[k]));
  return (
    <div className="aa" role="group" aria-label={t("agentAccess.switchLabel", { name })}>
      {/* The name is the switch's label: a click on the words turns it too. */}
      <label className="aa-row">
        <span className="aa-name">
          {t("agentAccess.on")}
          <small className="aa-rec">{t("agentAccess.recommended")}</small>
        </span>
        <Switch checked={s.on} disabled={busy} label={t("agentAccess.switchLabel", { name })} onChange={onChange} />
      </label>
      {s.on ? (
        <p className="aa-now">{t("agentAccess.nowOn", { name })}</p>
      ) : (
        <div className="aa-cols">
          <div>
            <p>{t("agentAccess.offLead", { name })}</p>
            <ul className="aa-limits">
              {s.limits.map((limit) => (
                <li key={limit}>
                  <Icon name="x" />
                  <span>{t(`agentAccess.${limit}`)}</span>
                </li>
              ))}
            </ul>
          </div>
          {keeps.length > 0 && (
            <div>
              <p className="aa-keeps">
                <Icon name="check" />
                <span>{t("agentAccess.stillWorks", { list: keeps.join(", ") })}</span>
              </p>
            </div>
          )}
        </div>
      )}
      <p className="aa-means">
        <Icon name="alert" />
        <span>{t("agentAccess.onMeans", { name })}</span>
      </p>
    </div>
  );
}
