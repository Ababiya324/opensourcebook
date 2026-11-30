import { DOMParser } from "linkedom";
import { readZip } from "./zip";
import { PAGE_BREAK } from "../../types/source";

export async function readOpenDocument(bytes: ArrayBuffer, format: string): Promise<string> {
  const files = await readZip(bytes);
  const content = files.find((file) => file.name === "content.xml");
  if (!content) throw new Error("This OpenDocument file has no content.xml.");
  const xml = new TextDecoder().decode(content.bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || !/<office:document-content\b/.test(xml) || !/<\/office:document-content>\s*$/.test(xml)) throw new Error("Invalid OpenDocument XML.");
  const document = new DOMParser().parseFromString(xml, "text/xml") as unknown as Document;
  const all = (tag: string) => Array.from(document.getElementsByTagName(tag));
  function inline(node: Node, depth = 0): string {
    if (depth > 128) throw new Error("OpenDocument nesting is too deep.");
    if (node.nodeType === 3) return node.textContent ?? "";
    const el = node as Element;
    if (el.tagName === "text:s") return " ".repeat(Math.min(1000, Math.max(1, Number(el.getAttribute("text:c")) || 1)));
    if (el.tagName === "text:tab") return "\t";
    if (el.tagName === "text:line-break") return "\n";
    return Array.from(node.childNodes).map((child) => inline(child, depth + 1)).join("");
  }
  function paragraphs(el: Element): string {
    return Array.from(el.querySelectorAll("*")).filter((child) => child.tagName === "text:p" || child.tagName === "text:h").map((child) => `${child.tagName === "text:h" ? "# " : ""}${inline(child)}`).join("\n\n");
  }
  let text: string;
  if (format === "odp") text = all("draw:page").map((page, i) => `Slide ${i + 1}\n${paragraphs(page)}`).join(PAGE_BREAK);
  else if (format === "ods") {
    let cells = 0;
    text = all("table:table").map((sheet) => {
      const rows: string[] = [];
      for (const row of Array.from(sheet.getElementsByTagName("table:table-row"))) {
        const values: string[] = [];
        for (const cell of Array.from(row.children)) {
          if (!["table:table-cell", "table:covered-table-cell"].includes(cell.tagName)) continue;
          const value = paragraphs(cell) || cell.getAttribute("office:value") || cell.getAttribute("office:string-value") || cell.getAttribute("office:date-value") || cell.getAttribute("office:boolean-value") || "";
          const repeat = Number(cell.getAttribute("table:number-columns-repeated") ?? 1);
          if (!Number.isInteger(repeat) || repeat < 1 || repeat > 10000 || (cells += repeat) > 100000) throw new Error("OpenDocument cell limit exceeded.");
          values.push(...Array<string>(repeat).fill(value));
        }
        const repeat = Number(row.getAttribute("table:number-rows-repeated") ?? 1);
        if (!Number.isInteger(repeat) || repeat < 1 || repeat > 10000 || rows.length + repeat > 10000 || (cells += values.length * (repeat - 1)) > 100000) throw new Error("OpenDocument row limit exceeded.");
        rows.push(...Array<string>(repeat).fill(values.join("\t")));
      }
      return `Sheet: ${sheet.getAttribute("table:name") ?? ""}\n${rows.join("\n")}`;
    }).join("\n\n");
  } else text = paragraphs(document.documentElement);
  if (!text.trim()) throw new Error("No readable OpenDocument text was found.");
  return text.trim();
}
