import { Icon } from "../../design/Icon";
import "./rich-viewers.css";
import { t } from "../../strings";

export interface SavedSourceFile { name: string; mime?: string; url?: string; size?: number }

function safeUrl(value: string | undefined): string | undefined {
  if (!value?.trim()) return undefined;
  try {
    const url = new URL(value, "https://source.invalid/");
    return ["http:", "https:", "blob:"].includes(url.protocol) ? value : undefined;
  } catch { return undefined; }
}

function sizeLabel(size?: number): string {
  if (size === undefined || !Number.isFinite(size) || size < 0) return "";
  if (size < 1024) return `${size} B`;
  return size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function isAudio(file: SavedSourceFile): boolean {
  return file.mime?.toLowerCase().startsWith("audio/") === true || /\.(mp3|m4a|wav|ogg|oga|opus|flac|aac|webm)$/i.test(file.name);
}

/**
 * The files kept for a source, under the reader's title: one chip each (its
 * name opens it, the arrow saves it, with its size), then the original it
 * came from. Kept audio (a podcast episode) plays below them.
 */
export function SavedFilesBar({ files = [], originalUrl, originalDownloads = false }: {
  files?: SavedSourceFile[];
  /** Where the source came from: its link, or the file it was uploaded as. */
  originalUrl?: string;
  /** The original is a file the browser saves rather than shows. */
  originalDownloads?: boolean;
}) {
  const original = safeUrl(originalUrl);
  if (!files.length && !original) return null;
  const sounds = files.filter((f) => isAudio(f) && safeUrl(f.url));
  return <section className="rsv-files" aria-label={t("sourceViewer.savedFiles")}>
    <div className="rsv-files-row">
      {files.length > 0 && <span className="rsv-files-label">{t("sourceViewer.kept")}</span>}
      {files.length > 0 && <ul>{files.map((file, i) => {
        const url = safeUrl(file.url);
        const size = sizeLabel(file.size);
        return <li key={i} className="rsv-file">
          {url
            ? <a className="rsv-file-save" href={url} download={file.name} aria-label={t("sourceViewer.download", { name: file.name })}><Icon name="download" /></a>
            : <span className="rsv-file-save"><Icon name="download" /></span>}
          {url ? <a className="rsv-file-name" href={url} target="_blank" rel="noopener noreferrer" aria-label={t("sourceViewer.open", { name: file.name })}>{file.name}</a> : <span className="rsv-file-name">{file.name}</span>}
          {size && <small>{size}</small>}
        </li>;
      })}</ul>}
      {original && <a className="rsv-original" href={original} target="_blank" rel="noopener noreferrer" aria-label={originalDownloads ? t("sourceViewer.downloadOriginal") : t("sourceViewer.openOriginal")}>
        {t("sourceViewer.original")}<Icon name={originalDownloads ? "download" : "share"} />
      </a>}
    </div>
    {sounds.map((file, i) => <audio key={i} controls preload="none" src={safeUrl(file.url)} aria-label={t("sourceViewer.listenTo", { name: file.name })} />)}
  </section>;
}
