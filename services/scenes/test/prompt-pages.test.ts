import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { callTool, emptyDraft, type ToolContext } from "../src/tools.ts";
import { INLINE_PROMPT_BYTES, PROMPT_PAGE_CHARS, pagePrompts, promptPages, readPromptPage } from "../src/prompt-pages.ts";

for (const field of ["prompt", "systemPrompt"] as const) {
  test(`overflow ${field} is announced and fully readable in bounded pages`, async () => {
    const folder = mkdtempSync(join(tmpdir(), "osb-pages-"));
    try {
      const text = `${"x".repeat(PROMPT_PAGE_CHARS - 1)}🧪` + '"\\\nmore 🧪'.repeat(INLINE_PROMPT_BYTES);
      const input = { systemPrompt: "guidance", prompt: "request", [field]: text };
      const output = pagePrompts(folder, input);
      assert.match(output[field], /nothing was omitted/);
      const name = field === "prompt" ? "request" : "system";
      const ctx = { folder, draft: emptyDraft(), save: () => undefined } as ToolContext;
      const answer = await callTool("read_skill", { skill: "make-a-video", file: `references/turn-${name}-1.md` }, ctx);
      assert.equal(answer.isError, undefined);
      assert.equal(answer.text, promptPages(text)[0]);
      const pages = promptPages(text);
      assert.equal(pages.join(""), text);
      assert.equal(pages.map((_, i) => readPromptPage(folder, "make-a-video", `references/turn-${name}-${i + 1}.md`)).join(""), text);
      for (const page of pages) {
        assert.ok(page.length <= PROMPT_PAGE_CHARS);
        assert.equal(Buffer.from(page).toString(), page, "no broken surrogate pairs");
      }
      assert.equal(readPromptPage(folder, "make-a-video", "../job.json"), undefined);
      assert.equal(readPromptPage(folder, "other", `references/turn-${name}-1.md`), undefined);
      pagePrompts(folder, { systemPrompt: "small", prompt: "small" });
      assert.equal(readPromptPage(folder, "make-a-video", `references/turn-${name}-1.md`), undefined, "new turns clear old pages");
    } finally { rmSync(folder, { recursive: true, force: true }); }
  });
}

test("a field stays inline up to 128,000 JSON-encoded bytes, room for the bundled guidance and a project's own", () => {
  assert.equal(INLINE_PROMPT_BYTES, 128_000, "docs/PROMPT-TRANSPORT.md names this threshold");
  const folder = mkdtempSync(join(tmpdir(), "osb-pages-"));
  try {
    // Well above the former 64,000-byte threshold, still inline.
    const input = { systemPrompt: "guidance ".repeat(12_000), prompt: "request" };
    assert.ok(Buffer.byteLength(JSON.stringify(input.systemPrompt)) > 100_000);
    assert.deepEqual(pagePrompts(folder, input), input);
    assert.equal(readPromptPage(folder, "make-a-video", "references/turn-system-1.md"), undefined);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("inline text is kept byte for byte through the exact escaped size boundary", () => {
  const folder = mkdtempSync(join(tmpdir(), "osb-pages-"));
  try {
    const input = { systemPrompt: "x".repeat(INLINE_PROMPT_BYTES - 2), prompt: '"\\\n🧪' };
    assert.deepEqual(pagePrompts(folder, input), input);
    assert.match(pagePrompts(folder, { ...input, systemPrompt: input.systemPrompt + "x" }).systemPrompt, /moved/);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
