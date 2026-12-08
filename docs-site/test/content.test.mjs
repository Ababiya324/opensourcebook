// The docs' pages, checked from docs/ without building the site: every file has a page, every link leads
// somewhere, and the video page lists the styles the app offers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { allPages, buildPages, docsFiles, gitIgnored, metas, offeredStyles, root, splitTitle, rewriteLinks, withCharts, withSteps, writtenStylesBlock } from '../scripts/content.mjs';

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

test('the comparison page draws its charts from its data file, and its GitHub table shows the same numbers', async () => {
  const from = 'docs/guide/time-and-cost.md';
  const markdown = await readFile(join(root, from), 'utf8');
  const data = JSON.parse(await readFile(join(root, 'docs', 'guide', 'compare-models.json'), 'utf8'));
  const { markdown: mdx, charts } = await withCharts(markdown, from);
  assert.equal(charts, 1);
  assert.doesNotMatch(mdx, /<!--/);
  assert.doesNotMatch(mdx, /\| Agent \| Model \| Effort \|/, 'on the site the charts stand in for the table');
  const runs = JSON.parse(mdx.match(/<CompareCharts runs=\{(\[[\s\S]*?\])\} \/>/)[1]);
  const done = data.runs.filter((run) => run.status === 'done');
  assert.deepEqual(runs.map((r) => r.id), done.map((r) => r.id));
  for (const r of done) {
    const row = `| ${r.model} | ${r.effort} | ${r.perVideoMinute.makingMinutes.toFixed(1)} | $${r.perVideoMinute.apiCostUsd.toFixed(2)} |`;
    assert.ok(markdown.includes(row), `${r.id}: the table has ${row}`);
    const drawn = runs.find((x) => x.id === r.id);
    assert.deepEqual(drawn.perVideoMinute.makingMinutes, r.perVideoMinute.makingMinutes);
    assert.deepEqual(drawn.perVideoMinute.apiCostUsd, r.perVideoMinute.apiCostUsd);
    assert.equal(drawn.tokensM, (r.tokens.fresh + r.tokens.output + r.tokens.cacheRead + (r.tokens.cacheWrite ?? 0)) / 1e6);
  }
  const haiku = runs.find((r) => r.id === 'claude-code-haiku-5.5-low');
  assert.equal(haiku.tokensM.toFixed(2), '5.05');
  assert.equal(haiku.perVideoMinute.tokensM.toFixed(1), '3.1');
  const { built } = await buildPages();
  assert.ok(built.find((b) => b.page.from === from).file.endsWith('.mdx'));
});

test('steps between their comments become numbered Steps, the number left to the circle', () => {
  const md = '## Step by step\n\n<!-- steps: app -->\n### 1. Install it\n\nPress **Next**.\n\n### 2. Make one\n\nGo.\n<!-- /steps -->\n\n## After\n';
  const { markdown, steps } = withSteps(md);
  assert.equal(steps, 1);
  assert.match(markdown, /<Steps app>\n\n<Step>\n\n### Install it\n\nPress \*\*Next\*\*\.\n\n<\/Step>\n\n<Step>\n\n### Make one\n\nGo\.\n\n<\/Step>\n\n<\/Steps>/);
  assert.match(markdown, /## After/);
  assert.doesNotMatch(markdown, /<!-- steps/);
});

test('a steps table becomes one Step per row, where it lives in small type under it', () => {
  const md = '<!-- steps: table -->\n| Step | What happens | Where |\n|---|---|---|\n| 1. The ask | It asks | `POST /videos` |\n| 2. The plan | It plans | `plan_scenes` |\n\nAfter.\n';
  const { markdown, steps } = withSteps(md);
  assert.equal(steps, 1);
  assert.equal((markdown.match(/<Step>/g) ?? []).length, 2);
  assert.match(markdown, /<p className="osb-step-name">The ask<\/p>\n\nIt asks\n\n<div className="osb-step-where">\n\n`POST \/videos`\n\n<\/div>/);
  assert.doesNotMatch(markdown, /\| 1\. The ask/);
  assert.match(markdown, /After\./);
});

test('a picture in docs/ is shown from beside its page, not linked on GitHub', async () => {
  const { markdown, broken, pictures } = await rewriteLinks('![How the parts connect](architecture.svg) and [it](architecture.svg)', 'docs/ARCHITECTURE.md', new Map());
  assert.deepEqual(broken, []);
  assert.deepEqual(pictures, ['docs/architecture.svg']);
  assert.match(markdown, /^!\[How the parts connect\]\(\.\/architecture\.svg\) and \[it\]\(https:\/\/github\.com\/.+\/blob\/.+\/docs\/architecture\.svg\)$/);
});

test('the pages with steps or a picture are built with them', async () => {
  const { built } = await buildPages();
  const page = (from) => built.find((b) => b.page.from === from);
  assert.match(page('docs/guide/free-setup.md').text, /<Steps app>[\s\S]*### Install Open Sourcebook[\s\S]*<\/Steps>/);
  assert.equal(page('docs/guide/free-setup.md').file.endsWith('.mdx'), true);
  assert.equal((page('docs/VIDEO-ENGINE.md').text.match(/<Step>/g) ?? []).length, 8);
  assert.deepEqual(page('docs/ARCHITECTURE.md').pictures, ['docs/architecture.svg']);
});
