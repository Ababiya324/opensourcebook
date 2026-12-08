// @vitest-environment node
/** The Node 24 server that serves the built app and proxies /api/*. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { contentTypeOf, createWebServer, parseArgs, proxyEnvFrom, staticFile } from "./server.ts";

const scratch = mkdtempSync(join(tmpdir(), "osb-web-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("web Node server", () => {
  test("parseArgs reads the built app folder and the listen address", () => {
    expect(parseArgs(["--root", scratch, "--ip", "127.0.0.1", "--port", "9191"])).toEqual({
      root: scratch,
      ip: "127.0.0.1",
      port: 9191,
    });
    expect(() => parseArgs([])).toThrow(/--root/);
  });

  test("staticFile serves real files and falls back to index.html for the SPA", () => {
    writeFileSync(join(scratch, "index.html"), "<!doctype html><title>app</title>");
    mkdirSync(join(scratch, "assets"), { recursive: true });
    writeFileSync(join(scratch, "assets", "app.js"), "console.log(1)");
    expect(staticFile(scratch, "/")).toBe(join(scratch, "index.html"));
    expect(staticFile(scratch, "/assets/app.js")).toBe(join(scratch, "assets", "app.js"));
    expect(staticFile(scratch, "/projects/abc")).toBe(join(scratch, "index.html"));
    expect(staticFile(scratch, "/../outside")).toBeUndefined();
  });

  test("serves pdf.js's module worker as JavaScript, and an example's files as what they are", () => {
    expect(contentTypeOf("assets/pdf.worker.min-CIqJB0yW.mjs")).toBe("text/javascript; charset=utf-8");
    expect(contentTypeOf("assets/video-1-BglPQXjF.mp4")).toBe("video/mp4");
    expect(contentTypeOf("assets/source-3-9zxv2mRt.pdf")).toBe("application/pdf");
    expect(contentTypeOf("assets/unknown.xyz")).toBe("application/octet-stream");
  });

  test("proxyEnvFrom keeps only the settings the proxy reads", () => {
    const env = proxyEnvFrom({
      OPENSOURCEBOOK_CLIENT_TOKEN: "t",
      ENGINE_URL: "http://127.0.0.1:8787",
      PHONE_URL: "http://127.0.0.1:1",
      PHONE_TOKEN: "p",
      OPENSOURCEBOOK_BROWSER_KEY: "b",
      PATH: "/usr/bin",
      HOME: "/tmp",
    });
    expect(env.OPENSOURCEBOOK_CLIENT_TOKEN).toBe("t");
    expect(env.ENGINE_URL).toBe("http://127.0.0.1:8787");
    expect((env as Record<string, string>).PATH).toBeUndefined();
  });

  test("the server serves the shell and proxies /api to the engine", async () => {
    writeFileSync(join(scratch, "index.html"), "<!doctype html><title>app</title>");
    const engine = createServer((req, res) => {
      expect(req.url).toBe("/v1/projects");
      expect(req.headers["x-client-token"]).toBe("client-token");
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ projects: [] }));
    });
    await new Promise<void>((r) => engine.listen(0, "127.0.0.1", r));
    const enginePort = (engine.address() as AddressInfo).port;
    const browserKey = "browser-key-0123456789abcdef";
    const web = createWebServer(
      { root: scratch, ip: "127.0.0.1", port: 0 },
      {
        OPENSOURCEBOOK_CLIENT_TOKEN: "client-token",
        ENGINE_URL: `http://127.0.0.1:${enginePort}`,
        OPENSOURCEBOOK_BROWSER_KEY: browserKey,
      },
    );
    await new Promise<void>((r) => web.listen(0, "127.0.0.1", r));
    const port = (web.address() as AddressInfo).port;
    try {
      const page = await fetch(`http://127.0.0.1:${port}/`);
      expect(page.status).toBe(200);
      expect(await page.text()).toMatch(/<title>app<\/title>/);
      expect(page.headers.get("content-security-policy")).toMatch(/default-src 'self'/);

      const api = await fetch(`http://127.0.0.1:${port}/api/v1/projects`, {
        headers: { cookie: `opensourcebook_browser_${port}=${browserKey}` },
      });
      expect(api.status).toBe(200);
      expect(await api.json()).toEqual({ projects: [] });
    } finally {
      web.close();
      engine.close();
    }
  });
});
