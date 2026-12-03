import { useState } from "react";
import { folderDialog } from "./folderDialog";


/**
 * Picking a folder on this computer: the system's own dialog in the desktop app, else the folder's whole path typed
 * in (a browser cannot name a folder on the disk).
 *
 * Drawn as a span, never a form, so it can sit inside another form (New project) without nesting, which would make
 * Enter reload the page in a real browser.
 */
export function FolderField({
  label,
  action,
  busy,
  onPick,
  onCancel,
}: {
  label: string;
  action: string;
  busy?: boolean;
  onPick: (path: string) => void;
  onCancel?: () => void;
}) {
  const dialog = folderDialog();
  const [path, setPath] = useState("");

  function pickTyped() {
    if (busy || !path.trim()) return;
    onPick(path.trim());
  }

  if (dialog) {
    return (
      <span className="folderfield">
        <button
          className="mini"
          type="button"
          disabled={busy}
          onClick={() =>
            void dialog().then((picked) => {
              if (picked) onPick(picked);
              else onCancel?.();
            })
          }
        >
          {busy ? "Working…" : "Choose a folder…"}
        </button>
        {onCancel && (
          <button className="link small" type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </span>
    );
  }
  return (
    <span className="folderfield">
      <input
        type="text"
        aria-label={label}
        placeholder="/Users/you/Documents/Course"
        value={path}
        spellCheck={false}
        onChange={(e) => setPath(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            pickTyped();
          }
        }}
      />
      <button className="mini" type="button" disabled={busy || !path.trim()} onClick={pickTyped}>
        {busy ? "Working…" : action}
      </button>
      {onCancel && (
        <button className="link small" type="button" onClick={onCancel}>
          Cancel
        </button>
      )}
      <small>The folder's whole path on this computer.</small>
    </span>
  );
}
