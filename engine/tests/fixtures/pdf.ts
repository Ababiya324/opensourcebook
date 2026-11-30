/** A small, byte-accurate PDF with one text page per entry and an optional title, for tests that read a real PDF. */
export function textPdf(pages: string[], info: { title?: string } = {}): Uint8Array {
  const encoder = new TextEncoder();
  const escape = (value: string) => value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const pageIds = pages.map((_, index) => 3 + index * 2);
  const fontId = 3 + pages.length * 2;
  const infoId = info.title ? fontId + 1 : undefined;
  const bodies: string[] = [];
  bodies[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  bodies[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  pages.forEach((text, index) => {
    const id = pageIds[index];
    bodies[id] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${id + 1} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`;
    const lines: string[] = [];
    for (let i = 0; i < text.length; i += 70) lines.push(text.slice(i, i + 70));
    const stream = `BT /F1 10 Tf 12 TL 72 750 Td ${lines.map((line) => `(${escape(line)}) Tj T*`).join(" ")} ET`;
    bodies[id + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  bodies[fontId] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  if (infoId) bodies[infoId] = `<< /Title (${escape(info.title!)}) >>`;
  const count = infoId ?? fontId;
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id <= count; id++) {
    offsets.push(encoder.encode(out).length);
    out += `${id} 0 obj\n${bodies[id]}\nendobj\n`;
  }
  const xref = encoder.encode(out).length;
  out += `xref\n0 ${count + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${count + 1} /Root 1 0 R${infoId ? ` /Info ${infoId} 0 R` : ""} >>\nstartxref\n${xref}\n%%EOF`;
  return encoder.encode(out);
}
