import { useState } from "react";
import { Icon } from "../../design/Icon";
import { PrimaryButton } from "../../design/Buttons";
import { mediaUrl } from "../media";
import { nameRight, type Response } from "../quizGrade";
import type { PieceProps } from "./piece";
import { t } from "../../strings";

const labelsOf = (r: Response | undefined) => (r as { labels?: Array<number | null> } | undefined)?.labels;

/** What is picked and waiting for its other half: a slot waiting for a name, or a name waiting for a slot. */
type Picked = { slot: number } | { name: number } | undefined;

/**
 * Label a picture: the picture from the source with its own marks, a slot
 * for each mark, and the names offered under them, one or more of them not
 * on the picture. A name tapped then a slot, or a slot then a name, puts the
 * name there; the next empty slot is then the one waiting. Once checked, a
 * wrong name shows the right one beside it. A picture Open Sourcebook does
 * not keep is not drawn; its marks can still be named from the caption.
 */
export function Label({ q, response, reveal, onAnswer }: PieceProps) {
  const marks = q.marks ?? [];
  const names = q.names ?? [];
  const given = labelsOf(response);
  const [chosen, setChosen] = useState<Array<number | null>>(() => marks.map(() => null));
  const [picked, setPicked] = useState<Picked>(() => (marks.length > 0 ? { slot: 0 } : undefined));
  const shown = given ?? chosen;
  const all = chosen.every((k) => k !== null);
  const src = mediaUrl(q.picture?.url);
  const caption = q.picture?.caption;
  const extra = names.length - marks.length;

  const place = (slot: number, name: number) => {
    const next = chosen.map((k) => (k === name ? null : k));
    next[slot] = name;
    setChosen(next);
    // The next empty slot after this one waits for a name, so names can be tapped one after another.
    const empty = [...next.keys()].filter((i) => next[i] === null);
    const after = empty.find((i) => i > slot) ?? empty[0];
    setPicked(after === undefined ? undefined : { slot: after });
  };
  const onSlot = (i: number) => {
    if (picked && "name" in picked) return place(i, picked.name);
    if (chosen[i] !== null) {
      // A filled slot tapped is emptied, to be named again.
      const next = [...chosen];
      next[i] = null;
      setChosen(next);
      return setPicked({ slot: i });
    }
    setPicked(picked && "slot" in picked && picked.slot === i ? undefined : { slot: i });
  };
  const onName = (k: number) => {
    if (picked && "slot" in picked) return place(picked.slot, k);
    setPicked(picked && "name" in picked && picked.name === k ? undefined : { name: k });
  };

  return (
    <div className="qkind qlabel">
      <figure className="qpic">
        {src && (
          <div className="qpic-box">
            <img src={src} alt={caption ?? t("quizPieces.pictureMarks", { marks: marks.map((m) => m.mark).join(", ") })} />
          </div>
        )}
        {caption && <figcaption>{caption}</figcaption>}
      </figure>
      <ul className="qslots">
        {marks.map((m, i) => {
          const k = shown[i];
          const name = k === null || k === undefined ? undefined : names[k];
          const verdict = given && reveal ? (nameRight(m, name) ? "right" : "wrong") : undefined;
          const waiting = !given && picked !== undefined && "slot" in picked && picked.slot === i;
          const state = verdict ?? (waiting ? "active" : name !== undefined ? "filled" : "empty");
          return (
            <li key={i} className={`qslot ${state}`}>
              <span className="qbadge" aria-hidden="true">
                {m.mark}
              </span>
              <button
                type="button"
                className="qslot-in"
                aria-label={t("quizPieces.whatMarkIs", { mark: m.mark, name: name ?? (waiting ? t("quizPieces.tapANameLower") : t("quizPieces.notNamedYet")) })}
                aria-pressed={given ? undefined : waiting}
                disabled={!!given}
                onClick={() => onSlot(i)}
              >
                <span>{name ?? (waiting ? t("quizPieces.tapAName") : "")}</span>
                {verdict === "right" && <Icon name="check" />}
              </button>
              {verdict === "wrong" && <small>{m.answer}</small>}
            </li>
          );
        })}
      </ul>
      {!given && (
        <>
          <div className="qbank" role="group" aria-label={t("quizPieces.names")}>
            {names.map((n, k) => {
              const used = chosen.includes(k);
              return (
                <button key={k} type="button" className={`qname${used ? " used" : ""}`} aria-pressed={picked !== undefined && "name" in picked && picked.name === k} onClick={() => onName(k)}>
                  {n}
                </button>
              );
            })}
          </div>
          {extra > 0 && <p className="qnote">{extra === 1 ? t("quizPieces.extraOne") : t("quizPieces.extraMany", { n: extra })}</p>}
          <PrimaryButton wide className="qcheck" disabled={!all} onClick={() => onAnswer({ labels: chosen })}>
            {t("quizPieces.check")}
          </PrimaryButton>
        </>
      )}
    </div>
  );
}
