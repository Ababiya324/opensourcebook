import { loader } from 'fumadocs-core/source';
import { defineDocs } from 'fumadocs-mdx/macro';
import { metaSchema, pageSchema } from 'fumadocs-core/source/schema';
import { z } from 'zod';
import { appName, basePath, siteUrl } from './shared';
import { sections } from '../pages.mjs';

// content/docs is written by scripts/content.mjs from the Markdown in docs/.
const docs = defineDocs({
  dir: 'content/docs',
  docs: {
    schema: pageSchema.extend({ source: z.string() }),
    postprocess: { includeProcessedMarkdown: true },
  },
  meta: { schema: metaSchema },
});

// Pages are addressed from '/', and Next puts /docs in front of every link it makes.
export const source = loader({
  baseUrl: '/',
  source: docs.toFumadocsSource(),
});

/** A page's full address, for files read outside the site (llms.txt, llms-full.txt). */
export const fullUrl = (url: string) => siteUrl + basePath + (url === '/' ? '/' : url);

type Section = { dir: string; title: string; pages: { slug: string }[] };

/** The pages in sidebar order, under their section's title. */
function inOrder() {
  return (sections as Section[]).map((section) => ({
    title: section.title,
    pages: section.pages.map((p) => {
      const slugs = [section.dir, p.slug].filter(Boolean);
      const page = source.getPage(slugs);
      if (!page) throw new Error(`No page for /${slugs.join('/')}`);
      return page;
    }),
  }));
}

/** One page as plain Markdown, with full addresses in its links. */
async function pageText(page: ReturnType<typeof source.getPages>[number]) {
  const text = (await page.data.getText('processed'))
    .replace(/^(#{1,6} .*?) \[#[^\]]+\]$/gm, '$1')
    .replace(/\]\((\/[^)\s]*)\)/g, (_, url: string) => `](${fullUrl(url)})`);
  return `# ${page.data.title}\n\nSource: ${fullUrl(page.url)}\n\n${text.trim()}\n`;
}

const intro = `# ${appName} docs

> An open-source app that turns a person's own sources (PDFs, notes, slides, links) into short drawn explainer videos, flashcards, quizzes, audio, guides and cited answers, made by the AI agent they already have, on their own computer.`;

export function llmsIndex() {
  const lines = [intro, '', `All of these pages in one file: ${fullUrl('/llms-full.txt')}`];
  for (const section of inOrder()) {
    lines.push('', `## ${section.title}`, '');
    for (const page of section.pages) lines.push(`- [${page.data.title}](${fullUrl(page.url)}): ${page.data.description ?? ''}`);
  }
  return lines.join('\n') + '\n';
}

export async function llmsFull() {
  const parts = [intro];
  for (const section of inOrder()) for (const page of section.pages) parts.push(await pageText(page));
  return parts.join('\n\n');
}
