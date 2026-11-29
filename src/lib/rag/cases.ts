import type { Requirement, TestCase } from "../types.ts";

/**
 * The project's test suite as something that can be searched. It is written out as
 * a document — one section per feature area, every case as a paragraph, and for each
 * requirement the cases that cover it — so the same chunking, search and answering
 * that work on uploaded files work on it, and a coverage question has a passage
 * that answers it directly, gaps included.
 */

export const SUITE_SOURCE_NAME = "Test suite";

export function suiteSourceId(projectId: string): string {
  return `cases:${projectId}`;
}

export function isSuiteSource(documentId: string): boolean {
  return documentId.startsWith("cases:");
}

/** What the app itself calls the suite: everything not rejected. Approval is a stronger tick on top. */
export function suiteCases(cases: TestCase[]): TestCase[] {
  return cases.filter((c) => c.verdict !== "rejected");
}

const UNCATEGORISED = "Uncategorised";

const byId = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

/** One line, so a field can never start a heading or break a paragraph. */
function flat(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function caseBlock(c: TestCase, requirementIds: string[]): string {
  const steps = c.steps.map((s, i) => `${i + 1}. ${flat(s)}`).join(" ");
  const lines = [
    `Case ${flat(c.id)} — ${flat(c.title)}`,
    `Status: ${c.verdict === "approved" ? "approved" : "pending review"} · Priority: ${c.priority} · Type: ${c.discipline}${
      c.automatable ? " · automatable" : ""
    }`,
    requirementIds.length > 0 ? `Covers: ${requirementIds.join(", ")}` : "Covers: no specific requirement",
    c.preconditions.trim() ? `Preconditions: ${flat(c.preconditions)}` : "",
    steps ? `Steps: ${steps}` : "",
    `Expected: ${flat(c.expected)}`,
    c.tags.length > 0 ? `Tags: ${c.tags.map(flat).join(", ")}` : "",
  ];
  return lines.filter(Boolean).join("\n");
}

/**
 * Null when the suite has no cases, so nothing is indexed for a project that has
 * not written any. Requirements with no case against them are listed as such.
 */
export function suiteMarkdown(cases: TestCase[], requirements: Requirement[]): string | null {
  const suite = suiteCases(cases);
  if (suite.length === 0) return null;

  const byRequirement = new Map(requirements.map((r) => [r.id, r]));
  const coveredBy = new Map<string, string[]>();
  for (const c of suite) {
    for (const id of c.requirementIds) {
      coveredBy.set(id, [...(coveredBy.get(id) ?? []), c.id]);
    }
  }

  const categoryOf = (c: TestCase): string => {
    for (const id of c.requirementIds) {
      const category = byRequirement.get(id)?.category.trim();
      if (category) return category;
    }
    return UNCATEGORISED;
  };

  const areas = new Map<string, { cases: TestCase[]; requirements: Requirement[] }>();
  const area = (name: string) => {
    let entry = areas.get(name);
    if (!entry) areas.set(name, (entry = { cases: [], requirements: [] }));
    return entry;
  };
  for (const c of suite) area(categoryOf(c)).cases.push(c);
  for (const r of requirements) area(r.category.trim() || UNCATEGORISED).requirements.push(r);

  const approved = suite.filter((c) => c.verdict === "approved").length;
  const out: string[] = [
    "# Test suite",
    `${suite.length} test cases are in the suite: ${approved} approved, ${suite.length - approved} pending review. Rejected cases are left out.`,
  ];

  const names = [...areas.keys()].sort((a, b) =>
    a === UNCATEGORISED ? 1 : b === UNCATEGORISED ? -1 : a.localeCompare(b),
  );
  for (const name of names) {
    const { cases: inArea, requirements: reqs } = areas.get(name)!;
    out.push(`## ${flat(name)}`);
    out.push(
      `${flat(name)} has ${inArea.length} test case${inArea.length === 1 ? "" : "s"}${
        inArea.length > 0 ? `: ${[...inArea].map((c) => c.id).sort(byId).join(", ")}` : ""
      }.`,
    );

    if (reqs.length > 0) {
      const lines = [...reqs]
        .sort((a, b) => byId(a.id, b.id))
        .map((r) => {
          const ids = coveredBy.get(r.id);
          const coverage = ids ? `covered by ${[...ids].sort(byId).join(", ")}` : "no test cases";
          return `${r.id}: ${flat(r.text)} — ${coverage}`;
        });
      out.push(`Requirements in ${flat(name)}:\n${lines.join("\n")}`);
    }

    for (const c of [...inArea].sort((a, b) => byId(a.id, b.id))) {
      out.push(caseBlock(c, c.requirementIds));
    }
  }
  return out.join("\n\n");
}

export interface CaseRef {
  id: string;
  title: string;
  status: "approved" | "pending";
}

/** Cases named in a suite passage, for offering to change them from the answer. */
export function casesIn(text: string): CaseRef[] {
  const found = new Map<string, CaseRef>();
  for (const match of text.matchAll(/^Case (\S{1,64}) — (.+)(?:\nStatus: (approved|pending review))?/gm)) {
    if (found.has(match[1])) continue;
    found.set(match[1], {
      id: match[1],
      title: match[2].trim(),
      status: match[3] === "approved" ? "approved" : "pending",
    });
  }
  return [...found.values()];
}
