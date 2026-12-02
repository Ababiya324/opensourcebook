// Copies the built site (out/) to install/site/docs/, where the site's Worker serves it at opensourcebook.app/docs.
// install/site/docs/ is build output and is not committed.
import { cp, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(site, 'out');
const to = join(site, '..', 'install', 'site', 'docs');
await stat(join(from, 'index.html'));
await rm(to, { recursive: true, force: true });
await cp(from, to, { recursive: true });
console.log('Copied the docs site to install/site/docs');
