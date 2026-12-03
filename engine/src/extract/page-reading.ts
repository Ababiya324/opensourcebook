/**
 * What reader mode cannot tell by itself about a page: where its main content is when reader mode finds no article
 * (a docs page, a list, a page laid out in cards), whether the site says it is behind a paywall, whether a short
 * wall-titled response is a block rather than the real page, and whether it is a page built by scripts that a
 * browser must open before it says anything. Pure: each reads a parsed page.
 */
import { parseHTML } from "linkedom";

/** The parts of a page around its content, never what it says. */
const AROUND = "script, style, noscript, template, svg, iframe, form, nav, header, footer, aside, button, [role=navigation], [role=banner], [role=contentinfo], [role=complementary], [aria-hidden=true], [hidden]";
/** Where sites put their main content, most specific first. */
const MAIN_CANDIDATES = ["article", "main", "[role=main]", "[itemprop=articleBody]", ".entry-content", ".post-content", ".article-body", ".article-content", ".post-body", "#content", "#main", ".content", ".post", ".entry"];
/** Below this much text a block is not the page's content. */
const MIN_MAIN_TEXT = 200;

interface El {
  textContent: string | null;
  innerHTML: string;
  querySelectorAll(selector: string): ArrayLike<{ remove(): void }>;
  cloneNode(deep: boolean): El;
}

/**
 * The HTML of the page's main content when reader mode found none or too little: the candidate block with the most
 * text once navigation, headers, footers, asides and forms are left out, or the body so cleaned. Undefined when no
 * block has enough text to be content.
 */
export function mainContentHTML(html: string): string | undefined {
  const { document } = parseHTML(html);
  const doc = document as unknown as { querySelectorAll(selector: string): ArrayLike<El>; body: El | null };
  let best: { html: string; length: number } | undefined;
  const consider = (element: El) => {
    const clone = element.cloneNode(true);
    for (const junk of Array.from(clone.querySelectorAll(AROUND))) junk.remove();
    const length = (clone.textContent ?? "").replace(/\s+/g, " ").trim().length;
    if (length >= MIN_MAIN_TEXT && (!best || length > best.length)) best = { html: clone.innerHTML, length };
  };
  for (const selector of MAIN_CANDIDATES) {
    for (const element of Array.from(doc.querySelectorAll(selector))) consider(element);
    // The first selector that names real content wins over a larger page-wide block.
    if (best) return best.html;
  }
  if (doc.body) consider(doc.body);
  return best?.html;
}

/** Class and id words sites put on the box that hides an article from people without a subscription. */
const PAYWALL_MARK = /(^|[\s_-])(paywall|paywalled|regwall|subscriber-only|subscribers-only|premium-content|meteredContent|piano-offer)([\s_-]|$)/i;

/**
 * Titles sites put on a block or challenge page instead of the real page. Shared by the plain fetch, the
 * browser-render path and the reader-service tier so a wall is recognised the same way everywhere.
 */
export const WALL_TITLE = /just a moment|attention required|access denied|403 forbidden/i;

/** Below this much text a wall-titled page is treated as a block, not as a real article. */
const MAX_WALL_TEXT = 600;

/**
 * Whether a page is a block or challenge rather than the real page: its title matches a known wall
 * (`Access Denied`, `Just a moment...`, `Attention Required`, `403 Forbidden`) and its visible text is short.
 * A long article that only mentions those words in the body is not a wall.
 */
export function blockedOf(html: string): boolean {
  const { document } = parseHTML(html);
  const doc = document as unknown as {
    querySelector(selector: string): { textContent: string | null; getAttribute(name: string): string | null } | null;
    body: El | null;
  };
  const titleTag = (doc.querySelector("title")?.textContent ?? "").replace(/\s+/g, " ").trim();
  const ogTitle = (doc.querySelector('meta[property="og:title"]')?.getAttribute("content")
    ?? doc.querySelector('meta[name="og:title"]')?.getAttribute("content")
    ?? "").replace(/\s+/g, " ").trim();
  const title = titleTag || ogTitle;
  if (!WALL_TITLE.test(title)) return false;
  if (!doc.body) return true;
  const clone = doc.body.cloneNode(true);
  for (const junk of Array.from(clone.querySelectorAll(AROUND))) junk.remove();
  const text = (clone.textContent ?? "").replace(/\s+/g, " ").trim();
  return text.length < MAX_WALL_TEXT;
}

/**
 * Whether the page says it is behind a paywall: its schema.org data says it is not free to read
 * (`isAccessibleForFree: false`), its content tier is locked or metered, or it carries a paywall box. Open Sourcebook
 * never gets around one; a source read from such a page says only the part shown to everyone was read.
 */
export function paywallOf(html: string): boolean {
  const { document } = parseHTML(html);
  const doc = document as unknown as { querySelectorAll(selector: string): ArrayLike<{ textContent: string | null; getAttribute(name: string): string | null }> };
  for (const script of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      if (notFree(JSON.parse(script.textContent ?? ""))) return true;
    } catch {
      // Malformed JSON-LD is common in the wild; it is not evidence either way.
    }
  }
  for (const meta of Array.from(doc.querySelectorAll('meta[property="article:content_tier"],meta[name="article:content_tier"]'))) {
    if (/^(locked|metered)$/i.test((meta.getAttribute("content") ?? "").trim())) return true;
  }
  for (const element of Array.from(doc.querySelectorAll("[class],[id]"))) {
    if (PAYWALL_MARK.test(element.getAttribute("class") ?? "") || PAYWALL_MARK.test(element.getAttribute("id") ?? "")) return true;
  }
  return false;
}

function notFree(node: unknown, depth = 0): boolean {
  if (!node || typeof node !== "object" || depth > 6) return false;
  if (Array.isArray(node)) return node.some((entry) => notFree(entry, depth + 1));
  const record = node as Record<string, unknown>;
  const free = record.isAccessibleForFree;
  if (free === false || (typeof free === "string" && free.trim().toLowerCase() === "false")) return true;
  return notFree(record["@graph"], depth + 1) || notFree(record.hasPart, depth + 1);
}

/** How many scripts a page with little text needs before it counts as built by them. */
const MANY_SCRIPTS = 5;

/**
 * Whether a page that gave little text is one its scripts build in the browser: an empty app root, a note asking for
 * JavaScript, or many scripts around almost no words. Such a page needs a browser to be read.
 */
export function looksScriptBuilt(html: string, textLength: number): boolean {
  if (textLength >= 600) return false;
  if (/<noscript[^>]*>[\s\S]{0,400}?(enable|turn on|requires?)\s+javascript/i.test(html)) return true;
  if (/<div[^>]+id=["'](root|app|__next|__nuxt|svelte|notion-app)["'][^>]*>\s*<\/div>/i.test(html)) return true;
  return (html.match(/<script\b/gi)?.length ?? 0) >= MANY_SCRIPTS && textLength < 200;
}
