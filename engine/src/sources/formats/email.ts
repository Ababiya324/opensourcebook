import { parseHTML } from "linkedom";
import type { ArchiveFile } from "./zip";

function decodeBytes(raw: string, encoding: string, charset = "utf-8"): string {
  let bytes: Uint8Array;
  if (/base64/i.test(encoding)) bytes = Uint8Array.from(atob(raw.replace(/\s/g, "")), (c) => c.charCodeAt(0));
  else if (/quoted-printable/i.test(encoding)) bytes = Uint8Array.from(raw.replace(/=\r?\n/g, "").replace(/=([\da-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))), (c) => c.charCodeAt(0));
  else return raw;
  try { return new TextDecoder(charset).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}
function words(value: string): string {
  return value.replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_, charset: string, encoding: string, body: string) => decodeBytes(encoding.toLowerCase() === "q" ? body.replace(/_/g, " ") : body, encoding.toLowerCase() === "q" ? "quoted-printable" : "base64", charset));
}
export function htmlText(raw: string): string {
  const { document } = parseHTML(`<html><body>${raw}</body></html>`);
  for (const node of Array.from(document.querySelectorAll("script,style,head"))) node.remove();
  for (const node of Array.from(document.querySelectorAll("br,p,div,li,tr,h1,h2,h3"))) node.appendChild(document.createTextNode("\n"));
  return document.body.textContent?.replace(/[ \t]+/g, " ").replace(/\n\s*\n/g, "\n").trim() ?? "";
}
interface Mail { text: string; attachments: ArchiveFile[] }
export function readEmail(raw: string): Mail {
  const attachments: ArchiveFile[] = [];
  let parts = 0;
  function part(input: string, depth: number): string {
    if (depth > 20 || ++parts > 512) throw new Error("This email has too many parts.");
    const split = /\r?\n\r?\n/.exec(input);
    if (!split) throw new Error("This email has no header/body separator.");
    const headers = new Map<string, string>();
    for (const line of input.slice(0, split.index).replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
      const match = /^([^:]+):\s*(.*)$/.exec(line);
      if (match) headers.set(match[1].toLowerCase(), match[2]);
    }
    const body = input.slice(split.index + split[0].length);
    const type = headers.get("content-type") ?? "text/plain";
    const boundary = /boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(type);
    let text: string;
    if (/^multipart\//i.test(type)) {
      if (!boundary) throw new Error("This email is missing its multipart boundary.");
      const marker = `--${boundary[1] ?? boundary[2]}`;
      const chunks: string[] = [];
      let open: string[] | undefined;
      let closed = false;
      for (const line of body.split(/\r?\n/)) {
        if (line.trimEnd() === marker || line.trimEnd() === `${marker}--`) {
          if (open) chunks.push(part(open.join("\n"), depth + 1));
          open = [];
          if (line.trimEnd() === `${marker}--`) { closed = true; break; }
        } else open?.push(line);
      }
      if (!closed) throw new Error("This email has an incomplete multipart body.");
      text = /^multipart\/alternative/i.test(type) ? chunks.find((chunk) => chunk.trim()) ?? "" : chunks.filter(Boolean).join("\n\n");
    } else {
      const disposition = headers.get("content-disposition") ?? "";
      const name = /(?:filename|name)\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(`${disposition};${type}`);
      if (/attachment/i.test(disposition) || name) {
        const encoding = headers.get("content-transfer-encoding") ?? "";
        const decoded = /base64/i.test(encoding) ? atob(body.replace(/\s/g, "")) : body.replace(/=\r?\n/g, "").replace(/=([\da-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
        attachments.push({ name: words(name?.[1] ?? name?.[2] ?? `attachment-${attachments.length + 1}.bin`), bytes: Uint8Array.from(decoded, (c) => c.charCodeAt(0)).buffer });
        text = "";
      } else if (/^text\/(plain|html)\b/i.test(type)) {
        text = decodeBytes(body, headers.get("content-transfer-encoding") ?? "", /charset\s*=\s*"?([^;"\s]+)/i.exec(type)?.[1]);
        if (/^text\/html/i.test(type)) text = htmlText(text);
      } else text = "";
    }
    if (depth === 0) {
      const heading = ["from", "to", "date", "subject"].flatMap((key) => headers.has(key) ? [`${key[0].toUpperCase()}${key.slice(1)}: ${words(headers.get(key)!)}`] : []);
      if (!heading.length) throw new Error("No email headers were found.");
      text = `${heading.join("\n")}\n\n${text}`;
    }
    return text.trim();
  }
  return { text: part(raw, 0), attachments };
}
export function splitMbox(raw: string): string[] {
  const messages = raw.replace(/\r\n/g, "\n").split(/^From [^\n]*\n/gm).filter((message) => message.trim());
  if (!messages.length || messages.length > 512) throw new Error("This mailbox is empty or has too many messages.");
  return messages.map((message) => message.replace(/^>From /gm, "From "));
}
