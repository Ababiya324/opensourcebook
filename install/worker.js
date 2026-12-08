// Sends www.opensourcebook.app and plain http to https://opensourcebook.app with a 301,
// keeping the path and query. Every other request is the folder site/ as it is, except:
//
// - A page that has a Markdown twin answers in Markdown when the request prefers it
//   (Accept: text/markdown over text/html), and in HTML otherwise, with Vary: Accept on both.
//   The home page's twin is llms.txt; /about, /contact and /privacy have their .md beside them.
// - A path that is not there answers 404 with a short Markdown body when Markdown is preferred,
//   saying where to look instead. Browsers still get the 404 they got before.
// - A video answers a range request (Range: bytes=a-b) with just that part: browsers
//   ask for videos in parts, Safari will not play one that answers with the whole file,
//   and the asset store always sends whole files.
import { MARKDOWN, MARKDOWN_TWINS, NOT_FOUND_MARKDOWN, prefersMarkdown } from "./markdown.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname === "www.opensourcebook.app" ||
      (url.hostname === "opensourcebook.app" && url.protocol === "http:")) {
      url.protocol = "https:";
      url.hostname = "opensourcebook.app";
      return Response.redirect(url.toString(), 301);
    }
    const markdown = prefersMarkdown(request.headers.get("Accept"));
    const twin = MARKDOWN_TWINS[url.pathname];
    if (twin) {
      if (!markdown) return varied(await env.ASSETS.fetch(request));
      const answer = await env.ASSETS.fetch(new Request(new URL(twin, url), { method: request.method, headers: request.headers }));
      if (answer.status !== 200) return varied(answer);
      const headers = new Headers(answer.headers);
      headers.set("Content-Type", MARKDOWN);
      headers.append("Vary", "Accept");
      return new Response(answer.body, { status: 200, headers });
    }
    const response = await env.ASSETS.fetch(request);
    if (response.status === 404 && markdown) {
      const headers = new Headers({ "Content-Type": MARKDOWN, "Vary": "Accept", "Cache-Control": "no-store" });
      return new Response(request.method === "HEAD" ? null : NOT_FOUND_MARKDOWN, { status: 404, headers });
    }
    if (response.status === 404) return varied(response);
    if (!url.pathname.endsWith(".mp4") || response.status !== 200) return response;
    return inParts(request, response);
  },
};

/** The response with Vary: Accept added, since the same address answers differently by Accept. */
function varied(response) {
  const headers = new Headers(response.headers);
  headers.append("Vary", "Accept");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function inParts(request, response) {
  const headers = new Headers(response.headers);
  headers.set("Accept-Ranges", "bytes");
  const range = /^bytes=(\d*)-(\d*)$/.exec((request.headers.get("Range") ?? "").trim());
  if (request.method !== "GET" || !range || (range[1] === "" && range[2] === "")) {
    return new Response(response.body, { status: 200, headers });
  }
  const body = await response.arrayBuffer();
  const size = body.byteLength;
  let start;
  let end;
  if (range[1] === "") {
    start = Math.max(0, size - Number(range[2]));
    end = size - 1;
  } else {
    start = Number(range[1]);
    end = range[2] === "" ? size - 1 : Math.min(Number(range[2]), size - 1);
  }
  if (start >= size || start > end) {
    headers.set("Content-Range", `bytes */${size}`);
    headers.delete("Content-Length");
    return new Response(null, { status: 416, headers });
  }
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  headers.set("Content-Length", String(end - start + 1));
  return new Response(body.slice(start, end + 1), { status: 206, headers });
}
