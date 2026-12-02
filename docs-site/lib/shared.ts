import { branch, repository } from '../pages.mjs';

export const appName = 'Open Sourcebook';
/** Where the site is served; Next adds it to its own links, and anything else names it. */
export const basePath = '/docs';
export const siteUrl = 'https://opensourcebook.app';
export const repo = { url: repository as string, branch: branch as string };
