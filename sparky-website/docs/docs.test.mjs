import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("./docs.js", import.meta.url), "utf8");

function guide(hash = "", height = 900) {
  const events = {};
  const page = { scrollTop: 0, clientHeight: height, scrollHeight: 1350 };
  const location = { hash };
  const headings = ["how-it-works", "when-to-search", "tips"].map((id, i) => ({
    id,
    getBoundingClientRect: () => ({ top: [245, 580, 830][i] - page.scrollTop }),
  }));
  const links = headings.map(({ id }) => ({
    hash: "#" + id,
    setAttribute(name, value) { this[name] = value; },
    removeAttribute(name) { delete this[name]; },
  }));
  const selectors = { "main h2[id]": headings, ".docs-toc a": links };
  runInNewContext(source, {
    location,
    document: {
      documentElement: page,
      querySelector: () => ({ addEventListener() {} }),
      querySelectorAll: selector => selectors[selector] ?? [],
    },
    matchMedia: () => ({ matches: true, addEventListener() {} }),
    addEventListener: (name, callback) => { events[name] = callback; },
    requestAnimationFrame: callback => callback(),
    getComputedStyle: () => ({ scrollPaddingTop: "110px" }),
  });
  const check = expected => assert.deepEqual(
    links.filter(link => link["aria-current"] === "location").map(link => link.hash),
    [expected],
  );
  return { events, page, location, check };
}

test("bottom sections can share a scroll position but not the current link", () => {
  const { events, page, location, check } = guide();
  check("#how-it-works");
  page.scrollTop = 450;
  events.scroll();
  check("#tips");
  location.hash = "#when-to-search";
  events.hashchange();
  check("#when-to-search");
  location.hash = "#tips";
  events.hashchange();
  check("#tips");
  page.scrollTop = 0;
  events.scroll();
  check("#how-it-works");
});

test("short pages honor deep links and recalculate when resized", () => {
  const { events, page, check } = guide("#tips", 1500);
  check("#tips");
  page.clientHeight = 900;
  events.resize();
  check("#how-it-works");
  guide("", 1500).check("#how-it-works");
});
