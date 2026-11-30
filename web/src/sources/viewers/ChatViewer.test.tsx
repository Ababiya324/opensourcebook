import { render, screen } from "@testing-library/react";
import { ChatViewer, looksLikeChatTranscript } from "./ChatViewer";

test.each([
  "### User\nQuestion\n### Assistant\nAnswer",
  "**User:** Question\n**Assistant:** Answer",
  "**User**: Question\n**Assistant**: Answer",
  "[2026-11-30, 09:12] Mira: Question\n[2026-11-30, 09:13] Lee: Answer",
  "**Mira** (30/11/2026 09:12): Question\n**Lee** (30/11/2026 09:13): Answer",
])("detects and draws conversation formats: %s", (text) => {
  expect(looksLikeChatTranscript("Notes", "text", text)).toBe(true);
  render(<ChatViewer text={text} />);
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByText("Question")).toBeInTheDocument();
  expect(screen.getByText("Answer")).toBeInTheDocument();
});

test("preserves intro, multiline messages, timestamps and stable speaker accents", () => {
  render(<ChatViewer text={'Team notes\n[30/11/26, 09:12] Mira: First\nSecond\n[30/11/26, 09:13] Lee: Reply\n[30/11/26, 09:14] Mira: Again'} />);
  expect(screen.getByText("Team notes")).toBeInTheDocument();
  expect(screen.getByText(/First\s+Second/)).toBeInTheDocument();
  expect(screen.getByText("30/11/26, 09:12")).toBeInTheDocument();
  const turns = screen.getAllByRole("listitem");
  expect(turns[0]).toHaveClass("rsv-chat-side-0");
  expect(turns[1]).toHaveClass("rsv-chat-side-1");
  expect(turns[2]).toHaveClass("rsv-chat-side-0");
});

test("does not split role labels inside fenced code", () => {
  render(<ChatViewer text={'### User\nExample:\n```md\n### Assistant\nexample\n```\n### Assistant\nActual answer'} />);
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByText(/### Assistant/, { selector: "code" })).toBeInTheDocument();
});

test("requires conversation evidence and supports a named one-turn export", () => {
  expect(looksLikeChatTranscript("My chat", "text", "### User\nHi")).toBe(true);
  expect(looksLikeChatTranscript("Notes", "text", "### User\nHi")).toBe(false);
  expect(looksLikeChatTranscript("Chat archive", "chat", "ordinary prose")).toBe(false);
  expect(looksLikeChatTranscript("Notes", "text", "[Aside] Note: hello\n[Aside] Note: bye")).toBe(false);
});

test("plain text remains readable and markup cannot inject HTML", () => {
  const { container, rerender } = render(<ChatViewer text={'<img src=x onerror=alert(1)>\n### User\n<script>alert(1)</script>\n### Assistant\nSafe'} />);
  expect(container.querySelector("script, img")).toBeNull();
  expect(screen.getByText("<script>alert(1)</script>")).toBeInTheDocument();
  rerender(<ChatViewer text="Just prose" />);
  expect(screen.getByText("Just prose")).toBeInTheDocument();
  rerender(<ChatViewer text="" />);
  expect(screen.queryByRole("list")).toBeNull();
});
