import { useState } from "react";
import { useApi } from "../app/context";
import { ErrorNotice } from "../app/Status";
import { PrimaryButton } from "../design/Buttons";
import type { SetupState } from "../api/types";
import { t } from "../strings";
import "./usage.css";

/**
 * The answers to "Share anonymous usage statistics?": Share, the one large button, and No thanks, a small plain button
 * under it. Neither is chosen or focused for the person, and nothing is sent until they press Share; either one saves
 * the answer and moves on. Asked in setup and, once, on a card for a copy set up before the question existed;
 * Settings › Updates has the same answer as a switch.
 */
export function UsageButtons({ onAnswered, busyWith }: { onAnswered: (state: SetupState) => void; busyWith?: boolean }) {
  const client = useApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  async function answer(share: boolean) {
    setBusy(true);
    setError(undefined);
    try {
      onAnswered(await client.setUsageSharing(share));
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }
  const off = busy || busyWith === true;
  return (
    <>
      <div className="us-answers">
        <PrimaryButton wide disabled={off} onClick={() => void answer(true)}>
          {t("usageStats.share")}
        </PrimaryButton>
        <button type="button" className="link us-decline" disabled={off} onClick={() => void answer(false)}>
          {t("usageStats.noThanks")}
        </button>
      </div>
      <ErrorNotice error={error} />
    </>
  );
}
