import { test } from "node:test";
import assert from "node:assert/strict";
import { describeAskFailure } from "./errors.ts";
import { LlmError } from "../providers/types.ts";

test("a token ceiling is explained in terms of the question, not of test-case counts", () => {
  const out = describeAskFailure(
    new LlmError("The response hit the token ceiling before finishing. Lower the target case count for this agent. (while pulling out the facts)", false),
  )!;
  assert.equal(out.status, 502);
  assert.match(out.message, /ran out of room/);
  assert.match(out.message, /narrower question/);
  assert.doesNotMatch(out.message, /target case count/, "that advice is about the generator, not Ask");
  assert.match(out.message, /\(while pulling out the facts\)$/, "the step is kept");
});

test("a rate limit is a 429 that says to wait", () => {
  const out = describeAskFailure(new LlmError("Rate limited by OpenRouter. (while planning the search)", true))!;
  assert.equal(out.status, 429);
  assert.match(out.message, /Wait a moment/);
  assert.match(out.message, /\(while planning the search\)$/);
});

test("other provider messages pass through as they are: they already say what to do", () => {
  for (const message of [
    "Not enough OpenRouter credit for this model. Add credit at openrouter.ai/credits. (while pulling out the facts)",
    "The OpenRouter API key was rejected. Check it in settings. (while planning the search)",
    "OpenRouter returned output that was not valid JSON. (while pulling out the facts)",
  ]) {
    assert.deepEqual(describeAskFailure(new LlmError(message, false)), { status: 502, message });
  }
});

test("a cancelled request is not reported as a provider fault", () => {
  assert.deepEqual(describeAskFailure(new LlmError("Cancelled.", false)), { status: 400, message: "Cancelled." });
});

test("anything that is not a model failure stays generic, so internals are never exposed", () => {
  assert.equal(describeAskFailure(new Error("SQLITE_BUSY: database is locked")), null);
  assert.equal(describeAskFailure("a string"), null);
  assert.equal(describeAskFailure(undefined), null);
});
