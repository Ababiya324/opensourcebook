import { createMDX } from 'fumadocs-mdx/next';
import { fileURLToPath } from 'node:url';

const withMDX = createMDX();

// Plain files, served by the site's Worker under /docs (scripts/publish.mjs copies them into install/site/docs).
/** @type {import('next').NextConfig} */
const config = {
  output: 'export',
  basePath: '/docs',
  images: { unoptimized: true },
  reactStrictMode: true,
  // Its own app inside the repository: the repository's lockfile is not this one's.
  turbopack: { root: fileURLToPath(new URL('.', import.meta.url)) },
};

export default withMDX(config);
