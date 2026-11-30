import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MAX_PHOTO_PARTS, MAX_PHOTO_SIDE_PX, sanitizePhoto } from "../src/photo-sanitize.js";
import { commentSegment, exifSegment, jpeg, png, pngChunk, SCAN, segment, webp, webpChunk } from "./fixtures/photos.js";

const has = (bytes, text) => Buffer.from(bytes).includes(Buffer.from(text, "latin1"));
const SECRET = "GPS 18.5204N 73.8567E";

test("a JPEG loses EXIF, XMP, IPTC, comments, other APP segments and trailing bytes", () => {
  const input = jpeg({
    extra: [exifSegment(SECRET), segment(0xe1, Buffer.from("http://ns.adobe.com/xap/1.0/\0xmp-note")),
      segment(0xed, Buffer.from("Photoshop 3.0\0iptc-note")), segment(0xe4, Buffer.from("vendor-note")), commentSegment("comment-note")],
    trailer: Buffer.from("appended-note"),
  });
  const result = sanitizePhoto(input);
  assert.equal(result.ok, true);
  assert.deepEqual([result.contentType, result.width, result.height], ["image/jpeg", 64, 48]);
  for (const text of [SECRET, "xmp-note", "iptc-note", "vendor-note", "comment-note", "appended-note"]) assert.equal(has(result.bytes, text), false, text);
  assert.deepEqual(result.bytes, jpeg(), "only the dropped parts differ");
  assert.equal(Buffer.from(result.bytes).includes(SCAN), true);
});

test("a JPEG keeps its colour profile and Adobe marker, and loses a JFIF thumbnail", () => {
  const icc = segment(0xe2, Buffer.from("ICC_PROFILE\0\x01\x01profile-bytes", "latin1"));
  const adobe = segment(0xee, Buffer.from("Adobe\0\x64\0\0\0\0\x01", "latin1"));
  const thumbnail = segment(0xe0, Buffer.concat([Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\x01\x01", "latin1"), Buffer.from("abc")]));
  const result = sanitizePhoto(jpeg({ extra: [icc, adobe, thumbnail, segment(0xe0, Buffer.from("JFXX\0\x10jfxx-thumb", "latin1")), segment(0xe2, Buffer.from("MPF\0mpf-note"))] }));
  assert.equal(result.ok, true);
  assert.equal(Buffer.from(result.bytes).includes(icc), true);
  assert.equal(Buffer.from(result.bytes).includes(adobe), true);
  for (const text of ["abc", "jfxx-thumb", "mpf-note"]) assert.equal(has(result.bytes, text), false, text);
});

test("a JPEG written by a real encoder passes and stays the same when cleaned twice", () => {
  const file = new Uint8Array(readFileSync(new URL("./fixtures/synthetic_POs/PO5_ClientB_scanned.jpg", import.meta.url)));
  const once = sanitizePhoto(file);
  assert.equal(once.ok, true);
  assert.deepEqual(sanitizePhoto(once.bytes).bytes, once.bytes);
});

test("a PNG loses EXIF, text, time, unknown chunks and trailing bytes", () => {
  const input = png({
    extra: [pngChunk("eXIf", Buffer.from(SECRET)), pngChunk("tEXt", Buffer.from("text-note")), pngChunk("iTXt", Buffer.from("itxt-note")),
      pngChunk("zTXt", Buffer.from("ztxt-note")), pngChunk("tIME", Buffer.alloc(7, 9)), pngChunk("prVt", Buffer.from("private-note"))],
    trailer: Buffer.from("appended-note"),
  });
  const result = sanitizePhoto(input);
  assert.equal(result.ok, true);
  assert.deepEqual(result.bytes, png());
});

test("a WebP loses EXIF, XMP, unknown chunks and trailing bytes, and its flags and length follow", () => {
  const input = webp({ extra: [webpChunk("EXIF", Buffer.from(SECRET)), webpChunk("XMP ", Buffer.from("xmp-note")), webpChunk("JUNK", Buffer.from("junk-note"))], trailer: Buffer.from("appended-note") });
  const result = sanitizePhoto(input);
  assert.equal(result.ok, true);
  assert.deepEqual([result.contentType, result.width, result.height], ["image/webp", 64, 48]);
  assert.deepEqual(result.bytes, webp({ flags: 0 }));
  assert.equal(Buffer.from(result.bytes).readUInt32LE(4), result.bytes.length - 8);
});

const cut = (bytes, by) => bytes.subarray(0, bytes.length - by);
const broken = [
  ["a JPEG with no end marker", cut(jpeg(), 2)],
  ["a JPEG whose segment runs past the file", new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff, 1, 2, 3, 4, 5, 6])],
  ["a JPEG with no scan", new Uint8Array([0xff, 0xd8, ...segment(0xfe, Buffer.from("only a comment")), 0xff, 0xd9])],
  ["only a JPEG signature", new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])],
  ["a truncated PNG", cut(png(), 6)],
  ["a PNG with a wrong checksum", png().map((byte, index) => (index === 30 ? byte ^ 1 : byte))],
  ["a PNG with an unknown critical chunk", png({ extra: [pngChunk("ABCD", Buffer.from("x"))] })],
  ["a truncated WebP", cut(webp(), 4)],
];
for (const [name, bytes] of broken) {
  test(`${name} is refused`, () => assert.deepEqual(sanitizePhoto(bytes), { ok: false, reason: "structure" }));
}

test("other file types and animations are refused as unsupported", () => {
  assert.deepEqual(sanitizePhoto(new TextEncoder().encode("%PDF-1.7 not a photo")), { ok: false, reason: "unsupported" });
  assert.deepEqual(sanitizePhoto(new TextEncoder().encode("GIF89a and some more bytes")), { ok: false, reason: "unsupported" });
  assert.deepEqual(sanitizePhoto(webp({ extra: [webpChunk("ANMF", Buffer.alloc(16))] })), { ok: false, reason: "unsupported" });
});

test("a side over the limit is refused in every format", () => {
  for (const build of [jpeg, png, webp]) {
    assert.equal(sanitizePhoto(build({ width: MAX_PHOTO_SIDE_PX, height: 1 })).ok, true);
    assert.deepEqual(sanitizePhoto(build({ width: MAX_PHOTO_SIDE_PX + 1 })), { ok: false, reason: "dimensions" });
  }
});

test("a file split into more parts than any camera writes is refused in every format", () => {
  const many = (make) => Array.from({ length: MAX_PHOTO_PARTS + 1 }, make);
  const files = {
    jpeg: jpeg({ extra: many(() => segment(0xdb, Buffer.alloc(0))) }),
    png: png({ extra: many(() => pngChunk("tEXt", Buffer.alloc(0))) }),
    webp: webp({ extra: many(() => webpChunk("ICCP", Buffer.alloc(0))) }),
  };
  for (const [format, file] of Object.entries(files)) {
    assert.deepEqual(sanitizePhoto(file), { ok: false, reason: "structure" }, format);
  }
});

test("a photo with many parts under the limit still passes", () => {
  const extra = Array.from({ length: 1500 }, () => pngChunk("tEXt", Buffer.alloc(0)));
  assert.equal(sanitizePhoto(png({ extra })).ok, true);
});
