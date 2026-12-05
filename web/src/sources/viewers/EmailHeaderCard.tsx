import "./rich-viewers.css";
import { t } from "../../strings";

export interface EmailHeader { label: string; value: string }

/** Only a leading, blank-line-terminated header block is removed from the body. */
// eslint-disable-next-line react-refresh/only-export-components
export function parseEmailHeaders(text: string): { headers: EmailHeader[]; body: string } | null {
  const lines = text.split(/\r?\n/);
  const headers: EmailHeader[] = [];
  let current: EmailHeader | undefined;
  let i = /^From \S+ .+/.test(lines[0] ?? "") ? 1 : 0;
  for (; i < lines.length; i++) {
    const line = lines[i]!;
    if (line === "") break;
    if (/^[ \t]/.test(line) && current) { current.value += ` ${line.trim()}`; continue; }
    const match = /^([A-Za-z][\w-]*):[ \t]*(.*)$/.exec(line);
    if (!match) return null;
    current = { label: match[1]!, value: match[2]! };
    const label = /^(from|to|cc|date|subject)$/i.exec(current.label)?.[1];
    if (label) {
      current.label = label.toLowerCase() === "cc" ? "Cc" : label[0]!.toUpperCase() + label.slice(1).toLowerCase();
      headers.push(current);
    }
  }
  if (!headers.length || i === lines.length) return null;
  return { headers, body: lines.slice(i + 1).join(text.includes("\r\n") ? "\r\n" : "\n") };
}

export function EmailHeaderCard({ headers }: { headers: EmailHeader[] }) {
  if (!headers.length) return null;
  return <dl className="rsv-email" aria-label={t("sourceViewer.emailDetails")}>{headers.map((header, i) => <div key={i}><dt>{header.label}</dt><dd className={header.label === "Subject" ? "rsv-email-subject" : undefined}>{header.value}</dd></div>)}</dl>;
}

/** Who an email is from, as a person reads it: the name before the address, else the address. */
// eslint-disable-next-line react-refresh/only-export-components
export function senderName(headers: EmailHeader[]): string | undefined {
  const from = headers.find((h) => h.label === "From")?.value.trim();
  if (!from) return undefined;
  const name = /^"?([^"<]+?)"?\s*<[^>]+>$/.exec(from)?.[1]?.trim();
  return name || from.replace(/^<|>$/g, "");
}
