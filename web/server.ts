/**
 * Serves the built web app on this computer with plain Node 24: the files in the build folder, the same CSP as the
 * Worker, and /api/* through the same proxy (worker/proxy.ts). No Miniflare and no Wrangler.
 *
 *   node --experimental-strip-types --no-warnings server.ts --root <built app> --ip 127.0.0.1 --port 5173
 *
 * Settings (OPENSOURCEBOOK_CLIENT_TOKEN, ENGINE_URL, the run's keys, …) come from the process environment, as the
 * launcher already hands them in for the built start.
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, relative, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { fileURLToPath } from "node:url";
import { framedBy, securityHeaders } from "./worker/csp.ts";
import { proxy, type ProxyEnv } from "./worker/proxy.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  // pdf.js's worker is a module script, which a browser runs only when it is served as JavaScript.
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".map": "application/json",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain; charset=utf-8",
  // An example's files (examples/<name>/), served beside the app.
  ".pdf": "application/pdf",
  ".mp4": "video/mp4",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
};

/** The type a built file is served as. */
export function contentTypeOf(file: string): string {
  return TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";
}

export interface ServeArgs {
  root: string;
  ip: string;
  port: number;
}

export function parseArgs(argv: string[]): ServeArgs {
  let root = "";
  let ip = "127.0.0.1";
  let port = 5173;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value.`);
      return v;
    };
    if (a === "--root") root = next();
    else if (a === "--ip") ip = next();
    else if (a === "--port") port = Number(next());
    else throw new Error(`web server does not take "${a}".`);
  }
  if (!root) throw new Error("web server needs --root (the built app folder).");
  if (!Number.isInteger(port) || port < 1) throw new Error("web server needs --port.");
  return { root: resolve(root), ip, port };
}

/** Env the proxy reads: every OPENSOURCEBOOK_ / ENGINE_ / PHONE_ setting on this process. */
export function proxyEnvFrom(env: NodeJS.ProcessEnv = process.env): ProxyEnv {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) continue;
    if (
      key.startsWith("OPENSOURCEBOOK_") ||
      key.startsWith("RE_") ||
      key === "ENGINE_URL" ||
      key === "PHONE_URL" ||
      key === "PHONE_TOKEN"
    ) {
      out[key] = value;
    }
  }
  return out as ProxyEnv;
}

/** A Node request as a Web Request the proxy already understands. */
export function toWebRequest(req: IncomingMessage, ip: string, port: number): Request {
  const host = req.headers.host ?? `${ip}:${port}`;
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
    ...(hasBody ? ({ body: Readable.toWeb(req), duplex: "half" } as RequestInit) : {}),
  });
}

/** Writes a Web Response onto a Node response. */
export async function writeWebResponse(res: ServerResponse, response: Response, path: string): Promise<void> {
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
  if (response.body) {
    const stream = Readable.fromWeb(response.body as NodeReadableStream);
    await new Promise<void>((resolveDone, reject) => {
      stream.pipe(res);
      stream.on("error", reject);
      res.on("finish", () => resolveDone());
      res.on("close", () => resolveDone());
    });
  } else {
    res.end();
  }
}

/** A file under `root` for this path, or the SPA's index.html; undefined when the path escapes the root. */
export function staticFile(root: string, pathname: string): string | undefined {
  const decoded = decodeURIComponent(pathname.split("?")[0] || "/");
  const rel = decoded === "/" ? "index.html" : decoded.replace(/^\//, "");
  const candidate = normalize(join(root, rel));
  const relToRoot = relative(root, candidate);
  if (relToRoot.startsWith("..") || relToRoot.startsWith(sep) || relToRoot.includes(`..${sep}`)) return undefined;
  if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  // Single-page app: every unknown path is the shell.
  const index = join(root, "index.html");
  return existsSync(index) ? index : undefined;
}

export function createWebServer(args: ServeArgs, env: ProxyEnv = proxyEnvFrom()) {
  return createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? "/", `http://${args.ip}:${args.port}`);
        if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
          const request = toWebRequest(req, args.ip, args.port);
          const response = await proxy(request, env);
          await writeWebResponse(res, response, url.pathname);
          return;
        }
        const file = staticFile(args.root, url.pathname);
        if (!file) {
          res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
          res.end("Not found.");
          return;
        }
        const type = contentTypeOf(file);
        const headers: Record<string, string> = { "content-type": type, ...securityHeaders({ framedBy: "none" }) };
        if (file.endsWith(`${sep}index.html`) || file.endsWith("/index.html") || extname(file) === ".html") {
          headers["cache-control"] = "no-cache";
        } else {
          headers["cache-control"] = "public, max-age=31536000, immutable";
        }
        res.writeHead(200, headers);
        if (req.method === "HEAD") {
          res.end();
          return;
        }
        createReadStream(file).pipe(res);
      } catch (error) {
        console.error(error);
        if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
        res.end("Something went wrong on the web app.");
      }
    })();
  });
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  if (!existsSync(args.root) || !statSync(args.root).isDirectory()) {
    console.error(`Built app folder not found: ${args.root}`);
    process.exit(1);
  }
  const server = createWebServer(args);
  server.listen(args.port, args.ip, () => {
    console.log(`Web app on http://${args.ip}:${args.port}`);
  });
}
