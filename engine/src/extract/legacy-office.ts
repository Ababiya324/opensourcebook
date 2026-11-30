/**
 * The older Word, PowerPoint and Excel files (.doc, .ppt, .xls, from before 2007): one compound file each (the
 * "structured storage" format, a small file system of sectors and streams), read here with no program and no key.
 *
 * - Word: the `WordDocument` stream's file information block points at the piece table in the table stream, which
 *   says where each run of the main text is and whether it is one byte or two per character. Only the main text is
 *   read (not headers, footnotes or comments); field codes are left out, their shown result kept.
 * - PowerPoint: the `PowerPoint Document` stream is a tree of records; each slide's text is in its text atoms. Slide
 *   masters and notes are left out.
 * - Excel: the `Workbook` stream's records (shared strings, labels, numbers) give each sheet's cells by row.
 *
 * A file this cannot read says what to do in plain words: save it in the newer format and add that. A file protected
 * with a password, of any kind, says so. Never throws.
 */

const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END_OF_CHAIN = 0xfffffffe;
const FREE = 0xffffffff;
/** No stream read here is larger than the file itself; this bounds a malformed chain. */
const MAX_STREAM_BYTES = 64 * 1024 * 1024;
const MAX_SHEETS = 10;
const MAX_ROWS_PER_SHEET = 500;

export type LegacyFormat = "doc" | "ppt" | "xls";

/** What reading an older Office file gave: its text, or a plain reason it gave none. */
export type LegacyReading =
  | { ok: true; format: LegacyFormat; text: string; counts: Record<string, string>; notes: string[]; gaps: string[] }
  | { ok: false; format?: LegacyFormat; plain: string; note: string };

/** True for a compound file (an older Office file, or a newer one protected with a password). */
export function hasCompoundMagic(data: Uint8Array): boolean {
  return data.length >= 512 && SIGNATURE.every((byte, i) => data[i] === byte);
}

const WORDS: Record<LegacyFormat, { kind: string; newer: string; app: string }> = {
  doc: { kind: "an older Word file (.doc)", newer: ".docx", app: "Word, Pages or LibreOffice" },
  ppt: { kind: "an older PowerPoint file (.ppt)", newer: ".pptx", app: "PowerPoint, Keynote or LibreOffice" },
  xls: { kind: "an older Excel file (.xls)", newer: ".xlsx", app: "Excel, Numbers or LibreOffice" },
};

/** Said when an older file's text could not be read: what to do, in plain words. */
export function saveAsNewer(format: LegacyFormat): string {
  const w = WORDS[format];
  return `This is ${w.kind}, and its text could not be read. Open it in ${w.app}, save it as ${w.newer}, and add that file.`;
}

/** Said for a file protected with a password. */
export const PASSWORD_PROTECTED = "This file is protected with a password, so it can't be read. Open it, save a copy without the password, and add that.";

/** Reads an older Office file; `hint` is what its name or type says it is, when the streams alone cannot tell. */
export function readLegacyOffice(data: Uint8Array, hint?: LegacyFormat): LegacyReading {
  let cfb: CompoundFile;
  try {
    cfb = openCompound(data);
  } catch (error) {
    return { ok: false, ...(hint ? { format: hint } : {}), plain: hint ? saveAsNewer(hint) : "This file could not be read. Save it in a newer format and add that.", note: `Compound file could not be opened: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (cfb.has("EncryptionInfo") || cfb.has("EncryptedPackage")) {
    return { ok: false, ...(hint ? { format: hint } : {}), plain: PASSWORD_PROTECTED, note: "The file is a password-protected Office document (an encrypted package)" };
  }
  const format: LegacyFormat | undefined = cfb.has("WordDocument") ? "doc" : cfb.has("PowerPoint Document") ? "ppt" : cfb.has("Workbook") || cfb.has("Book") ? "xls" : hint;
  if (!format) return { ok: false, plain: "This file could not be read. Save it in a newer format and add that.", note: "A compound file with no Word, PowerPoint or Excel stream" };
  try {
    const read = format === "doc" ? readDoc(cfb) : format === "ppt" ? readPpt(cfb) : readXls(cfb);
    if (read === "protected") return { ok: false, format, plain: PASSWORD_PROTECTED, note: `The ${format} file is encrypted` };
    if (!read || !read.text.trim()) return { ok: false, format, plain: saveAsNewer(format), note: `The ${format} file's streams held no readable text` };
    return { ok: true, format, ...read };
  } catch (error) {
    return { ok: false, format, plain: saveAsNewer(format), note: `The ${format} file could not be parsed: ${error instanceof Error ? error.message : String(error)}` };
  }
}

// ---------------------------------------------------------------------------
// The compound file: header, sector allocation table, directory, streams.
// ---------------------------------------------------------------------------

interface CompoundFile {
  has(name: string): boolean;
  stream(name: string): Uint8Array | undefined;
}

function openCompound(data: Uint8Array): CompoundFile {
  if (!hasCompoundMagic(data)) throw new Error("not a compound file");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const sectorShift = view.getUint16(0x1e, true);
  const miniShift = view.getUint16(0x20, true);
  if (sectorShift !== 9 && sectorShift !== 12) throw new Error(`sector shift ${sectorShift}`);
  const sectorSize = 1 << sectorShift;
  const miniSize = 1 << miniShift;
  const fatSectors = view.getUint32(0x2c, true);
  const firstDir = view.getUint32(0x30, true);
  const miniCutoff = view.getUint32(0x38, true) || 4096;
  const firstMiniFat = view.getUint32(0x3c, true);
  let difatSector = view.getUint32(0x44, true);
  const difatCount = view.getUint32(0x48, true);
  const sectorCount = Math.floor((data.length - sectorSize) / sectorSize) + 1;
  const sectorAt = (n: number) => {
    const start = (n + 1) * sectorSize;
    if (n < 0 || start >= data.length) throw new Error(`sector ${n} is outside the file`);
    return data.subarray(start, Math.min(start + sectorSize, data.length));
  };

  // Where the allocation table's own sectors are: 109 in the header, the rest in a chain of DIFAT sectors.
  const fatList: number[] = [];
  for (let i = 0; i < 109 && fatList.length < fatSectors; i++) {
    const n = view.getUint32(0x4c + i * 4, true);
    if (n === FREE || n === END_OF_CHAIN) break;
    fatList.push(n);
  }
  for (let hop = 0; hop < difatCount && fatList.length < fatSectors && difatSector !== END_OF_CHAIN && difatSector !== FREE; hop++) {
    const sector = sectorAt(difatSector);
    const sv = new DataView(sector.buffer, sector.byteOffset, sector.byteLength);
    const per = sectorSize / 4 - 1;
    for (let i = 0; i < per && fatList.length < fatSectors; i++) {
      const n = sv.getUint32(i * 4, true);
      if (n !== FREE && n !== END_OF_CHAIN) fatList.push(n);
    }
    difatSector = sv.getUint32(per * 4, true);
  }
  const fat = tableOf(fatList.map(sectorAt));

  const chain = (start: number, table: Uint32Array, limit: number): number[] => {
    const out: number[] = [];
    for (let n = start; n !== END_OF_CHAIN && n !== FREE; n = table[n] ?? END_OF_CHAIN) {
      if (n >= table.length || out.length > limit) throw new Error("a broken sector chain");
      out.push(n);
    }
    return out;
  };
  const readChain = (start: number, size: number): Uint8Array => {
    const sectors = chain(start, fat, sectorCount);
    const out = new Uint8Array(Math.min(size, sectors.length * sectorSize));
    let at = 0;
    for (const n of sectors) {
      if (at >= out.length) break;
      const part = sectorAt(n).subarray(0, out.length - at);
      out.set(part, at);
      at += part.length;
    }
    return out;
  };

  // The directory: 128-byte entries, read in order (the tree's shape is not needed to find a stream by its name).
  const dirBytes = readChain(firstDir, MAX_STREAM_BYTES);
  const dv = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
  const entries = new Map<string, { start: number; size: number }>();
  let root: { start: number; size: number } | undefined;
  for (let at = 0; at + 128 <= dirBytes.length; at += 128) {
    const type = dirBytes[at + 0x42];
    if (type !== 1 && type !== 2 && type !== 5) continue;
    const nameLength = Math.min(dv.getUint16(at + 0x40, true), 64);
    let name = "";
    for (let i = 0; i + 1 < nameLength - 1; i += 2) name += String.fromCharCode(dv.getUint16(at + i, true));
    const start = dv.getUint32(at + 0x74, true);
    const size = dv.getUint32(at + 0x78, true);
    if (type === 5) root = { start, size };
    else if (type === 2 && !entries.has(name)) entries.set(name, { start, size });
  }

  let miniStream: Uint8Array | undefined;
  let miniFat: Uint32Array | undefined;
  const mini = () => {
    if (!miniStream) {
      miniStream = root ? readChain(root.start, Math.min(root.size, MAX_STREAM_BYTES)) : new Uint8Array();
      miniFat = firstMiniFat === END_OF_CHAIN || firstMiniFat === FREE ? new Uint32Array() : tableOf(chain(firstMiniFat, fat, sectorCount).map(sectorAt));
    }
    return { stream: miniStream, table: miniFat! };
  };

  return {
    has: (name) => entries.has(name),
    stream: (name) => {
      const entry = entries.get(name);
      if (!entry) return undefined;
      const size = Math.min(entry.size, MAX_STREAM_BYTES);
      if (size >= miniCutoff) return readChain(entry.start, size);
      const { stream, table } = mini();
      const out = new Uint8Array(size);
      let at = 0;
      for (const n of chain(entry.start, table, stream.length / miniSize + 1)) {
        if (at >= size) break;
        const part = stream.subarray(n * miniSize, Math.min((n + 1) * miniSize, n * miniSize + size - at));
        out.set(part, at);
        at += part.length;
      }
      return out.subarray(0, at);
    },
  };
}

function tableOf(sectors: Uint8Array[]): Uint32Array {
  const total = sectors.reduce((sum, sector) => sum + Math.floor(sector.length / 4), 0);
  const table = new Uint32Array(total);
  let at = 0;
  for (const sector of sectors) {
    const v = new DataView(sector.buffer, sector.byteOffset, sector.byteLength);
    for (let i = 0; i + 4 <= sector.length; i += 4) table[at++] = v.getUint32(i, true);
  }
  return table;
}

type Read = { text: string; counts: Record<string, string>; notes: string[]; gaps: string[] } | undefined | "protected";

// ---------------------------------------------------------------------------
// Word: the piece table of the main text.
// ---------------------------------------------------------------------------

function readDoc(cfb: CompoundFile): Read {
  const word = cfb.stream("WordDocument");
  if (!word || word.length < 0x200) return undefined;
  const v = new DataView(word.buffer, word.byteOffset, word.byteLength);
  if (v.getUint16(0, true) !== 0xa5ec) return undefined;
  const flags = v.getUint16(0x0a, true);
  if (flags & 0x0100) return "protected";
  const table = cfb.stream(flags & 0x0200 ? "1Table" : "0Table");
  // The FIB's variable parts: its 16-bit words, its 32-bit words (ccpText is the fourth), then its fc/lcb pairs.
  let at = 32;
  const csw = v.getUint16(at, true);
  at += 2 + csw * 2;
  const cslw = v.getUint16(at, true);
  const lw = at + 2;
  const ccpText = v.getUint32(lw + 12, true);
  at = lw + cslw * 4;
  const cbRgFcLcb = v.getUint16(at, true);
  const rg = at + 2;
  if (cbRgFcLcb < 34) return undefined;
  const fcClx = v.getUint32(rg + 33 * 8, true);
  const lcbClx = v.getUint32(rg + 33 * 8 + 4, true);
  let raw: string | undefined;
  if (table && lcbClx > 0 && fcClx + lcbClx <= table.length) raw = pieceText(word, table.subarray(fcClx, fcClx + lcbClx), ccpText);
  if (raw === undefined) {
    // A file with no piece table keeps its text as one run of one-byte characters from fcMin.
    const fcMin = v.getUint32(0x18, true);
    const fcMac = v.getUint32(0x1c, true);
    if (fcMin >= fcMac || fcMac > word.length) return undefined;
    raw = latin(word.subarray(fcMin, Math.min(fcMac, fcMin + ccpText)));
  }
  const text = cleanWordText(raw);
  const paragraphs = text.split(/\n+/).filter((line) => line.trim()).length;
  return { text, counts: { paragraphCount: String(paragraphs) }, notes: ["Older Word file read from its piece table"], gaps: [] };
}

function pieceText(word: Uint8Array, clx: Uint8Array, limit: number): string | undefined {
  const v = new DataView(clx.buffer, clx.byteOffset, clx.byteLength);
  let at = 0;
  // Skip the property runs (clxt 1) to the piece table (clxt 2).
  while (at < clx.length && clx[at] === 0x01) at += 3 + v.getInt16(at + 1, true);
  if (clx[at] !== 0x02 || at + 5 > clx.length) return undefined;
  const lcb = v.getUint32(at + 1, true);
  const plc = at + 5;
  if (plc + lcb > clx.length || lcb < 4) return undefined;
  const pieces = Math.floor((lcb - 4) / 12);
  let out = "";
  for (let i = 0; i < pieces; i++) {
    const cpStart = v.getUint32(plc + i * 4, true);
    const cpEnd = v.getUint32(plc + (i + 1) * 4, true);
    if (cpStart >= limit) break;
    const count = Math.min(cpEnd, limit) - cpStart;
    if (count <= 0) continue;
    const fcValue = v.getUint32(plc + (pieces + 1) * 4 + i * 8 + 2, true);
    const compressed = (fcValue & 0x40000000) !== 0;
    const fc = fcValue & 0x3fffffff;
    if (compressed) {
      const start = fc / 2;
      if (start + count > word.length) return undefined;
      out += cp1252(word.subarray(start, start + count));
    } else {
      if (fc + count * 2 > word.length) return undefined;
      out += utf16(word.subarray(fc, fc + count * 2));
    }
  }
  return out;
}

/** Word's own marks turned into plain text: paragraphs, cells, page breaks; field codes out, their results kept. */
function cleanWordText(raw: string): string {
  let out = "";
  let depth = 0;
  const showing: boolean[] = [];
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    if (code === 0x13) {
      depth += 1;
      showing.push(false);
      continue;
    }
    if (code === 0x14) {
      if (depth > 0) showing[showing.length - 1] = true;
      continue;
    }
    if (code === 0x15) {
      if (depth > 0) {
        depth -= 1;
        showing.pop();
      }
      continue;
    }
    if (depth > 0 && !showing[showing.length - 1]) continue;
    if (code === 0x0d || code === 0x0b || code === 0x0c) out += "\n";
    else if (code === 0x07) out += "\t";
    else if (code === 0x1e) out += "-";
    else if (code === 0xa0 || code === 0x09) out += code === 0x09 ? "\t" : " ";
    else if (code < 0x20 || code === 0x1f) continue;
    else out += ch;
  }
  return out
    .split("\n")
    .map((line) => line.replace(/\t+$/, "").replace(/[ \t]+/g, (run) => (run.includes("\t") ? "\t" : " ")).trim())
    .filter((line, i, all) => line || (i > 0 && all[i - 1]))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------------------------------------------------------------------------
// PowerPoint: text atoms, slide by slide.
// ---------------------------------------------------------------------------

const PPT = {
  documentEncryption: 0x2f14,
  slide: 0x03ee,
  notes: 0x03f0,
  mainMaster: 0x03f8,
  slideListWithText: 0x0ff0,
  slidePersist: 0x03f3,
  textChars: 0x0fa0,
  textBytes: 0x0fa8,
};

function readPpt(cfb: CompoundFile): Read {
  const stream = cfb.stream("PowerPoint Document");
  if (!stream) return undefined;
  if (cfb.has("EncryptedSummary")) return "protected";
  const v = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
  const slides: string[][] = [];
  let current: string[] | undefined;
  const seen = new Set<string>();
  let encrypted = false;
  const walk = (start: number, end: number, skip: boolean, inList: number | undefined, depth: number) => {
    let at = start;
    while (at + 8 <= end) {
      const verInst = v.getUint16(at, true);
      const type = v.getUint16(at + 2, true);
      const length = v.getUint32(at + 4, true);
      const body = at + 8;
      const next = Math.min(body + length, end);
      if (type === PPT.documentEncryption) encrypted = true;
      if ((verInst & 0x0f) === 0x0f && depth < 32) {
        const instance = verInst >> 4;
        const hidden = skip || type === PPT.mainMaster || type === PPT.notes || (type === PPT.slideListWithText && instance !== 0);
        if (type === PPT.slide && !hidden) {
          current = [];
          slides.push(current);
        }
        walk(body, next, hidden, type === PPT.slideListWithText ? instance : inList, depth + 1);
      } else if (!skip) {
        if (type === PPT.slidePersist && inList === 0) {
          current = [];
          slides.push(current);
        } else if (type === PPT.textChars || type === PPT.textBytes) {
          const text = (type === PPT.textChars ? utf16(stream.subarray(body, next)) : latin(stream.subarray(body, next)))
            .replace(/[\r\v]/g, "\n")
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
            .join("\n");
          // A slide's text is kept twice in many files (the outline and the slide itself): once is enough.
          if (text && !seen.has(text)) {
            seen.add(text);
            if (!current) {
              current = [];
              slides.push(current);
            }
            current.push(text);
          }
        }
      }
      at = body + length;
    }
  };
  walk(0, stream.length, false, undefined, 0);
  if (encrypted) return "protected";
  const filled = slides.filter((slide) => slide.length > 0);
  return { text: filled.map((slide) => slide.join("\n")).join("\n\n"), counts: { slideCount: String(filled.length) }, notes: ["Older PowerPoint file read from its text records"], gaps: [] };
}

// ---------------------------------------------------------------------------
// Excel: the BIFF8 records of the workbook, sheet by sheet.
// ---------------------------------------------------------------------------

const XLS = {
  bof: 0x0809,
  eof: 0x000a,
  filePass: 0x002f,
  boundSheet: 0x0085,
  sst: 0x00fc,
  continue: 0x003c,
  labelSst: 0x00fd,
  label: 0x0204,
  number: 0x0203,
  rk: 0x027e,
  mulRk: 0x00bd,
  formula: 0x0006,
  string: 0x0207,
  boolErr: 0x0205,
};

interface XlsRecord {
  type: number;
  offset: number;
  data: Uint8Array;
  /** The CONTINUE records after it, each its own piece. */
  more: Uint8Array[];
}

function readXls(cfb: CompoundFile): Read {
  const stream = cfb.stream("Workbook") ?? cfb.stream("Book");
  if (!stream) return undefined;
  const records = xlsRecords(stream);
  if (records.some((record) => record.type === XLS.filePass)) return "protected";
  const sheetNames = new Map<number, string>();
  let shared: string[] = [];
  for (const record of records) {
    if (record.type === XLS.boundSheet && record.data.length >= 8) {
      const v = new DataView(record.data.buffer, record.data.byteOffset, record.data.byteLength);
      const kind = record.data[5];
      if (kind === 0) sheetNames.set(v.getUint32(0, true), shortString(record.data, 6));
    } else if (record.type === XLS.sst) {
      shared = sharedStrings(record);
    }
  }
  const sheets: Array<{ name?: string; rows: Map<number, Map<number, string>> }> = [];
  let sheet: (typeof sheets)[number] | undefined;
  let pendingFormula: { row: number; col: number } | undefined;
  let first = true;
  const put = (row: number, col: number, value: string) => {
    if (!sheet || !value.trim()) return;
    let cells = sheet.rows.get(row);
    if (!cells) sheet.rows.set(row, (cells = new Map()));
    cells.set(col, value.trim());
  };
  for (const record of records) {
    const d = record.data;
    const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
    if (record.type === XLS.bof) {
      if (first) {
        first = false; // The workbook's own globals.
        continue;
      }
      const name = sheetNames.get(record.offset);
      // Only worksheets are kept: a chart or a macro sheet has a BOF too, but no name in the list of worksheets.
      sheet = name !== undefined || sheetNames.size === 0 ? { ...(name ? { name } : {}), rows: new Map() } : undefined;
      if (sheet) sheets.push(sheet);
      continue;
    }
    if (record.type === XLS.eof) {
      sheet = undefined;
      continue;
    }
    if (!sheet || d.length < 6) continue;
    const row = v.getUint16(0, true);
    const col = v.getUint16(2, true);
    if (record.type === XLS.labelSst && d.length >= 10) put(row, col, shared[v.getUint32(6, true)] ?? "");
    else if (record.type === XLS.label && d.length >= 9) put(row, col, unicodeString(d, 6, 2).text);
    else if (record.type === XLS.number && d.length >= 14) put(row, col, numberText(v.getFloat64(6, true)));
    else if (record.type === XLS.rk && d.length >= 10) put(row, col, numberText(rkValue(v.getUint32(6, true))));
    else if (record.type === XLS.mulRk && d.length >= 6) {
      const count = Math.floor((d.length - 6) / 6);
      for (let i = 0; i < count; i++) put(row, col + i, numberText(rkValue(v.getUint32(4 + i * 6 + 2, true))));
    } else if (record.type === XLS.boolErr && d.length >= 8) {
      if (d[7] === 0) put(row, col, d[6] ? "TRUE" : "FALSE");
    } else if (record.type === XLS.formula && d.length >= 14) {
      if (v.getUint16(12, true) === 0xffff) {
        if (d[6] === 0) pendingFormula = { row, col };
        else if (d[6] === 1) put(row, col, d[8] ? "TRUE" : "FALSE");
      } else put(row, col, numberText(v.getFloat64(6, true)));
    } else if (record.type === XLS.string && pendingFormula) {
      put(pendingFormula.row, pendingFormula.col, unicodeString(d, 0, 2).text);
      pendingFormula = undefined;
    }
  }
  const gaps: string[] = [];
  const sections: string[] = [];
  for (const one of sheets.slice(0, MAX_SHEETS)) {
    const rowNumbers = [...one.rows.keys()].sort((a, b) => a - b);
    if (rowNumbers.length > MAX_ROWS_PER_SHEET && !gaps.includes(`Only the first ${MAX_ROWS_PER_SHEET} rows of each sheet were read.`)) gaps.push(`Only the first ${MAX_ROWS_PER_SHEET} rows of each sheet were read.`);
    const lines = rowNumbers.slice(0, MAX_ROWS_PER_SHEET).map((r) => {
      const cells = one.rows.get(r)!;
      const last = Math.max(...cells.keys());
      return Array.from({ length: last + 1 }, (_, c) => cells.get(c) ?? "").join("\t");
    });
    if (lines.length === 0) continue;
    const body = lines.join("\n");
    sections.push(one.name ? `Sheet: ${one.name}\n${body}` : body);
  }
  if (sheets.length > MAX_SHEETS) gaps.push(`Only the first ${MAX_SHEETS} sheets of this file were read.`);
  return { text: sections.join("\n\n"), counts: { sheetCount: String(Math.min(sheets.length, MAX_SHEETS)) }, notes: ["Older Excel file read from its workbook records"], gaps };
}

function xlsRecords(stream: Uint8Array): XlsRecord[] {
  const v = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
  const out: XlsRecord[] = [];
  let at = 0;
  while (at + 4 <= stream.length) {
    const type = v.getUint16(at, true);
    const length = v.getUint16(at + 2, true);
    const data = stream.subarray(at + 4, Math.min(at + 4 + length, stream.length));
    if (type === XLS.continue && out.length > 0) out[out.length - 1]!.more.push(data);
    else out.push({ type, offset: at, data, more: [] });
    at += 4 + length;
  }
  return out;
}

/** The shared strings, read across the CONTINUE records a long table is split into. */
function sharedStrings(record: XlsRecord): string[] {
  const pieces = [record.data, ...record.more];
  let piece = 0;
  let at = 8; // cstTotal, cstUnique
  const total = new DataView(record.data.buffer, record.data.byteOffset, record.data.byteLength).getUint32(4, true);
  const out: string[] = [];
  const byte = (): number => {
    while (piece < pieces.length && at >= pieces[piece]!.length) {
      piece += 1;
      at = 0;
    }
    if (piece >= pieces.length) throw new Error("end of strings");
    return pieces[piece]![at++]!;
  };
  const u16 = () => byte() | (byte() << 8);
  const u32 = () => (byte() | (byte() << 8) | (byte() << 16) | (byte() << 24)) >>> 0;
  try {
    for (let i = 0; i < total && i < 1_000_000; i++) {
      const count = u16();
      const flags = byte();
      let high = (flags & 0x01) !== 0;
      const runs = flags & 0x08 ? u16() : 0;
      const ext = flags & 0x04 ? u32() : 0;
      let text = "";
      for (let c = 0; c < count; c++) {
        // A string's characters may go on in the next CONTINUE record, which opens with its own one-byte flags.
        if (piece < pieces.length && at >= pieces[piece]!.length && piece + 1 < pieces.length) {
          piece += 1;
          at = 0;
          high = (byte() & 0x01) !== 0;
        }
        text += String.fromCharCode(high ? u16() : byte());
      }
      for (let r = 0; r < runs * 4; r++) byte();
      for (let e = 0; e < ext; e++) byte();
      out.push(text);
    }
  } catch {
    // What was read before a broken record is kept.
  }
  return out;
}

function shortString(data: Uint8Array, at: number): string {
  const count = data[at] ?? 0;
  const high = (data[at + 1] ?? 0) & 0x01;
  return high ? utf16(data.subarray(at + 2, at + 2 + count * 2)) : latin(data.subarray(at + 2, at + 2 + count));
}

function unicodeString(data: Uint8Array, at: number, countBytes: 1 | 2): { text: string } {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const count = countBytes === 2 ? v.getUint16(at, true) : data[at]!;
  const flags = data[at + countBytes] ?? 0;
  const start = at + countBytes + 1;
  return { text: flags & 0x01 ? utf16(data.subarray(start, start + count * 2)) : latin(data.subarray(start, start + count)) };
}

function rkValue(rk: number): number {
  const scaled = (rk & 0x01) !== 0;
  let value: number;
  if (rk & 0x02) value = rk >> 2;
  else {
    const buffer = new DataView(new ArrayBuffer(8));
    buffer.setUint32(4, rk & 0xfffffffc, true);
    value = buffer.getFloat64(0, true);
  }
  return scaled ? value / 100 : value;
}

function numberText(value: number): string {
  if (!Number.isFinite(value)) return "";
  return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(15)));
}

// ---------------------------------------------------------------------------
// Text encodings.
// ---------------------------------------------------------------------------

function utf16(bytes: Uint8Array): string {
  return new TextDecoder("utf-16le").decode(bytes.length % 2 ? bytes.subarray(0, bytes.length - 1) : bytes);
}

function latin(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += String.fromCharCode(byte);
  return out;
}

/** Windows-1252, as Word's one-byte pieces are, with its own characters for 0x80-0x9F. */
const CP1252_HIGH = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";
function cp1252(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += byte >= 0x80 && byte <= 0x9f ? CP1252_HIGH[byte - 0x80]! : String.fromCharCode(byte);
  return out;
}
