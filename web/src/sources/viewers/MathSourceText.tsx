import { useMemo } from "react";
import { TeX } from "../../player/TeX";
import { Code } from "./NoteViewer";
import { richRuns } from "./richMarkup";
import "./rich-viewers.css";
import { t } from "../../strings";

// eslint-disable-next-line react-refresh/only-export-components
export { hasRichMarkup } from "./richMarkup";

export interface MathSourceTextProps {
  text: string;
  sources?: ReadonlyArray<{ id: string; title: string }>;
  onOpenSource?: (id: string) => void;
}

/** A formula drawn by the app's one KaTeX path (`TeX`), which loads KaTeX the first time maths is on screen and shows a formula it cannot read as written. */
function Formula({ text, display }: { text: string; display: boolean }) {
  const Tag = display ? "div" : "span";
  return (
    <Tag className={display ? "rsv-formula rsv-formula-display" : "rsv-formula"}>
      <TeX source={text} display={display} />
    </Tag>
  );
}

export function MathSourceText({ text, sources = [], onOpenSource }: MathSourceTextProps) {
  const runs = useMemo(() => richRuns(text), [text]);
  const normalize = (value: string) => value.trim().replace(/\.(?:md|markdown)$/i, "").toLowerCase();
  return <div className="rsv-math-text">{runs.map((run, i) => {
    if (run.kind === "codeBlock") return <Code key={i} text={run.text} />;
    if (run.kind === "code") return <code key={i}>{run.text}</code>;
    if (run.kind === "math" || run.kind === "displayMath") return <Formula key={i} text={run.text} display={run.kind === "displayMath"} />;
    if (run.kind === "wiki") {
      const [target = "", alias] = run.text.split("|");
      const [page = ""] = target.split("#");
      const label = alias?.trim() || target.trim();
      const matches = sources.filter((source) => normalize(source.title) === normalize(page));
      const source = matches.length === 1 ? matches[0] : undefined;
      return source && onOpenSource
        ? <button key={i} type="button" className="rsv-wikilink" onClick={() => onOpenSource(source.id)} title={t("sourceViewer.openSource", { title: source.title })}>{label}</button>
        : <span key={i} className="rsv-wikilink rsv-wikilink-unresolved" title={source ? source.title : t("sourceViewer.sourceNotFound")}>{label}</span>;
    }
    return run.text;
  })}</div>;
}
