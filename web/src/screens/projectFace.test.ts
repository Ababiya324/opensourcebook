import { expect, test } from "vitest";
import { bestMade, goodPicture, projectSlot } from "./projectFace";

test("a project's face is its newest video, else its newest picture, else its newest thing", () => {
  const quiz = { id: "q", glimpse: { text: "What is it?" } };
  const image = { id: "i", glimpse: { media: { kind: "image", url: "/a" } } };
  const video = { id: "v", glimpse: { media: { kind: "video", url: "/b", atMs: 9_500 } } };
  expect(bestMade([quiz, image, video])?.id).toBe("v");
  expect(bestMade([quiz, image])?.id).toBe("i");
  expect(bestMade([quiz])?.id).toBe("q");
  expect(bestMade([])).toBeUndefined();
});

test("a project with nothing made keeps one colour of its own", () => {
  expect(projectSlot("p1")).toBe(projectSlot("p1"));
  for (const seed of ["a", "p1", "a much longer id 1234", ""]) {
    expect(projectSlot(seed)).toBeGreaterThanOrEqual(1);
    expect(projectSlot(seed)).toBeLessThanOrEqual(7);
  }
});

test("a source's picture stands for its project only when it is big and near a card's shape", () => {
  expect(goodPicture(960, 1279)).toBe(true); // a photo
  expect(goodPicture(1200, 630)).toBe(true); // a page's preview
  expect(goodPicture(500, 500)).toBe(true);
  expect(goodPicture(16, 16)).toBe(false); // an icon
  expect(goodPicture(320, 165)).toBe(false); // a small chart
  expect(goodPicture(1500, 300)).toBe(false); // a banner strip
  expect(goodPicture(400, 1200)).toBe(false); // a tall column
  expect(goodPicture(0, 0)).toBe(false);
});
