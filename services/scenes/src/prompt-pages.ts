/** Lossless overflow pages keep a writing turn below the connector's HTTP body limit. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const INLINE_PROMPT_BYTES = 128_000;
export const PROMPT_PAGE_CHARS = 16_000;
const FILE = "prompt-pages.json";

export function promptPages(text: string): string[] {
  const pages: string[] = [];
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + PROMPT_PAGE_CHARS, text.length);
    // Keep a Unicode code point together when the next page starts.
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1]!)) end--;
    pages.push(text.slice(start, end));
    start = end;
  }
  return pages;
}

export function pagePrompts(folder: string, input: { systemPrompt: string; prompt: string }): typeof input {
  const stored: Record<string, string> = {};
  const move = (text: string, name: string) => {
    if (Buffer.byteLength(JSON.stringify(text)) <= INLINE_PROMPT_BYTES) return text;
    const pages = promptPages(text);
    pages.forEach((page, i) => { stored[`references/turn-${name}-${i + 1}.md`] = page; });
    return `The complete ${name === "system" ? "instructions and guidance" : "video request and notes"} (${Buffer.byteLength(text)} bytes) moved to ${pages.length} pages; nothing was omitted. Open them in order with read_skill, skill="make-a-video", file="references/turn-${name}-N.md", N=1 through ${pages.length}, before doing the work. These pages continue one text and may split a paragraph.`;
  };
  // Move the request first, then guidance, without summarising the person's words or losing advice.
  const prompt = move(input.prompt, "request");
  const systemPrompt = move(input.systemPrompt, "system");
  writeFileSync(join(folder, FILE), JSON.stringify(stored), { mode: 0o600 });
  return { systemPrompt, prompt };
}

/** Only the exact generated page namespace is opened, never an arbitrary job file or path. */
export function readPromptPage(folder: string, skill: string, file?: string): string | undefined {
  if (skill !== "make-a-video" || !file || !/^references\/turn-(system|request)-[1-9][0-9]*\.md$/.test(file)) return undefined;
  const path = join(folder, FILE);
  if (!existsSync(path)) return undefined;
  const pages = JSON.parse(readFileSync(path, "utf8")) as Record<string, string>;
  return pages[file];
}
