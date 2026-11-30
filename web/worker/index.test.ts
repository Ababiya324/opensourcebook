// @vitest-environment node
import { contentSecurityPolicy, framedBy, securityHeaders } from "./csp";
import worker from "./index";

const env = { OPENSOURCEBOOK_CLIENT_TOKEN: "t", ENGINE_URL: "http://engine.test", OPENSOURCEBOOK_BROWSER_GATE: "off" };

afterEach(() => vi.unstubAllGlobals());

test("every /api response of the Worker carries the app's security headers, a refusal too", async () => {
  vi.stubGlobal("fetch", async () => new Response("{}", { headers: { "content-type": "application/json" } }));
  const json = await worker.fetch(new Request("https://web.test/api/v1/projects"), env);
  for (const [name, value] of Object.entries(securityHeaders())) expect(json.headers.get(name), name).toBe(value);
  expect(await json.text()).toBe("{}");

  const refused = await worker.fetch(new Request("https://web.test/elsewhere"), env);
  expect(refused.headers.get("content-security-policy")).toBe(contentSecurityPolicy());
  expect(refused.headers.get("x-content-type-options")).toBe("nosniff");
});

test("a source's own file may be framed by the app itself (the reader's PDF), and nothing else may be framed at all", async () => {
  vi.stubGlobal("fetch", async () => new Response("%PDF-1.7", { headers: { "content-type": "application/pdf" } }));
  const file = await worker.fetch(new Request("https://web.test/api/v1/sources/s1/file"), env);
  expect(file.headers.get("content-security-policy")).toBe(contentSecurityPolicy({ framedBy: "self" }));
  expect(file.headers.get("content-security-policy")).toContain("frame-ancestors 'self'");
  expect(file.headers.get("content-security-policy")).toContain("script-src 'self'");
  // Chrome draws a PDF in a frame as a plugin of the PDF's own page, which the file's own policy has to allow.
  expect(file.headers.get("content-security-policy")).toContain("object-src 'self'");

  for (const path of ["/api/v1/sources/s1", "/api/v1/sources/s1/file/x", "/api/v1/assets/a1", "/api/v1/sources/s1/retry"]) {
    expect(framedBy(path), path).toBe("none");
    const other = await worker.fetch(new Request(`https://web.test${path}`), env);
    expect(other.headers.get("content-security-policy"), path).toContain("frame-ancestors 'none'");
    expect(other.headers.get("content-security-policy"), path).toContain("object-src 'none'");
  }
});

test("a file that says its own policy (a sandboxed one) keeps it", async () => {
  const own = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
  vi.stubGlobal("fetch", async () => new Response("a,b", { headers: { "content-type": "text/csv", "content-security-policy": own } }));
  const file = await worker.fetch(new Request("https://web.test/api/v1/sources/s1/file"), env);
  expect(file.headers.get("content-security-policy")).toBe(own);
});
