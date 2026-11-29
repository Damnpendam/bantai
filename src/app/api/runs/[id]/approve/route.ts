import { NextResponse } from "next/server";
import { updateRun } from "@/lib/store";
import { approveCases } from "@/lib/approve";
import { isActiveRun } from "@/lib/types";
import { api, HttpError, jsonBody, requireRun, requireUser } from "@/lib/http";

export const runtime = "nodejs";

const MAX_IDS = 5000;

/**
 * Approves many cases in one write. The caller names the cases (whatever the
 * Test cases tab is showing), so "approve all" means exactly what is on screen.
 */
export const POST = api(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const ctx = await requireUser();
    const { id } = await params;
    const { caseIds } = await jsonBody<{ caseIds?: unknown }>(request);

    if (
      !Array.isArray(caseIds) ||
      caseIds.length === 0 ||
      caseIds.length > MAX_IDS ||
      caseIds.some((c) => typeof c !== "string" || c.length === 0 || c.length > 80)
    ) {
      throw new HttpError(400, `caseIds must be a list of 1 to ${MAX_IDS} case ids.`);
    }

    // Read the run only now: the cases array is rewritten whole, so reading it
    // before an await could overwrite a verdict set in between.
    const { run } = requireRun(ctx, id);
    if (isActiveRun(run.status)) {
      throw new HttpError(409, "A run is in progress. Wait for it to finish before approving cases.");
    }

    const result = approveCases(run.cases, caseIds as string[]);
    if (result.approved.length > 0) updateRun(id, { cases: result.cases });
    return NextResponse.json({
      approved: result.approved,
      alreadyApproved: result.alreadyApproved,
      skippedRejected: result.skippedRejected,
      unknown: result.unknown,
    });
  },
);
