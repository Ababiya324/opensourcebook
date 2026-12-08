// Writes site/about.html, site/contact.html and site/privacy.html from the Markdown beside them, so each page has
// one source: the .md is what an agent gets (Accept: text/markdown, or the .md address), the .html is what a person
// sees. Only the Markdown these pages use is understood: # and ## headings, paragraphs, "- " lists, links, `code`
// and **bold**. `node install/pages.mjs` rewrites the pages; `install/test/pages.test.mjs` fails until it has.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const PAGES = ['about', 'contact', 'privacy'];
const site = new URL('./site/', import.meta.url);

const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function inline(text) {
  const parts = text.split(/(`[^`]+`)/);
  return parts.map((part) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 1) return `<code>${escape(part.slice(1, -1))}</code>`;
    return escape(part)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
        const local = href.replace(/^https:\/\/opensourcebook\.app(?=\/)/, '');
        return `<a href="${local}">${label}</a>`;
      });
  }).join('');
}

/** The page's body HTML from its Markdown. */
export function body(markdown) {
  const out = [];
  let list = null;
  let paragraph = [];
  const flush = () => {
    if (paragraph.length) out.push(`<p>${inline(paragraph.join(' '))}</p>`);
    paragraph = [];
    if (list) out.push(`<ul>\n${list.map((item) => `<li>${inline(item)}</li>`).join('\n')}\n</ul>`);
    list = null;
  };
  for (const line of markdown.split('\n')) {
    const heading = /^(#{1,2}) (.+)$/.exec(line);
    if (heading) {
      flush();
      out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`);
    } else if (line.startsWith('- ')) {
      if (paragraph.length) { out.push(`<p>${inline(paragraph.join(' '))}</p>`); paragraph = []; }
      (list ??= []).push(line.slice(2));
    } else if (line.trim() === '') {
      flush();
    } else {
      if (list) flush();
      paragraph.push(line.trim());
    }
  }
  flush();
  return out.join('\n');
}

const plain = (text) => text.replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

/** The whole page, in the home page's colours and type, loading nothing but its own icon. */
export function page(name, markdown) {
  const title = plain(/^# (.+)$/m.exec(markdown)[1]);
  const first = markdown.split('\n\n').find((block) => block && !block.startsWith('#'));
  const description = plain(first.replace(/\n/g, ' ')).match(/^.*?[.!?](?=\s|$)/)[0];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}">
<link rel="canonical" href="https://opensourcebook.app/${name}">
<link rel="alternate" type="text/markdown" href="/${name}.md">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>
:root { --bg: #f7f7fa; --surface: #ffffff; --border: #e5e7eb; --text: #0f172a; --mutedText: #556277; --primaryText: #5b4bd6; --fill: #f1f2f6; --logoDot: #ffb020;
  --sans: "Inter Variable", Inter, -apple-system, system-ui, "Segoe UI", Roboto, sans-serif; --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
@media (prefers-color-scheme: dark) { :root { --bg: #0e1015; --surface: #181b22; --border: #2a2f3a; --text: #e7e9ee; --mutedText: #abb3c1; --primaryText: #b7aeff; --fill: #22262f; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font-family: var(--sans); -webkit-font-smoothing: antialiased; }
a { color: var(--primaryText); }
:focus-visible { outline: 2px solid #6c5ce7; outline-offset: 2px; border-radius: 4px; }
.page { max-width: 760px; margin: 0 auto; padding: 24px 16px 48px; }
.top { display: flex; align-items: center; justify-content: space-between; gap: 12px 24px; flex-wrap: wrap; }
.brand { display: inline-flex; align-items: center; gap: 10px; color: var(--text); text-decoration: none; }
.name { font-size: 22px; line-height: 28px; font-weight: 800; letter-spacing: -0.03em; }
.name span { color: var(--logoDot); }
.links { display: flex; gap: 24px; }
.links a { min-height: 44px; display: inline-flex; align-items: center; font-size: 14px; font-weight: 600; text-decoration: none; }
main { margin-top: 40px; font-size: 17px; line-height: 28px; }
h1 { margin: 0 0 16px; font-size: 34px; line-height: 40px; font-weight: 700; letter-spacing: -0.03em; }
h2 { margin: 36px 0 8px; font-size: 22px; line-height: 28px; font-weight: 700; letter-spacing: -0.02em; }
p, li { color: var(--mutedText); }
strong { color: var(--text); }
code { font-family: var(--mono); font-size: .88em; background: var(--fill); padding: 1px 5px; border-radius: 4px; }
ul { padding-left: 22px; }
footer { margin-top: 48px; padding-top: 16px; border-top: 1px solid var(--border); font-size: 14px; color: var(--mutedText); }
footer a { margin-right: 16px; }
</style>
</head>
<body>
<div class="page">
<header class="top">
<a class="brand" href="/">
<svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><rect width="32" height="32" rx="9" fill="#6c5ce7"/><path d="M7 22V10c3-1.5 6-1.5 9 0 3-1.5 6-1.5 9 0v12c-3-1.5-6-1.5-9 0-3-1.5-6-1.5-9 0z" fill="#ffffff"/><path d="M16 10v12" stroke="#6c5ce7" stroke-width="2"/><circle cx="16" cy="26" r="2" fill="#ffb020"/></svg>
<span class="name">Open Sourcebook<span>.</span></span>
</a>
<nav class="links" aria-label="Links">
<a href="https://github.com/Mikiyas-Meles-Assefa/opensourcebook">GitHub</a>
<a href="/docs/">Read the docs</a>
</nav>
</header>
<main>
${body(markdown)}
</main>
<footer>
<a href="/">Home</a><a href="/about">About</a><a href="/contact">Contact</a><a href="/privacy">Privacy</a><a href="/llms.txt">llms.txt</a>
</footer>
</div>
</body>
</html>
`;
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const name of PAGES) {
    const markdown = await readFile(new URL(`${name}.md`, site), 'utf8');
    await writeFile(new URL(`${name}.html`, site), page(name, markdown));
  }
}
