// Synthetic photo files built byte by byte for structure tests. They are not pictures of any plant
// and their image data does not decode.
import { crc32 } from "../../src/photo-sanitize.js";

const latin = (text) => Buffer.from(text, "latin1");

export function segment(marker, data) {
  const body = Buffer.from(data);
  return Buffer.concat([Buffer.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff]), body]);
}

const frame = (width, height) => segment(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0]);
export const SCAN = Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]);

/** `extra` segments go between the JFIF header and the tables; `trailer` follows the end marker. */
export function jpeg({ width = 64, height = 48, extra = [], trailer = Buffer.alloc(0), scan = SCAN } = {}) {
  return new Uint8Array(Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, Buffer.concat([latin("JFIF\0"), Buffer.from([1, 1, 0, 0, 1, 0, 1, 0, 0])])),
    ...extra,
    segment(0xdb, Buffer.alloc(65, 1)),
    frame(width, height),
    segment(0xda, [1, 1, 0, 0, 63, 0]),
    scan,
    Buffer.from([0xff, 0xd9]),
    trailer,
  ]));
}

export const exifSegment = (text) => segment(0xe1, latin(`Exif\0\0${text}`));
export const commentSegment = (text) => segment(0xfe, latin(text));

export function pngChunk(type, data = Buffer.alloc(0)) {
  const body = Buffer.concat([latin(type), Buffer.from(data)]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(body.length - 4, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

export function png({ width = 64, height = 48, extra = [], trailer = Buffer.alloc(0) } = {}) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return new Uint8Array(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header), ...extra, pngChunk("IDAT", Buffer.from([1, 2, 3, 4])), pngChunk("IEND"), trailer,
  ]));
}

export function webpChunk(type, data) {
  const head = Buffer.alloc(8);
  head.write(type, 0, "latin1");
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, Buffer.from(data), Buffer.alloc(data.length % 2)]);
}

export function webp({ width = 64, height = 48, flags = 0x0c, extra = [], trailer = Buffer.alloc(0) } = {}) {
  const canvas = Buffer.alloc(10);
  canvas[0] = flags;
  canvas.writeUIntLE(width - 1, 4, 3);
  canvas.writeUIntLE(height - 1, 7, 3);
  const frameData = Buffer.alloc(11);
  frameData.set([0, 0, 0, 0x9d, 0x01, 0x2a], 0);
  frameData.writeUInt16LE(width, 6);
  frameData.writeUInt16LE(height, 8);
  const body = Buffer.concat([latin("WEBP"), webpChunk("VP8X", canvas), webpChunk("VP8 ", frameData), ...extra]);
  const head = Buffer.alloc(8);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(body.length, 4);
  return new Uint8Array(Buffer.concat([head, body, trailer]));
}
