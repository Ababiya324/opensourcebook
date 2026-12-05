/**
 * A page's article (what reader mode or the main-content fallback picked) as Markdown for the file kept beside the
 * page, and as readable text for the source itself: headings, paragraphs, lists, quotes, code and tables keep their
 * shape, one block to a paragraph. The text has no Markdown marks in it, so a cite quotes the words as they read.
 * Pure: linkedom parses, nothing is fetched.
 */
import { parseHTML } from "linkedom";

type Mode = "markdown" | "text";

/** Never part of what a page says. */
const SKIPPED = new Set(["script", "style", "noscript", "template", "svg", "iframe", "form", "button", "input", "select", "textarea", "canvas", "object", "embed", "head", "link", "meta"]);
const BLOCKS = new Set(["p", "div", "section", "article", "main", "header", "footer", "aside", "figure", "figcaption", "address", "details", "summary", "dl", "dt", "dd", "center", "body", "html", "nav"]);

/** The article as Markdown; links and pictures made absolute against `baseURL`. */
export function htmlToMarkdown(html: string, baseURL?: string): string {
  return convert(html, "markdown", baseURL);
}

/** The article as plain text: one block to a paragraph, list items and table rows on lines of their own. */
export function htmlToReadableText(html: string): string {
  return convert(html, "text");
}

function convert(html: string, mode: Mode, baseURL?: string): string {
  if (!html.trim()) return "";
  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  const body = document.body as unknown as Node | null;
  if (!body) return "";
  return tidy(render(body, { mode, baseURL, pre: false, listDepth: 0 }));
}

interface Walk {
  mode: Mode;
  baseURL?: string;
  pre: boolean;
  listDepth: number;
}

interface Node {
  nodeType: number;
  nodeName: string;
  textContent: string | null;
  childNodes: ArrayLike<Node>;
  getAttribute?(name: string): string | null;
}

function children(node: Node, walk: Walk): string {
  let out = "";
  for (const child of Array.from(node.childNodes)) out += render(child, walk);
  return out;
}

function render(node: Node, walk: Walk): string {
  if (node.nodeType === 3) {
    const text = node.textContent ?? "";
    return walk.pre ? text : text.replace(/\s+/g, " ");
  }
  if (node.nodeType !== 1) return "";
  const tag = node.nodeName.toLowerCase();
  if (SKIPPED.has(tag)) return "";
  if (node.getAttribute?.("hidden") !== null && node.getAttribute?.("hidden") !== undefined) return "";
  if ((node.getAttribute?.("aria-hidden") ?? "") === "true") return "";
  const md = walk.mode === "markdown";
  const heading = /^h([1-6])$/.exec(tag);
  if (heading) {
    const words = inline(children(node, walk));
    if (!words) return "";
    return `\n\n${md ? `${"#".repeat(Number(heading[1]))} ` : ""}${words}\n\n`;
  }
  switch (tag) {
    case "br":
      return "\n";
    case "hr":
      return md ? "\n\n---\n\n" : "\n\n";
    case "pre": {
      const code = (node.textContent ?? "").replace(/\s+$/, "");
      if (!code.trim()) return "";
      return md ? `\n\n\`\`\`\n${code}\n\`\`\`\n\n` : `\n\n${code}\n\n`;
    }
    case "blockquote": {
      const inner = tidy(children(node, walk));
      if (!inner) return "";
      return `\n\n${md ? inner.split("\n").map((line) => (line ? `> ${line}` : ">")).join("\n") : inner}\n\n`;
    }
    case "ul":
    case "ol":
      return `\n\n${list(node, tag === "ol", walk)}\n\n`;
    case "li":
      return `\n${children(node, walk)}\n`;
    case "table":
      return `\n\n${table(node, walk)}\n\n`;
    case "img": {
      if (!md) return "";
      const src = absolute(node.getAttribute?.("src"), walk.baseURL);
      if (!src) return "";
      const alt = (node.getAttribute?.("alt") ?? "").replace(/[[\]\n]/g, " ").trim();
      return `![${alt}](${src})`;
    }
    case "a": {
      const words = children(node, walk);
      if (!md) return words;
      const href = absolute(node.getAttribute?.("href"), walk.baseURL);
      const label = inline(words);
      // A linked picture (a thumbnail opening its full size) stays the picture.
      if (/!\[[^\]]*\]\([^)]*\)/.test(label)) return words;
      return href && label ? `[${label.replace(/[[\]]/g, "")}](${href})` : words;
    }
    case "strong":
    case "b": {
      const words = children(node, walk);
      return md && words.trim() ? wrap(words, "**") : words;
    }
    case "em":
    case "i": {
      const words = children(node, walk);
      return md && words.trim() ? wrap(words, "_") : words;
    }
    case "code": {
      const words = children(node, walk);
      return md && !walk.pre && words.trim() ? wrap(words, "`") : words;
    }
    default:
      if (BLOCKS.has(tag)) return `\n\n${children(node, walk)}\n\n`;
      return children(node, walk);
  }
}

/** Marks around the words, outside the spaces at their ends. */
function wrap(words: string, mark: string): string {
  const lead = /^\s*/.exec(words)![0];
  const trail = /\s*$/.exec(words)![0];
  return `${lead}${mark}${words.trim()}${mark}${trail}`;
}

function list(node: Node, ordered: boolean, walk: Walk): string {
  const lines: string[] = [];
  let n = 0;
  const indent = "  ".repeat(walk.listDepth);
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType !== 1 || child.nodeName.toLowerCase() !== "li") continue;
    n += 1;
    const body = tidy(children(child, { ...walk, listDepth: walk.listDepth + 1 }));
    if (!body) continue;
    const mark = walk.mode === "markdown" ? (ordered ? `${n}. ` : "- ") : "";
    const [first, ...rest] = body.split("\n").filter((line) => line.trim());
    lines.push(`${indent}${mark}${first}`, ...rest.map((line) => (walk.mode === "markdown" && !/^\s/.test(line) ? `${indent}  ${line}` : line)));
  }
  return lines.join("\n");
}

function table(node: Node, walk: Walk): string {
  const rows: string[][] = [];
  const collect = (at: Node) => {
    for (const child of Array.from(at.childNodes)) {
      if (child.nodeType !== 1) continue;
      const tag = child.nodeName.toLowerCase();
      if (tag === "tr") {
        const cells = Array.from(child.childNodes)
          .filter((cell) => cell.nodeType === 1 && /^t[hd]$/i.test(cell.nodeName))
          .map((cell) => inline(children(cell, walk)).replace(/\|/g, "\\|"));
        if (cells.some(Boolean)) rows.push(cells);
      } else if (tag === "thead" || tag === "tbody" || tag === "tfoot") collect(child);
    }
  };
  collect(node);
  if (rows.length === 0) return "";
  if (walk.mode === "text") return rows.map((row) => row.join(" | ")).join("\n");
  const width = Math.max(...rows.map((row) => row.length));
  const line = (row: string[]) => `| ${Array.from({ length: width }, (_, i) => row[i] ?? "").join(" | ")} |`;
  return [line(rows[0]!), `|${" --- |".repeat(width)}`, ...rows.slice(1).map(line)].join("\n");
}

/** Words on one line: what a heading, a cell or a link label holds. */
function inline(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** One blank line between blocks, no spaces at line ends, none at the start or end. */
function tidy(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, "").replace(/^ (?=\S)/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function absolute(raw: string | null | undefined, baseURL: string | undefined): string | undefined {
  if (!raw || raw.startsWith("#") || /^(javascript|data|mailto):/i.test(raw.trim())) return undefined;
  try {
    const url = baseURL ? new URL(raw, baseURL) : new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}
