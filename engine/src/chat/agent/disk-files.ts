/**
 * Reads every `.md` file under a folder (skills/ or packs/) as text, keyed by
 * the path inside that folder. Used when the engine runs on Node and can see
 * the repo. Loaded through `process.getBuiltinModule` so the Worker bundle
 * does not pull `node:fs` in at build time.
 */

type Fs = typeof import("node:fs");
type Path = typeof import("node:path");

/** Every `.md` file under `root/<folder>/`, keyed as `name/…/file.md`. */
export function readMarkdownTree(folder: "skills" | "packs"): Record<string, string> | undefined {
  const node = nodeModules();
  if (!node) return undefined;
  const { fs, path } = node;
  const root = findRepoRoot(fs, path);
  if (!root) return undefined;
  const dir = path.join(root, folder);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return undefined;
  const out: Record<string, string> = {};
  walk(fs, path, dir, dir, out);
  return Object.keys(out).length ? out : undefined;
}

function nodeModules(): { fs: Fs; path: Path } | undefined {
  try {
    if (typeof process === "undefined" || !process.versions?.node) return undefined;
    const get = (process as NodeJS.Process & { getBuiltinModule?(id: string): unknown }).getBuiltinModule;
    if (typeof get !== "function") return undefined;
    const fs = get("node:fs") as Fs | undefined;
    const path = get("node:path") as Path | undefined;
    if (!fs?.existsSync || !path?.join) return undefined;
    // Workerd may expose stubs; a real directory listing must work.
    fs.readdirSync(process.cwd());
    return { fs, path };
  } catch {
    return undefined;
  }
}

function findRepoRoot(fs: Fs, path: Path): string | undefined {
  const named = typeof process !== "undefined" ? process.env.OPENSOURCEBOOK_ROOT?.trim() : undefined;
  if (named && isRepoRoot(fs, path, named)) return path.resolve(named);
  const starts: string[] = [];
  try {
    if (typeof import.meta !== "undefined" && import.meta.url?.startsWith("file:")) {
      starts.push(path.dirname(fileURLToPath(import.meta.url)));
    }
  } catch {
    // Worker / bundle without file URLs.
  }
  if (typeof process !== "undefined" && process.cwd) starts.push(process.cwd());
  for (const start of starts) {
    let dir = path.resolve(start);
    for (let i = 0; i < 8; i += 1) {
      if (isRepoRoot(fs, path, dir)) return dir;
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return undefined;
}

function isRepoRoot(fs: Fs, path: Path, dir: string): boolean {
  return fs.existsSync(path.join(dir, "skills")) && fs.existsSync(path.join(dir, "packs")) && fs.existsSync(path.join(dir, "engine"));
}

function walk(fs: Fs, path: Path, root: string, dir: string, out: Record<string, string>): void {
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith(".")) continue;
    const full = path.join(dir, name);
    const info = fs.statSync(full);
    if (info.isDirectory()) {
      walk(fs, path, root, full, out);
      continue;
    }
    if (!name.endsWith(".md")) continue;
    const key = path.relative(root, full).split(path.sep).join("/");
    out[key] = fs.readFileSync(full, "utf8");
  }
}

function fileURLToPath(url: string): string {
  const { pathname } = new URL(url);
  // Windows file URLs are `/C:/...`; strip the leading slash in that case.
  return process.platform === "win32" && /^\/[A-Za-z]:\//.test(pathname) ? decodeURIComponent(pathname.slice(1)) : decodeURIComponent(pathname);
}
