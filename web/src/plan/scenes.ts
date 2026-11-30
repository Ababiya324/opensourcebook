/**
 * A video's planned scene list (`job.sceneList`, the maker's own text) read
 * for showing: numbered or bulleted lines, or one scene a line, become
 * scenes, each with a short name when the line starts with one ("Open: A
 * doorbell rings"). Text that is not a list stays as its paragraphs. Nothing
 * is dropped or reworded.
 */
export type SceneListView = { kind: "scenes"; lead?: string; scenes: Scene[] } | { kind: "text"; paragraphs: string[] };

export interface Scene {
  /** A short name the line starts with, when it has one. */
  name?: string;
  text: string;
}

/** "1." "2)" "(3)" "Scene 4:" "-" "*" "•" at the start of a line. */
const MARK = /^(?:(?:scene\s+)?\(?\d+[.):]\)?|[-*•])\s+/i;
/** A name before ": " or a spaced dash. */
const NAMED = /^(.{1,48}?)\s*(?::|\s[-–—])\s+(.+)$/s;
const MAX_NAME_WORDS = 6;
/** Past this, a line is a paragraph, not one scene. */
const LONG_LINE = 320;

function scene(line: string): Scene {
  const named = NAMED.exec(line);
  const name = named?.[1]?.replace(/[*_]+/g, "").trim();
  if (named && name && name.split(/\s+/).length <= MAX_NAME_WORDS) return { name, text: named[2]!.trim() };
  return { text: line };
}

function paragraphsOf(text: string): SceneListView {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean);
  return { kind: "text", paragraphs };
}

export function readSceneList(text: string): SceneListView {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const filled = lines.filter(Boolean);
  if (filled.length < 2) return paragraphsOf(text);

  // Numbered or bulleted: each mark starts a scene, a line under one carries it on, and one line before the first is a lead.
  if (filled.some((l) => MARK.test(l))) {
    let lead: string | undefined;
    const items: string[] = [];
    for (const line of filled) {
      if (MARK.test(line)) items.push(line.replace(MARK, "").trim());
      else if (items.length > 0) items[items.length - 1] += ` ${line}`;
      else if (lead === undefined) lead = line;
      else return paragraphsOf(text);
    }
    if (items.length < 2) return paragraphsOf(text);
    return { kind: "scenes", ...(lead ? { lead } : {}), scenes: items.map(scene) };
  }

  // No marks: one short line a scene, with no blank lines between paragraphs.
  const blankInside = lines.slice(lines.findIndex(Boolean), lines.length - [...lines].reverse().findIndex(Boolean)).some((l) => !l);
  if (!blankInside && filled.every((l) => l.length <= LONG_LINE)) return { kind: "scenes", scenes: filled.map(scene) };
  return paragraphsOf(text);
}
