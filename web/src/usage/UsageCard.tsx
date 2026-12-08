import { useId } from "react";
import { useLocation } from "react-router";
import { useApi } from "../app/context";
import { useLoad } from "../app/useLoad";
import { needsSetup, usageUnanswered } from "../firstrun/rules";
import { t } from "../strings";
import { UsageButtons } from "./UsageQuestion";

/** The privacy page's list of every field a report holds. */
export const WHAT_IS_SENT_URL = "https://opensourcebook.app/docs/privacy#level-3-usage-statistics-only-if-you-say-share";

/** The small "See exactly what is sent" link under the question, to the privacy page's list. */
export function WhatIsSent() {
  return (
    <p className="us-see">
      <a className="link us-link" href={WHAT_IS_SENT_URL} target="_blank" rel="noreferrer">
        {t("usageStats.whatIsSent")}
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M14 5h5v5M19 5l-8 8M11 7H5v12h12v-6" />
        </svg>
      </a>
    </p>
  );
}

/**
 * The one-time card for a copy set up before "Share anonymous usage statistics?" was a step: the same words and the same two
 * answers, in a corner, never in the way. It shows until one is chosen; nothing is sent until then.
 */
export function UsageCard() {
  const client = useApi();
  const { pathname } = useLocation();
  const heading = useId();
  const setup = useLoad(() => client.setup(), [client]);
  const state = setup.data;
  if (!state || !usageUnanswered(state) || needsSetup(state) || pathname.startsWith("/welcome")) return null;
  return (
    <aside className="us-card" aria-labelledby={heading}>
      <h2 id={heading}>{t("usageStats.title")}</h2>
      <p>{t("usageStats.body")}</p>
      <WhatIsSent />
      <UsageButtons onAnswered={(next) => setup.set(next)} />
    </aside>
  );
}
