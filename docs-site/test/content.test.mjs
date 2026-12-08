// The docs' pages, checked from docs/ without building the site: every file has a page, every link leads
// somewhere, and the video page lists the styles the app offers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { allPages, buildPages, docsFiles, gitIgnored, metas, offeredStyles, root, splitTitle, rewriteLinks, withCharts, writtenStylesBlock } from '../scripts/content.mjs';

test('every Markdown file in docs/ has exactly one page, and every page reads a file there', async () => {
  const files = await docsFiles();
  const from = allPages().map((p) => p.from);
  assert.deepEqual([...from].sort(), files);
  assert.equal(new Set(from).size, from.length);
});

test('page addresses are unique, and the home page is the plain guide to what it is', () => {
  const urls = allPages().map((p) => p.url);
  assert.equal(new Set(urls).size, urls.length);
  const home = allPages().find((p) => p.url === '/');
  assert.equal(home.from, 'docs/guide/README.md');
});

test('the guides for people come first and the pages for developers last', () => {
  const titles = metas()[''].pages.filter((p) => p.startsWith('---'));
  assert.deepEqual(titles, ['---Get started---', '---Using it---', '---What it makes---', '---Help---', '---Project---', '---For developers---']);
  const sections = allPages().map((p) => p.section.title);
  assert.equal(sections.at(-1), 'For developers');
  for (const from of ['docs/STRUCTURE.md', 'docs/DECISIONS.md', 'docs/EXTENDING.md', 'docs/DEVELOPING.md']) {
    assert.equal(allPages().find((p) => p.from === from).section.title, 'For developers', from);
  }
});

test('every page builds with no broken link and with its list of styles current', async () => {
  const { built, problems } = await buildPages();
  assert.deepEqual(problems, []);
  assert.equal(built.length, allPages().length);
  for (const { text, page } of built) {
    assert.match(text, /^---\ntitle: ".+"\ndescription: ".+"\nsource: "docs\//, page.from);
    assert.doesNotMatch(text.split('\n---\n')[1], /^# /m, `${page.from} keeps no second title`);
  }
});

test('the video page names exactly the styles the app offers, from their own files', async () => {
  const offered = await offeredStyles();
  assert.ok(offered.length > 0);
  const video = await readFile(join(root, 'docs', 'guide', 'video.md'), 'utf8');
  const block = writtenStylesBlock(video);
  assert.ok(block, 'docs/guide/video.md has the styles block');
  const named = [...block.matchAll(/^- \*\*(.+?)\.\*\*/gm)].map(([, label]) => label);
  assert.deepEqual(named, offered.map((s) => s.label));
});

test('links between docs become links between pages, and links to other files go to GitHub', async () => {
  const pagesByFile = new Map(allPages().map((p) => [p.from, p]));
  const { markdown, broken } = await rewriteLinks(
    'See [limits](../LIMITS.md#supported-agents), [the skill](../../skills/opensourcebook), [ok](https://example.com), `[not](a link)` and [here](#top).',
    'docs/guide/x.md', pagesByFile);
  assert.deepEqual(broken, []);
  assert.match(markdown, /\[limits\]\(\/help\/limits#supported-agents\)/);
  assert.match(markdown, /\[the skill\]\(https:\/\/github\.com\/[^)]+\/tree\/main\/skills\/opensourcebook\)/);
  assert.match(markdown, /\(https:\/\/example\.com\)/);
  assert.match(markdown, /`\[not\]\(a link\)`/);
  assert.match(markdown, /\(#top\)/);
  const missing = await rewriteLinks('[gone](NOPE.md)', 'docs/X.md', pagesByFile);
  assert.deepEqual(missing.broken, ['docs/X.md: NOPE.md']);
});

test('the first heading becomes the title', () => {
  assert.deepEqual(splitTitle('# A `thing`\n\nWords.\n'), { title: 'A thing', body: 'Words.\n' });
  assert.equal(splitTitle('Words first.\n\n# Later\n').title, undefined);
});

test('gitIgnored marks ignored local paths without hiding tracked docs', async () => {
  const ignored = await gitIgnored(['docs/USING.md', 'docs/inspo/local-note.md']);
  assert.equal(ignored.has('docs/inspo/local-note.md'), true);
  assert.equal(ignored.has('docs/USING.md'), false);
});

test('the comparison page draws its charts from its data file, and its table shows the same numbers', async () => {
  const from = 'docs/guide/time-and-cost.md';
  const markdown = await readFile(join(root, from), 'utf8');
  const data = JSON.parse(await readFile(join(root, 'docs', 'guide', 'compare-models.json'), 'utf8'));
  const { markdown: mdx, charts } = await withCharts(markdown, from);
  assert.equal(charts, 2);
  assert.doesNotMatch(mdx, /<!--/);
  assert.match(mdx, /<CompareChart metric="time" runs=\{\[/);
  for (const r of data.runs.filter((run) => run.status === 'done')) {
    const row = `| ${r.model} | ${r.effort} | ${r.perVideoMinute.makingMinutes.toFixed(1)} | $${r.perVideoMinute.apiCostUsd.toFixed(2)} |`;
    assert.ok(markdown.includes(row), `${r.id}: the table has ${row}`);
  }
  const { built } = await buildPages();
  assert.ok(built.find((b) => b.page.from === from).file.endsWith('.mdx'));
});
