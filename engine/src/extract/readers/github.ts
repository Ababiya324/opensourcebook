/**
 * GitHub links (#93). A repo (or one folder of it, a `/tree/` link) is downloaded as GitHub's own zip of it, with no
 * git needed; ignored and binary files are dropped, the file tree is kept, and the README and every text file are
 * read, code as code blocks in its language and notebooks as their cells. A file link (`/blob/`) is read as that one
 * file. Issues, pull requests and other pages of the site are read as pages.
 */
import type { SourceEnvelope } from "../../types";
import { boundedFetch } from "../../net";
import { mergeReferences } from "../context";
import { ReadingGaps } from "../limits";
import { inflateEntry, readBodyWithCap, readCentralDirectory, type ZipEntry } from "../zip";
import { codeReader, codeLanguage, codeMarkdown, looksLikeText } from "./code";
import { depthFor, extensionOf, readerEnvelope, readJSON, type LinkInput, type Reader } from "./reader";
import { notebookReader, notebookMarkdown } from "./notebook";

const GITHUB_HOSTS = new Set(["github.com", "www.github.com"]);
/** Site pages under github.com/<name>/… that are not an owner's. */
const NOT_OWNERS = new Set(["settings", "orgs", "topics", "marketplace", "explore", "features", "sponsors", "login", "logout", "signup", "about", "pricing", "notifications", "new", "codespaces", "enterprise", "collections", "trending", "search", "apps", "users", "organizations", "site", "security", "customer-stories", "readme", "issues", "pulls", "discussions", "events", "contact", "team"]);
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;

const MAX_ZIP_BYTES = 60 * 1024 * 1024;
/** A zip without zip64 lists at most this many entries. */
const MAX_REPO_ENTRIES = 65_535;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_TREE_LINES = 2_000;

/** Folders never read: installed packages, build output, caches, the editor's own. */
const SKIPPED_FOLDERS = new Set(["node_modules", ".git", "vendor", "dist", "build", "out", "target", "__pycache__", ".venv", "venv", ".tox", ".mypy_cache", ".pytest_cache", ".ruff_cache", ".next", ".nuxt", ".svelte-kit", "coverage", ".idea", "bower_components", "Pods", "DerivedData", ".gradle", ".terraform", ".cache", ".parcel-cache", ".turbo", "site-packages"]);
/** Files made by tools rather than written: lockfiles and minified bundles. */
const MADE_FILES = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb|Cargo\.lock|poetry\.lock|Pipfile\.lock|uv\.lock|Gemfile\.lock|composer\.lock|go\.sum|mix\.lock|pubspec\.lock|Podfile\.lock|\.DS_Store)$|\.(min\.js|min\.css|map)$/i;
const BINARY_ENDINGS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "icns", "tif", "tiff", "psd", "ai", "sketch", "fig", "heic", "avif", "pdf", "zip", "gz", "tgz", "bz2", "xz", "7z", "rar", "zst", "jar", "war", "class", "o", "a", "so", "dylib", "dll", "exe", "bin", "dat", "db", "sqlite", "sqlite3", "woff", "woff2", "ttf", "otf", "eot", "mp3", "mp4", "mov", "wav", "ogg", "flac", "webm", "avi", "mkv", "m4a", "aac", "npy", "npz", "pkl", "pickle", "h5", "hdf5", "parquet", "feather", "onnx", "pt", "pth", "ckpt", "safetensors", "tflite", "wasm", "pyc", "pyo", "keystore", "p12", "pfx", "der", "docx", "xlsx", "pptx", "doc", "xls", "ppt", "key", "numbers", "pages"]);
/** Text files read as they are, beside code and notebooks. */
const TEXT_ENDINGS: Readonly<Record<string, string>> = { md: "markdown", markdown: "markdown", mdx: "markdown", rst: "text", txt: "text", adoc: "text", org: "text", json: "json", jsonc: "json", json5: "json", xml: "xml", csv: "text", tsv: "text", html: "html", htm: "html", svg: "xml", tex: "latex", bib: "bibtex", env: "text", lock: "text" };
const SMALL_PLAIN_BYTES = 32 * 1024;

export interface GitHubTarget {
  owner: string;
  repo: string;
  ref?: string;
  /** A folder of the repo (a `/tree/` link) or one file (a `/blob/` link). */
  path?: string;
  file: boolean;
}

export function githubTargetOf(url: URL): GitHubTarget | undefined {
  if (!GITHUB_HOSTS.has(url.hostname.toLowerCase())) return undefined;
  const parts = url.pathname.split("/").filter(Boolean).map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
  if (parts.length < 2) return undefined;
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, "");
  if (NOT_OWNERS.has(owner.toLowerCase()) || !OWNER.test(owner) || !REPO.test(repo) || repo === "." || repo === "..") return undefined;
  if (parts.length === 2) return { owner, repo, file: false };
  if (parts[2] === "tree" && parts.length >= 4) {
    const path = parts.slice(4).join("/");
    return { owner, repo, ref: parts[3], ...(path ? { path } : {}), file: false };
  }
  if (parts[2] === "blob" && parts.length >= 5) return { owner, repo, ref: parts[3], path: parts.slice(4).join("/"), file: true };
  return undefined;
}

export const githubReader: Reader = {
  id: "github",
  kindOf: (url) => (githubTargetOf(url) ? "text" : undefined),
  link: (url) => githubTargetOf(url) !== undefined,
  async readLink(input) {
    const target = githubTargetOf(new URL(input.url));
    if (!target) return undefined;
    return target.file ? readFile(input, target) : readRepo(input, target);
  },
};

/** One file: its raw copy, read as code, a notebook, or as any link is. */
async function readFile(input: LinkInput, target: GitHubTarget): Promise<SourceEnvelope | undefined> {
  const raw = `https://raw.githubusercontent.com/${enc(target.owner)}/${enc(target.repo)}/${enc(target.ref!)}/${target.path!.split("/").map(enc).join("/")}`;
  const reader = extensionOf(target.path) === "ipynb" ? notebookReader : codeLanguage(target.path) ? codeReader : undefined;
  const read = reader?.readLink ? await reader.readLink({ ...input, url: raw }) : await input.readLink(raw);
  if (!read || read.accessLevel === "none") return undefined;
  return {
    ...read,
    originalURL: input.url,
    canonicalURL: input.url,
    sourceDomain: "github.com",
    references: mergeReferences(input.url, [{ url: raw, label: "supplemental", relation: "raw file" }]),
  };
}

interface RepoFile {
  path: string;
  entry: ZipEntry;
}

async function readRepo(input: LinkInput, target: GitHubTarget): Promise<SourceEnvelope | undefined> {
  const timeoutMs = input.ctx.options.timeoutMs;
  const name = `${target.owner}/${target.repo}`;
  const about = await readJSON(await boundedFetch(`https://api.github.com/repos/${enc(target.owner)}/${enc(target.repo)}`, input.fetch, { headers: { accept: "application/vnd.github+json" } }, timeoutMs));
  const description = isObject(about) && typeof about.description === "string" ? about.description.trim() : undefined;
  const ref = target.ref ?? "HEAD";
  const archive = `https://github.com/${enc(target.owner)}/${enc(target.repo)}/archive/${ref.split("/").map(enc).join("/")}.zip`;
  const response = await boundedFetch(archive, input.fetch, {}, Math.max(timeoutMs, 60_000));
  if (!response?.ok) {
    await response?.body?.cancel().catch(() => undefined);
    // Private, gone or not a repo: the page is read as any page is.
    return undefined;
  }
  const declared = Number(response.headers.get("content-length") ?? 0);
  const zip = declared > MAX_ZIP_BYTES ? undefined : await readBodyWithCap(response, MAX_ZIP_BYTES).catch(() => undefined);
  if (!zip) {
    await response.body?.cancel().catch(() => undefined);
    return tooLarge(input, name, description);
  }
  const entries = readCentralDirectory(zip, MAX_REPO_ENTRIES);
  if (!entries) return undefined;

  // GitHub puts everything in one folder named for the repo and its commit.
  const root = entries[0]?.name.split("/")[0] ?? "";
  const within = target.path ? `${target.path.replace(/^\/+|\/+$/g, "")}/` : "";
  const ignored = await ignoreRules(zip, entries, root);
  const files: RepoFile[] = [];
  for (const entry of entries) {
    if (entry.name.endsWith("/") || !entry.name.startsWith(`${root}/`)) continue;
    const path = entry.name.slice(root.length + 1);
    if (within && !path.startsWith(within)) continue;
    const parts = path.split("/");
    if (parts.slice(0, -1).some((part) => SKIPPED_FOLDERS.has(part)) || ignored(path)) continue;
    files.push({ path: within ? path.slice(within.length) : path, entry });
  }
  if (files.length === 0) return undefined;
  files.sort((a, b) => a.path.localeCompare(b.path));

  const found = new ReadingGaps();
  const tree = files.slice(0, MAX_TREE_LINES).map((file) => file.path);
  if (files.length > MAX_TREE_LINES) tree.push(`… and ${files.length - MAX_TREE_LINES} more files`);
  const budget = input.ctx.options.maxTextChars;
  const head = [`# ${name}${target.path ? `/${target.path}` : ""}`, description, `## Files\n\n\`\`\`text\n${tree.join("\n")}\n\`\`\``].filter(Boolean).join("\n\n");
  const sections: string[] = [];
  let used = head.length;
  let read = 0;
  let readable = 0;
  let leftOut = 0;
  let binary = 0;
  for (const file of readOrder(files)) {
    const section = await fileSection(zip, file);
    if (section === null) {
      binary += 1;
      continue;
    }
    readable += 1;
    if (used + section.length + 2 > budget) {
      leftOut += 1;
      continue;
    }
    sections.push(section);
    used += section.length + 2;
    read += 1;
  }
  if (leftOut > 0) {
    found.add(
      `Only ${read} of the ${readable} text files in this repository were read; it is too large to read whole. Its file tree lists them all.`,
      `GitHub repo: ${leftOut} text files left out past ${budget} characters`,
    );
  }
  if (binary > 0) found.note(`GitHub repo: ${binary} binary, oversized or unreadable files kept in the tree only`);
  const text = [head, ...sections].join("\n\n");
  const readme = files.find((file) => /^readme(\.[a-z]+)?$/i.test(file.path));
  return readerEnvelope(
    input,
    {
      text,
      title: `${name}${target.path ? `/${target.path}` : ""}`,
      excerpt: description ?? (readme ? text.slice(head.length, head.length + 500).trim() : `${files.length} files`),
      canonicalURL: input.url,
      references: [{ url: archive, label: "supplemental", relation: "zip" }],
      metadata: {
        extraction: "github-repo",
        owner: target.owner,
        repo: target.repo,
        ref,
        files: String(files.length),
        filesRead: String(read),
        ...(target.path ? { folder: target.path } : {}),
      },
      accessLevel: leftOut > 0 ? "partial" : "full",
      depthCap: depthFor(text.length),
      ...found.fields(),
    },
    "text",
  );
}

/** README first, then other Markdown at the top, then everything else by its place in the tree, shallow first. */
function readOrder(files: RepoFile[]): RepoFile[] {
  const rank = (file: RepoFile) => {
    const depth = file.path.split("/").length - 1;
    if (depth === 0 && /^readme(\.[a-z]+)?$/i.test(file.path)) return 0;
    if (depth === 0 && /\.(md|markdown|rst|txt)$/i.test(file.path)) return 1;
    return 2 + depth;
  };
  return [...files].sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path));
}

/** One file as a section of the text; null when it is binary, too large, or cannot be read. */
async function fileSection(zip: Uint8Array, file: RepoFile): Promise<string | null> {
  const ending = extensionOf(file.path);
  if ((ending && BINARY_ENDINGS.has(ending)) || MADE_FILES.test(file.path) || file.entry.uncompressedSize > MAX_FILE_BYTES) return null;
  const language = codeLanguage(file.path);
  const plain = ending ? TEXT_ENDINGS[ending] : undefined;
  const notebook = ending === "ipynb";
  // A file of no known kind is read only when it is small: a LICENSE, a .gitignore, a Procfile.
  if (!language && !plain && !notebook && file.entry.uncompressedSize > SMALL_PLAIN_BYTES) return null;
  const bytes = await inflateEntry(zip, file.entry);
  if (!bytes || !looksLikeText(bytes)) return null;
  const content = new TextDecoder("utf-8").decode(bytes);
  if (!content.trim()) return null;
  if (notebook) {
    const reading = notebookMarkdown(content, file.path);
    return reading ? `## ${file.path}\n\n${reading.cellsMarkdown}` : null;
  }
  if (plain === "markdown") return `## ${file.path}\n\n${content.trim()}`;
  return codeMarkdown(file.path, language ?? plain ?? "text", content).replace(/^# /, "## ");
}

/** The root .gitignore's rules, simply read: names, folders, `*` and `**`, anchored or not. Negations are left out. */
async function ignoreRules(zip: Uint8Array, entries: ZipEntry[], root: string): Promise<(path: string) => boolean> {
  const entry = entries.find((candidate) => candidate.name === `${root}/.gitignore`);
  const bytes = entry && entry.uncompressedSize < 256 * 1024 ? await inflateEntry(zip, entry) : undefined;
  if (!bytes) return () => false;
  const rules = new TextDecoder()
    .decode(bytes)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#") && !line.startsWith("!"))
    .map(gitignoreRule);
  return (path) => rules.some((rule) => rule(path));
}

export function gitignoreRule(pattern: string): (path: string) => boolean {
  const folderOnly = pattern.endsWith("/");
  let body = pattern.replace(/\/+$/, "");
  const anchored = body.startsWith("/") || body.includes("/");
  body = body.replace(/^\/+/, "");
  const source = body
    .split("")
    .map((char, index, all) => {
      if (char === "*") return all[index + 1] === "*" ? "" : all[index - 1] === "*" ? ".*" : "[^/]*";
      if (char === "?") return "[^/]";
      return char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    })
    .join("");
  // A rule matches the path itself or any folder above it; unanchored, at any depth.
  const pattern_ = new RegExp(`${anchored ? "^" : "(^|/)"}${source}${folderOnly ? "/" : "(/|$)"}`);
  return (path) => pattern_.test(path);
}

function tooLarge(input: LinkInput, name: string, description: string | undefined): SourceEnvelope {
  const text = [input.sourceText, `# ${name}`, description].filter(Boolean).join("\n\n");
  return readerEnvelope(
    input,
    {
      text: [`# ${name}`, description].filter(Boolean).join("\n\n"),
      title: name,
      ...(description ? { excerpt: description } : {}),
      canonicalURL: input.url,
      metadata: { extraction: "github-repo-too-large", owner: name.split("/")[0], repo: name.split("/")[1] },
      accessLevel: "metadata",
      depthCap: text.length > 0 ? "tiny" : "saveOnly",
      limitations: ["This repository is too large to download whole, so only its name and description were kept. A link to one of its folders or files reads that part."],
      extractionNotes: [`GitHub zip larger than ${MAX_ZIP_BYTES} bytes`],
    },
    "text",
  );
}

function enc(part: string): string {
  return encodeURIComponent(part);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
