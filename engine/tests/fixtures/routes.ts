import type { FetchLike } from "../../src/types";

type Answer = Response | ((url: URL, init?: RequestInit) => Response | Promise<Response>);

/**
 * A fetch that answers from a table, with no network: an address matches its own key, or a key ending in `*` that
 * it starts with. Anything else is a 404. Every address asked for is kept in `asked`, in order.
 */
export function routedFetch(routes: Record<string, Answer>): FetchLike & { asked: string[] } {
  const asked: string[] = [];
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const href = input instanceof Request ? input.url : String(input);
    asked.push(href);
    const answer = routes[href] ?? Object.entries(routes).find(([key]) => key.endsWith("*") && href.startsWith(key.slice(0, -1)))?.[1];
    if (!answer) return new Response("missing", { status: 404 });
    return typeof answer === "function" ? answer(new URL(href), init) : answer.clone();
  };
  return Object.assign(fetchImpl, { asked });
}

export function jsonAnswer(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export function bytesAnswer(bytes: Uint8Array, contentType: string): Response {
  return new Response(bytes.slice(), { status: 200, headers: { "content-type": contentType, "content-length": String(bytes.byteLength) } });
}

export function textAnswer(text: string, contentType: string): Response {
  return new Response(text, { status: 200, headers: { "content-type": contentType } });
}

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
