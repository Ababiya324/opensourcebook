import { useMemo, type ReactNode } from "react";
import { Inline } from "../../player/inline";
import { TeX } from "../../player/TeX";
import { parseMarkdown, type MdBlock } from "../mdBlocks";
import { codeTokens, frontMatter } from "./noteParts";
import { richRuns } from "./richMarkup";
import type { ViewerProps } from "./types";
import "./rich-viewers.css";
import { t } from "../../strings";

type Sources = ReadonlyArray<{ id: string; title: string }>;

/**
 * A note as it was written to be read: its properties as small pills, its
 * headings, lists and quotes, maths drawn as maths (a display formula on its
 * own line, centred), code in colour, and each `[[link]]` to another source
 * of the project as a chip that opens it.
 */
export function NoteViewer({ text, sources = [], onOpenSource }: Pick<ViewerProps, "text" | "sources" | "onOpenSource">) {
  const { props, blocks } = useMemo(() => {
    const { props, body } = frontMatter(text);
    return { props, blocks: parseMarkdown(body) };
  }, [text]);
  const words = (value: string) => <Rich text={value} sources={sources} {...(onOpenSource ? { onOpenSource } : {})} />;
  return (
    <article className="rsv-note">
      {props.length > 0 && (
        <ul className="rsv-note-props" aria-label={t("sourceViewer.properties")}>
          {props.map((p) => (
            <li key={p.key}>
              {p.key}: {p.value}
            </li>
          ))}
        </ul>
      )}
      {blocks.map((b) => (
        <Block key={b.start} block={b} words={words} />
      ))}
    </article>
  );
}

function Block({ block: b, words }: { block: MdBlock; words: (text: string) => ReactNode }) {
  switch (b.kind) {
    case "heading": {
      const Tag = (["h3", "h3", "h4", "h5", "h5", "h5"] as const)[b.level - 1]!;
      return <Tag>{words(b.text)}</Tag>;
    }
    case "paragraph":
      return <div className="rsv-note-p">{words(b.text)}</div>;
    case "quote":
      return <blockquote>{words(b.text)}</blockquote>;
    case "list": {
      const List = b.ordered ? "ol" : "ul";
      return (
        <List>
          {b.items.map((item, k) => (
            <li key={k}>{words(item)}</li>
          ))}
        </List>
      );
    }
    case "code":
      return <Code text={b.text} />;
    case "rule":
      return <hr />;
  }
}

/** Code with its comments, strings, numbers and keywords in their colours. */
export function Code({ text }: { text: string }) {
  return (
    <pre className="rsv-code">
      <code>
        {codeTokens(text).map((t, i) => (t.kind === "plain" ? t.text : <span key={i} className={`tok-${t.kind}`}>{t.text}</span>))}
      </code>
    </pre>
  );
}

const normalize = (value: string) => value.trim().replace(/\.(?:md|markdown)$/i, "").toLowerCase();

/** A run of a note's words: maths, code, and `[[links]]` drawn as themselves, the rest with its bold and italics. */
function Rich({ text, sources, onOpenSource }: { text: string; sources: Sources; onOpenSource?: (id: string) => void }) {
  return (
    <>
      {richRuns(text).map((run, i) => {
        if (run.kind === "code") return <code key={i}>{run.text}</code>;
        if (run.kind === "codeBlock") return <Code key={i} text={run.text} />;
        if (run.kind === "math") return <span key={i} className="rsv-formula"><TeX source={run.text} display={false} /></span>;
        if (run.kind === "displayMath")
          return (
            <div key={i} className="rsv-formula rsv-formula-display">
              <TeX source={run.text} display />
            </div>
          );
        if (run.kind === "wiki") {
          const [target = "", alias] = run.text.split("|");
          const [page = ""] = target.split("#");
          const label = alias?.trim() || target.trim();
          const matches = sources.filter((s) => normalize(s.title) === normalize(page));
          const source = matches.length === 1 ? matches[0] : undefined;
          return source && onOpenSource ? (
            <button key={i} type="button" className="rsv-wikilink" onClick={() => onOpenSource(source.id)} title={t("sourceViewer.openSource", { title: source.title })}>
              {label}
            </button>
          ) : (
            <span key={i} className="rsv-wikilink rsv-wikilink-unresolved" title={source ? source.title : t("sourceViewer.sourceNotFound")}>
              {label}
            </span>
          );
        }
        return <Inline key={i} text={run.text} />;
      })}
    </>
  );
}
