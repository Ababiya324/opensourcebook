import { describe, expect, it } from "vitest";
import { boundedFetch, hostname, isHTTPURL, isRecord } from "../src/net";

describe("URL helpers", () => {
  it("accepts only http(s) URLs", () => {
    expect(isHTTPURL("https://example.com/a")).toBe(true);
    expect(isHTTPURL("http://example.com")).toBe(true);
    expect(isHTTPURL("ftp://example.com")).toBe(false);
    expect(isHTTPURL("not a url")).toBe(false);
  });

  it("returns the hostname or undefined", () => {
    expect(hostname("https://www.example.com/x?y=1")).toBe("www.example.com");
    expect(hostname("nope")).toBeUndefined();
    expect(hostname(undefined)).toBeUndefined();
  });

  it("recognizes plain objects only", () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord([])).toBe(false);
    expect(isRecord(null)).toBe(false);
    expect(isRecord("x")).toBe(false);
  });
});

describe("boundedFetch", () => {
  it("returns the response when the fetch succeeds", async () => {
    const response = await boundedFetch("https://x.test", async () => new Response("ok"), {}, 1_000);
    expect(await response?.text()).toBe("ok");
  });

  it("returns undefined on failure or timeout", async () => {
    const failed = await boundedFetch(
      "https://x.test",
      async () => {
        throw new Error("boom");
      },
      {},
      1_000,
    );
    expect(failed).toBeUndefined();

    const slow = await boundedFetch(
      "https://x.test",
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
      {},
      5,
    );
    expect(slow).toBeUndefined();
  });
});
