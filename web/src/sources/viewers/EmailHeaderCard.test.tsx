import { render, screen } from "@testing-library/react";
import { EmailHeaderCard, parseEmailHeaders } from "./EmailHeaderCard";

test("parses leading headers and preserves the body", () => {
  const text = 'From: Mira <mira@example.com>\nTo: Lee\nCc: Team\nDate: Mon, 30 Nov 2026 09:00:00 +0300\nSubject: Notes\n\nHello,\n\nFrom: the body\n';
  const parsed = parseEmailHeaders(text)!;
  expect(parsed.headers).toEqual([
    { label: "From", value: "Mira <mira@example.com>" }, { label: "To", value: "Lee" }, { label: "Cc", value: "Team" },
    { label: "Date", value: "Mon, 30 Nov 2026 09:00:00 +0300" }, { label: "Subject", value: "Notes" },
  ]);
  expect(parsed.body).toBe("Hello,\n\nFrom: the body\n");
});

test("unfolds headers and ignores transport metadata including its continuations", () => {
  expect(parseEmailHeaders('from: Mira\r\nTo: Lee,\r\n\tSam\r\nReceived: server\r\n continuation\r\nSUBJECT: A long\r\n subject\r\n\r\nBody\r\n')).toEqual({ headers: [
    { label: "From", value: "Mira" }, { label: "To", value: "Lee, Sam" }, { label: "Subject", value: "A long subject" },
  ], body: "Body\r\n" });
});

test("supports an mbox envelope without consuming later messages", () => {
  expect(parseEmailHeaders('From sender@example.com Mon Nov 30 09:00:00 2026\nSubject: First\n\nBody\nFrom next@example.com Tue Dec 1 09:00:00 2026\nSubject: Next\n\nMore')?.body).toBe('Body\nFrom next@example.com Tue Dec 1 09:00:00 2026\nSubject: Next\n\nMore');
});

test.each(["", "Plain prose", "An intro\nFrom: Mira\n\nBody", "From: Mira\nBody", "Received: transport\n\nBody", "From: Mira"])("rejects incomplete headers or body prose: %s", (text) => {
  expect(parseEmailHeaders(text)).toBeNull();
});

test("draws accessible, escaped metadata and handles an empty list", () => {
  const { container, rerender } = render(<EmailHeaderCard headers={[{ label: "From", value: "<script>unsafe</script>" }, { label: "Subject", value: "Notes" }]} />);
  expect(screen.getAllByRole("definition")).toHaveLength(2);
  expect(screen.getByText("<script>unsafe</script>")).toBeInTheDocument();
  expect(container.querySelector("script")).toBeNull();
  rerender(<EmailHeaderCard headers={[]} />);
  expect(container).toBeEmptyDOMElement();
});
