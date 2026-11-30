import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { hasRichMarkup, MathSourceText } from "./MathSourceText";

test.each(["$x^2$", "$$x^2$$", "\\(x^2\\)", "\\[x^2\\]", "\\begin{equation}x^2\\end{equation}"])("detects and draws math: %s", async (text) => {
  expect(hasRichMarkup("Notes", "text", text)).toBe(true);
  const { container } = render(<MathSourceText text={`Before ${text} after.`} />);
  // KaTeX loads the first time maths is on screen.
  await vi.waitFor(() => expect(container.querySelector(".katex")).not.toBeNull());
  expect(container.querySelector("annotation")).toHaveTextContent("x^2");
  expect(container).toHaveTextContent("Before");
  expect(container).toHaveTextContent("after.");
});

test("draws multiline display math and aligned TeX environments", async () => {
  const { container } = render(<MathSourceText text={'$$x +\ny$$\n\\begin{align*}a &= b \\\\ c &= d\\end{align*}'} />);
  await vi.waitFor(() => expect(container.querySelectorAll(".katex-display")).toHaveLength(2));
});

test("detects TeX files and kinds even without delimited expressions", () => {
  expect(hasRichMarkup("Lecture.TEX", "file", "\\documentclass{article}")).toBe(true);
  expect(hasRichMarkup("Lecture", "application/x-tex", "plain")).toBe(true);
  expect(hasRichMarkup("Lecture", "latex", "plain")).toBe(true);
});

test("leaves prose, currency, escaped delimiters and unmatched math alone", () => {
  const text = 'Costs $5 and $10. Escaped \\$x\\$; unmatched \\(x; <b>literal</b>.';
  expect(hasRichMarkup("Notes", "text", text)).toBe(false);
  const { container } = render(<MathSourceText text={text} />);
  expect(container.textContent).toBe(text);
  expect(container.querySelector("b, .katex")).toBeNull();
});

test("code spans, longer backtick spans and fences protect math and wikilinks", () => {
  const text = '`$x$ [[Page]]`\n`` `$y$` ``\n```tex\n$$z$$ [[Page]]\n```\n~~~md\n$x$\n~~~';
  expect(hasRichMarkup("Notes", "text", text)).toBe(false);
  const { container } = render(<MathSourceText text={text} />);
  expect(container.querySelectorAll("code")).toHaveLength(4);
  expect(container.querySelector(".katex, .rsv-wikilink")).toBeNull();
});

test("resolves aliases and headings to source buttons", () => {
  const open = vi.fn();
  render(<MathSourceText text="[[Page]] [[page.md|Alias]] [[Page#Heading]]" sources={[{ id: "s1", title: "Page" }]} onOpenSource={open} />);
  expect(screen.getAllByRole("button")).toHaveLength(3);
  fireEvent.click(screen.getByRole("button", { name: "Alias" }));
  fireEvent.click(screen.getByRole("button", { name: "Page#Heading" }));
  expect(open.mock.calls).toEqual([["s1"], ["s1"]]);
});

test("unresolved, ambiguous and non-interactive links stay readable", () => {
  expect(hasRichMarkup("Notes", "text", "[[Missing|Label]]")).toBe(true);
  const { rerender } = render(<MathSourceText text="[[Missing|Label]]" />);
  expect(screen.getByText("Label")).toHaveClass("rsv-wikilink-unresolved");
  rerender(<MathSourceText text="[[Page]]" sources={[{ id: "1", title: "Page" }, { id: "2", title: "Page.md" }]} onOpenSource={vi.fn()} />);
  expect(screen.queryByRole("button")).toBeNull();
  rerender(<MathSourceText text="[[Page]]" sources={[{ id: "1", title: "Page" }]} />);
  expect(screen.queryByRole("button")).toBeNull();
});

test("invalid TeX remains readable and untrusted commands cannot create active HTML", async () => {
  const { container } = render(<MathSourceText text={'<img src=x onerror=alert(1)> $\\frac{$ $\\href{javascript:alert(1)}{click}$ $\\htmlClass{injected}{x}$'} />);
  // A formula KaTeX cannot read is shown as written.
  await vi.waitFor(() => expect(screen.getByText("\\frac{")).toHaveClass("tex-src"));
  expect(container.querySelector("img, script, a, .injected")).toBeNull();
  expect(container).toHaveTextContent("<img src=x onerror=alert(1)>");
});

test("changes formulas when source text changes", async () => {
  const { container, rerender } = render(<MathSourceText text="$x$" />);
  rerender(<MathSourceText text="$y$" />);
  await vi.waitFor(() => expect(container.querySelector("annotation")).toHaveTextContent("y"));
});
