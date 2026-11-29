import type { TestCase } from "./types.ts";

export interface ApproveResult {
  cases: TestCase[];
  /** Ids that went from undecided to approved. */
  approved: string[];
  alreadyApproved: number;
  /** Rejected on purpose, so a bulk approval leaves them alone. */
  skippedRejected: number;
  /** Ids that are not in this run. */
  unknown: number;
}

/**
 * Approves the undecided cases among `ids`. A rejection is someone's explicit
 * decision, so a bulk approval never reverses one; asking again changes nothing.
 */
export function approveCases(cases: TestCase[], ids: string[]): ApproveResult {
  const wanted = new Set(ids);
  const known = new Set<string>();
  const approved: string[] = [];
  let alreadyApproved = 0;
  let skippedRejected = 0;

  const next = cases.map((c) => {
    if (!wanted.has(c.id)) return c;
    known.add(c.id);
    if (c.verdict === "approved") {
      alreadyApproved += 1;
      return c;
    }
    if (c.verdict === "rejected") {
      skippedRejected += 1;
      return c;
    }
    approved.push(c.id);
    return { ...c, verdict: "approved" as const };
  });

  return { cases: next, approved, alreadyApproved, skippedRejected, unknown: wanted.size - known.size };
}
