import { useId, useRef, useState } from "react";
import { Icon } from "../design/Icon";
import { canAdd } from "./canAdd";
import "./sourceAdder.css";
import { t } from "../strings";

/**
 * A quiet "What can I add?" button that opens the full list in four groups, closed at first.
 * `stacked` (a narrow panel): the four group names, each opening its own list, one at a time.
 * Escape closes it again (and goes no further, so a dialog around it stays open).
 */
export function WhatCanIAdd({ stacked = false }: { stacked?: boolean }) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState<number>();
  const toggle = useRef<HTMLButtonElement>(null);
  const id = `${useId()}-can-add`;
  return (
    <div
      className={`canadd${stacked ? " stacked" : ""}`}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
          toggle.current?.focus();
        }
      }}
    >
      <button ref={toggle} type="button" className="canadd-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        {t("canAdd.toggle")}
        <Icon name="down" />
      </button>
      {open && !stacked && (
        <dl className="canadd-list" id={id}>
          {canAdd().map((g) => (
            <div key={g.title} className="canadd-group">
              <dt>{g.title}</dt>
              <dd>{g.items}</dd>
            </div>
          ))}
        </dl>
      )}
      {open && stacked && (
        <dl className="canadd-rows" id={id}>
          {canAdd().map((g, i) => (
            <div key={g.title} className="canadd-row">
              <dt>
                <button type="button" aria-expanded={group === i} aria-controls={`${id}-${i}`} onClick={() => setGroup(group === i ? undefined : i)}>
                  <Icon name="chev-r" />
                  {g.title}
                </button>
              </dt>
              {group === i && <dd id={`${id}-${i}`}>{g.items}</dd>}
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
