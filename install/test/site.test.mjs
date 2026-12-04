import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import vm from 'node:vm';

const site = new URL('../site/', import.meta.url);
const html = await readFile(new URL('index.html', site), 'utf8');
const summary = await readFile(new URL('llms.txt', site), 'utf8');
const packaging = await readFile(new URL('../../desktop/scripts/package.ts', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
const executable = scripts.filter(([, attrs]) => !/application\/ld\+json/i.test(attrs));
const plain = (markup) => markup.replace(/<[^>]*>/g, '').replaceAll('&amp;', '&');
const downloads = [...html.matchAll(/<a\b([^>]*\bdata-os="([^"]+)"[^>]*)>([\s\S]*?)<\/a>/g)];
const artifacts = {
  mac: 'Open-Sourcebook-mac-arm64.dmg',
  win: 'Open-Sourcebook-win-x64.exe',
  linux: 'Open-Sourcebook-linux-x64.AppImage',
};

test('all desktop downloads use release links and all show without scripts', () => {
  assert.equal(downloads.length, 3);
  for (const [os, artifact] of Object.entries(artifacts)) {
    const link = downloads.find(([, , platform]) => platform === os);
    assert.ok(link, os);
    const url = `https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/latest/download/${artifact}`;
    assert.ok(link[1].includes(`href="${url}"`), os);
    assert.match(plain(link[3]), /Download for/);
    // The script hides the other systems' links; the markup itself hides none.
    assert.doesNotMatch(link[1], /\bhidden\b|\bdisabled\b|\boff\b/);
    if (os !== 'mac') assert.match(link[3], /class="tag">Beta<\/span>/);
    assert.ok(summary.includes(url), `summary download for ${os}`);
  }
  assert.match(summary, /Mac desktop app works on Apple Silicon/);
  assert.match(summary, /Windows and Linux desktop builds are in beta/);
});

test('download filenames match the desktop packager for every offered system', () => {
  // Evaluate only the filename function: checking links needs no desktop dependencies or build.
  const source = packaging.match(/export function artifactName\([^]*?\n}/)?.[0];
  assert.ok(source, 'desktop packager declares artifactName');
  const javascript = source.replace('export ', '').replace(/: string/g, '');
  const artifactName = vm.runInNewContext(`(${javascript})`, { process: { platform: 'darwin', arch: 'arm64' } });
  for (const [os, platform, arch] of [['mac', 'darwin', 'arm64'], ['win', 'win32', 'x64'], ['linux', 'linux', 'x64']]) {
    assert.equal(artifacts[os], artifactName(platform, arch));
  }
});

test('first-open instructions are visible without scripts for every system', () => {
  const instructions = html.match(/<div class="help" id="first-open">([\s\S]*?)<\/div>/)?.[1];
  assert.ok(instructions);
  assert.doesNotMatch(instructions, /\bhidden\b|<details\b|\boff\b/i);
  for (const os of Object.keys(artifacts)) assert.match(instructions, new RegExp(`<p data-os="${os}">`), os);
  const text = plain(instructions);
  for (const phrase of ['Apple could not verify', 'Done', 'System Settings', 'Privacy & Security', 'Open Anyway',
    'Windows protected your PC', 'More info', 'Run anyway', 'chmod +x']) {
    assert.ok(text.includes(phrase), phrase);
  }
});

test('one-line commands, the system switch and both copy buttons remain available', () => {
  for (const command of ['curl -fsSL https://opensourcebook.app/install | sh',
    'irm https://opensourcebook.app/install.ps1 | iex']) {
    assert.ok(html.includes(command));
    assert.ok(summary.includes(command));
  }
  assert.match(html, /<code class="cmd" data-os="mac linux">curl -fsSL https:\/\/opensourcebook\.app\/install \| sh<\/code>/);
  assert.match(html, /<code class="cmd" data-os="win">irm https:\/\/opensourcebook\.app\/install\.ps1 \| iex<\/code>/);
  for (const [os, label] of [['mac', 'Mac'], ['win', 'Windows'], ['linux', 'Linux']]) {
    assert.match(html, new RegExp(`<button class="system" type="button" data-os="${os}"[^>]*>${label}`), os);
  }
  assert.match(html, /class="icon-button copy-command"[^>]*aria-label="Copy the command"/);
  assert.match(html, /class="link-button copy-prompt"[^>]*>Or copy a prompt for your agent</);
  assert.match(html, /class="link-button help-toggle"[^>]*aria-controls="first-open"/);
});

test('every local href, src and video poster resolves to a site file', async () => {
  let checked = 0;
  for (const [, path] of html.matchAll(/\b(?:href|src|poster)="(\/[^"?#]*)(?:[?#][^"]*)?"/g)) {
    // `/docs/` is built from `docs-site/` into `install/site/docs/` on deploy and verified by `docs-site/test/built.test.mjs`.
    if (path === '/' || path === '/docs/') continue;
    assert.ok(!path.startsWith('//'), `external resource: ${path}`);
    // /llms.txt is served directly from site/, like the other static files.
    assert.ok((await stat(new URL(`.${path}`, site))).isFile(), path);
    checked++;
  }
  assert.match(html, /<a href="\/docs\/">Read the docs<\/a>/);
  assert.ok(checked > 10);
});

test('all inline JavaScript and structured data parse', () => {
  assert.ok(executable.length > 0);
  assert.equal(scripts.length - executable.length, 1);
  for (const [, attrs, source] of scripts) {
    if (/application\/ld\+json/i.test(attrs)) {
      assert.equal(JSON.parse(source)['@type'], 'SoftwareApplication');
    } else {
      assert.doesNotThrow(() => new vm.Script(source));
    }
  }
});

test('page requests only its own assets and has no inline event attributes', () => {
  const tags = html.match(/<[a-z][^>]*>/gi) ?? [];
  for (const tag of tags) {
    assert.doesNotMatch(tag, /\son[a-z]+\s*=/i, tag);
    assert.doesNotMatch(tag, /\b(?:src|poster|srcset)\s*=\s*["']?\s*(?:https?:|\/\/)/i, tag);
    if (/^<link\b/i.test(tag) && !/rel="(?:canonical|alternate)"/i.test(tag)) {
      assert.doesNotMatch(tag, /\bhref\s*=\s*["']?\s*(?:https?:|\/\/)/i, tag);
    }
  }
  assert.doesNotMatch(html, /@import\b|url\(\s*["']?\s*(?:https?:|\/\/)/i);
});

// Run the actual page script with just its browser APIs supplied. This checks that the
// system switch drives the download, the command and the help, and that the copy buttons,
// the help and the animation all still work.
function runPage(navigator = {}, quiet = false) {
  const element = (dataset = {}, textContent = '') => {
    const classes = new Set();
    const listeners = {};
    return {
      dataset, listeners, textContent, hidden: false, attributes: {},
      classList: {
        add(name) { classes.add(name); },
        remove(name) { classes.delete(name); },
        contains(name) { return classes.has(name); },
        toggle(name, on) { if (on ?? !classes.has(name)) classes.add(name); else classes.delete(name); return classes.has(name); },
      },
      setAttribute(name, value) { this.attributes[name] = value; },
      removeAttribute(name) { delete this[name]; },
      addEventListener(name, fn) { listeners[name] = fn; },
      play() { this.playing = true; return Promise.resolve(); },
      pause() { this.playing = false; },
    };
  };
  const systems = ['mac', 'win', 'linux'].map((os) => element({ os }));
  const links = downloads.map(([, attrs, os]) => Object.assign(element({ os }), {
    href: attrs.match(/href="([^"]+)"/)[1],
  }));
  const commands = [
    element({ os: 'mac linux' }, 'curl -fsSL https://opensourcebook.app/install | sh'),
    element({ os: 'win' }, 'irm https://opensourcebook.app/install.ps1 | iex'),
  ];
  const helpLinks = ['mac', 'win', 'linux'].map((os) => element({ os }));
  const helpNotes = ['mac', 'win', 'linux'].map((os) => element({ os }));
  const screens = [element({ cap: 'First screen' }), element({ cap: 'Next screen' })];
  const reels = [element({ name: 'Whiteboard' }), element({ name: 'Blueprint' })];
  const single = Object.fromEntries(['.copy-command', '.copy-prompt', '.help-toggle', '.screen-cap', '.clip-style',
    '.style-name', '.stage', '.film', '.film-sound', '.film-label', '.star-dialog', '.star-message',
    '.star-retry', '.star-retry a', '.star-close', '.star-skip'].map((selector) => [selector, element()]));
  const starDialog = single['.star-dialog'];
  starDialog.open = false;
  starDialog.showModal = function () { this.open = true; };
  starDialog.close = function () { this.open = false; };
  // Without autoplay in the markup the film starts paused; the script starts it on a wide screen.
  const film = Object.assign(element(), { paused: true, muted: true, loop: true, currentTime: 3, preload: 'none' });
  film.play = function () { this.paused = false; return Promise.resolve(); };
  film.pause = function () { this.paused = true; };
  film.load = function () { this.paused = true; this.currentTime = 0; this.loaded = true; };
  film.removeAttribute = function (name) { this.removed = [...(this.removed ?? []), name]; };
  single['.film-video'] = film;
  const help = element();
  const groups = {
    '.system': systems, '.dl': links,
    '.get [data-os]:not(.system)': [...links, ...commands, ...helpLinks, ...helpNotes],
    '.screen': screens, '.reel': reels,
  };
  const intervals = [];
  let copied;
  vm.runInNewContext(executable.map(([, , source]) => source).join('\n'), {
    document: {
      documentElement: element(), hidden: false,
      querySelectorAll: (selector) => { assert.ok(groups[selector], selector); return groups[selector]; },
      querySelector: (selector) => {
        if (selector === '.cmd:not(.off)') return commands.find((c) => !c.classList.contains('off'));
        assert.ok(single[selector], selector);
        return single[selector];
      },
      getElementById: (id) => { assert.equal(id, 'first-open'); return help; },
    },
    navigator: { ...navigator, clipboard: { writeText(text) { copied = text; return Promise.resolve(); } } },
    // `quiet` stands for a phone, less motion asked for, or data saving: every such query matches.
    window: { matchMedia: () => ({ matches: quiet }) },
    setInterval(fn) { intervals.push(fn); }, setTimeout() {}, clearTimeout() {},
  });
  return { systems, links, commands, helpLinks, helpNotes, help, single, film, screens, reels, intervals, copied: () => copied };
}

const shown = (elements) => elements.filter((el) => !el.classList.contains('off')).map((el) => el.dataset.os);
const commandFor = { mac: 'curl -fsSL https://opensourcebook.app/install | sh',
  linux: 'curl -fsSL https://opensourcebook.app/install | sh', win: 'irm https://opensourcebook.app/install.ps1 | iex' };

test('the star dialog offers the same download again and distinguishes copying the command', async () => {
  assert.match(html, /<a class="star-link"[^>]*rel="noopener noreferrer"/);
  assert.doesNotMatch(html, /class="star-close"[^>]*\bautofocus\b/);
  const { links, single } = runPage();
  const dialog = single['.star-dialog'];
  const retry = single['.star-retry'];
  const retryLink = single['.star-retry a'];
  assert.equal(dialog.open, false);
  links[0].listeners.click({ button: 0, metaKey: true });
  assert.equal(dialog.open, false, 'modified clicks keep their native behavior');
  for (const link of links) {
    link.listeners.click({ button: 0, preventDefault: () => assert.fail('download should proceed') });
    assert.equal(dialog.open, true);
    assert.match(single['.star-message'].textContent, /^Downloading for /);
    assert.equal(retry.hidden, false);
    assert.equal(retryLink.href, link.href);
    single['.star-skip'].listeners.click();
    assert.equal(dialog.open, false);
  }
  single['.copy-command'].listeners.click();
  await Promise.resolve();
  assert.equal(dialog.open, true);
  assert.equal(single['.star-message'].textContent, 'Install command copied');
  assert.equal(retry.hidden, true);
  assert.equal(retryLink.href, undefined);
  dialog.listeners.click({ target: single['.star-message'] });
  assert.equal(dialog.open, true, 'clicking inside the dialog keeps it open');
  dialog.listeners.click({ target: dialog });
  assert.equal(dialog.open, false, 'clicking the backdrop closes the dialog');
});

for (const [name, navigator, expected] of [
  ['Mac', { platform: 'MacIntel' }, 'mac'],
  ['Windows', { platform: 'Win32' }, 'win'],
  ['Linux', { platform: 'Linux x86_64' }, 'linux'],
  ['modern platform', { userAgentData: { platform: 'Windows' }, platform: 'MacIntel' }, 'win'],
  ['user agent fallback', { userAgent: 'Windows NT 10.0' }, 'win'],
  ['unknown', { platform: 'Unknown' }, 'mac'],
  ['missing', {}, 'mac'],
]) {
  test(`the system switch and install controls work for ${name}`, async () => {
    const page = runPage(navigator);
    assert.deepEqual(page.systems.filter((s) => s.attributes['aria-pressed'] === 'true').map((s) => s.dataset.os), [expected]);
    assert.deepEqual(shown(page.links), [expected]);
    for (const system of page.systems) {
      const os = system.dataset.os;
      system.listeners.click();
      assert.deepEqual(shown(page.links), [os]);
      assert.deepEqual(shown(page.helpLinks), [os]);
      assert.deepEqual(shown(page.helpNotes), [os]);
      assert.equal(page.commands.filter((c) => !c.classList.contains('off')).length, 1);
      page.single['.copy-command'].listeners.click();
      await Promise.resolve();
      assert.equal(page.copied(), commandFor[os]);
      assert.ok(page.single['.copy-command'].classList.contains('copied'));
    }
    page.single['.copy-prompt'].listeners.click();
    await Promise.resolve();
    assert.ok(page.copied().includes(commandFor.mac) && page.copied().includes(commandFor.win));
    assert.equal(page.single['.copy-prompt'].textContent, 'Copied: paste it into your agent');
    page.single['.help-toggle'].listeners.click();
    assert.ok(page.help.classList.contains('open'));
    assert.equal(page.single['.help-toggle'].attributes['aria-expanded'], 'true');
    assert.equal(page.reels[0].playing, true);
    page.single['.stage'].listeners.mouseenter();
    page.intervals.forEach((tick) => tick());
    assert.equal(page.reels[0].playing, true);
    page.single['.stage'].listeners.mouseleave();
    page.intervals.forEach((tick) => tick());
    assert.equal(page.reels[1].playing, true);
    assert.equal(page.single['.screen-cap'].textContent, 'Next screen');
  });
}

test('the launch film block is 16:9, loads nothing by itself, and keeps native controls without scripts', () => {
  const block = html.match(/<figure class="film">([\s\S]*?)<\/figure>/)?.[1];
  assert.ok(block, 'film figure');
  const video = block.match(/<video\b[^>]*>/)?.[0];
  for (const attr of ['muted', 'loop', 'playsinline', 'controls']) assert.match(video, new RegExp(`\\s${attr}\\b`), attr);
  assert.doesNotMatch(video, /\sautoplay\b/, 'the script decides whether it plays by itself');
  assert.match(video, /preload="none"/);
  assert.match(video, /poster="\/media\/tour-poster\.jpg"/);
  assert.match(block, /<source src="\/media\/tour\.mp4" type="video\/mp4">/);
  assert.match(html, /\.film-frame \{[^}]*aspect-ratio: 16 \/ 9/);
  assert.match(block, /class="film-sound"[^>]*>[\s\S]*<span class="film-label">Sound on<\/span>/);
});

test('on a wide screen the film plays muted, and sound plays it once from the top, then back to the loop', () => {
  const page = runPage({ platform: 'MacIntel' });
  assert.deepEqual(page.film.removed, ['controls']);
  assert.ok(page.single['.film'].classList.contains('ready'));
  assert.equal(page.film.paused, false, 'plays by itself');
  assert.equal(page.film.muted, true);
  assert.equal(page.film.preload, 'auto');
  assert.equal(page.single['.film-label'].textContent, 'Sound on');
  page.single['.film-sound'].listeners.click();
  assert.equal(page.film.muted, false);
  assert.equal(page.film.loop, false, 'with sound it plays once');
  assert.equal(page.film.currentTime, 0, 'sound on starts the film from the top');
  assert.equal(page.single['.film-label'].textContent, 'Sound off');
  page.film.listeners.ended();
  assert.equal(page.film.muted, true, 'after the end it goes back to muted');
  assert.equal(page.film.loop, true);
  assert.equal(page.film.paused, false);
  page.film.listeners.click();
  assert.equal(page.film.muted, false, 'clicking the film works like the button');
  page.single['.film-sound'].listeners.click();
  assert.equal(page.film.muted, true);
  assert.equal(page.single['.film-label'].textContent, 'Sound on');
});

test('on a phone, with less motion or data saving, the film waits as a still until pressed', () => {
  const page = runPage({ platform: 'iPhone' }, true);
  assert.equal(page.film.paused, true, 'does not play by itself');
  assert.equal(page.film.preload, 'none', 'loads nothing until pressed');
  assert.ok(page.single['.film'].classList.contains('ready'));
  assert.equal(page.single['.film-label'].textContent, 'Play');
  page.film.listeners.click();
  assert.equal(page.film.paused, false);
  assert.equal(page.film.muted, false, 'pressed, it plays with sound');
  assert.equal(page.film.currentTime, 0);
  page.film.paused = true;
  page.film.listeners.ended();
  assert.equal(page.film.loaded, true, 'after the end it shows its still again');
  assert.equal(page.film.muted, true);
  assert.equal(page.single['.film-label'].textContent, 'Play');
});

test('the page offers only the four styles 0.3 ships', () => {
  const names = [...html.matchAll(/class="layer reel[^"]*"[^>]*data-name="([^"]+)"/g)].map(([, name]) => name);
  assert.deepEqual(names.sort(), ['Blueprint', 'Documentary', 'Flat illustrated', 'Whiteboard']);
  assert.doesNotMatch(html, /chalkboard|editorial ink|clip-ink/i);
});

// The Worker in front of site/: redirects to the one address, and videos answered in parts.
const worker = (await import(new URL('../worker.js', import.meta.url))).default;
const bytes = Uint8Array.from({ length: 100 }, (_, i) => i);
const assets = {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname.endsWith('.mp4')) return new Response(bytes, { headers: { 'Content-Type': 'video/mp4', 'Content-Length': '100' } });
    return new Response('page', { headers: { 'Content-Type': 'text/html' } });
  },
};
const ask = (path, headers = {}, host = 'https://opensourcebook.app') => worker.fetch(new Request(host + path, { headers }), { ASSETS: assets });

test('the Worker sends www and plain http to https://opensourcebook.app', async () => {
  for (const host of ['https://www.opensourcebook.app', 'http://opensourcebook.app']) {
    const response = await ask('/media/tour.mp4?x=1', {}, host);
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('Location'), 'https://opensourcebook.app/media/tour.mp4?x=1');
  }
});

test('the Worker answers a video range request with just that part, as Safari needs', async () => {
  const whole = await ask('/media/tour.mp4');
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('Accept-Ranges'), 'bytes');
  assert.equal((await whole.arrayBuffer()).byteLength, 100);

  const first = await ask('/media/tour.mp4', { Range: 'bytes=0-9' });
  assert.equal(first.status, 206);
  assert.equal(first.headers.get('Content-Range'), 'bytes 0-9/100');
  assert.equal(first.headers.get('Content-Length'), '10');
  assert.deepEqual([...new Uint8Array(await first.arrayBuffer())], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

  const rest = await ask('/media/tour.mp4', { Range: 'bytes=95-' });
  assert.equal(rest.headers.get('Content-Range'), 'bytes 95-99/100');
  assert.deepEqual([...new Uint8Array(await rest.arrayBuffer())], [95, 96, 97, 98, 99]);

  const last = await ask('/media/tour.mp4', { Range: 'bytes=-3' });
  assert.equal(last.headers.get('Content-Range'), 'bytes 97-99/100');

  const past = await ask('/media/tour.mp4', { Range: 'bytes=200-' });
  assert.equal(past.status, 416);
  assert.equal(past.headers.get('Content-Range'), 'bytes */100');

  const page = await ask('/', { Range: 'bytes=0-1' });
  assert.equal(page.status, 200, 'only videos are cut');
  assert.equal(await page.text(), 'page');
});
