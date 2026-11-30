/**
 * A minimal ZIP reader shared by the readers of zipped files: Word, PowerPoint
 * and Excel files (`office.ts`), EPUB books (`epub.ts`) and downloaded code
 * archives (`readers/github.ts`). Store and raw-deflate entries only; zip-bomb
 * guards on the entry count and each entry's inflated size.
 */
/** Zip-bomb guards: absurd member counts or inflated entry sizes are rejected. */
export const MAX_ZIP_ENTRIES = 4_096;
const MAX_ENTRY_BYTES = 64 * 1024 * 1024;
const ZIP_LOCAL_HEADER = 0x04034b50;
const ZIP_CENTRAL_HEADER = 0x02014b50;
const ZIP_EOCD = 0x06054b50;
/** EOCD is 22 bytes plus up to 64KB of trailing comment. */
const EOCD_MIN_BYTES = 22;
const EOCD_SCAN_BYTES = 65_535 + EOCD_MIN_BYTES;

export interface ZipEntry {
  name: string;
  /** 0 = stored, 8 = raw deflate. */
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

/** A truncated archive cannot be read (its central directory lives at the end), so oversize bodies are rejected, not sliced. */
export async function readBodyWithCap(response: Response, maxBytes: number): Promise<Uint8Array | undefined> {
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    return buffer.byteLength <= maxBytes ? new Uint8Array(buffer) : undefined;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return undefined;
    }
    chunks.push(value);
  }
  const data = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return data;
}

export function hasZipMagic(data: Uint8Array): boolean {
  // A non-empty archive always opens with a PK\x03\x04 local file header.
  return data.length >= 4 && data[0] === 0x50 && data[1] === 0x4b && data[2] === 3 && data[3] === 4;
}

// ---------------------------------------------------------------------------
// Minimal ZIP reader: central directory walk + store/deflate-raw inflation.
// Office files and downloaded archives always carry a central directory, so
// local-header streaming is never needed. CRCs are trusted, not verified.
// ---------------------------------------------------------------------------

export interface ZipReader {
  data: Uint8Array;
  entries: ZipEntry[];
}

/** The archive's entries, or undefined when it is not a whole ZIP archive. */
export function openZip(data: Uint8Array): ZipReader | undefined {
  if (!hasZipMagic(data)) return undefined;
  const entries = readCentralDirectory(data);
  return entries ? { data, entries } : undefined;
}

/** An entry's bytes by its name, or undefined when it is not there or cannot be read. */
export async function readZipBytes(zip: ZipReader, name: string): Promise<Uint8Array | undefined> {
  const entry = zip.entries.find((candidate) => candidate.name === name);
  return entry ? inflateEntry(zip.data, entry) : undefined;
}

export function readCentralDirectory(data: Uint8Array, maxEntries = MAX_ZIP_ENTRIES): ZipEntry[] | undefined {
  if (data.length < EOCD_MIN_BYTES) return undefined;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let eocd = -1;
  const scanStart = Math.max(0, data.length - EOCD_SCAN_BYTES);
  for (let i = data.length - EOCD_MIN_BYTES; i >= scanStart; i--) {
    if (view.getUint32(i, true) === ZIP_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return undefined;
  const count = view.getUint16(eocd + 10, true);
  if (count > maxEntries) return undefined;
  let offset = view.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];
  const decoder = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (offset + 46 > data.length || view.getUint32(offset, true) !== ZIP_CENTRAL_HEADER) return undefined;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);
    if (offset + 46 + nameLength > data.length) return undefined;
    const name = decoder.decode(data.subarray(offset + 46, offset + 46 + nameLength));
    entries.push({ name, method, compressedSize, uncompressedSize, localHeaderOffset });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

export async function inflateEntry(data: Uint8Array, entry: ZipEntry): Promise<Uint8Array | undefined> {
  if (entry.uncompressedSize > MAX_ENTRY_BYTES) return undefined;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const offset = entry.localHeaderOffset;
  if (offset + 30 > data.length || view.getUint32(offset, true) !== ZIP_LOCAL_HEADER) return undefined;
  // Local name/extra lengths can differ from the central directory's, so the
  // data start must come from the local header while sizes come from central.
  const nameLength = view.getUint16(offset + 26, true);
  const extraLength = view.getUint16(offset + 28, true);
  const start = offset + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (end > data.length) return undefined;
  const raw = data.subarray(start, end);
  if (entry.method === 0) return new Uint8Array(raw);
  if (entry.method === 8) {
    try {
      // ZIP deflate is raw DEFLATE, without the two-byte zlib wrapper.
      return new Uint8Array(
        await new Response(new Blob([raw.slice()]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer(),
      );
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** One entry's bytes decoded as UTF-8 text. */
export async function readZipText(zip: ZipReader, name: string): Promise<string | undefined> {
  const entry = zip.entries.find((candidate) => candidate.name === name);
  if (!entry) return undefined;
  return decodeEntry(zip, entry);
}

export async function decodeEntry(zip: ZipReader, entry: ZipEntry): Promise<string | undefined> {
  const bytes = await inflateEntry(zip.data, entry);
  if (!bytes) return undefined;
  return new TextDecoder().decode(bytes);
}
