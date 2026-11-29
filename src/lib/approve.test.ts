import { test } from "node:test";
import assert from "node:assert/strict";
import { approveCases } from "./approve.ts";
import type { TestCase } from "./types.ts";

const tc = (id: string, verdict?: TestCase["verdict"]): TestCase => ({
  id,
  discipline: "functional",
  title: id,
  priority: "P1",
  preconditions: "",
  steps: ["a"],
  expected: "b",
  requirementIds: [],
  tags: [],
  automatable: false,
  ...(verdict ? { verdict } : {}),
});

test("undecided cases become approved; nothing else about them changes", () => {
  const input = [tc("A"), tc("B")];
  const out = approveCases(input, ["A", "B"]);
  assert.deepEqual(out.approved, ["A", "B"]);
  assert.deepEqual(out.cases.map((c) => c.verdict), ["approved", "approved"]);
  assert.deepEqual({ ...out.cases[0], verdict: undefined }, { ...input[0], verdict: undefined });
  assert.equal(input[0].verdict, undefined, "the input is not mutated");
});

test("a rejected case stays rejected: a bulk approval never undoes a decision", () => {
  const out = approveCases([tc("A"), tc("B", "rejected")], ["A", "B"]);
  assert.deepEqual(out.approved, ["A"]);
  assert.equal(out.skippedRejected, 1);
  assert.equal(out.cases[1].verdict, "rejected");
});

test("it is idempotent: asking again approves nothing new", () => {
  const first = approveCases([tc("A"), tc("B")], ["A", "B"]);
  const again = approveCases(first.cases, ["A", "B"]);
  assert.deepEqual(again.approved, []);
  assert.equal(again.alreadyApproved, 2);
  assert.deepEqual(again.cases, first.cases);
});

test("only the ids asked for are touched, and unknown ids are counted, not invented", () => {
  const out = approveCases([tc("A"), tc("B"), tc("C")], ["B", "ZZZ", "YYY"]);
  assert.deepEqual(out.cases.map((c) => c.verdict ?? null), [null, "approved", null]);
  assert.equal(out.unknown, 2);
});

test("duplicate ids and an empty list are harmless", () => {
  const out = approveCases([tc("A")], ["A", "A", "A"]);
  assert.deepEqual(out.approved, ["A"]);
  assert.equal(out.unknown, 0);
  assert.deepEqual(approveCases([tc("A")], []).approved, []);
});
