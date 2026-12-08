// Writes the docs site's pages from the Markdown in docs/, so the words have one home. Run before every build and
// dev start (npm run content). It reads pages.mjs for the order, takes each file's first heading as its title, turns
// links to other docs into links between pages and links to anything else in the repository into links to it on
// GitHub, and writes content/docs/ (not committed). The video page's list of styles is checked against the styles
// the app offers; `node scripts/content.mjs --fix` writes that list into docs/guide/video.md.

import { spawnSync } from 'node:child_process';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { branch, repository, sections } from '../pages.mjs';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const site = join(root, 'docs-site');
const out = join(site, 'content', 'docs');

/** Every page, with its section and its address on the site (without the /docs base). */
export function allPages() {
  return sections.flatMap((section) => section.pages.map((page) => ({
    ...page,
    section,
    url: '/' + [section.dir, page.slug].filter(Boolean).join('/'),
    file: posix.join(section.dir, page.slug || 'index') + '.md',
  })));
}

/**
 * Returns the subset of repository-relative paths ignored by git (via .gitignore or .git/info/exclude).
 * Falls back to reading ignore files directly when git cannot run (for example outside a git checkout).
 */
export async function gitIgnored(paths, dir = root) {
  if (!paths.length) return new Set();
  const res = spawnSync('git', ['check-ignore', '--stdin'], {
    cwd: dir,
    input: paths.join('\n') + '\n',
    encoding: 'utf8',
  });
  if (!res.error && res.status === 0) {
    return new Set(res.stdout.split(/\r?\n/).filter(Boolean));
  }
  if (!res.error && res.status === 1 && !res.stderr.trim()) {
    return new Set();
  }
  const patterns = [];
  for (const ignoreFile of ['.gitignore', '.git/info/exclude']) {
    try {
      const lines = (await readFile(join(dir, ignoreFile), 'utf8')).split(/\r?\n/);
      for (const raw of lines) {
        const line = raw.trim();
        if (!line || line.startsWith('#') || line.startsWith('!')) continue;
        patterns.push(line.replace(/^\/+/, ''));
      }
    } catch {
      // Ignore missing ignore files.
    }
  }
  const ignored = new Set();
  for (const file of paths) {
    const normalized = file.replace(/^\/+/, '');
    for (const pattern of patterns) {
      if (pattern.endsWith('/') ? normalized.startsWith(pattern) : normalized === pattern) {
        ignored.add(file);
        break;
      }
    }
  }
  return ignored;
}

// docs/README.md is the index of docs/ for reading on GitHub; on the site the sidebar is the index.
const GITHUB_ONLY = new Set(['docs/README.md']);

/** The Markdown files in docs/ and docs/guide/, from the repository root, skipping git-ignored files and GitHub's index. */
export async function docsFiles() {
  const found = [];
  for (const dir of ['docs', 'docs/guide']) {
    for (const name of await readdir(join(root, dir))) {
      if (name.endsWith('.md') && !GITHUB_ONLY.has(`${dir}/${name}`)) found.push(`${dir}/${name}`);
    }
  }
  const ignored = await gitIgnored(found);
  return found.filter((file) => !ignored.has(file)).sort();
}

// The styles block on the video page: written from services/scenes/styles/*.json, the styles the app offers.
const STYLES_START = '<!-- offered styles: written from services/scenes/styles/*.json -->';
const STYLES_END = '<!-- end offered styles -->';

export async function offeredStyles() {
  const dir = join(root, 'services', 'scenes', 'styles');
  const styles = [];
  for (const name of (await readdir(dir)).filter((n) => n.endsWith('.json'))) {
    const style = JSON.parse(await readFile(join(dir, name), 'utf8'));
    if (style.offered !== false) styles.push(style);
  }
  return styles.sort((a, b) => a.label.localeCompare(b.label));
}

export async function stylesBlock() {
  const lines = (await offeredStyles()).map((s) => `- **${s.label}.** ${s.description.trim()}`);
  return [STYLES_START, ...lines, STYLES_END].join('\n');
}

/** The styles block as written in a file, or undefined when the file has none. */
export function writtenStylesBlock(markdown) {
  const start = markdown.indexOf(STYLES_START);
  const end = markdown.indexOf(STYLES_END);
  if (start < 0 || end < start) return undefined;
  return markdown.slice(start, end + STYLES_END.length);
}

// A chart: <!-- chart: time, compare-models.json --> in a page, the data file beside it. On GitHub the comment shows
// nothing and the page's table stands in; on the site it becomes a CompareChart (components/compare-chart.tsx) with the
// file's finished runs, and the page is written as MDX for it.
const CHART = /<!-- chart: (time|cost), ([\w.-]+\.json) -->/g;

/** Puts each chart's runs in place of its comment: { markdown, charts } (charts: how many). */
export async function withCharts(markdown, from) {
  const found = [...markdown.matchAll(CHART)];
  if (!found.length) return { markdown, charts: 0 };
  let result = markdown;
  for (const [comment, metric, file] of found) {
    const data = JSON.parse(await readFile(join(root, posix.dirname(from), file), 'utf8'));
    const runs = data.runs.filter((r) => r.status === 'done').map((r) => ({
      id: r.id, agent: r.agent, model: r.model, effort: r.effort, version: r.version, date: r.date, topic: r.topic,
      style: r.style, videoSeconds: r.videoSeconds, makingMinutes: r.makingMinutes, apiCostUsd: r.apiCostUsd,
      perVideoMinute: r.perVideoMinute, video: r.video,
    }));
    result = result.replace(comment, `<CompareChart metric="${metric}" runs={${JSON.stringify(runs)}} />`);
  }
  // MDX reads no HTML comments.
  return { markdown: result.replace(/<!--[\s\S]*?-->\n?/g, ''), charts: found.length };
}

/** Splits off the first level-one heading: { title, body }. */
export function splitTitle(markdown) {
  const match = markdown.match(/^# (.+)\n+/m);
  if (!match || markdown.slice(0, match.index).trim()) return { title: undefined, body: markdown };
  return { title: match[1].trim().replace(/`/g, ''), body: markdown.slice(match.index + match[0].length) };
}

/**
 * Rewrites the links in one file. A link to a file with a page becomes a link to that page; a link to any other
 * file or folder in the repository becomes its address on GitHub. Links inside code are left alone.
 * Returns { markdown, broken } where broken lists links to nothing.
 */
export async function rewriteLinks(markdown, from, pagesByFile) {
  const broken = [];
  const parts = markdown.split(/(```[\s\S]*?```|`[^`\n]*`)/);
  for (let i = 0; i < parts.length; i += 2) {
    const text = parts[i];
    const found = [...text.matchAll(/\]\(([^)\s]+)\)/g)];
    let result = '';
    let last = 0;
    for (const match of found) {
      const target = match[1];
      result += text.slice(last, match.index) + '](' + (await rewriteTarget(target, from, pagesByFile, broken)) + ')';
      last = match.index + match[0].length;
    }
    parts[i] = result + text.slice(last);
  }
  return { markdown: parts.join(''), broken };
}

async function rewriteTarget(target, from, pagesByFile, broken) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) return target;
  const [path, hash = ''] = target.split('#');
  const repoPath = posix.normalize(posix.join(posix.dirname(from), decodeURI(path)));
  const page = pagesByFile.get(repoPath);
  if (page) return page.url + (hash ? `#${hash}` : '');
  let kind;
  try {
    kind = (await stat(join(root, repoPath))).isDirectory() ? 'tree' : 'blob';
  } catch {
    broken.push(`${from}: ${target}`);
    return target;
  }
  return `${repository}/${kind}/${branch}/${repoPath.replace(/\/$/, '')}${hash ? `#${hash}` : ''}`;
}

/** Builds every page in memory: [{ page, file, text }], plus problems found on the way. */
export async function buildPages() {
  const pages = allPages();
  const pagesByFile = new Map(pages.map((p) => [p.from, p]));
  const problems = [];
  const files = await docsFiles();
  for (const file of files) if (!pagesByFile.has(file)) problems.push(`${file} has no page: add it to docs-site/pages.mjs`);
  const styles = await stylesBlock();
  const built = [];
  for (const page of pages) {
    let source = await readFile(join(root, page.from), 'utf8');
    const written = writtenStylesBlock(source);
    if (written !== undefined && written !== styles) {
      problems.push(`${page.from}: its list of styles is not the styles the app offers (node docs-site/scripts/content.mjs --fix)`);
    }
    if (written !== undefined) source = source.replace(written, styles);
    const { title, body } = splitTitle(source);
    const linked = await rewriteLinks(body, page.from, pagesByFile);
    problems.push(...linked.broken.map((link) => `broken link in ${link}`));
    const { markdown, charts } = await withCharts(linked.markdown, page.from);
    const front = {
      title: page.title ?? title ?? page.slug,
      description: page.description,
      source: page.from,
    };
    const yaml = Object.entries(front).filter(([, v]) => v).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n');
    const file = charts ? page.file.replace(/\.md$/, '.mdx') : page.file;
    built.push({ page, file, text: `---\n${yaml}\n---\n\n${markdown.trim()}\n` });
  }
  return { built, problems };
}

/** The sidebar: one meta.json at the root with a heading per section, and one per folder. */
export function metas() {
  const rootPages = [];
  const folders = {};
  for (const section of sections) {
    rootPages.push(`---${section.title}---`);
    if (!section.dir) {
      rootPages.push(...section.pages.map((p) => p.slug || 'index'));
    } else {
      rootPages.push(`...${section.dir}`);
      folders[section.dir] = { title: section.title, pages: section.pages.map((p) => p.slug || 'index') };
    }
  }
  return { '': { pages: rootPages }, ...folders };
}

async function fixStyles() {
  const file = join(root, 'docs', 'guide', 'video.md');
  const source = await readFile(file, 'utf8');
  const written = writtenStylesBlock(source);
  if (written === undefined) throw new Error('docs/guide/video.md has no styles block');
  await writeFile(file, source.replace(written, await stylesBlock()));
  console.log('Wrote the offered styles into docs/guide/video.md');
}

async function main() {
  if (process.argv.includes('--fix')) await fixStyles();
  const { built, problems } = await buildPages();
  if (problems.length) {
    console.error(problems.map((p) => `  ${p}`).join('\n'));
    process.exit(1);
  }
  await rm(out, { recursive: true, force: true });
  for (const { file, text } of built) {
    await mkdir(dirname(join(out, file)), { recursive: true });
    await writeFile(join(out, file), text);
  }
  for (const [dir, meta] of Object.entries(metas())) {
    await mkdir(join(out, dir), { recursive: true });
    await writeFile(join(out, dir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
  }
  console.log(`Wrote ${built.length} pages from docs/ into ${relative(root, out)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
