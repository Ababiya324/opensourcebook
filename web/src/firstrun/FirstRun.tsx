import { useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { useApi } from "../app/context";
import { LoadState } from "../app/Status";
import { UpdateButton } from "../app/UpdateButton";
import { useLoad } from "../app/useLoad";
import { useTitle } from "../app/useTitle";
import { Icon } from "../design/Icon";
import { Logo } from "../design/ui";
import { firstStep } from "./rules";
import { ProvidersStep } from "./ProvidersStep";
import { SetupCheck } from "./SetupCheck";
import { ShareStep } from "./ShareStep";
import { TryStep } from "./TryStep";
import { VoiceStep } from "./VoiceStep";
import "./firstrun.css";
import { t } from "../strings";

const STEPS = [
  { id: "providers", label: "firstRun.stepProviders" },
  { id: "voice", label: "firstRun.stepVoice" },
  { id: "share", label: "usageStats.step" },
  { id: "try", label: "firstRun.stepTry" },
] as const;
type StepId = (typeof STEPS)[number]["id"];

function Stepper({ at }: { at: number }) {
  return (
    <ol className="fr-steps" aria-label={t("firstRun.steps")}>
      {STEPS.map((s, i) => {
        const state = i < at ? "done" : i === at ? "now" : "next";
        return (
          <li key={s.id} className={`fr-step ${state}`} aria-current={state === "now" ? "step" : undefined}>
            <span className="fr-n">{state === "done" ? <Icon name="check" /> : i + 1}</span>
            <span className="fr-lbl">{t(s.label)}</span>
            {state === "done" && <span className="sr-only">{t("firstRun.done")}</span>}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * First-time setup at `/welcome/:step`: providers, voice, share usage statistics, try it. What the
 * engine says is set decides the first step; the address says the rest, so
 * a refresh stays where it is. Nothing is kept here that the engine does not
 * keep (`GET /v1/setup`).
 */
export function FirstRun() {
  useTitle(t("firstRun.title"));
  const client = useApi();
  const navigate = useNavigate();
  const { step } = useParams<{ step?: string }>();
  const setup = useLoad(() => client.setup(), [client]);
  const [connected, setConnected] = useState<number>();
  // Counted up each time the agents are checked again, so the list of what this computer needs looks again too.
  const [checks, setChecks] = useState(0);

  if (!setup.data) return (
    <div className="fr">
      <header className="fr-top"><Link to="/" className="fr-logo-link" aria-label={t("firstRun.home")}><Logo /></Link><UpdateButton /></header>
      <main className="fr-main"><LoadState loading={setup.loading} error={setup.error} what={t("firstRun.loadWhat")} onRetry={() => void setup.reload()} /></main>
    </div>
  );

  const count = connected ?? setup.data.providers.connected;
  const known = STEPS.find((s) => s.id === step);
  if (!known) return <Navigate replace to={`/welcome/${firstStep(setup.data)}`} />;
  // A later step needs an agent; a person who has none is taken back to the first.
  if (known.id !== "providers" && count === 0) return <Navigate replace to="/welcome/providers" />;
  const at = STEPS.findIndex((s) => s.id === known.id);
  const go = (id: StepId) => navigate(`/welcome/${id}`);

  return (
    <div className="fr">
      <header className="fr-top">
        <Link to="/" className="fr-logo-link" aria-label={t("firstRun.home")}>
          <Logo />
        </Link>
        <span className="fr-right">
          <UpdateButton />
          <span className="fr-of">{t("firstRun.stepOf", { n: at + 1, total: STEPS.length })}</span>
        </span>
      </header>
      <main className="fr-main">
        <div className="fr-col">
          <Stepper at={at} />
          {known.id === "providers" && <SetupCheck again={checks} />}
          {known.id === "providers" && <ProvidersStep onConnected={setConnected} onChecked={() => setChecks((n) => n + 1)} onNext={() => go("voice")} />}
          {known.id === "voice" && <VoiceStep onBack={() => go("providers")} onNext={() => go("share")} />}
          {known.id === "share" && <ShareStep onBack={() => go("voice")} onNext={() => go("try")} />}
          {known.id === "try" && <TryStep onBack={() => go("share")} />}
        </div>
      </main>
    </div>
  );
}
