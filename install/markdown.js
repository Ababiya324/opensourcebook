// What the site's Worker answers agents that ask for Markdown: which pages have a Markdown twin, the
// Markdown 404, and how an Accept header is read. Kept apart from worker.js because a Worker's module may
// export only its handlers.
export const MARKDOWN_TWINS = {
  "/": "/llms.txt",
  "/index.html": "/llms.txt",
  "/about": "/about.md",
  "/about.html": "/about.md",
  "/contact": "/contact.md",
  "/contact.html": "/contact.md",
  "/privacy": "/privacy.md",
  "/privacy.html": "/privacy.md",
};

export const MARKDOWN = "text/markdown; charset=utf-8";

export const NOT_FOUND_MARKDOWN = `# Not found

There is no page at this address on opensourcebook.app.

- What Open Sourcebook is and the commands an agent can run: https://opensourcebook.app/llms.txt
- The docs: https://opensourcebook.app/docs/ (all of them in one file: https://opensourcebook.app/docs/llms-full.txt)
- Every page of the site: https://opensourcebook.app/sitemap.xml
`;

/**
 * Whether an Accept header prefers Markdown to HTML: text/markdown is listed with a quality above zero, and
 * HTML (text/html, or a wildcard that covers it when text/html is not named) is not given a higher quality.
 * A tie goes to Markdown, since naming text/markdown at all is a deliberate ask. No Accept, or one without
 * text/markdown, is HTML as before.
 */
export function prefersMarkdown(accept) {
  if (!accept) return false;
  const quality = new Map();
  for (const part of accept.split(",")) {
    const [type, ...params] = part.trim().toLowerCase().split(";").map((s) => s.trim());
    if (!type) continue;
    let q = 1;
    for (const param of params) {
      const m = /^q=([0-9.]+)$/.exec(param);
      if (m) q = Number(m[1]);
    }
    if (!Number.isFinite(q)) q = 0;
    quality.set(type, Math.max(quality.get(type) ?? 0, q));
  }
  const md = quality.get("text/markdown") ?? quality.get("text/x-markdown") ?? 0;
  if (md <= 0) return false;
  const html = quality.get("text/html") ?? quality.get("text/*") ?? quality.get("*/*") ?? 0;
  return md >= html;
}
