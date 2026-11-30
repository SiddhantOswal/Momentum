// Checks the structure of a JPEG, PNG or WebP file and rebuilds it from the parts needed to show
// the picture, so location, camera details, comments and anything appended to the file are left
// behind. Pixels are not decoded: a well-formed file with damaged image data still passes.

export const MAX_PHOTO_SIDE_PX = 8192;
// Segments or chunks in one file. An 8 MiB PNG written in 8 KiB data chunks has about 1,000; a file
// built from millions of empty ones would hold the process for seconds before anything is charged.
export const MAX_PHOTO_PARTS = 4096;

const ascii = (bytes, from, to) => String.fromCharCode(...bytes.subarray(from, to));
const startsWith = (bytes, text) => bytes.byteLength >= text.length && ascii(bytes, 0, text.length) === text;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Recognises JPEG, PNG and WebP by their first bytes; anything else is refused. */
export function identifyPhotoMimeType(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 12) return undefined;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (PNG_SIGNATURE.every((value, index) => bytes[index] === value)) return "image/png";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "image/webp";
  return undefined;
}

class Refused extends Error {
  constructor(reason = "structure") {
    super(reason);
    this.reason = reason;
  }
}
const check = (condition, reason) => { if (!condition) throw new Refused(reason); };

function partCounter() {
  let parts = 0;
  return () => check((parts += 1) <= MAX_PHOTO_PARTS);
}

function checkSize(width, height) {
  check(width > 0 && height > 0);
  check(width <= MAX_PHOTO_SIDE_PX && height <= MAX_PHOTO_SIDE_PX, "dimensions");
  return { width, height };
}

const SOI = 0xd8, EOI = 0xd9, SOS = 0xda, APP0 = 0xe0, APP2 = 0xe2, APP14 = 0xee, COM = 0xfe;
// Quantisation, Huffman and arithmetic tables, restart interval and line count.
const JPEG_TABLES = new Set([0xdb, 0xc4, 0xcc, 0xdd, 0xdc]);
const isFrameHeader = (marker) => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

function jpegSegment(marker, data) {
  const length = data.byteLength + 2;
  return Buffer.concat([Buffer.from([0xff, marker, length >> 8, length & 0xff]), data]);
}

/** The segment to keep for one marker, or null to drop it. */
function keptJpegSegment(marker, data) {
  // A JFIF header may carry its own thumbnail, which can show what the main picture no longer does.
  if (marker === APP0) {
    return startsWith(data, "JFIF\0") && data.byteLength >= 14
      ? jpegSegment(marker, Buffer.concat([data.subarray(0, 12), Buffer.alloc(2)])) : null;
  }
  if (marker === APP2) return startsWith(data, "ICC_PROFILE\0") ? jpegSegment(marker, data) : null;
  if (marker === APP14) return startsWith(data, "Adobe") && data.byteLength === 12 ? jpegSegment(marker, data) : null;
  if ((marker >= APP0 && marker <= 0xef) || marker === COM) return null;
  check(JPEG_TABLES.has(marker) || isFrameHeader(marker) || marker === SOS);
  return jpegSegment(marker, data);
}

// Compressed data runs to the next marker. FF00 is a literal byte and FFD0 to FFD7 are restart markers.
function endOfScan(bytes, from) {
  for (let i = from; i < bytes.byteLength - 1; i += 1) {
    const next = bytes[i + 1];
    if (bytes[i] === 0xff && next !== 0x00 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) return i;
  }
  throw new Refused();
}

function sanitizeJpeg(bytes) {
  const parts = [Buffer.from([0xff, SOI])];
  let size;
  let scanned = false;
  let at = 2;
  const count = partCounter();
  for (;;) {
    count();
    check(bytes[at] === 0xff);
    while (bytes[at] === 0xff) at += 1;
    const marker = bytes[at];
    at += 1;
    if (marker === EOI) break;
    check(at + 2 <= bytes.byteLength);
    const length = bytes.readUInt16BE(at);
    check(length >= 2 && at + length <= bytes.byteLength);
    const data = bytes.subarray(at + 2, at + length);
    at += length;
    if (isFrameHeader(marker)) {
      check(!size && data.byteLength >= 6 && data.byteLength === 6 + 3 * data[5]);
      size = checkSize(data.readUInt16BE(3), data.readUInt16BE(1));
    }
    const kept = keptJpegSegment(marker, data);
    if (kept) parts.push(kept);
    if (marker === SOS) {
      check(size);
      const end = endOfScan(bytes, at);
      parts.push(bytes.subarray(at, end));
      at = end;
      scanned = true;
    }
  }
  check(scanned);
  parts.push(Buffer.from([0xff, EOI]));
  return { bytes: Buffer.concat(parts), ...size };
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const PNG_KEPT = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "cHRM", "gAMA", "iCCP", "sBIT", "sRGB", "cICP", "pHYs"]);

function sanitizePng(bytes) {
  const parts = [bytes.subarray(0, 8)];
  let size;
  let data = false;
  let at = 8;
  const count = partCounter();
  for (;;) {
    count();
    check(at + 12 <= bytes.byteLength);
    const length = bytes.readUInt32BE(at);
    const end = at + 12 + length;
    check(end <= bytes.byteLength);
    const type = ascii(bytes, at + 4, at + 8);
    check(/^[A-Za-z]{4}$/.test(type) && crc32(bytes.subarray(at + 4, end - 4)) === bytes.readUInt32BE(end - 4));
    check((type === "IHDR") === (at === 8));
    if (type === "IHDR") {
      check(length === 13);
      size = checkSize(bytes.readUInt32BE(at + 8), bytes.readUInt32BE(at + 12));
    }
    // An upper-case first letter marks a chunk a decoder cannot do without.
    check(PNG_KEPT.has(type) || type[0] !== type[0].toUpperCase());
    if (PNG_KEPT.has(type)) parts.push(bytes.subarray(at, end));
    data ||= type === "IDAT";
    at = end;
    if (type === "IEND") {
      check(length === 0 && data);
      return { bytes: Buffer.concat(parts), ...size };
    }
  }
}

const WEBP_KEPT = new Set(["VP8X", "VP8 ", "VP8L", "ALPH", "ICCP"]);
const VP8X_EXIF_AND_XMP = 0x08 | 0x04;

function webpImageSize(type, data) {
  if (type === "VP8 ") {
    check(data.byteLength >= 10 && data[3] === 0x9d && data[4] === 0x01 && data[5] === 0x2a);
    return checkSize(data.readUInt16LE(6) & 0x3fff, data.readUInt16LE(8) & 0x3fff);
  }
  check(data.byteLength >= 5 && data[0] === 0x2f);
  const bits = data.readUInt32LE(1);
  return checkSize((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
}

function sanitizeWebp(bytes) {
  const end = 8 + bytes.readUInt32LE(4);
  check(end <= bytes.byteLength);
  const parts = [];
  let canvas;
  let image;
  let at = 12;
  const count = partCounter();
  while (at < end) {
    count();
    check(at + 8 <= end);
    const type = ascii(bytes, at, at + 4);
    const length = bytes.readUInt32LE(at + 4);
    const next = at + 8 + length + (length % 2);
    check(next <= end);
    const data = bytes.subarray(at + 8, at + 8 + length);
    // A photo is a still picture; frames of an animation could carry chunks of their own.
    check(type !== "ANIM" && type !== "ANMF", "unsupported");
    if (type === "VP8X") {
      check(at === 12 && length === 10);
      canvas = checkSize(data.readUIntLE(4, 3) + 1, data.readUIntLE(7, 3) + 1);
    }
    if (type === "VP8 " || type === "VP8L") {
      check(!image);
      image = webpImageSize(type, data);
    }
    if (WEBP_KEPT.has(type)) {
      const chunk = Buffer.alloc(next - at);
      bytes.copy(chunk, 0, at, at + 8 + length);
      if (type === "VP8X") chunk[8] &= ~VP8X_EXIF_AND_XMP;
      parts.push(chunk);
    }
    at = next;
  }
  check(image);
  const body = Buffer.concat(parts);
  const header = Buffer.from("RIFF\0\0\0\0WEBP", "latin1");
  header.writeUInt32LE(body.byteLength + 4, 4);
  return { bytes: Buffer.concat([header, body]), ...(canvas ?? image) };
}

const SANITIZERS = { "image/jpeg": sanitizeJpeg, "image/png": sanitizePng, "image/webp": sanitizeWebp };

/**
 * Returns `{ ok: true, bytes, contentType, width, height }` with new bytes, or
 * `{ ok: false, reason }` where reason is "unsupported", "structure" or "dimensions".
 */
export function sanitizePhoto(input) {
  const contentType = identifyPhotoMimeType(input);
  if (!contentType) return { ok: false, reason: "unsupported" };
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  try {
    const result = SANITIZERS[contentType](bytes);
    return { ok: true, contentType, ...result, bytes: new Uint8Array(result.bytes) };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, reason: error.reason };
    throw error;
  }
}
