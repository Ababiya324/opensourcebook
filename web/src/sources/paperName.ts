/**
 * A paper typed by its name rather than an address: a DOI (`10.1038/…`, `doi:…`), an arXiv id (`arXiv:1706.03762`,
 * `1706.03762`) or a Zotero item link (`zotero://select/…`). It is sent as typed; the engine reads it as the address
 * it names, and says so when it is not one.
 */
export function paperName(value: string): string | undefined {
  const raw = value.trim();
  if (/^(doi:\s*)?10\.\d{4,9}\/\S+$/i.test(raw)) return raw;
  if (/^arxiv:\s*\S+$/i.test(raw) || /^\d{4}\.\d{4,5}(v\d+)?$/.test(raw)) return raw;
  if (/^zotero:\/\/select\/\S+$/i.test(raw)) return raw;
  return undefined;
}
