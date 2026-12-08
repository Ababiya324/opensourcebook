import { useState } from "react";
import { useNavigate } from "react-router";
import { useApi } from "../app/context";
import { ErrorNotice } from "../app/Status";
import { useLoad } from "../app/useLoad";
import { OutlineButton } from "../design/Buttons";
import { summaryLine } from "./rules";
import { EXAMPLES, exampleCounts, openExample } from "../screens/examples";
import { t, type StringKey } from "../strings";

/**
 * The last step: the way into the app, a project of the person's own or the example.
 * Choosing one marks setup done, so the steps are not shown again.
 */
export function TryStep({ onBack }: { onBack: () => void }) {
  const client = useApi();
  const navigate = useNavigate();
  const setup = useLoad(() => client.setup(), [client]);
  const example = EXAMPLES[0];
  const bundle = useLoad(async () => (example ? example.load() : undefined), [example]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  async function go(open: boolean) {
    setBusy(true);
    setError(undefined);
    try {
      await client.setSetup(true);
      if (open && example) {
        const project = await openExample(client, example);
        navigate(`/projects/${project.id}`, { replace: true });
      } else {
        navigate("/?new=1", { replace: true });
      }
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }
  const counts = bundle.data ? exampleCounts(bundle.data) : undefined;

  return (
    <>
      <section className="fr-card" aria-labelledby="fr-h">
        <div className="fr-head">
          <h1 id="fr-h">{t("tryStep.title")}</h1>
          <p>
            {setup.data ? `${t("tryStep.summary", { summary: summaryLine(setup.data.providers.connected, setup.data.voice.set) })} ` : ""}
            {t("tryStep.lead")}
          </p>
        </div>
        <div className="fr-cards">
          <button type="button" className="fr-go new" disabled={busy} onClick={() => void go(false)}>
            <b>{t("tryStep.newProject")}</b>
            <span>{t("tryStep.newProjectAbout")}</span>
          </button>
          {example && (
            <button type="button" className="fr-go" disabled={busy} onClick={() => void go(true)}>
              <b>{t("tryStep.openExample")}</b>
              <span>
                {counts ? exampleLine(counts) : t("tryStep.exampleAbout")}
              </span>
            </button>
          )}
        </div>
        <ErrorNotice error={error} />
      </section>
      <div className="fr-foot">
        <OutlineButton onClick={onBack} disabled={busy}>
          {t("tryStep.back")}
        </OutlineButton>
      </div>
    </>
  );
}

/** What the example holds, said in a line or two: its sources, and what is already made or answered in it. */
function exampleLine(counts: ReturnType<typeof exampleCounts>): string {
  const n = (count: number, one: StringKey, many: StringKey) => t(count === 1 ? one : many, { n: count });
  const sources = n(counts.sources, "tryStep.sourceOne", "tryStep.sourceMany");
  const inside = [
    ...(counts.made.length > 0 ? [t("tryStep.made", { things: n(counts.made.length, "tryStep.thingOne", "tryStep.thingMany") })] : []),
    ...(counts.answers > 0 ? [t("tryStep.inChat", { answers: n(counts.answers, "tryStep.answerOne", "tryStep.answerMany") })] : []),
  ];
  return inside.length > 0 ? t("tryStep.exampleWith", { sources, inside: inside.join(t("tryStep.and")) }) : t("tryStep.example", { sources });
}
