import { test } from "node:test";
import assert from "node:assert/strict";
import { parseInline, parseMarkdown, type Block } from "./markdown.ts";

const text = (b: Block): string =>
  b.type === "p" || b.type === "h" ? b.inline.map((i) => i.v).join("") : "";

test("paragraphs: blank lines separate them, a wrapped line joins into one", () => {
  const blocks = parseMarkdown("Shreyas has 7 years of experience.\nHe has worked at Acme.\n\nHe lives in Pune.");
  assert.deepEqual(blocks.map(text), [
    "Shreyas has 7 years of experience. He has worked at Acme.",
    "He lives in Pune.",
  ]);
});

test("inline: bold and code are picked out, an unmatched marker stays text", () => {
  assert.deepEqual(parseInline("see **TC-FUN-0001** and `REQ-001`"), [
    { t: "text", v: "see " },
    { t: "bold", v: "TC-FUN-0001" },
    { t: "text", v: " and " },
    { t: "code", v: "REQ-001" },
  ]);
  assert.deepEqual(parseInline("2 ** 3 and `unclosed"), [{ t: "text", v: "2 ** 3 and `unclosed" }]);
  assert.deepEqual(parseInline(""), []);
});

test("headings of any depth are clamped to three levels", () => {
  const [a, b, c] = parseMarkdown("# One\n\n### Three\n\n###### Six");
  assert.deepEqual([a, b, c].map((h) => h.type === "h" && h.level), [1, 3, 3]);
  assert.equal(text(a), "One");
});

test("a numbered list keeps its start number", () => {
  const [list] = parseMarkdown("3. third\n4. fourth");
  assert.ok(list.type === "list" && list.ordered && list.start === 3 && list.items.length === 2);
});

test("steps nest under a numbered case, however far they are indented", () => {
  const md = [
    "1. **Expired code is rejected** — checks the date.",
    "   1. Open the cart",
    "   2. Apply the expired code",
    "   Expected: the code is refused.",
    "2. **Second code replaces the first** — one code per order.",
    "    - Add SAVE20",
    "    - Add WELCOME10",
  ].join("\n");
  const [list] = parseMarkdown(md);
  assert.ok(list.type === "list" && list.ordered);
  assert.equal(list.items.length, 2);
  const [first, second] = list.items;
  assert.equal(first.inline[0].t, "bold");
  const steps = first.children[0];
  assert.ok(steps.type === "list" && steps.ordered && steps.items.length === 2);
  assert.match(first.inline.map((i) => i.v).join(""), /Expected: the code is refused\.$/, "a wrapped line joins its item");
  const bullets = second.children[0];
  assert.ok(bullets.type === "list" && !bullets.ordered && bullets.items.length === 2);
});

test("blank lines between items do not split a list; a different kind of list does", () => {
  const [one, two] = parseMarkdown("1. a\n\n2. b\n\n- c\n- d");
  assert.ok(one.type === "list" && one.items.length === 2);
  assert.ok(two.type === "list" && !two.ordered && two.items.length === 2);
});

test("tables: header, rule and rows", () => {
  const [table] = parseMarkdown("| Field | v2 | v3 |\n|---|:---:|---|\n| Timeout | 30s | 60s |\n| Retries | 1 | 3 |");
  assert.ok(table.type === "table");
  assert.deepEqual(table.header.map((c) => c[0].v), ["Field", "v2", "v3"]);
  assert.equal(table.rows.length, 2);
  assert.deepEqual(table.rows[1].map((c) => c[0].v), ["Retries", "1", "3"]);
});

test("a stray pipe in prose is not a table", () => {
  const [p] = parseMarkdown("Use the | character to separate values.");
  assert.equal(p.type, "p");
});

test("markup is data, never interpreted: HTML and links stay as plain text", () => {
  const [p] = parseMarkdown('<img src=x onerror="alert(1)"> and [click](javascript:alert(1))');
  assert.equal(p.type, "p");
  assert.equal(text(p), '<img src=x onerror="alert(1)"> and [click](javascript:alert(1))');
  assert.ok(p.type === "p" && p.inline.every((i) => i.t === "text"));
});

test("empty, whitespace-only and CRLF input are handled", () => {
  assert.deepEqual(parseMarkdown(""), []);
  assert.deepEqual(parseMarkdown("  \n\n "), []);
  assert.deepEqual(parseMarkdown("a\r\n\r\nb").map(text), ["a", "b"]);
});

test("a paragraph stops where a list or heading begins", () => {
  const blocks = parseMarkdown("Intro line\n- item\n## Next");
  assert.deepEqual(blocks.map((b) => b.type), ["p", "list", "h"]);
});

test("a long unbroken run of list-like input terminates", () => {
  const md = Array.from({ length: 2000 }, (_, i) => `${i + 1}. step ${i}`).join("\n");
  const [list] = parseMarkdown(md);
  assert.ok(list.type === "list" && list.items.length === 2000);
});
