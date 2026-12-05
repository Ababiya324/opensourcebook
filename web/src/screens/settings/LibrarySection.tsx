import { useId, useState } from "react";
import { useApi } from "../../app/context";
import { FolderField } from "../../app/FolderField";
import { ErrorNotice } from "../../app/Status";
import { useLoad } from "../../app/useLoad";
import { useThisComputer } from "../../app/thisComputer";
import { SectionHead } from "./SectionHead";
import { t } from "../../strings";

/**
 * Settings › Library: the folder finished videos are copied into, one folder per project (a project linked to a
 * folder gets its videos there instead). Only the browser on this computer changes it.
 */
export function LibrarySection() {
  const heading = useId();
  const client = useApi();
  const here = useThisComputer();
  const library = useLoad(() => client.library(), [client]);
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  async function pick(folder: string | null) {
    setBusy(true);
    setError(undefined);
    try {
      library.set(await client.setLibrary(folder));
      setChanging(false);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sx-sec" aria-labelledby={heading}>
      <SectionHead id={heading} title={t("settings.library")}>
        {t("librarySection.lead")}
      </SectionHead>
      <div className="card sx-rows">
        <section className="sx-arow" aria-label={t("librarySection.folder")}>
          <b>{t("librarySection.folder")}</b>
          {library.loading && !library.data ? (
            <p>{t("librarySection.checking")}</p>
          ) : library.data ? (
            <p>
              <code>{library.data.folder}</code>
              {!library.data.chosen && t("librarySection.usualOne")}
            </p>
          ) : (
            <p>{t("librarySection.onlyOwnComputer")}</p>
          )}
          {here && library.data && !changing && (
            <span className="fl-acts">
              <button className="mini" type="button" onClick={() => setChanging(true)}>
                {t("librarySection.change")}
              </button>
              {library.data.chosen && (
                <button className="link small" type="button" disabled={busy} onClick={() => void pick(null)}>
                  {t("librarySection.useUsual")}
                </button>
              )}
            </span>
          )}
          {here && changing && <FolderField label={t("librarySection.folder")} action={t("librarySection.useThisFolder")} busy={busy} onPick={(folder) => void pick(folder)} onCancel={() => setChanging(false)} />}
          <ErrorNotice error={error} />
        </section>
      </div>
    </section>
  );
}
