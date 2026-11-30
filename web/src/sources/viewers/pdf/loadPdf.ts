import type * as Pdfjs from "pdfjs-dist";

/** pdf.js, as the PDF viewer uses it: the library, loaded the first time a PDF is opened, never with the app. */
export type PdfLib = typeof Pdfjs;

/**
 * Where the files pdf.js reads besides itself are served (vite.config.ts
 * puts them there): the character maps of PDFs whose fonts name glyphs by
 * them (`cmaps/`), and the decoders of scanned images (`wasm/`, their
 * JavaScript builds, since the app's policy runs no WebAssembly).
 */
export const PDF_FILES = "/pdfjs/";

let loading: Promise<PdfLib> | undefined;

/** pdf.js with its worker, loaded once; its worker is a file of the app's own, as the app's policy allows. */
export function loadPdfjs(): Promise<PdfLib> {
  loading ??= Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]).then(
    ([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    },
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

/** Opens a PDF by its address, with the files above. */
export function openPdf(lib: PdfLib, url: string) {
  return lib.getDocument({
    url,
    cMapUrl: `${PDF_FILES}cmaps/`,
    cMapPacked: true,
    wasmUrl: `${PDF_FILES}wasm/`,
    useWasm: false,
    disableWorkerRendering: true,
    enableXfa: false,
  });
}
