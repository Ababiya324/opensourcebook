import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import { framedBy, securityHeaders } from "./worker/csp";
import { proxy, type ProxyEnv } from "./worker/proxy";

/**
 * `vite dev` serves the app with the same policy the built app has
 * (worker/csp.ts), plus a nonce for the dev server's own inline module
 * (React's fast refresh), which vite puts on every script it writes into
 * the page (`html.cspNonce`). The nonce is new each time the dev server
 * starts. /api/* is proxied in-process (native Node) or by the Workers plugin.
 */
function devSecurityHeaders(nonce: string): Plugin {
  const headers = securityHeaders({ nonce });
  return {
    name: "opensourcebook-dev-security-headers",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith("/api/")) for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
        next();
      });
    },
  };
}

/**
 * Same-origin /api proxy on plain Node (worker/proxy.ts), used when
 * OPENSOURCEBOOK_WEB_NATIVE=1 so `vite dev` needs no Miniflare.
 */
function nativeApiProxy(): Plugin {
  return {
    name: "opensourcebook-native-api-proxy",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith("/api/") && req.url !== "/api") return next();
        void (async () => {
          try {
            const env = proxyEnvFromProcess();
            const request = toWebRequest(req, server.config.server.port ?? 5173);
            const response = await proxy(request, env);
            await writeWebResponse(res, response, new URL(request.url).pathname);
          } catch (error) {
            console.error(error);
            if (!res.headersSent) res.statusCode = 500;
            res.end("Something went wrong on the web app.");
          }
        })();
      });
    },
  };
}

function proxyEnvFromProcess(): ProxyEnv {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (key.startsWith("OPENSOURCEBOOK_") || key.startsWith("RE_") || key === "ENGINE_URL" || key === "PHONE_URL" || key === "PHONE_TOKEN") {
      out[key] = value;
    }
  }
  return out as ProxyEnv;
}

function toWebRequest(req: IncomingMessage, port: number): Request {
  const host = req.headers.host ?? `127.0.0.1:${port}`;
  const url = new URL(req.url ?? "/", `http://${host}`);
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) for (const v of value) headers.append(name, v);
    else headers.set(name, value);
  }
  const method = req.method ?? "GET";
  const hasBody = method !== "GET" && method !== "HEAD";
  return new Request(url, {
    method,
    headers,
    ...(hasBody ? ({ body: Readable.toWeb(req as import("node:stream").Readable), duplex: "half" } as RequestInit) : {}),
  });
}

async function writeWebResponse(res: ServerResponse, response: Response, path: string): Promise<void> {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(securityHeaders({ framedBy: framedBy(path) }))) {
    if (!headers.has(name)) headers.set(name, value);
  }
  const out: Record<string, string | string[]> = {};
  headers.forEach((value, name) => {
    const prev = out[name];
    out[name] = prev === undefined ? value : Array.isArray(prev) ? [...prev, value] : [prev, value];
  });
  res.writeHead(response.status, out);
  if (!response.body) {
    res.end();
    return;
  }
  const stream = Readable.fromWeb(response.body as import("node:stream/web").ReadableStream);
  await new Promise<void>((resolve, reject) => {
    stream.pipe(res);
    stream.on("error", reject);
    res.on("finish", () => resolve());
    res.on("close", () => resolve());
  });
}

/**
 * The files pdf.js reads besides itself, at fixed names under /pdfjs/
 * (src/sources/viewers/pdf/loadPdf.ts): the character maps some PDFs'
 * fonts need (`cmaps/`), and the JavaScript builds of its decoders for
 * scanned images (`wasm/`; the app's policy runs no WebAssembly), each
 * with its licence. Served from node_modules by `vite dev`, written into
 * the build by `vite build`.
 */
function pdfjsFiles(): Plugin {
  const root = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
  const pick: Record<string, (name: string) => boolean> = {
    cmaps: (name) => name.endsWith(".bcmap") || name === "LICENSE",
    wasm: (name) => name.endsWith("_nowasm_fallback.js") || /^LICENSE_(PDFJS_)?(JBIG2|OPENJPEG)$/.test(name),
  };
  const files = () => Object.entries(pick).flatMap(([dir, keep]) => readdirSync(join(root, dir)).filter(keep).map((name) => `${dir}/${name}`));
  const type = (name: string) => (name.endsWith(".js") ? "text/javascript" : name.endsWith(".bcmap") ? "application/octet-stream" : "text/plain; charset=utf-8");
  return {
    name: "opensourcebook-pdfjs-files",
    configureServer(server) {
      const known = new Set(files());
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split("?")[0] ?? "";
        const name = path.startsWith("/pdfjs/") ? path.slice("/pdfjs/".length) : "";
        if (!known.has(name)) return next();
        res.setHeader("content-type", type(name));
        res.end(readFileSync(join(root, name)));
      });
    },
    generateBundle() {
      if (this.environment.name !== "client") return;
      for (const name of files()) this.emitFile({ type: "asset", fileName: `pdfjs/${name}`, source: readFileSync(join(root, name)) });
    },
  };
}

const native = process.env.OPENSOURCEBOOK_WEB_NATIVE === "1";

/** Open Sourcebook's version, from the package.json at the top of the repo; empty when it cannot be read. */
function appVersion(): string {
  try {
    const version: unknown = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8")).version;
    return typeof version === "string" ? version : "";
  } catch {
    return "";
  }
}

// Local starts use the native /api proxy (OPENSOURCEBOOK_WEB_NATIVE=1). A Cloudflare deploy still opts into the
// Workers plugin by leaving that unset (or setting OPENSOURCEBOOK_WEB_CLOUDFLARE=1).
export default defineConfig(({ mode, command, isPreview }) => {
  const nonce = command === "serve" && !isPreview && mode !== "test" ? randomBytes(18).toString("base64url") : undefined;
  const useCloudflare = !native && mode !== "test" && process.env.OPENSOURCEBOOK_WEB_CLOUDFLARE !== "0";
  return {
    plugins: [
      react(),
      pdfjsFiles(),
      ...(native && mode !== "test" ? [nativeApiProxy()] : []),
      ...(useCloudflare
        ? [cloudflare({ inspectorPort: (process.env.OPENSOURCEBOOK_WEB_INSPECTOR ?? process.env.RE_WEB_INSPECTOR) === "1" ? 9229 : false })]
        : []),
      ...(nonce ? [devSecurityHeaders(nonce)] : []),
    ],
    ...(nonce ? { html: { cspNonce: nonce } } : {}),
    // The version a "Report this" names (src/app/report.ts): Open Sourcebook's own, from the repo's package.json.
    define: { "import.meta.env.VITE_OSB_VERSION": JSON.stringify(appVersion()) },
    // Home reads the finished example projects in the repo's examples/ folder (src/screens/examples.ts).
    server: { fs: { allow: [".", "../examples"] } },
    test: {
      globals: true,
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      include: ["src/**/*.test.{ts,tsx}", "worker/**/*.test.ts", "server.test.ts"],
      css: false,
    },
  };
});
