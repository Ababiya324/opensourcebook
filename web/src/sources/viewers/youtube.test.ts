import { youtubeId, youtubeStart } from "./youtube";

test("a YouTube video's 11-character id is read from every kind of its links", () => {
  for (const url of [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com/watch?feature=share&v=dQw4w9WgXcQ&t=42",
    "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ?si=abc",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    "https://www.youtube.com/embed/dQw4w9WgXcQ?start=3",
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    "https://www.youtube.com/live/dQw4w9WgXcQ",
  ])
    expect(youtubeId(url), url).toBe("dQw4w9WgXcQ");
});

test("a channel, a playlist, another site, a malformed id or no link at all has no video id", () => {
  for (const url of [
    "https://www.youtube.com/@someone",
    "https://www.youtube.com/playlist?list=PL123",
    "https://www.youtube.com/watch?v=short",
    "https://vimeo.com/123456789",
    "https://notyoutube.com/watch?v=dQw4w9WgXcQ",
    "javascript:alert(1)//youtu.be/dQw4w9WgXcQ",
    "not a link",
    undefined,
  ])
    expect(youtubeId(url), String(url)).toBeUndefined();
});

test("where a link says to start: seconds, or hours, minutes and seconds", () => {
  expect(youtubeStart("https://youtu.be/dQw4w9WgXcQ?t=90")).toBe(90);
  expect(youtubeStart("https://youtu.be/dQw4w9WgXcQ?t=1m30s")).toBe(90);
  expect(youtubeStart("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1h2m3s")).toBe(3723);
  expect(youtubeStart("https://www.youtube.com/embed/dQw4w9WgXcQ?start=12")).toBe(12);
  expect(youtubeStart("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBeUndefined();
  expect(youtubeStart("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=soon")).toBeUndefined();
});
