import { OutlineButton } from "../design/Buttons";
import { WhatIsSent } from "../usage/UsageCard";
import { UsageButtons } from "../usage/UsageQuestion";
import { t } from "../strings";

/**
 * The step after the voice: "Share anonymous usage statistics?". There is no Next: Share and No thanks each answer and move on,
 * and neither is chosen for the person.
 */
export function ShareStep({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  return (
    <>
      <section className="fr-card" aria-labelledby="fr-h">
        <div className="fr-head">
          <h1 id="fr-h">{t("usageStats.title")}</h1>
          <p>{t("usageStats.body")}</p>
          <WhatIsSent />
        </div>
        <div className="fr-body">
          <UsageButtons onAnswered={onNext} />
        </div>
      </section>
      <div className="fr-foot">
        <OutlineButton onClick={onBack}>{t("usageStats.back")}</OutlineButton>
      </div>
    </>
  );
}
