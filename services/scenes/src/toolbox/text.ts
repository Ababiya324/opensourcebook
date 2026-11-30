/**
 * Plain text from HTML fragments and entities: decodes HTML entities and strips HTML tags in a single pass, so
 * picture metadata and web snippets show real punctuation instead of raw codes like `&amp;`, without double-decoding.
 */

// Exact-case named HTML entities: accented letters distinguish case (&Eacute; vs &eacute;).
const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ensp: " ", emsp: " ", thinsp: " ",
  shy: "", zwj: "", zwnj: "",
  mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“",
  laquo: "«", raquo: "»", lsaquo: "‹", rsaquo: "›", sbquo: "‚", bdquo: "„",
  copy: "©", reg: "®", trade: "™", middot: "·", bull: "•", times: "×", divide: "÷", plusmn: "±",
  deg: "°", sect: "§", para: "¶", euro: "€", pound: "£", yen: "¥", cent: "¢",
  frac12: "½", frac14: "¼", frac34: "¾",
  Agrave: "À", Aacute: "Á", Acirc: "Â", Atilde: "Ã", Auml: "Ä", Aring: "Å", AElig: "Æ", Ccedil: "Ç",
  Egrave: "È", Eacute: "É", Ecirc: "Ê", Euml: "Ë", Igrave: "Ì", Iacute: "Í", Icirc: "Î", Iuml: "Ï",
  Ntilde: "Ñ", Ograve: "Ò", Oacute: "Ó", Ocirc: "Ô", Otilde: "Õ", Ouml: "Ö", Oslash: "Ø", OElig: "Œ",
  Ugrave: "Ù", Uacute: "Ú", Ucirc: "Û", Uuml: "Ü", Yacute: "Ý", Yuml: "Ÿ", Scaron: "Š",
  agrave: "à", aacute: "á", acirc: "â", atilde: "ã", auml: "ä", aring: "å", aelig: "æ", ccedil: "ç",
  egrave: "è", eacute: "é", ecirc: "ê", euml: "ë", igrave: "ì", iacute: "í", icirc: "î", iuml: "ï",
  ntilde: "ñ", ograve: "ò", oacute: "ó", ocirc: "ô", otilde: "õ", ouml: "ö", oslash: "ø", oelig: "œ",
  ugrave: "ù", uacute: "ú", ucirc: "û", uuml: "ü", yacute: "ý", yuml: "ÿ", szlig: "ß", scaron: "š",
};

// HTML5 maps numeric references in 0x80..0x9f through Windows-1252.
const WIN1252: Record<number, number> = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021,
  0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018,
  0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc,
  0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
};

/** Decodes HTML entities once in a single pass. Unknown or out-of-range references stay as written. */
export function decodeHtmlEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const raw = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      const code = WIN1252[raw] ?? raw;
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return m;
      return String.fromCodePoint(code);
    }
    return NAMED[e] ?? NAMED[e.toLowerCase()] ?? m;
  });
}

// An element styled `display: none`, by its opening tag. Wikimedia Commons writes a hidden copy of the author for
// machines beside the shown one (`Unknown author<span style="display: none;">Unknown author</span>`).
const HIDDEN = /<([a-z][a-z0-9]*)\b[^>]*\bstyle\s*=\s*(?:"[^"]*display\s*:\s*none[^"]*"|'[^']*display\s*:\s*none[^']*')[^>]*>/gi;

const VOID = new Set(["area", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

/** Drops each element a page hides with `display: none`, with all it holds, counting nested tags of the same name. */
function withoutHidden(html: string): string {
  let out = "";
  let from = 0;
  HIDDEN.lastIndex = 0;
  for (let m = HIDDEN.exec(html); m; m = HIDDEN.exec(html)) {
    out += html.slice(from, m.index);
    const tags = new RegExp(`<(/?)${m[1]}\\b[^>]*?(/?)>`, "gi");
    tags.lastIndex = m.index + m[0].length;
    let depth = m[0].endsWith("/>") || VOID.has(m[1]!.toLowerCase()) ? 0 : 1;
    let end = tags.lastIndex;
    for (let t = depth ? tags.exec(html) : null; t; t = tags.exec(html)) {
      if (t[1]) depth--;
      else if (!t[2]) depth++;
      end = tags.lastIndex;
      if (!depth) break;
    }
    // An element never closed hides the rest of the snippet, as a browser would.
    from = depth ? html.length : end;
    HIDDEN.lastIndex = from;
  }
  return out + html.slice(from);
}

/**
 * Turns an HTML snippet (such as Wikimedia Commons' Artist metadata) into plain single-line text: drops what the
 * snippet hides (`display: none`), strips HTML comments and tags without disturbing non-tag angle brackets like
 * `a < b > c`, then decodes HTML entities once.
 */
export function plainHtml(html = ""): string {
  if (!html) return "";
  const untagged = withoutHidden(html.replace(/<!--[\s\S]*?-->/g, " "))
    .replace(/<br\s*\/?>|<\/?(?:p|div|li|tr|td|th|dd|dt|h[1-6]|blockquote)\b[^>]*>/gi, " ")
    .replace(/<\/?[a-z][^>]*>/gi, "");
  return decodeHtmlEntities(untagged).replace(/[\s\u00a0]+/g, " ").trim();
}
