import { NextResponse } from "next/server";
import { updateRun } from "@/lib/store";
import { isActiveRun, type Priority, type TestCase } from "@/lib/types";
import { api, HttpError, jsonBody, requireRun, requireUser } from "@/lib/http";

export const runtime = "nodejs";

const PRIORITIES: Priority[] = ["P0", "P1", "P2", "P3"];
const MAX_MANUAL_CASES = 200;
const MAX_STEPS = 30;

function text(value: unknown, label: string, max: number, required: boolean): string {
  const s = typeof value === "string" ? value.trim() : "";
  if (!s && required) throw new HttpError(400, `${label} is required.`);
  if (s.length > max) throw new HttpError(400, `Keep ${label.toLowerCase()} under ${max} characters.`);
  return s;
}

/** Adds a case by hand to a run's suite. It starts approved: someone wrote it on purpose. */
export const POST = api(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const ctx = await requireUser();
    const { id } = await params;
    const body = await jsonBody<{
      title?: unknown;
      steps?: unknown;
      expected?: unknown;
      preconditions?: unknown;
      priority?: unknown;
      requirementIds?: unknown;
    }>(request);

    const title = text(body.title, "Title", 200, true);
    const expected = text(body.expected, "Expected result", 1000, true);
    const preconditions = text(body.preconditions, "Preconditions", 500, false);
    const priority = (body.priority ?? "P2") as Priority;
    if (!PRIORITIES.includes(priority)) throw new HttpError(400, "Priority must be P0, P1, P2 or P3.");

    const rawSteps = Array.isArray(body.steps) ? body.steps : [];
    const steps = rawSteps
      .filter((s): s is string => typeof s === "string")
      .map((s) => s.trim())
      .filter(Boolean);
    if (steps.length === 0) throw new HttpError(400, "Add at least one step.");
    if (steps.length > MAX_STEPS) throw new HttpError(400, `Keep it to ${MAX_STEPS} steps.`);
    if (steps.some((s) => s.length > 500)) throw new HttpError(400, "Keep each step under 500 characters.");

    const requirementIds = (Array.isArray(body.requirementIds) ? body.requirementIds : [])
      .filter((r): r is string => typeof r === "string")
      .map((r) => r.trim())
      .filter(Boolean);
    if (requirementIds.length > 10 || requirementIds.some((r) => !/^[\w.-]{1,40}$/.test(r))) {
      throw new HttpError(400, "Requirement ids look like REQ-001, up to 10 of them.");
    }

    // Read the run only now: the cases array is rewritten whole, so reading it
    // before an await would let a concurrent verdict be overwritten.
    const { run } = requireRun(ctx, id);
    if (isActiveRun(run.status)) {
      throw new HttpError(409, "A run is in progress. Wait for it to finish before adding cases.");
    }
    const manual = run.cases.filter((c) => c.id.startsWith("TC-MAN-"));
    if (manual.length >= MAX_MANUAL_CASES) {
      throw new HttpError(400, `A run can hold at most ${MAX_MANUAL_CASES} hand-written cases.`);
    }
    const next = Math.max(0, ...manual.map((c) => Number(c.id.slice("TC-MAN-".length)) || 0)) + 1;

    const added: TestCase = {
      id: `TC-MAN-${String(next).padStart(4, "0")}`,
      discipline: "functional",
      title,
      priority,
      preconditions: preconditions || "None",
      steps,
      expected,
      requirementIds,
      tags: ["manual"],
      automatable: false,
      verdict: "approved",
    };
    updateRun(id, { cases: [...run.cases, added] });
    return NextResponse.json({ case: added });
  },
);
