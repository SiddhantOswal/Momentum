/** The text a rendered job card draws with its built-in fonts, which PDFKit writes as hex strings. */
export function pdfText(pdf) {
  return [...pdf.toString("latin1").matchAll(/<([0-9a-f]{2,})>/gi)]
    .map((match) => Buffer.from(match[1], "hex").toString("latin1"))
    .join("");
}
