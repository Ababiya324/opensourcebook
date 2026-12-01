// Sends www.opensourcebook.app and plain http to https://opensourcebook.app with a 301,
// keeping the path and query. Every other request is the folder site/ as it is, except
// that a video answers a range request (Range: bytes=a-b) with just that part: browsers
// ask for videos in parts, Safari will not play one that answers with the whole file,
// and the asset store always sends whole files.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname === "www.opensourcebook.app" ||
      (url.hostname === "opensourcebook.app" && url.protocol === "http:")) {
      url.protocol = "https:";
      url.hostname = "opensourcebook.app";
      return Response.redirect(url.toString(), 301);
    }
    const response = await env.ASSETS.fetch(request);
    if (!url.pathname.endsWith(".mp4") || response.status !== 200) return response;
    return inParts(request, response);
  },
};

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
