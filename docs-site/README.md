# The docs site

The site at [opensourcebook.app/docs](https://opensourcebook.app/docs), made with Fumadocs on Next.js and exported as plain files.

**The words are not here.** Every page is a Markdown file in [`docs/`](../docs): the guides for people in `docs/guide/`, the rest in `docs/` itself. Change a page there and it reads the same on GitHub and on the site. This folder holds only how the site looks and the order of its pages.

| Path | What it is |
|---|---|
| `pages.mjs` | The sidebar: each section and, in order, its pages, each one naming its file in `docs/`, with a short title and one line about it. A file in `docs/` with no page here fails the check. `docs/README.md` is the exception: it is the index for reading `docs/` on GitHub, and the sidebar is the index on the site. |
| `scripts/content.mjs` | Writes `content/docs/` from `docs/` before each build: the first heading becomes the title, links to other docs become links between pages, and links to any other file in the repository go to it on GitHub. A link to nothing fails it. |
| `scripts/publish.mjs` | Copies the built site from `out/` to `install/site/docs/`, where the site's Worker serves it. |
| `app/`, `components/`, `lib/` | The site: the page, the sidebar, search, `llms.txt` and `llms-full.txt` (every page in one file). |
| `app/global.css` | The app's colours and type (`web/src/design/tokens.css`), light and dark. |
| `test/` | `content.test.mjs` checks the pages from `docs/`; `built.test.mjs` checks the build and the `/docs` rules in `install/site/_headers`. |

**Why a build step and not the folder itself.** `docs/` stays plain Markdown that reads well on GitHub, with no frontmatter, and links written the GitHub way (`LIMITS.md#supported-agents`). The step adds what the site needs and keeps `docs/` as the one place the words are written. Its output, `content/docs/`, is not committed.

**The styles on the video page** are written from `services/scenes/styles/*.json`, the styles the app offers. When one is offered or hidden, `node scripts/content.mjs --fix` rewrites the list in `docs/guide/video.md`, and the check fails until it is.

## Run it

```bash
npm ci
npm run dev        # http://localhost:3000/docs, rebuilt as you change docs/
npm run build      # into out/ and install/site/docs/
npm test           # the pages; with a build, the build too
npm run typecheck
```

## How it is served

The site's Worker (`install/`) serves the folder `install/site/`, and the build puts the docs in `install/site/docs/` (not committed). `npx wrangler deploy` in `install/` builds the docs first (`build` in `install/wrangler.jsonc`), so a deploy always carries them.

The page at the root loads only what is inline, and its `_headers` policy says so. The docs load their own script, style, font and search files, so `/docs/*` has its own policy after the page's: `'self'` for those, and still nothing from any other host. `built.test.mjs` checks both the build and that rule.
