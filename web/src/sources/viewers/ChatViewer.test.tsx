import { render, screen } from "@testing-library/react";
import { ChatViewer, looksLikeChatTranscript } from "./ChatViewer";
import { splitStamp } from "./chatTranscript";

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

test("preserves intro, multiline messages and times, with a speaker's initial in a colour of their own", () => {
  const { container } = render(<ChatViewer source={{ title: "Study group" }} text={'Team notes\n[30/11/26, 09:12] Mira: First\nSecond\n[30/11/26, 09:13] Lee: Reply\n[30/11/26, 09:14] Mira: Again'} />);
  expect(screen.getByText("Study group · 2 people · 3 messages")).toBeInTheDocument();
  expect(screen.getByText("Team notes")).toBeInTheDocument();
  expect(screen.getByText(/First\s+Second/)).toBeInTheDocument();
  expect(screen.getByText("09:12")).toBeInTheDocument();
  const avatars = [...container.querySelectorAll(".rsv-avatar")];
  expect(avatars.map((a) => a.textContent)).toEqual(["M", "L", "M"]);
  expect(avatars[0]!.className).toBe(avatars[2]!.className);
  expect(avatars[0]!.className).not.toBe(avatars[1]!.className);
});

test("a new day gets a line of its own, said once", () => {
  render(<ChatViewer text={"[Mon 9:12] Sara: One\n[Mon 9:15] Dawit: Two\n[Tue 10:02] Sara: Three"} />);
  expect(screen.getAllByText("Mon")).toHaveLength(1);
  expect(screen.getByText("Tue")).toBeInTheDocument();
  expect(screen.getByText("10:02")).toBeInTheDocument();
});

test("a stamp splits into its day and its time of day", () => {
  expect(splitStamp("2026-11-30, 09:12")).toEqual({ day: "2026-11-30", time: "09:12" });
  expect(splitStamp("Mon 9:12 PM")).toEqual({ day: "Mon", time: "9:12 PM" });
  expect(splitStamp("09:12")).toEqual({ time: "09:12" });
  expect(splitStamp("30/11/2026")).toEqual({ day: "30/11/2026" });
});

test("does not split role labels inside fenced code", () => {
  const { container } = render(<ChatViewer text={'### User\nExample:\n```md\n### Assistant\nexample\n```\n### Assistant\nActual answer'} />);
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(container.querySelector("pre code")).toHaveTextContent("### Assistant example");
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
