import { Link } from "react-router";
import { Icon } from "../design/Icon";
import { creditPage, type Cite } from "./blockData";
import type { OpenCite } from "./CiteMarks";
import { citeLink } from "./progress";
import { t } from "../strings";

/**
 * Where a picture on a card comes from, as a small chip under its caption:
 * its source and page ("Chapter 8 · page 12") when the card's cite names the
 * source, and a click opens the source at that page. Without a cite it is the
 * picture's credit, as plain words.
 */
export function FigureFrom({ credit, cite, name, onOpen }: { credit: string; cite: Cite | undefined; name: string | undefined; onOpen?: OpenCite | undefined }) {
  const page = creditPage(credit) ?? cite?.locator?.page;
  if (!cite) {
    return (
      <span className="bfig-from">
        <Icon name="file" />
        {credit}
      </span>
    );
  }
  const source = name ?? t("figureFrom.theSource");
  const words = t("figureFrom.words", { source, where: page !== undefined ? t("figureFrom.page", { page }) : credit });
  const at: Cite = page !== undefined ? { sourceId: cite.sourceId, locator: { page } } : { sourceId: cite.sourceId, ...(cite.locator ? { locator: cite.locator } : {}) };
  const label = page !== undefined ? t("figureFrom.openAtPage", { source, page }) : t("figureFrom.open", { source });
  const inner = (
    <>
      <Icon name="file" />
      {words}
    </>
  );
  return onOpen ? (
    <button
      type="button"
      className="bfig-from go"
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        onOpen(at);
      }}
    >
      {inner}
    </button>
  ) : (
    <Link className="bfig-from go" to={citeLink(at.sourceId, undefined, at.locator)} title={label} onClick={(e) => e.stopPropagation()}>
      {inner}
    </Link>
  );
}
