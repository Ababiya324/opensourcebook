import { useEffect } from "react";
import { t } from "../strings";

/** The window's title: what is on screen, then Open Sourcebook. Undefined (still loading) keeps plain "Open Sourcebook". */
export function useTitle(what: string | undefined): void {
  useEffect(() => {
    document.title = what ? t("pageTitle.withWhat", { what }) : t("pageTitle.bare");
    return () => {
      document.title = t("pageTitle.bare");
    };
  }, [what]);
}
