// Writes the docs site's pages from the Markdown in docs/, so the words have one home. Run before every build and
// dev start (npm run content). It reads pages.mjs for the order, takes each file's first heading as its title, turns
// links to other docs into links between pages and links to anything else in the repository into links to it on
// GitHub, and writes content/docs/ (not committed). The video page's list of styles is checked against the styles
// the app offers; `node scripts/content.mjs --fix` writes that list into docs/guide/video.md.

import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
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

// The charts: <!-- charts: compare-models.json --> in a page, the data file beside it. On GitHub the comment shows
// nothing and the table between <!-- table: on GitHub --> and <!-- /table --> stands in; on the site the comment
// becomes CompareCharts (components/compare-chart.tsx) with the file's finished runs, the table is left out because
// the charts show the same numbers, and the page is written as MDX for it.
const CHARTS = /<!-- charts: ([\w.-]+\.json) -->/g;
const GITHUB_TABLE = /<!-- table: on GitHub -->[\s\S]*?<!-- \/table -->\n?/g;

/** A run's tokens, every kind the agent logged, in millions: fresh input, output, cache reads and cache writes. */
export function tokensInMillions(run) {
  const t = run.tokens ?? {};
  return ((t.fresh ?? 0) + (t.output ?? 0) + (t.cacheRead ?? 0) + (t.cacheWrite ?? 0)) / 1e6;
}

/** Puts the charts' runs in place of their comment: { markdown, charts } (charts: how many). */
export async function withCharts(markdown, from) {
  const found = [...markdown.matchAll(CHARTS)];
  if (!found.length) return { markdown, charts: 0 };
  let result = markdown.replace(GITHUB_TABLE, '');
  for (const [comment, file] of found) {
    const data = JSON.parse(await readFile(join(root, posix.dirname(from), file), 'utf8'));
    const runs = data.runs.filter((r) => r.status === 'done').map((r) => {
      const tokensM = tokensInMillions(r);
      return {
        id: r.id, agent: r.agent, model: r.model, effort: r.effort, version: r.version, date: r.date, topic: r.topic,
        style: r.style, videoSeconds: r.videoSeconds, makingMinutes: r.makingMinutes, apiCostUsd: r.apiCostUsd, tokensM,
        perVideoMinute: { ...r.perVideoMinute, tokensM: tokensM / (r.videoSeconds / 60) }, video: r.video, file: r.file,
      };
    });
    result = result.replace(comment, `<CompareCharts runs={${JSON.stringify(runs)}} />`);
  }
  return { markdown: result, charts: found.length };
}

// Steps: the numbered steps of a guide, drawn as one line of numbered circles (Fumadocs' Steps).
//   <!-- steps --> ... <!-- /steps -->      each "### 1. Name" between them is one step, down to the next.
//   <!-- steps: app --> ... <!-- /steps -->  the same, and bold words in it are the app's own buttons and screen
//                                           names, so the site draws them as the app draws them.
//   <!-- steps: table --> before a table    each row is one step: its first cell "1. Name", its second cell what
//                                           happens, and a third cell, if any, where it is, in small type under it.
// GitHub shows the comments as nothing, so the headings or the table read as they are. The circles carry the
// number, so the site drops the "1. " in front of a step's name.
const STEPS = /<!-- steps(: app)? -->\n([\s\S]*?)<!-- \/steps -->\n?/g;
const STEPS_TABLE = /<!-- steps: table -->\n+((?:\|.*\|\n?)+)/g;
const NUMBERED = /^(\d+)\.\s+/;

function cellsOf(row) {
  return row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
}

/** Puts Steps in place of the steps comments: { markdown, steps } (steps: how many blocks). */
export function withSteps(markdown) {
  let steps = 0;
  let result = markdown.replace(STEPS, (_, app, body) => {
    steps++;
    const parts = body.split(/^(?=### )/m).filter((p) => p.trim());
    const items = parts.map((part) => {
      const text = part.replace(/^### (.*)$/m, (_, name) => `### ${name.replace(NUMBERED, '')}`);
      return `<Step>\n\n${text.trim()}\n\n</Step>`;
    });
    return `<Steps${app ? ' app' : ''}>\n\n${items.join('\n\n')}\n\n</Steps>\n\n`;
  });
  result = result.replace(STEPS_TABLE, (_, table) => {
    steps++;
    const rows = table.trim().split('\n').slice(2).map(cellsOf);
    const items = rows.map(([name, what, where]) => [
      '<Step>', '', `<p className="osb-step-name">${name.replace(NUMBERED, '')}</p>`, '', what,
      ...(where ? ['', '<div className="osb-step-where">', '', where, '', '</div>'] : []), '', '</Step>',
    ].join('\n'));
    return `<Steps>\n\n${items.join('\n\n')}\n\n</Steps>\n\n`;
  });
  return { markdown: result, steps };
}

/** Splits off the first level-one heading: { title, body }. */
export function splitTitle(markdown) {
  const match = markdown.match(/^# (.+)\n+/m);
  if (!match || markdown.slice(0, match.index).trim()) return { title: undefined, body: markdown };
  return { title: match[1].trim().replace(/`/g, ''), body: markdown.slice(match.index + match[0].length) };
}

/**
 * Rewrites the links in one file. A link to a file with a page becomes a link to that page; a link to any other
 * file or folder in the repository becomes its address on GitHub, and a picture is shown from beside the page.
 * Links inside code are left alone. Returns { markdown, broken, pictures }: broken lists links to nothing, pictures
 * the repository paths of the pictures to copy beside the page.
 */
export async function rewriteLinks(markdown, from, pagesByFile) {
  const broken = [];
  const pictures = [];
  const parts = markdown.split(/(```[\s\S]*?```|`[^`\n]*`)/);
  for (let i = 0; i < parts.length; i += 2) {
    const text = parts[i];
    const found = [...text.matchAll(/\]\(([^)\s]+)\)/g)];
    let result = '';
    let last = 0;
    for (const match of found) {
      const target = match[1];
      const open = text.lastIndexOf('[', match.index);
      const picture = text[open - 1] === '!' && PICTURE.test(target) && !/^[a-z][a-z0-9+.-]*:/i.test(target);
      let to;
      if (picture) {
        const repoPath = posix.normalize(posix.join(posix.dirname(from), decodeURI(target)));
        pictures.push(repoPath);
        to = './' + posix.basename(repoPath);
      } else {
        to = await rewriteTarget(target, from, pagesByFile, broken);
      }
      result += text.slice(last, match.index) + '](' + to + ')';
      last = match.index + match[0].length;
    }
    parts[i] = result + text.slice(last);
  }
  return { markdown: parts.join(''), broken, pictures };
}

// A picture in the Markdown, ![words](architecture.svg), is copied beside its page so the site shows it in place.
const PICTURE = /\.(svg|png|jpe?g|webp|gif)$/i;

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
    for (const picture of linked.pictures) {
      try { await stat(join(root, picture)); } catch { problems.push(`${page.from}: no picture at ${picture}`); }
    }
    const charted = await withCharts(linked.markdown, page.from);
    const stepped = withSteps(charted.markdown);
    const mdx = charted.charts + stepped.steps > 0;
    // MDX reads no HTML comments.
    const markdown = mdx ? stepped.markdown.replace(/<!--[\s\S]*?-->\n?/g, '') : stepped.markdown;
    const front = {
      title: page.title ?? title ?? page.slug,
      description: page.description,
      source: page.from,
    };
    const yaml = Object.entries(front).filter(([, v]) => v).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n');
    const file = mdx ? page.file.replace(/\.md$/, '.mdx') : page.file;
    built.push({ page, file, text: `---\n${yaml}\n---\n\n${markdown.trim()}\n`, pictures: linked.pictures });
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
  for (const { file, text, pictures } of built) {
    await mkdir(dirname(join(out, file)), { recursive: true });
    await writeFile(join(out, file), text);
    for (const picture of pictures) await copyFile(join(root, picture), join(out, dirname(file), posix.basename(picture)));
  }
  for (const [dir, meta] of Object.entries(metas())) {
    await mkdir(join(out, dir), { recursive: true });
    await writeFile(join(out, dir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
  }
  console.log(`Wrote ${built.length} pages from docs/ into ${relative(root, out)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
