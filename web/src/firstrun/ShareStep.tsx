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
        <div className="fr-head us-head">
          <span className="us-tile" aria-hidden="true">
            <svg className="ico" viewBox="0 0 24 24">
              <path d="M5 20V10M12 20V4M19 20v-7" />
            </svg>
          </span>
          <div>
            <h1 id="fr-h">{t("usageStats.title")}</h1>
            <p>{t("usageStats.body")}</p>
            <WhatIsSent />
          </div>
        </div>
        <div className="fr-body">
          <UsageButtons onAnswered={onNext} />
        </div>
      </section>
      <div className="fr-foot us-foot">
        <OutlineButton onClick={onBack}>{t("usageStats.back")}</OutlineButton>
      </div>
    </>
  );
}
