import "./rich-viewers.css";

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

export function SavedFilesBar({ files = [], originalUrl }: { files?: SavedSourceFile[]; originalUrl?: string }) {
  const original = safeUrl(originalUrl);
  if (!files.length && !original) return null;
  return <section className="rsv-files" aria-label="Saved files">
    {original && <a href={original} target="_blank" rel="noopener noreferrer">Open original</a>}
    {files.length > 0 && <ul>{files.map((file, i) => {
      const url = safeUrl(file.url);
      const audio = file.mime?.toLowerCase().startsWith("audio/") || /\.(mp3|m4a|wav|ogg|oga|opus|flac|aac|webm)$/i.test(file.name);
      return <li key={i}><div className="rsv-file-row"><span className="rsv-file-name">{file.name}</span>{sizeLabel(file.size) && <small>{sizeLabel(file.size)}</small>}{url && <><a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${file.name}`}>Open</a><a href={url} download={file.name} aria-label={`Download ${file.name}`}>Download</a></>}</div>
        {audio && url && <audio controls preload="none" src={url} aria-label={`Listen to ${file.name}`} />}
      </li>;
    })}</ul>}
  </section>;
}
