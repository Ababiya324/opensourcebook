import { useState } from "react";
import type { Message } from "../../api/types";
import { t } from "../../strings";
import { useChatActions } from "./actions";
import { canCheckCites, citeCheckState } from "./citeCheck";

/**
 * Check the cites, under a finished reply: asks the person's own agent, in a fresh turn, whether each quote supports
 * the sentence it sits on. The reply stays as it is; marks land on its cites when the check ends. While it runs the
 * button says so; when the turn fails it says that plainly and offers to try again.
 */
export function CheckCites({ message }: { message: Message }) {
  const actions = useChatActions();
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState(false);
  if (!actions?.checkCites || !canCheckCites(message)) return null;
  const state = asking ? "running" : refused ? "failed" : citeCheckState(message);
  const check = async () => {
    setAsking(true);
    setRefused(false);
    try {
      await actions.checkCites!(message);
    } catch {
      setRefused(true);
    }
    setAsking(false);
  };
  if (state === "running") {
    return (
      <button type="button" className="mini ghost" disabled aria-busy="true">
        {t("checkCites.checking")}
      </button>
    );
  }
  if (state === "done") {
    const fixed = message.citeCheck?.fixed ?? 0;
    return (
      <small className="citecheck">
        {fixed > 0 && `${fixed === 1 ? t("checkCites.fixedOne") : t("checkCites.fixedMany", { n: fixed })} `}
        {t("checkCites.done")}
      </small>
    );
  }
  return (
    <>
      {state === "failed" && (
        <small className="citecheck failed" role="status">
          {t("checkCites.failed")}
        </small>
      )}
      <button type="button" className="mini ghost" title={t("checkCites.about")} onClick={() => void check()}>
        {state === "failed" ? t("checkCites.tryAgain") : t("checkCites.check")}
      </button>
    </>
  );
}
