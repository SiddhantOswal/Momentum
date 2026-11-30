// Page count and size of a stored job card. The renderer writes uncompressed PDFs
// (src/job-sheet-pdf.js), so the page objects can be counted in the bytes without a PDF library.
import { createSharedReads } from "../shared-read.js";

const CACHE_LIMIT = 200;
// One cache per card reader, so figures read through one storage port are never served for another.
const caches = new WeakMap();

/** The number of pages, or undefined unless the page objects agree with the page tree's own count. */
export function pdfPageCount(bytes) {
  const text = Buffer.from(bytes).toString("latin1");
  const pages = text.match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0;
  const declared = /\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)/.exec(text)?.[1];
  return pages > 0 && Number(declared) === pages ? pages : undefined;
}

const unreadable = (code) => Object.assign(new Error("The stored job card could not be read."), { code });

/**
 * Reads the card through `getJobCard` once per job, because an approved card does not change.
 * An unreadable card is not read again for a short time.
 */
export async function jobCardFigures({ jobId, principal, signal, getJobCard, now }) {
  if (!caches.has(getJobCard)) caches.set(getJobCard, { figures: new Map(), shared: createSharedReads({ now }) });
  const { figures: cache, shared } = caches.get(getJobCard);
  if (cache.has(jobId)) return cache.get(jobId);
  return shared(jobId, async (bounded) => {
    const card = await getJobCard({ jobId, lang: "en", currency: "INR", supervisorPrincipal: principal, signal: bounded });
    if (!card?.ok) throw unreadable(card?.error?.code ?? "JOB_CARD_UNREADABLE");
    const pages = pdfPageCount(card.bytes);
    if (pages === undefined) throw unreadable("JOB_CARD_PAGES_UNREADABLE");
    const figures = Object.freeze({ bytes: card.bytes.byteLength, pages });
    while (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
    cache.set(jobId, figures);
    return figures;
  }, { signal });
}
