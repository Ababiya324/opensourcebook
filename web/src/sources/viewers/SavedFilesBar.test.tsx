import { render, screen } from "@testing-library/react";
import { SavedFilesBar } from "./SavedFilesBar";

test("renders original and saved HTML, Markdown and download links", () => {
  render(<SavedFilesBar originalUrl="https://example.com/article" files={[
    { name: "original.pdf", mime: "application/pdf", url: "/files/original", size: 1024 * 1024 },
    { name: "article.html", url: "/files/html", size: 2048 },
    { name: "article.md", url: "/files/md", size: 0 },
  ]} />);
  expect(screen.getByRole("link", { name: "Open the original" })).toHaveAttribute("href", "https://example.com/article");
  expect(screen.getByRole("link", { name: "Download original.pdf" })).toHaveAttribute("download", "original.pdf");
  expect(screen.getByRole("link", { name: "Open article.html" })).toHaveAttribute("target", "_blank");
  expect(screen.getByRole("link", { name: "Open article.md" })).toHaveAttribute("rel", "noopener noreferrer");
  expect(screen.getByText("1.0 MB")).toBeInTheDocument();
  expect(screen.getByText("2.0 KB")).toBeInTheDocument();
  expect(screen.getByText("0 B")).toBeInTheDocument();
  expect(screen.getByText("Kept")).toBeInTheDocument();
});

test("an original the browser saves says so", () => {
  render(<SavedFilesBar originalUrl="/api/v1/sources/s1/file" originalDownloads />);
  expect(screen.getByRole("link", { name: "Download the original" })).toHaveTextContent("Original");
  expect(screen.queryByText("Kept")).not.toBeInTheDocument();
});

test.each([
  { name: "podcast", mime: "audio/mpeg", url: "/audio/1" },
  { name: "recording.M4A", url: "https://example.com/recording" },
])("provides audio controls by MIME or extension: %s", (file) => {
  const { container } = render(<SavedFilesBar files={[file]} />);
  expect(container.querySelector("audio")).toHaveAttribute("controls");
  expect(container.querySelector("audio")).toHaveAttribute("src", file.url);
  expect(container.querySelector("audio")).toHaveAttribute("preload", "none");
});

test("missing URLs remain file labels without links or audio", () => {
  const { container } = render(<SavedFilesBar files={[{ name: "recording.mp3", size: -1 }, { name: "notes.md", size: NaN }]} />);
  expect(screen.getByText("recording.mp3")).toBeInTheDocument();
  expect(container.querySelector("a, audio, small")).toBeNull();
});

test.each(["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "file:///etc/passwd"])("rejects unsafe URLs: %s", (url) => {
  const { container } = render(<SavedFilesBar originalUrl={url} files={[{ name: "recording.mp3", url }]} />);
  expect(container.querySelector("a, audio")).toBeNull();
});

test("absent metadata renders nothing and an original URL works alone", () => {
  const { container, rerender } = render(<SavedFilesBar />);
  expect(container).toBeEmptyDOMElement();
  rerender(<SavedFilesBar originalUrl="/original" />);
  expect(screen.getByRole("link", { name: "Open the original" })).toHaveAttribute("href", "/original");
});
