/**
 * Byte-accurate fixture files built in the test, so the real readers run end to end on real formats: ZIP archives
 * (Office files, EPUB books), compound files (the older Word, PowerPoint and Excel files) and the records inside an
 * older Excel or PowerPoint file.
 */
// ZIP archives: stored entries by default, raw deflate when asked.

export interface FixtureEntry {
  name: string;
  data: Uint8Array;
  /** Compress with raw DEFLATE (ZIP method 8) instead of storing. */
  deflate?: boolean;
  /** Override the compression method byte; the payload is then written as-is. */
  methodOverride?: number;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let value = n;
    for (let k = 0; k < 8; k++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[n] = value;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(
    await new Response(new Blob([toArrayBuffer(data)]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer(),
  );
}

export async function buildZip(entries: FixtureEntry[]): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const stored = entry.deflate ? await deflateRaw(entry.data) : entry.data;
    const crc = crc32(entry.data);
    const method = entry.methodOverride ?? (entry.deflate ? 8 : 0);

    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true); // version needed
    localView.setUint16(6, 0, true); // flags
    localView.setUint16(8, method, true);
    localView.setUint16(10, 0, true); // mod time
    localView.setUint16(12, 0, true); // mod date
    localView.setUint32(14, crc, true);
    localView.setUint32(18, stored.length, true);
    localView.setUint32(22, entry.data.length, true);
    localView.setUint16(26, name.length, true);
    localView.setUint16(28, 0, true); // extra length
    local.set(name, 30);
    chunks.push(local, stored);

    const header = new Uint8Array(46 + name.length);
    const headerView = new DataView(header.buffer);
    headerView.setUint32(0, 0x02014b50, true);
    headerView.setUint16(4, 20, true); // version made by
    headerView.setUint16(6, 20, true); // version needed
    headerView.setUint16(8, 0, true); // flags
    headerView.setUint16(10, method, true);
    headerView.setUint16(12, 0, true);
    headerView.setUint16(14, 0, true);
    headerView.setUint32(16, crc, true);
    headerView.setUint32(20, stored.length, true);
    headerView.setUint32(24, entry.data.length, true);
    headerView.setUint16(28, name.length, true);
    headerView.setUint16(30, 0, true); // extra length
    headerView.setUint16(32, 0, true); // comment length
    headerView.setUint16(34, 0, true); // disk number
    headerView.setUint16(36, 0, true); // internal attributes
    headerView.setUint32(38, 0, true); // external attributes
    headerView.setUint32(42, offset, true);
    header.set(name, 46);
    central.push(header);

    offset += local.length + stored.length;
  }
  const centralOffset = offset;
  const centralSize = central.reduce((sum, chunk) => sum + chunk.length, 0);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, entries.length, true); // entries on this disk
  eocdView.setUint16(10, entries.length, true); // entries total
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, centralOffset, true);
  const bytes = new Uint8Array(centralOffset + centralSize + eocd.length);
  let cursor = 0;
  for (const chunk of [...chunks, ...central, eocd]) {
    bytes.set(chunk, cursor);
    cursor += chunk.length;
  }
  return bytes;
}


export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

// Compound files: 512-byte sectors, every stream in the main allocation table (padded to the 4096-byte mini-stream
// cutoff), one directory entry each under the root.

const FREE = 0xffffffff;
const END = 0xfffffffe;
const FAT_SECTOR = 0xfffffffd;

export function buildCompound(streams: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const padded = streams.map((stream) => {
    const data = new Uint8Array(Math.max(stream.data.length, 4096));
    data.set(stream.data);
    return { name: stream.name, data };
  });
  const streamSectors = padded.map((stream) => Math.ceil(stream.data.length / 512));
  const dirSectors = Math.ceil(((padded.length + 1) * 128) / 512);
  const dataSectors = dirSectors + streamSectors.reduce((a, b) => a + b, 0);
  let fatSectors = 1;
  while (fatSectors * 128 < fatSectors + dataSectors) fatSectors += 1;
  const total = fatSectors + dataSectors;
  const fat = new Uint32Array(fatSectors * 128).fill(FREE);
  for (let i = 0; i < fatSectors; i++) fat[i] = FAT_SECTOR;
  const chain = (start: number, count: number) => {
    for (let i = 0; i < count; i++) fat[start + i] = i === count - 1 ? END : start + i + 1;
  };
  const firstDir = fatSectors;
  chain(firstDir, dirSectors);
  let next = firstDir + dirSectors;
  const starts = streamSectors.map((count) => {
    const start = next;
    chain(start, count);
    next += count;
    return start;
  });

  const out = new Uint8Array(512 * (total + 1));
  const view = new DataView(out.buffer);
  [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].forEach((byte, i) => (out[i] = byte));
  view.setUint16(0x18, 0x3e, true);
  view.setUint16(0x1a, 3, true);
  view.setUint16(0x1c, 0xfffe, true);
  view.setUint16(0x1e, 9, true);
  view.setUint16(0x20, 6, true);
  view.setUint32(0x2c, fatSectors, true);
  view.setUint32(0x30, firstDir, true);
  view.setUint32(0x38, 4096, true);
  view.setUint32(0x3c, END, true);
  view.setUint32(0x44, END, true);
  for (let i = 0; i < 109; i++) view.setUint32(0x4c + i * 4, i < fatSectors ? i : FREE, true);
  const sector = (n: number) => 512 * (n + 1);
  for (let i = 0; i < fat.length; i++) view.setUint32(sector(0) + i * 4, fat[i]!, true);

  const entry = (index: number, name: string, type: number, start: number, size: number, child: number, right: number) => {
    const at = sector(firstDir) + index * 128;
    for (let i = 0; i < name.length; i++) view.setUint16(at + i * 2, name.charCodeAt(i), true);
    view.setUint16(at + 0x40, (name.length + 1) * 2, true);
    out[at + 0x42] = type;
    out[at + 0x43] = 1;
    view.setUint32(at + 0x44, FREE, true);
    view.setUint32(at + 0x48, right, true);
    view.setUint32(at + 0x4c, child, true);
    view.setUint32(at + 0x74, start, true);
    view.setUint32(at + 0x78, size, true);
  };
  entry(0, "Root Entry", 5, END, 0, padded.length ? 1 : FREE, FREE);
  padded.forEach((stream, i) => {
    entry(i + 1, stream.name, 2, starts[i]!, stream.data.length, FREE, i + 2 <= padded.length ? i + 2 : FREE);
    out.set(stream.data, sector(starts[i]!));
  });
  return out;
}

// Older Excel files: BIFF8 records of a workbook stream.

function record(type: number, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + data.length);
  const view = new DataView(out.buffer);
  view.setUint16(0, type, true);
  view.setUint16(2, data.length, true);
  out.set(data, 4);
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function bytesOf(build: (view: DataView) => void, length: number): Uint8Array {
  const out = new Uint8Array(length);
  build(new DataView(out.buffer));
  return out;
}

const latin1 = (text: string) => Uint8Array.from(text, (ch) => ch.charCodeAt(0));
const utf16le = (text: string) => {
  const out = new Uint8Array(text.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i), true);
  return out;
};

export type XlsCell = string | number;

/**
 * A workbook stream with one worksheet per entry: its rows of cells, strings through the shared string table (split
 * across a CONTINUE record when `splitStrings`), whole numbers as RK values and others as NUMBER records.
 */
export function buildXlsWorkbook(sheets: Array<{ name: string; rows: XlsCell[][] }>, options: { splitStrings?: boolean; password?: boolean } = {}): Uint8Array {
  const strings: string[] = [];
  const index = (text: string) => {
    const at = strings.indexOf(text);
    if (at >= 0) return at;
    strings.push(text);
    return strings.length - 1;
  };
  const sheetBodies = sheets.map((sheet) => {
    const cells: Uint8Array[] = [];
    sheet.rows.forEach((row, r) =>
      row.forEach((cell, c) => {
        if (typeof cell === "string") cells.push(record(0x00fd, bytesOf((v) => { v.setUint16(0, r, true); v.setUint16(2, c, true); v.setUint32(6, index(cell), true); }, 10)));
        else if (Number.isInteger(cell) && Math.abs(cell) < 2 ** 29) cells.push(record(0x027e, bytesOf((v) => { v.setUint16(0, r, true); v.setUint16(2, c, true); v.setUint32(6, ((cell << 2) | 0x02) >>> 0, true); }, 10)));
        else cells.push(record(0x0203, bytesOf((v) => { v.setUint16(0, r, true); v.setUint16(2, c, true); v.setFloat64(6, cell, true); }, 14)));
      }),
    );
    return concat([record(0x0809, bytesOf((v) => { v.setUint16(0, 0x0600, true); v.setUint16(2, 0x0010, true); }, 16)), ...cells, record(0x000a, new Uint8Array())]);
  });
  const sstStrings = strings.map((text) => concat([bytesOf((v) => v.setUint16(0, text.length, true), 2), new Uint8Array([0]), latin1(text)]));
  const sstHead = bytesOf((v) => { v.setUint32(0, strings.length, true); v.setUint32(4, strings.length, true); }, 8);
  let sst: Uint8Array[];
  if (options.splitStrings && sstStrings.length > 0) {
    // The last string's characters go on in a CONTINUE record, which opens with its own flags byte.
    const last = sstStrings[sstStrings.length - 1]!;
    const cut = 3 + Math.floor((last.length - 3) / 2);
    sst = [record(0x00fc, concat([sstHead, ...sstStrings.slice(0, -1), last.subarray(0, cut)])), record(0x003c, concat([new Uint8Array([0]), last.subarray(cut)]))];
  } else sst = [record(0x00fc, concat([sstHead, ...sstStrings]))];
  const boundSheet = (name: string, offset: number) => record(0x0085, concat([bytesOf((v) => v.setUint32(0, offset, true), 6), new Uint8Array([name.length, 0]), latin1(name)]));
  const globalsFor = (offsets: number[]) =>
    concat([
      record(0x0809, bytesOf((v) => { v.setUint16(0, 0x0600, true); v.setUint16(2, 0x0005, true); }, 16)),
      ...(options.password ? [record(0x002f, new Uint8Array(54))] : []),
      ...sheets.map((sheet, i) => boundSheet(sheet.name, offsets[i] ?? 0)),
      ...sst,
      record(0x000a, new Uint8Array()),
    ]);
  const size = globalsFor(sheets.map(() => 0)).length;
  const offsets: number[] = [];
  let at = size;
  for (const body of sheetBodies) {
    offsets.push(at);
    at += body.length;
  }
  return concat([globalsFor(offsets), ...sheetBodies]);
}

// Older PowerPoint files: the record tree of the "PowerPoint Document" stream.

function pptRecord(type: number, body: Uint8Array, options: { container?: boolean; instance?: number } = {}): Uint8Array {
  const out = new Uint8Array(8 + body.length);
  const view = new DataView(out.buffer);
  view.setUint16(0, ((options.instance ?? 0) << 4) | (options.container ? 0x0f : 0), true);
  view.setUint16(2, type, true);
  view.setUint32(4, body.length, true);
  out.set(body, 8);
  return out;
}

/**
 * A PowerPoint document stream: the slides' text in the outline list (one persist atom per slide, then its text,
 * two bytes a character for the first line and one for the rest), a slide master whose placeholder text is not the
 * deck's, and each slide's own container repeating its title, as real files do.
 */
export function buildPptDocument(slides: string[][]): Uint8Array {
  const list = concat(
    slides.flatMap((lines) => [
      pptRecord(0x03f3, new Uint8Array(20)),
      pptRecord(0x0f9f, new Uint8Array(4)),
      pptRecord(0x0fa0, utf16le(lines[0] ?? "")),
      ...lines.slice(1).map((line) => pptRecord(0x0fa8, latin1(line))),
    ]),
  );
  const master = pptRecord(0x03f8, pptRecord(0x0fa0, utf16le("Click to edit Master title style")), { container: true });
  const slideContainers = slides.map((lines) => pptRecord(0x03ee, pptRecord(0x0fa0, utf16le(lines[0] ?? "")), { container: true }));
  const document = pptRecord(0x03e8, concat([pptRecord(0x0ff0, list, { container: true, instance: 0 }), master]), { container: true });
  return concat([document, ...slideContainers]);
}
