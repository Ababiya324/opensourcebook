import { useId, useState } from "react";
import type { LauncherSystem } from "../api/types";
import { CopyButton, OutlineButton } from "../design/Buttons";
import { Icon } from "../design/Icon";
import { t, type StringKey } from "../strings";
import "./install-step.css";

/** How to open a terminal on the launcher's system: its own words on macOS and Windows, plain words anywhere else. */
function openTerminal(system: LauncherSystem | undefined): StringKey {
  if (system === "darwin") return "manualSteps.openMac";
  if (system === "win32") return "manualSteps.openWindows";
  return "manualSteps.openOther";
}

/**
 * "Do it yourself": numbered steps to run an agent's own line (its install line, or its sign-in line) in a terminal on
 * the computer Open Sourcebook runs on. `system` is that computer's, as the launcher says it, never the browser's, since
 * the page may be seen from a phone; `elsewhere` says first that this is done on that computer. `then` is what happens
 * after the line runs: an install ends by itself, a sign-in opens the browser or asks its own questions. Shown `open`
 * where it is the only way; otherwise behind a button, closed until pressed. `onCheck` adds a last step, come back and
 * press Check again, with the button in it; without it the page's own list already ends with that step and its button.
 */
export function ManualSteps({
  line,
  system,
  then,
  elsewhere = false,
  open: always = false,
  lead,
  onCheck,
}: {
  line: string;
  system?: LauncherSystem | undefined;
  then: "install" | "browser" | "follow";
  elsewhere?: boolean;
  open?: boolean;
  /** A line above the steps, for when they are shown open as the way. */
  lead?: string;
  onCheck?: () => void;
}) {
  const [shown, setShown] = useState(false);
  const id = useId();
  const steps = (
    <div className="fr-manual-body" id={id}>
      {elsewhere && <p className="fr-manual-away">{t("manualSteps.elsewhere")}</p>}
      {lead && <p className="fr-manual-lead">{lead}</p>}
      <ol className="fr-manual-steps" aria-label={t("manualSteps.stepsLabel")}>
        <li>{t(openTerminal(system))}</li>
        <li>
          {t("manualSteps.copy")}
          <span className="fr-manual-line">
            <code>{line}</code>
            <CopyButton text={line} />
          </span>
        </li>
        <li>{t(system === "win32" ? "manualSteps.pasteWindows" : "manualSteps.paste")}</li>
        <li>{t(then === "install" ? "manualSteps.waitInstall" : then === "browser" ? "manualSteps.browser" : "manualSteps.follow")}</li>
        {onCheck && (
          <li>
            {t("manualSteps.comeBack")}
            <span className="fr-manual-check">
              <OutlineButton onClick={onCheck}>{t("manualSteps.checkAgain")}</OutlineButton>
            </span>
          </li>
        )}
      </ol>
    </div>
  );
  if (always) return <div className="fr-manual">{steps}</div>;
  return (
    <div className="fr-manual">
      {/* Focus stays on the button when the steps open, so the next Tab goes into them. */}
      <button type="button" className="fr-disclose" aria-expanded={shown} aria-controls={shown ? id : undefined} onClick={() => setShown((v) => !v)}>
        <Icon name="chev-r" />
        {t("manualSteps.doItYourself")}
      </button>
      {shown && steps}
    </div>
  );
}
