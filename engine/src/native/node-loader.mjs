/**
 * Node ESM loader for the native engine: extensionless relative imports resolve
 * to `.ts` (as vitest/wrangler do), and `.md` files export their text (as
 * wrangler's text-module rule and vitest's markdown plugin do).
 *
 *   node --import ./src/native/register.mjs --experimental-strip-types src/native/main.ts …
 */
import { readFileSync, existsSync, statSync } from "node:fs";
import { dirname, extname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const TS = new Set([".ts", ".tsx", ".mts", ".cts"]);
const JS = new Set([".js", ".jsx", ".mjs", ".cjs"]);

function tryFile(base) {
  if (existsSync(base) && statSync(base).isFile()) return base;
  for (const ext of [".ts", ".tsx", ".mts", ".js", ".mjs"]) {
    const withExt = base + ext;
    if (existsSync(withExt) && statSync(withExt).isFile()) return withExt;
  }
  for (const ext of [".ts", ".js", ".mjs"]) {
    const index = join(base, `index${ext}`);
    if (existsSync(index) && statSync(index).isFile()) return index;
  }
  return undefined;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.endsWith(".md")) {
    const parent = context.parentURL ? fileURLToPath(context.parentURL) : process.cwd();
    const absolute = specifier.startsWith("file:")
      ? fileURLToPath(specifier)
      : resolvePath(dirname(parent), specifier);
    if (existsSync(absolute)) {
      return { shortCircuit: true, url: pathToFileURL(absolute).href, format: "module" };
    }
  }

  const relative = specifier.startsWith("./") || specifier.startsWith("../") || specifier.startsWith("file:");
  if (!relative) return nextResolve(specifier, context);

  const parent = context.parentURL ? fileURLToPath(context.parentURL) : process.cwd();
  const raw = specifier.startsWith("file:") ? fileURLToPath(specifier) : resolvePath(dirname(parent), specifier);
  const ext = extname(raw);

  if (TS.has(ext) || JS.has(ext) || ext === ".md" || ext === ".json" || ext === ".wasm") {
    return nextResolve(specifier, context);
  }

  const found = tryFile(raw);
  if (!found) return nextResolve(specifier, context);
  // Hand the concrete `.ts` URL to Node so `--experimental-strip-types` still applies.
  return nextResolve(pathToFileURL(found).href, context);
}

export async function load(url, context, nextLoad) {
  if (url.endsWith(".md")) {
    const source = readFileSync(fileURLToPath(url), "utf8");
    return {
      shortCircuit: true,
      format: "module",
      source: `export default ${JSON.stringify(source)};\n`,
    };
  }
  return nextLoad(url, context);
}
