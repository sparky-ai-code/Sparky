import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

// Exercise the shipped renderer without a browser, network, or test dependencies.
function element(tag) {
  return {
    tag,
    children: [],
    attributes: {},
    append(...items) { this.children.push(...items); },
    setAttribute(name, value) { this.attributes[name] = value; },
  };
}
const list = element("div");
runInNewContext(readFileSync(new URL("./changelog.js", import.meta.url), "utf8"), {
  document: { createElement: element, getElementById: (id) => id === "changelog-list" ? list : null },
  location: { hash: "" },
});

test("only published releases expose machine-readable dates", () => {
  for (const article of list.children) {
    const date = article.children[0].children[1];
    if (date.textContent === "Release date to be announced") {
      assert.equal(date.tag, "span", article.id);
    } else {
      assert.equal(date.tag, "time", article.id);
      assert.match(date.dateTime, /^\d{4}-\d{2}-\d{2}$/, article.id);
    }
  }
});

test("every article is labelled by its own version link and heading", () => {
  assert.ok(list.children.length > 1);
  const ids = new Set();
  for (const article of list.children) {
    const [meta, body] = article.children;
    const [version] = meta.children;
    const [heading] = body.children;
    assert.equal(version.href, `#${article.id}`);
    for (const id of [article.id, version.id, heading.id]) {
      assert.ok(id && !ids.has(id), `missing or duplicate id in ${article.id}`);
      ids.add(id);
    }
    assert.equal(article.attributes["aria-labelledby"], `${version.id} ${heading.id}`);
  }
});
