// The built site (npm run build first), checked as the Worker serves it: every page is there, every link inside it
// leads to a file, nothing is loaded from another host, and the site's _headers give /docs a policy that allows
// its own files and nothing else. Skipped when there is no build, unless DOCS_BUILT=1 says there must be one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { allPages, root } from '../scripts/content.mjs';

const out = join(root, 'install', 'site', 'docs');
const built = await stat(join(out, 'index.html')).then(() => true, () => false);
if (!built && process.env.DOCS_BUILT === '1') throw new Error('install/site/docs has no build: run npm run build in docs-site');
const options = { skip: built ? false : 'no build in install/site/docs (npm run build)' };

async function files(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await files(path));
    else found.push(path);
  }
  return found;
}

const exists = (path) => stat(path).then((s) => s.isFile(), () => false);

/** Where the Worker finds a path under the site: the file, then .html, then index.html in a folder. */
async function served(urlPath) {
  const base = join(root, 'install', 'site', decodeURIComponent(urlPath));
  for (const candidate of [base, `${base}.html`, join(base, 'index.html')]) if (await exists(candidate)) return true;
  return false;
}

test('every page in the sidebar is built', options, async () => {
  for (const page of allPages()) assert.ok(await served('/docs' + page.url), page.url);
});

test('every page loads only files of this site, and every link inside the site leads to a file', options, async () => {
  const pages = (await files(out)).filter((f) => f.endsWith('.html'));
  assert.ok(pages.length >= allPages().length);
  let links = 0;
  for (const file of pages) {
    const html = await readFile(file, 'utf8');
    const name = relative(out, file);
    for (const tag of html.match(/<(?:script|link|img|source|iframe|video|audio)\b[^>]*>/gi) ?? []) {
      if (/^<link\b/i.test(tag) && /rel="(?:canonical|alternate)"/i.test(tag)) continue;
      assert.doesNotMatch(tag, /\b(?:src|href|srcset)\s*=\s*["']?\s*(?:https?:|\/\/)/i, `${name}: ${tag}`);
    }
    for (const [, path] of html.matchAll(/\b(?:href|src)="(\/[^"?#]*)(?:[?#][^"]*)?"/g)) {
      assert.ok(!path.startsWith('//'), `${name}: ${path}`);
      assert.ok(await served(path), `${name} links to ${path}, which is not a file`);
      links++;
    }
  }
  assert.ok(links > 100);
});

test('the styles ask nothing of other hosts', options, async () => {
  for (const file of (await files(out)).filter((f) => f.endsWith('.css'))) {
    const css = await readFile(file, 'utf8');
    assert.doesNotMatch(css, /@import\s+(?:url\()?["']?(?:https?:|\/\/)/i, file);
    assert.doesNotMatch(css, /url\(\s*["']?\s*(?:https?:|\/\/)/i, file);
  }
});

test('search, llms.txt and llms-full.txt are built, with every page in them', options, async () => {
  const index = JSON.parse(await readFile(join(out, 'api', 'search'), 'utf8'));
  assert.ok(index && typeof index === 'object');
  const summary = await readFile(join(out, 'llms.txt'), 'utf8');
  const full = await readFile(join(out, 'llms-full.txt'), 'utf8');
  assert.match(summary, /https:\/\/opensourcebook\.app\/docs\/llms-full\.txt/);
  for (const page of allPages()) {
    const url = `https://opensourcebook.app/docs${page.url === '/' ? '/' : page.url}`;
    assert.ok(summary.includes(`](${url})`), `llms.txt lists ${url}`);
    assert.ok(full.includes(`Source: ${url}\n`), `llms-full.txt has ${url}`);
  }
  assert.doesNotMatch(full, /^#{1,6} .* \[#[^\]]+\]$/m, 'headings carry no anchor marks');
  assert.doesNotMatch(full, /\]\(\/(?!\/)/, 'links are full addresses');
});

test("the site's _headers give /docs its own policy after the page's, allowing its own files and nothing else", async () => {
  const headers = await readFile(join(root, 'install', 'site', '_headers'), 'utf8');
  const blocks = headers.split(/\n(?=\S)/).filter((b) => !b.startsWith('#'));
  const all = blocks.findIndex((b) => b.startsWith('/*\n'));
  const docs = blocks.findIndex((b) => b.startsWith('/docs/*\n'));
  assert.ok(all >= 0 && docs > all, 'the /docs/* block comes after /*, so its detach removes the page policy');
  const block = blocks[docs];
  assert.match(block, /^\s+! Content-Security-Policy$/m);
  const policy = block.match(/^\s+Content-Security-Policy: (.+)$/m)?.[1];
  assert.ok(policy);
  const directives = Object.fromEntries(policy.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  assert.deepEqual(directives['default-src'], ["'none'"]);
  for (const [name, values] of Object.entries(directives)) {
    for (const value of values) assert.ok(["'none'", "'self'", "'unsafe-inline'", 'data:'].includes(value), `${name} ${value}`);
  }
  for (const name of ['script-src', 'style-src', 'font-src', 'connect-src']) assert.ok(directives[name]?.includes("'self'"), name);
  assert.deepEqual(directives['frame-ancestors'], ["'none'"]);
});
