import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import { securityHeaders } from "./worker/csp";

/**
 * `vite dev` serves the app with the same policy the built app has
 * (worker/csp.ts), plus a nonce for the dev server's own inline module
 * (React's fast refresh), which vite puts on every script it writes into
 * the page (`html.cspNonce`). The nonce is new each time the dev server
 * starts. /api/* is the Worker's, which adds its own.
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

// `vite dev` runs worker/index.ts (the same-origin /api proxy) in the Workers
// runtime next to the app, reading secrets from .dev.vars. Tests skip it.
export default defineConfig(({ mode, command, isPreview }) => {
  const nonce = command === "serve" && !isPreview && mode !== "test" ? randomBytes(18).toString("base64url") : undefined;
  return {
    // The Workers runtime's debugger port stays shut: any program on this computer could attach to it and read the
    // proxy's secrets. OPENSOURCEBOOK_WEB_INSPECTOR=1 opens it (on 127.0.0.1) for someone developing the Worker (its old name, RE_WEB_INSPECTOR, is still read).
    plugins: [react(), pdfjsFiles(), ...(mode === "test" ? [] : [cloudflare({ inspectorPort: (process.env.OPENSOURCEBOOK_WEB_INSPECTOR ?? process.env.RE_WEB_INSPECTOR) === "1" ? 9229 : false })]), ...(nonce ? [devSecurityHeaders(nonce)] : [])],
    ...(nonce ? { html: { cspNonce: nonce } } : {}),
    // Home reads the finished example projects in the repo's examples/ folder (src/screens/examples.ts).
    server: { fs: { allow: [".", "../examples"] } },
    test: {
      globals: true,
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      include: ["src/**/*.test.{ts,tsx}", "worker/**/*.test.ts"],
      css: false,
    },
  };
});
