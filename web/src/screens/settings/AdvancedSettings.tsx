import { useId } from "react";
import { Link } from "react-router";
import type { VideoMaker } from "../../api/types";
import { useAppData } from "../../app/context";
import { useLoad } from "../../app/useLoad";
import { SectionHead } from "./SectionHead";
import { t } from "../../strings";

/** Settings › Advanced: how this site and the engine are wired, for whoever runs it. */
export function AdvancedSettings() {
  const heading = useId();
  const { client, providers } = useAppData();
  const makers = useLoad(() => client.videoMakers(), [client]);
  const list = makers.data ?? [];
  const decides = list.find((m) => m.default);
  // Makers that run on this computer with the person's own agent; the others need nothing from them.
  const local = list.filter((m) => m.local);
  const connector = providers?.connector;
  return (
    <section className="sx-sec" aria-labelledby={heading}>
      <SectionHead id={heading} title={t("settings.advanced")}>
        {t("advancedSettings.lead")}
      </SectionHead>
      <div className="card sx-rows">
        <section className="sx-arow" aria-label={t("advancedSettings.activity")}>
          <b>{t("advancedSettings.agentsDoing")}</b>
          <p>{t("advancedSettings.agentsDoingBody")}</p>
          <Link className="mini" to="/settings/activity">
            {t("advancedSettings.seeAgents")}
          </Link>
        </section>
        <section className="sx-arow" aria-label={t("advancedSettings.reach")}>
          <b>{t("advancedSettings.reach")}</b>
          <p>
            {t("advancedSettings.reachBody")} <code>/api</code> {t("advancedSettings.reachBodyRest")}
          </p>
        </section>
        <section className="sx-arow" aria-label={t("advancedSettings.connector")}>
          <b>{t("advancedSettings.connector")}</b>
          <p>
            {t("advancedSettings.connectorBody")} <code>services/agent-connector</code> {t("advancedSettings.connectorGive")} <code>CHAT_AGENT_URL</code> {t("advancedSettings.and")} <code>CHAT_AGENT_TOKEN</code>.
          </p>
          {connector && (
            <span className={`sx-state ${connector.configured && connector.reachable ? "on" : "warn"}`}>
              <span className="dot" aria-hidden="true" />
              {!connector.configured ? t("advancedSettings.notSetUp") : connector.reachable ? t("advancedSettings.connected") : t("advancedSettings.cantReach")}
            </span>
          )}
        </section>
        <section className="sx-arow" aria-label={t("advancedSettings.videoMakers")}>
          <b>{t("advancedSettings.whichMaker")}</b>
          <p>
            {makers.loading && !makers.data
              ? t("advancedSettings.checking")
              : decides
                ? <>{t("advancedSettings.defaultMaker", { label: decides.label })} <code>VIDEO_MAKER_DEFAULT</code>{t("advancedSettings.defaultMakerHow")}</>
                : t("advancedSettings.noMaker")}
          </p>
          {local.map((maker) => (
            <MakerRow key={maker.id} maker={maker} loading={makers.loading} onCheck={() => void makers.reload()} />
          ))}
        </section>
      </div>
    </section>
  );
}

/** A video maker that runs on this computer with the person's agent: whether it can make videos now, and if not, what to do. */
function MakerRow({ maker, loading, onCheck }: { maker: VideoMaker; loading: boolean; onCheck: () => void }) {
  const spec = [maker.agent?.model, maker.agent?.effort && t("advancedSettings.effort", { effort: maker.agent.effort })].filter(Boolean).join(", ");
  const by = maker.agent?.label ? (spec ? t("advancedSettings.writesThemSpec", { label: maker.agent.label, spec }) : t("advancedSettings.writesThem", { label: maker.agent.label })) : "";
  return (
    <div className="agentrow">
      <span className={`dot ${maker.available ? "on" : "off"}`} aria-hidden="true" />
      <span className="ab">
        <b>{t("advancedSettings.videosMaker", { label: maker.label })}</b>
        <span>{maker.available ? t("advancedSettings.readyPick", { by }) : (maker.problem ?? t("advancedSettings.notAvailable"))}</span>
        {maker.notice && <span className="quiet-note">{maker.notice}</span>}
      </span>
      <button className="mini" type="button" disabled={loading} onClick={onCheck}>
        {loading ? t("advancedSettings.checking") : t("advancedSettings.checkAgain")}
      </button>
    </div>
  );
}
