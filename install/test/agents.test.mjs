// What the site offers agents: Markdown answers and 404s from the Worker, the About, Contact and Privacy pages,
// the OpenAPI description and the API catalog. Run with `node --test install/test/agents.test.mjs` from the repo root.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from "../worker.js";
import { prefersMarkdown, NOT_FOUND_MARKDOWN } from "../markdown.js";
import { PAGES, page } from '../pages.mjs';

const site = new URL('../site/', import.meta.url);
const read = (path) => readFile(new URL(path, site));

// The asset store as Cloudflare serves site/: a path without an extension is its .html, and a missing file is
// an empty 404.
const types = { html: 'text/html; charset=utf-8', md: 'text/markdown; charset=utf-8', txt: 'text/plain; charset=utf-8', json: 'application/json' };
const assets = {
  async fetch(request) {
    let { pathname } = new URL(request.url);
    if (pathname === '/') pathname = '/index.html';
    else if (!/\.[a-z0-9]+$/i.test(pathname) && !pathname.endsWith('/')) pathname += '.html';
    try {
      const body = await read(`.${pathname}`);
      const ext = pathname.split('.').pop();
      return new Response(request.method === 'HEAD' ? null : body, { headers: { 'Content-Type': types[ext] ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=300' } });
    } catch {
      return new Response(null, { status: 404 });
    }
  },
};
const ask = (path, headers = {}, method = 'GET') =>
  worker.fetch(new Request(`https://opensourcebook.app${path}`, { method, headers }), { ASSETS: assets });
const varies = (response) => (response.headers.get('Vary') ?? '').split(',').map((s) => s.trim().toLowerCase()).includes('accept');

const BROWSER = 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8';

test('Accept prefers Markdown only when text/markdown is asked for and HTML is not ranked higher', () => {
  assert.equal(prefersMarkdown('text/markdown'), true);
  assert.equal(prefersMarkdown('text/markdown, text/html;q=0.9'), true);
  assert.equal(prefersMarkdown('text/markdown, */*'), true);
  assert.equal(prefersMarkdown('text/html, text/markdown'), true, 'a tie goes to Markdown');
  assert.equal(prefersMarkdown('text/x-markdown'), true);
  assert.equal(prefersMarkdown('text/html, text/markdown;q=0.5'), false);
  assert.equal(prefersMarkdown('text/markdown;q=0'), false);
  assert.equal(prefersMarkdown(BROWSER), false);
  assert.equal(prefersMarkdown('*/*'), false);
  assert.equal(prefersMarkdown(''), false);
  assert.equal(prefersMarkdown(null), false);
});

test('the home page answers in Markdown when asked, with Vary: Accept, and in HTML otherwise', async () => {
  const md = await ask('/', { Accept: 'text/markdown' });
  assert.equal(md.status, 200);
  assert.match(md.headers.get('Content-Type'), /^text\/markdown\b/);
  assert.ok(varies(md));
  const text = await md.text();
  assert.equal(text, (await read('llms.txt')).toString());
  assert.match(text, /^# Open Sourcebook\n/);

  for (const accept of ['text/html', BROWSER, undefined]) {
    const html = await ask('/', accept ? { Accept: accept } : {});
    assert.equal(html.status, 200, String(accept));
    assert.match(html.headers.get('Content-Type'), /^text\/html\b/, String(accept));
    assert.ok(varies(html), String(accept));
    assert.match(await html.text(), /^<!doctype html>/);
  }

  const head = await ask('/', { Accept: 'text/markdown' }, 'HEAD');
  assert.equal(head.status, 200);
  assert.match(head.headers.get('Content-Type'), /^text\/markdown\b/);
});

test('About, Contact and Privacy answer in Markdown or HTML by Accept', async () => {
  for (const name of PAGES) {
    for (const path of [`/${name}`, `/${name}.html`]) {
      const md = await ask(path, { Accept: 'text/markdown' });
      assert.equal(md.status, 200, path);
      assert.match(md.headers.get('Content-Type'), /^text\/markdown\b/, path);
      assert.ok(varies(md), path);
      assert.equal(await md.text(), (await read(`${name}.md`)).toString(), path);
    }
    const html = await ask(`/${name}`, { Accept: BROWSER });
    assert.match(html.headers.get('Content-Type'), /^text\/html\b/);
    assert.ok(varies(html));
    assert.match(await html.text(), /<main>/);
  }
});

test('a missing path is a 404 with a Markdown body for agents, and the plain 404 for browsers', async () => {
  const md = await ask('/__no-such-page', { Accept: 'text/markdown' });
  assert.equal(md.status, 404);
  assert.match(md.headers.get('Content-Type'), /^text\/markdown\b/);
  assert.ok(varies(md));
  const text = await md.text();
  assert.equal(text, NOT_FOUND_MARKDOWN);
  assert.ok(text.length >= 20);
  for (const link of ['https://opensourcebook.app/llms.txt', 'https://opensourcebook.app/docs/', 'https://opensourcebook.app/sitemap.xml']) {
    assert.ok(text.includes(link), link);
  }

  const html = await ask('/__no-such-page', { Accept: BROWSER });
  assert.equal(html.status, 404);
  assert.ok(varies(html));
  assert.equal(await html.text(), '');

  const head = await ask('/__no-such-page', { Accept: 'text/markdown' }, 'HEAD');
  assert.equal(head.status, 404);
  assert.equal(await head.text(), '');
});

test('files that are not pages are served as they are, whatever the Accept', async () => {
  const summary = await ask('/llms.txt', { Accept: 'text/markdown' });
  assert.equal(summary.status, 200);
  assert.match(summary.headers.get('Content-Type'), /^text\/plain\b/);
  const spec = await ask('/openapi.json', { Accept: 'text/markdown' });
  assert.equal(spec.status, 200);
  assert.equal(spec.headers.get('Content-Type'), 'application/json');
});

test('each trust page is written from its Markdown, has over 500 characters and links the others', async () => {
  for (const name of PAGES) {
    const markdown = (await read(`${name}.md`)).toString();
    const html = (await read(`${name}.html`)).toString();
    assert.equal(html, page(name, markdown), `${name}.html is out of date: run node install/pages.mjs`);
    const main = html.match(/<main>([\s\S]*)<\/main>/)[1].replace(/<[^>]*>/g, '');
    assert.ok(main.length >= 500, `${name}: ${main.length} characters`);
    assert.match(html, new RegExp(`<link rel="canonical" href="https://opensourcebook.app/${name}">`));
    assert.match(html, new RegExp(`<link rel="alternate" type="text/markdown" href="/${name}.md">`));
    for (const other of PAGES) assert.match(html, new RegExp(`<a href="/${other}">`), `${name} links ${other}`);
    assert.doesNotMatch(html, /<script\b|\son[a-z]+\s*=|\bsrc\s*=\s*["']?(?:https?:|\/\/)/i, 'loads nothing and runs nothing');
  }
});

test('the sitemap lists the trust pages and the docs', async () => {
  const sitemap = (await read('sitemap.xml')).toString();
  for (const url of ['https://opensourcebook.app/', 'https://opensourcebook.app/docs/', ...PAGES.map((n) => `https://opensourcebook.app/${n}`)]) {
    assert.ok(sitemap.includes(`<loc>${url}</loc>`), url);
  }
});

test('the OpenAPI description is complete enough for function calling and matches the counter', async () => {
  const spec = JSON.parse(await read('openapi.json'));
  assert.equal(spec.openapi, '3.1.0');
  assert.match(spec.info.title, /Open Sourcebook API/);
  assert.equal(spec.servers[0].url, 'https://api.opensourcebook.app');
  const ids = new Set();
  const resolve = (ref) => ref.replace('#/', '').split('/').reduce((node, key) => node[key], spec);
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (typeof node.$ref === 'string') assert.ok(resolve(node.$ref), node.$ref);
    for (const value of Object.values(node)) walk(value);
  };
  walk(spec);
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(item)) {
      assert.ok(op.operationId && !ids.has(op.operationId), `${method} ${path} has a unique operationId`);
      ids.add(op.operationId);
      assert.ok(op.summary && op.description, `${method} ${path} is described`);
      for (const param of op.parameters ?? []) assert.ok(param.schema?.type && param.description, `${path} ${param.name}`);
      for (const [status, response] of Object.entries(op.responses)) {
        assert.ok(response.description, `${path} ${status}`);
        assert.ok(response.content?.['application/json']?.schema, `${path} ${status} has a schema`);
      }
    }
  }
  // The described paths are the ones the counter answers.
  const counter = (await readFile(new URL('../counter/worker.js', import.meta.url), 'utf8'));
  for (const path of Object.keys(spec.paths)) assert.ok(counter.includes(`pathname === "${path}"`), path);
  // And the release fields are the ones it sends.
  const sent = counter.match(/return \{\n([\s\S]*?)\n  \};/)[1].match(/^\s+\w+(?=[:,])/gm).map((s) => s.trim());
  assert.deepEqual(Object.keys(spec.components.schemas.Release.properties).sort(), sent.sort());
});

test('the API catalog points at the OpenAPI description, in the RFC 9727 linkset form', async () => {
  const catalog = JSON.parse(await read('.well-known/api-catalog'));
  const [entry] = catalog.linkset;
  assert.equal(entry.anchor, 'https://api.opensourcebook.app/');
  assert.equal(entry['service-desc'][0].href, 'https://opensourcebook.app/openapi.json');
  assert.match(entry['service-desc'][0].type, /^application\/vnd\.oai\.openapi\+json/);
  const headers = (await read('_headers')).toString();
  assert.match(headers, /\/\.well-known\/api-catalog\n {2}Content-Type: application\/linkset\+json/);
});
