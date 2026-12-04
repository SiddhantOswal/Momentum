// ARC-FIN-UX-20: the landing page presents a live product, and a button without a link is not shown.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { LINKS, applyLinks } from "../site/src/links.js";

const landing = readFileSync(new URL("../public/site/index.html", import.meta.url), "utf8");

function anchor(link, className, attributes = []) {
  const attrs = new Map([["href", "#tour"], ...attributes.map((name) => [name, ""])]);
  return {
    dataset: { link }, hidden: false, target: "", rel: "",
    classList: { contains: (name) => className.split(" ").includes(name) },
    hasAttribute: (name) => attrs.has(name), removeAttribute: (name) => attrs.delete(name),
    setAttribute: (name, value) => attrs.set(name, value), get href() { return attrs.get("href"); },
    set href(value) { attrs.set("href", value); },
  };
}

function applied(elements) {
  const previous = globalThis.document;
  globalThis.document = { querySelectorAll: (selector) => (selector === "[data-link]" ? elements : []) };
  try { applyLinks(); } finally { globalThis.document = previous; }
}

test("the tour section and its controls are not called a demo", () => {
  const visible = landing.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ");
  assert.doesNotMatch(visible, /\bdemo\b/i);
  assert.match(visible, /Product tour/);
  assert.match(landing, /<span class="tour__lbl">Pause tour<\/span>/);
  assert.match(landing, /data-link="productTourVideo" data-hide-empty href="#tour"><span>Watch the product tour<\/span>/);
});

test("the tour video button is hidden while no video link is set, and points at the video once one is", () => {
  assert.equal(LINKS.productTourVideo, "");
  const tour = anchor("productTourVideo", "btn btn--ghost", ["data-hide-empty"]);
  const app = anchor("app", "btn btn--primary");
  applied([tour, app]);
  assert.deepEqual([tour.hidden, app.hidden, app.href], [true, false, "/login"]);

  LINKS.productTourVideo = "https://example.com/tour";
  try {
    const linked = anchor("productTourVideo", "btn btn--ghost", ["data-hide-empty"]);
    applied([linked]);
    assert.deepEqual([linked.hidden, linked.href, linked.target], [false, "https://example.com/tour", "_blank"]);
  } finally {
    LINKS.productTourVideo = "";
  }
});
