import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Requirement, TestCase } from "../types.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bantai-suite-"));
process.env.BANTAI_DATA_DIR = tmp;
const store = await import("../store.ts");
const { syncChunks, embedPending, suiteSummary } = await import("./indexer.ts");
const { search } = await import("./retrieve.ts");
const { SUITE_SOURCE_NAME, casesIn, suiteMarkdown, suiteSourceId } = await import("./cases.ts");
const { chunkDocument } = await import("./chunker.ts");
const { ask } = await import("./agent.ts");

after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const REQS: Requirement[] = [
  { id: "REQ-001", text: "A cart holds at most 50 items.", source: "prd", category: "Cart" },
  { id: "REQ-002", text: "Quantity is between 1 and 99.", source: "prd", category: "Cart" },
  { id: "REQ-010", text: "An expired promo code is rejected.", source: "prd", category: "Promo codes" },
  { id: "REQ-011", text: "Only one promo code per order.", source: "prd", category: "Promo codes" },
  { id: "REQ-020", text: "Payment completes within 90 seconds.", source: "prd", category: "Payment" },
];

function tc(id: string, title: string, reqs: string[], extra: Partial<TestCase> = {}): TestCase {
  return {
    id,
    discipline: "functional",
    title,
    priority: "P1",
    preconditions: "Signed in",
    steps: ["Open the cart", "Do the thing"],
    expected: "It works",
    requirementIds: reqs,
    tags: [],
    automatable: false,
    ...extra,
  };
}

const CASES: TestCase[] = [
  tc("FUN-001", "Reject an expired promo code", ["REQ-010"], { verdict: "approved" }),
  tc("FUN-002", "Second promo code replaces the first", ["REQ-011"]),
  tc("FUN-010", "Cart refuses a 51st item", ["REQ-001"], { verdict: "approved" }),
  tc("EDG-001", "Quantity of zero is refused", ["REQ-002"]),
  tc("MON-001", "Mash the add button", []),
  tc("FUN-099", "Rejected case that must never be indexed", ["REQ-010"], { verdict: "rejected" }),
];

let n = 0;
function seedRun(projectId: string, cases: TestCase[], requirements = REQS): string {
  const id = `run-${(n += 1)}`;
  store.createRun(id, projectId, [], "step");
  store.updateRun(id, { cases, requirements, status: "done" });
  return id;
}

test("suiteMarkdown: nothing to index until there is a case that is not rejected", () => {
  assert.equal(suiteMarkdown([], REQS), null);
  assert.equal(suiteMarkdown([tc("A-1", "x", [], { verdict: "rejected" })], REQS), null);
});

test("suiteMarkdown: rejected cases are left out, counts and statuses are stated", () => {
  const md = suiteMarkdown(CASES, REQS)!;
  assert.doesNotMatch(md, /FUN-099/);
  assert.match(md, /5 test cases are in the suite: 2 approved, 3 pending review/);
  assert.match(md, /Case FUN-001 — Reject an expired promo code\nStatus: approved/);
  assert.match(md, /Case FUN-002 — Second promo code replaces the first\nStatus: pending review/);
});

test("suiteMarkdown: grouped by the requirement's feature area, uncategorised last", () => {
  const md = suiteMarkdown(CASES, REQS)!;
  const order = [...md.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(order, ["Cart", "Payment", "Promo codes", "Uncategorised"]);
  assert.match(md, /## Promo codes\n\nPromo codes has 2 test cases: FUN-001, FUN-002\./);
});

test("suiteMarkdown: per requirement, which cases cover it, and which have none", () => {
  const md = suiteMarkdown(CASES, REQS)!;
  assert.match(md, /REQ-010: An expired promo code is rejected\. — covered by FUN-001/);
  assert.match(md, /REQ-020: Payment completes within 90 seconds\. — no test cases/);
  // An area with requirements but no cases is still listed, so gaps can be asked about.
  assert.match(md, /## Payment\n\nPayment has 0 test cases\./);
});

test("suiteMarkdown: ids sort naturally and fields cannot break out into headings", () => {
  const hostile = tc("FUN-002", "Title\n# Injected heading", ["REQ-001"], {
    steps: ["step one\n\n## Another heading"],
    expected: "ok\n# and another",
  });
  const md = suiteMarkdown([hostile, tc("FUN-010", "ten", ["REQ-001"]), tc("FUN-003", "three", ["REQ-001"])], REQS)!;
  assert.match(md, /Cart has 3 test cases: FUN-002, FUN-003, FUN-010\./);
  const headings = chunkDocument("x", md, { childPerParagraph: true }).parents.map((p) => p.heading);
  assert.ok(headings.every((h) => !/Injected|Another|and another/.test(h)), headings.join(" | "));
});

test("casesIn reads the ids and titles back out of a passage", () => {
  const md = suiteMarkdown(CASES, REQS)!;
  const found = casesIn(md);
  assert.deepEqual(
    found.find((c) => c.id === "FUN-010"),
    { id: "FUN-010", title: "Cart refuses a 51st item", status: "approved" },
  );
  assert.equal(found.find((c) => c.id === "EDG-001")?.status, "pending");
  assert.equal(found.length, 5);
  assert.deepEqual(casesIn("an ordinary paragraph"), []);
});

test("per-case chunking: every case is exactly one child", () => {
  const md = suiteMarkdown(CASES, REQS)!;
  const { children } = chunkDocument("s", md, { childPerParagraph: true });
  for (const c of CASES.filter((c) => c.verdict !== "rejected")) {
    const holding = children.filter((k) => k.text.startsWith(`Case ${c.id} — `));
    assert.equal(holding.length, 1, c.id);
    assert.match(holding[0].text, /Expected: It works/, "the whole case stays together");
  }
});

test("a project with no run, or no cases, has no suite source", async () => {
  syncChunks("p-none");
  assert.equal(store.ragStats("p-none", null).passages, 0);
  assert.equal(suiteSummary("p-none"), null);
  seedRun("p-empty", []);
  syncChunks("p-empty");
  assert.equal(store.ragStats("p-empty", null).passages, 0);
});

test("the suite is searchable, named, and answers a coverage question with its cases", async () => {
  const p = "p-search";
  seedRun(p, CASES);
  syncChunks(p);
  const { passages } = await search(p, "promo code expired coverage");
  assert.equal(passages[0].documentName, SUITE_SOURCE_NAME);
  assert.equal(passages[0].documentId, suiteSourceId(p));
  const ids = casesIn(passages[0].text).map((c) => c.id);
  assert.ok(ids.includes("FUN-001") && ids.includes("FUN-002"), ids.join(","));
  assert.deepEqual(suiteSummary(p)?.total, 5);
  assert.deepEqual(suiteSummary(p)?.approved, 2);
});

test("a question about gaps finds the requirement listed as having no test cases", async () => {
  const p = "p-gaps";
  seedRun(p, CASES);
  syncChunks(p);
  const { passages } = await search(p, "which payment requirements have no test cases");
  assert.equal(passages[0].documentName, SUITE_SOURCE_NAME);
  assert.match(passages[0].text, /REQ-020: Payment completes within 90 seconds\. — no test cases/);
});

test("removing a case takes it out of search on the next sync; restoring brings it back", async () => {
  const p = "p-remove";
  const runId = seedRun(p, CASES);
  syncChunks(p);
  assert.match((await search(p, "second promo code replaces")).passages[0].text, /FUN-002/);

  const rejected = CASES.map((c) => (c.id === "FUN-002" ? { ...c, verdict: "rejected" as const } : c));
  store.updateRun(runId, { cases: rejected });
  assert.equal(syncChunks(p).indexed, 1);
  const after = await search(p, "second promo code replaces");
  assert.ok(after.passages.every((x) => !/Case FUN-002/.test(x.text)));

  store.updateRun(runId, { cases: CASES });
  syncChunks(p);
  assert.match((await search(p, "second promo code replaces")).passages[0].text, /Case FUN-002/);
});

test("approving a case is visible to the next question", async () => {
  const p = "p-approve";
  const runId = seedRun(p, CASES);
  syncChunks(p);
  const text = async () => (await search(p, "quantity zero refused")).passages[0].text;
  assert.match(await text(), /Case EDG-001 — Quantity of zero is refused\nStatus: pending review/);
  store.updateRun(runId, {
    cases: CASES.map((c) => (c.id === "EDG-001" ? { ...c, verdict: "approved" as const } : c)),
  });
  syncChunks(p);
  assert.match(await text(), /Case EDG-001 — Quantity of zero is refused\nStatus: approved/);
});

test("a rejected-everything suite, or a deleted document, never takes the other source with it", async () => {
  const p = "p-keep";
  const runId = seedRun(p, CASES);
  store.addDocument({ id: "doc-keep", project_id: p, name: "prd.md", bytes: 1, text: "# PRD\n\nGuests keep carts until the session ends." });
  syncChunks(p);
  assert.equal(store.ragStats(p, null).indexedDocuments, 2);

  store.deleteDocument("doc-keep");
  syncChunks(p);
  assert.equal(store.ragStats(p, null).indexedDocuments, 1);
  assert.equal((await search(p, "promo code")).passages[0].documentName, SUITE_SOURCE_NAME);

  store.updateRun(runId, { cases: CASES.map((c) => ({ ...c, verdict: "rejected" as const })) });
  syncChunks(p);
  assert.equal(store.ragStats(p, null).passages, 0, "no cases left, nothing indexed");
});

test("tenancy: one project's suite is never searchable from another", async () => {
  seedRun("p-a", [tc("FUN-001", "Launch codename BLUEHERON is checked", ["REQ-001"])]);
  seedRun("p-b", [tc("FUN-001", "Something unrelated", ["REQ-001"])]);
  syncChunks("p-a");
  syncChunks("p-b");
  assert.equal((await search("p-a", "BLUEHERON")).passages.length, 1);
  assert.deepEqual((await search("p-b", "BLUEHERON")).passages, []);
});

// Words that mean the same thing share an axis, as in the other index tests.
const AXES = [["promo", "code", "coupon"], ["cart", "basket"], ["quantity", "amount"]];
const concept = (t: string) => {
  const v = AXES.map(() => 0);
  for (const w of t.toLowerCase().match(/[a-z]+/g) ?? []) {
    const i = AXES.findIndex((a) => a.includes(w));
    if (i >= 0) v[i] += 1;
  }
  return v;
};

test("changing one case re-embeds one chunk, not the suite", async () => {
  const p = "p-carry";
  const runId = seedRun(p, CASES);
  syncChunks(p);
  const model = "fake:v1";
  const first = await embedPending(p, model, async (t) => t.map(concept));
  assert.equal(first.remaining, 0);
  const total = store.ragStats(p, model).passages;
  assert.ok(total >= 5);

  store.updateRun(runId, {
    cases: CASES.map((c) => (c.id === "EDG-001" ? { ...c, verdict: "approved" as const } : c)),
  });
  syncChunks(p);
  const stats = store.ragStats(p, model);
  const pending = stats.passages - stats.embedded;
  // The case itself and the summary line that counts approvals; nothing else.
  assert.ok(pending >= 1 && pending <= 2, `expected 1-2 chunks to redo, got ${pending} of ${total}`);

  const second = await embedPending(p, model, async (t) => t.map(concept));
  assert.equal(second.embedded, pending);
});

test("the agent hands back the cases inside a suite passage, and none for documents", async () => {
  const p = "p-agent";
  seedRun(p, CASES);
  store.addDocument({ id: "doc-agent", project_id: p, name: "prd.md", bytes: 1, text: "# PRD\n\nPromo codes expire at midnight." });
  syncChunks(p);
  const reply = {
    plan: { action: "search", queries: ["promo code coverage"], clarification: "" },
    grade: { sufficient: true, missing: "", followupQueries: [] },
    extract: {
      answerable: true,
      facts: [{ text: "FUN-001 covers expiry.", sources: [1, 2] }],
      conflicts: [],
      missing: "",
    },
    format: { answer: "FUN-001 covers expiry." },
  };
  const result = await ask({
    question: "what is covered for promo codes?",
    history: [],
    search: (q, k) => search(p, q, { k }),
    fast: async (call) => reply[call.name],
    extractor: async () => reply.extract,
    formatter: async () => reply.format,
  });
  const suite = result.sources.find((s) => s.documentName === SUITE_SOURCE_NAME);
  const doc = result.sources.find((s) => s.documentName === "prd.md");
  assert.ok(suite && suite.cases.some((c) => c.id === "FUN-001"));
  assert.ok(!suite.heading.startsWith(SUITE_SOURCE_NAME), `heading repeats the source name: ${suite.heading}`);
  assert.ok(doc && doc.cases.length === 0);
});
