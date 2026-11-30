interface FixtureEntry {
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

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
