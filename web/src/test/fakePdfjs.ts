/**
 * A stand-in for pdf.js, for tests only (jsdom draws no canvas and runs no
 * worker). It opens any address as a PDF whose pages say `pages`, and
 * remembers the addresses it was asked to open. Tests use it through
 * `vi.mock("…/sources/viewers/pdf/loadPdf", …)`.
 */
import type { PdfLib } from "../sources/viewers/pdf/loadPdf";

export const fakePdf = {
  /** The words on each page, as pieces of text; a page with none is a scan. */
  pages: [] as Array<Array<{ str: string; hasEOL?: boolean }>>,
  /** The addresses asked for. */
  opened: [] as string[],
  /** Whether the next PDF asked for is not one. */
  broken: false,
  reset(pages = 5) {
    this.pages = Array.from({ length: pages }, (_, i) => [{ str: `Page ${i + 1} says something.` }]);
    this.opened = [];
    this.broken = false;
  },
};
fakePdf.reset();

class FakeTextLayer {
  textDivs: HTMLElement[] = [];
  private items: Array<{ str?: string }>;
  private container: HTMLElement;
  constructor({ textContentSource, container }: { textContentSource: { items: Array<{ str?: string }> }; container: HTMLElement }) {
    this.items = textContentSource.items;
    this.container = container;
  }
  async render() {
    for (const item of this.items) {
      if (item.str === undefined) continue;
      const span = document.createElement("span");
      span.textContent = item.str;
      this.textDivs.push(span);
      this.container.append(span);
    }
  }
  cancel() {}
}

function page(n: number) {
  return {
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
    render: () => ({ promise: Promise.resolve(), cancel() {} }),
    getTextContent: async () => ({ items: fakePdf.pages[n - 1] ?? [] }),
  };
}

export const fakePdfjs = {
  getDocument: ({ url }: { url: string }) => {
    fakePdf.opened.push(url);
    if (fakePdf.broken) return { promise: Promise.reject(new Error("Invalid PDF structure.")), destroy: async () => {} };
    const pdf = { numPages: fakePdf.pages.length, getPage: async (n: number) => page(n) };
    return { promise: Promise.resolve(pdf), destroy: async () => {} };
  },
  TextLayer: FakeTextLayer,
} as unknown as PdfLib;
