import type { ReactNode } from "react";
import type { PlanView } from "../../api/types";
import { Icon } from "../../design/Icon";
import { useRightPanel, useRightViewRenderer } from "../rightPanel";
import { t } from "../../strings";

/**
 * A plan in the chat. Once a plan view is plugged into the right column it
 * is a compact card, its title, where it stands and Open, which opens the
 * plan there; until then the plan's own card, as it has always been drawn.
 */
export function PlanInChat({ view, card }: { view: PlanView; card: ReactNode }) {
  const panel = useRightPanel();
  const hasPanel = useRightViewRenderer("plan") !== undefined;
  if (!hasPanel) return <>{card}</>;
  const title = view.plan.title || t("planInChat.untitledPlan");
  const made = view.items.filter((i) => i.status === "done").length;
  return (
    <div className="cplan" role="group" aria-label={t("planInChat.plan", { title })} id={`plan-${view.plan.id}`}>
      <span className="cplan-ic" aria-hidden="true">
        <Icon name="list" />
      </span>
      <span className="cplan-tx">
        <b>{t("planInChat.plan", { title })}</b>
        <small>{standing(view, made)}</small>
      </span>
      <button type="button" className="obtn" onClick={() => panel.open({ kind: "plan", planId: view.plan.id })}>
        {t("planInChat.open")}
      </button>
    </div>
  );
}

/** Where a plan stands, in a few words. */
function standing(view: PlanView, made: number): string {
  const n = view.items.length;
  const items = n === 1 ? t("planInChat.itemOne", { n }) : t("planInChat.itemMany", { n });
  switch (view.plan.status) {
    case "draft":
    case "approved":
      return t("planInChat.notStarted", { items });
    case "running":
      return t("planInChat.making", { made, n });
    case "cancelled":
      return t("planInChat.stopped", { made, n });
    case "failed":
      return t("planInChat.failed", { made, n });
    case "done":
      return t("planInChat.allMade", { items });
    case "discarded":
      return t("planInChat.discarded", { items });
    default:
      return items;
  }
}
