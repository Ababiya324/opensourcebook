import { useState, type CSSProperties } from "react";
import { useNavigate } from "react-router";
import type { Glimpse, ProjectPicture } from "../api/types";
import { useApi, useFormats } from "../app/context";
import { ErrorNotice } from "../app/Status";
import { useLoad } from "../app/useLoad";
import type { FormatLike } from "../design/formatLook";
import { GlimpseFace } from "../design/GlimpseFace";
import { Icon } from "../design/Icon";
import { projectSlot } from "./projectFace";
import { folderTitle } from "./folderTitle";
import { kindIcon } from "../sources/kindWords";
import { SourcePicture } from "../design/SourcePicture";
import { t } from "../strings";
import { EXAMPLES, exampleCounts, openExample, type Example, type ExampleBundle } from "./examples";

/**
 * Shared picture area for project and example grid cards: the face of its best thing made (projectFace.ts), with the
 * Example tag on top when it is one. A project with nothing made yet shows a good picture from its own sources when
 * one has one, over its own name with the mark of its first source's kind faint behind, on a soft panel of a colour of its own.
 */
export function ProjectCardFace({
  best,
  pictures,
  firstKind,
  title,
  seed,
  formats,
  example,
}: {
  best?: { type: string; glimpse?: Glimpse | undefined };
  /** The pictures its sources kept, for when nothing is made yet. */
  pictures?: readonly ProjectPicture[];
  /** The kind of its first source, for the mark on its face when nothing is made yet. */
  firstKind?: string | undefined;
  /** Its name, said on its face when nothing is made yet. */
  title?: string | undefined;
  /** Something stable of the project's own (its id), for its colour when nothing is made yet. */
  seed: string;
  formats: readonly FormatLike[];
  /** Marks a finished example the person has not opened yet. */
  example?: boolean;
}) {
  const slot = projectSlot(seed);
  const tint = { "--fmt-bg": `var(--fmt-${slot}-bg)`, "--fmt-fg": `var(--fmt-${slot}-fg)` } as CSSProperties;
  return (
    <div className="pface">
      {best ? (
        <GlimpseFace type={best.type} glimpse={best.glimpse} formats={formats} />
      ) : (
        <span className="face empty-face" style={tint} aria-hidden="true">
          <Icon name={firstKind ? kindIcon(firstKind) : "page"} className="ico mark" />
          {title && <span className="said">{title}</span>}
          {pictures?.length ? <SourcePicture pictures={pictures} /> : null}
        </span>
      )}
      {example && (
        <span className="ptags">
          <span className="ptag">{t("projectCard.example")}</span>
        </span>
      )}
    </div>
  );
}

/**
 * Fixed footer shared by every card in the projects grid: its sources and things made in total. A project opened from
 * a folder shows that folder's name (its whole path on hover) and that it is kept in step with it, in place of the count
 * of its sources.
 */
export function ProjectCardFooter({ sources, made, folder }: { sources: number; made: number; folder?: string }) {
  return (
    <div className="pfoot">
      {folder ? (
        <span className="pstat pfolder" title={folder}>
          <Icon name="folder" />
          <span className="ppath">{folderTitle(folder)}</span>
          <span className="psynced">{t("projectCard.synced")}</span>
        </span>
      ) : (
        <span className="pstat" title={t(sources === 1 ? "projectCard.sourceOne" : "projectCard.sourceMany", { n: sources })}>
          <Icon name="page" />
          {sources}
          <span className="sr-only"> {sources === 1 ? t("projectCard.sourceWordOne") : t("projectCard.sourceWordMany")}</span>
        </span>
      )}
      <span className="pstat" title={t(made === 1 ? "projectCard.madeOne" : "projectCard.madeMany", { n: made })}>
        <Icon name="layers" />
        {made}
        <span className="sr-only"> {made === 1 ? t("projectCard.madeWordOne") : t("projectCard.madeWordMany")}</span>
      </span>
    </div>
  );
}

/** The first finished example in `examples/`, shown as a grid card when there are no projects yet. */
export function ExampleCard({ bundle, filter = "" }: { bundle?: ExampleBundle; filter?: string }) {
  const example = EXAMPLES[0];
  return example ? <ExampleOf example={example} preloaded={bundle} filter={filter} /> : null;
}

function ExampleOf({ example, preloaded, filter }: { example: Example; preloaded?: ExampleBundle; filter: string }) {
  const client = useApi();
  const formats = useFormats();
  const navigate = useNavigate();
  const loaded = useLoad(() => (preloaded ? Promise.resolve(preloaded) : example.load()), [example, preloaded]);
  const data = preloaded ?? loaded.data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  if (!data) return null;
  if (filter && !data.project.title.toLowerCase().includes(filter.toLowerCase())) return null;
  const counts = exampleCounts(data);
  const first = counts.made[0];
  async function open() {
    setBusy(true);
    setError(undefined);
    try {
      const project = await openExample(client, example);
      navigate(`/projects/${project.id}`);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }
  return (
    <div className="pcw">
      <div className="card pc pc-example">
        <ProjectCardFace
          formats={formats}
          example
          seed={example.name}
          {...(first ? { best: { type: first.type, glimpse: { text: first.title } } } : {})}
        />
        <div className="pbody">
          <h3 title={data.project.title}>
            <button type="button" className="pc-open" disabled={busy} onClick={() => void open()}>
              {data.project.title}
            </button>
          </h3>
          <ProjectCardFooter sources={counts.sources} made={counts.made.length} />
        </div>
      </div>
      <ErrorNotice error={error} />
    </div>
  );
}
