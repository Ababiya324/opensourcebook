import { inflateRawSync } from "node:zlib";

/** Bounded in-memory ZIP reader. No entry is ever written to the filesystem. */
export const ZIP_LIMITS = { entries: 512, entryBytes: 25 * 1024 * 1024, totalBytes: 64 * 1024 * 1024 };
export interface ArchiveFile { name: string; bytes: ArrayBuffer }

/** A member name that stays inside the archive: no absolute path, drive, backslash, control character, `.` or `..`. */
export function safeArchivePath(name: string): boolean {
  return !!name && !/[\\\u0000-\u001f\u007f:]/.test(name) && !name.startsWith("/") && !name.split("/").some((part) => part === ".." || part === ".");
}

export async function readZip(buffer: ArrayBuffer, limits = ZIP_LIMITS): Promise<ArchiveFile[]> {
  const data = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const fail = (): never => { throw new Error("Invalid or unsafe Zip archive."); };
  if (data.length > limits.totalBytes) fail();
  let end = data.length - 22;
  for (; end >= Math.max(0, data.length - 65557); end--) {
    if (view.getUint32(end, true) === 0x06054b50 && end + 22 + view.getUint16(end + 20, true) === data.length) break;
  }
  if (end < Math.max(0, data.length - 65557)) fail();
  if (view.getUint16(end + 4, true) || view.getUint16(end + 6, true)) fail();
  const count = view.getUint16(end + 10, true);
  if (count > limits.entries || view.getUint16(end + 8, true) !== count) fail();
  let pos = view.getUint32(end + 16, true);
  const centralEnd = pos + view.getUint32(end + 12, true);
  if (centralEnd !== end) fail();
  const entries: Array<{ name: string; start: number; size: number; compressed: number; method: number; crc: number }> = [];
  const names = new Set<string>();
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (pos + 46 > end || view.getUint32(pos, true) !== 0x02014b50) fail();
    const flags = view.getUint16(pos + 8, true);
    const method = view.getUint16(pos + 10, true);
    const compressed = view.getUint32(pos + 20, true);
    const size = view.getUint32(pos + 24, true);
    const nameLength = view.getUint16(pos + 28, true);
    const next = pos + 46 + nameLength + view.getUint16(pos + 30, true) + view.getUint16(pos + 32, true);
    if (next > end) fail();
    const name = new TextDecoder().decode(data.subarray(pos + 46, pos + 46 + nameLength));
    const local = view.getUint32(pos + 42, true);
    const mode = view.getUint32(pos + 38, true) >>> 16;
    total += size;
    if (!safeArchivePath(name) || names.has(name) || (mode & 0xf000) === 0xa000 || flags & 1 || ![0, 8].includes(method) || size > limits.entryBytes || total > limits.totalBytes || view.getUint16(pos + 34, true)) fail();
    names.add(name);
    if (local + 30 > view.getUint32(end + 16, true) || view.getUint32(local, true) !== 0x04034b50) fail();
    const localNameLength = view.getUint16(local + 26, true);
    const localName = new TextDecoder().decode(data.subarray(local + 30, local + 30 + localNameLength));
    const start = local + 30 + localNameLength + view.getUint16(local + 28, true);
    if (localName !== name || view.getUint16(local + 8, true) !== method || view.getUint16(local + 6, true) !== flags || start + compressed > view.getUint32(end + 16, true)) fail();
    entries.push({ name, start, size, compressed, method, crc: view.getUint32(pos + 16, true) });
    pos = next;
  }
  if (pos !== centralEnd) fail();
  const files: ArchiveFile[] = [];
  for (const entry of entries) {
    const compressed = data.slice(entry.start, entry.start + entry.compressed);
    let bytes: Uint8Array;
    if (entry.method === 0) bytes = compressed;
    else {
      const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.length;
          if (size > entry.size || size > limits.entryBytes) { await reader.cancel(); fail(); }
          chunks.push(part.value);
        }
      } finally { reader.releaseLock(); }
      bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    }
    if (bytes.length !== entry.size || crc32(bytes) !== entry.crc) fail();
    if (!entry.name.endsWith("/")) files.push({ name: entry.name, bytes: bytes.slice().buffer as ArrayBuffer });
  }
  return files;
}

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** A notes or chat export is read whole before anything is saved, with its own bounds (`registry.ts`). */
export const EXPORT_ZIP_LIMITS = { entries: 2000, entryBytes: 25 * 1024 * 1024, totalBytes: 100 * 1024 * 1024 };
export class ExportError extends Error {}
/** Read central sizes (including exports using data descriptors), with bounds before every allocation. */
export function readExportZip(data: Uint8Array): Array<{ name: string; bytes: Uint8Array }> {
  const bad = (): never => { throw new ExportError("This ZIP is damaged, encrypted, unsafe, or too large to import."); };
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50 && i + 22 + view.getUint16(i + 20, true) === data.length) { end = i; break; }
  }
  if (end < 0) return bad();
  const count = view.getUint16(end + 10, true);
  if (view.getUint32(end + 4, true) !== 0 || view.getUint16(end + 8, true) !== count || count > EXPORT_ZIP_LIMITS.entries) return bad();
  const centralEnd = view.getUint32(end + 16, true) + view.getUint32(end + 12, true);
  if (centralEnd !== end) return bad();
  let offset = view.getUint32(end + 16, true), total = 0;
  const result: Array<{ name: string; bytes: Uint8Array }> = [];
  const names = new Set<string>();
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) return bad();
    const flags = view.getUint16(offset + 8, true), method = view.getUint16(offset + 10, true);
    const crc = view.getUint32(offset + 16, true), compressed = view.getUint32(offset + 20, true), size = view.getUint32(offset + 24, true);
    const n = view.getUint16(offset + 28, true), extra = view.getUint16(offset + 30, true), comment = view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    if (offset + 46 + n + extra + comment > end || flags & 1 || ![0, 8].includes(method) || size > EXPORT_ZIP_LIMITS.entryBytes || (total += size) > EXPORT_ZIP_LIMITS.totalBytes) return bad();
    const name = new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(offset + 46, offset + 46 + n));
    if (!safeArchivePath(name) || names.has(name) || (view.getUint32(offset + 38, true) >>> 16 & 0xf000) === 0xa000) return bad();
    names.add(name);
    if (local + 30 > view.getUint32(end + 16, true) || view.getUint32(local, true) !== 0x04034b50 || view.getUint16(local + 8, true) !== method || view.getUint16(local + 6, true) !== flags) return bad();
    const ln = view.getUint16(local + 26, true), le = view.getUint16(local + 28, true);
    const start = local + 30 + ln + le;
    if (start + compressed > view.getUint32(end + 16, true) || new TextDecoder().decode(data.subarray(local + 30, local + 30 + ln)) !== name) return bad();
    let bytes: Uint8Array;
    try { bytes = method === 0 ? new Uint8Array(data.subarray(start, start + compressed)) : new Uint8Array(inflateRawSync(data.subarray(start, start + compressed), { maxOutputLength: Math.max(1, size) })); } catch { return bad(); }
    if (bytes.length !== size || crc32(bytes) !== crc) return bad();
    if (!name.endsWith("/")) result.push({ name, bytes });
    offset += 46 + n + extra + comment;
  }
  if (offset !== centralEnd) return bad();
  return result;
}
