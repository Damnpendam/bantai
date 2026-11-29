import {
  countRagChildren,
  deleteOrphanChunks,
  latestRun,
  listDocuments,
  listUnembeddedChildren,
  ragDocStates,
  ragStats,
  replaceDocumentChunks,
  saveEmbeddings,
} from "../store.ts";
import { chunkDocument, searchText, textHash } from "./chunker.ts";
import { SUITE_SOURCE_NAME, suiteCases, suiteMarkdown, suiteSourceId } from "./cases.ts";
import { normalize, toBlob } from "./vectors.ts";

/** Keeps a project's vectors small enough to hold in memory for a search. */
export const MAX_CHILDREN_PER_PROJECT = 10_000;

export type Embedder = (texts: string[], kind: "document" | "query") => Promise<number[][]>;

export interface SyncResult {
  indexed: number;
  skipped: { name: string; reason: string }[];
}

interface Source {
  id: string;
  name: string;
  text: string;
  /** Test cases are whole records: one chunk each, so changing one changes one chunk. */
  perCase?: boolean;
}

/** Everything searchable: the uploaded documents, and the test suite once it has cases. */
function sourcesFor(projectId: string): Source[] {
  const sources: Source[] = listDocuments(projectId).map((d) => ({
    id: d.id,
    name: d.name,
    text: d.text,
  }));
  const run = latestRun(projectId);
  const suite = run ? suiteMarkdown(run.cases, run.requirements) : null;
  if (suite) sources.push({
      id: suiteSourceId(projectId),
      name: SUITE_SOURCE_NAME,
      text: suite,
      perCase: true,
    });
  return sources;
}

/** The latest run's suite, as the Ask tab needs to describe and change it. */
export function suiteSummary(projectId: string): {
  runId: string;
  runStatus: string;
  total: number;
  approved: number;
} | null {
  const run = latestRun(projectId);
  if (!run) return null;
  const suite = suiteCases(run.cases);
  return {
    runId: run.id,
    runStatus: run.status,
    total: suite.length,
    approved: suite.filter((c) => c.verdict === "approved").length,
  };
}

/**
 * Brings the chunk index in line with the project's documents and test suite. Local
 * and free — no model is called — so keyword search works the moment a document is
 * uploaded, and an approval or a removed case shows up on the next question: a
 * source is only re-chunked when its text changes.
 */
export function syncChunks(projectId: string): SyncResult {
  const sources = sourcesFor(projectId);
  deleteOrphanChunks(
    projectId,
    sources.map((s) => s.id),
  );
  const states = new Map(ragDocStates(projectId).map((s) => [s.document_id, s]));
  let total = countRagChildren(projectId);
  const result: SyncResult = { indexed: 0, skipped: [] };

  for (const source of sources) {
    const hash = textHash(source.text);
    const state = states.get(source.id);
    if (state?.text_hash === hash) continue;

    const { parents, children } = chunkDocument(source.id, source.text, {
      childPerParagraph: source.perCase,
    });
    const existing = state?.child_count ?? 0;
    if (total - existing + children.length > MAX_CHILDREN_PER_PROJECT) {
      result.skipped.push({
        name: source.name,
        reason: `Searching this project is capped at ${MAX_CHILDREN_PER_PROJECT.toLocaleString()} passages.`,
      });
      continue;
    }
    replaceDocumentChunks(projectId, source.id, hash, parents, children);
    total += children.length - existing;
    result.indexed += 1;
  }
  return result;
}

export interface EmbedProgress {
  embedded: number;
  remaining: number;
  /** Why it stopped early, if it did. Work already saved is kept. */
  error: string | null;
}

const BATCH = 64;

const running = new Map<string, Promise<EmbedProgress>>();

/**
 * Embeds every passage that has no vector for `model` yet, a batch at a time,
 * saving as it goes so a failure or a deadline loses nothing. A second call for
 * the same project joins the one already running instead of paying twice.
 */
export function embedPending(
  projectId: string,
  model: string,
  embed: Embedder,
  options: { deadline?: number } = {},
): Promise<EmbedProgress> {
  const current = running.get(projectId);
  if (current) return current;
  const job = doEmbed(projectId, model, embed, options).finally(() => running.delete(projectId));
  running.set(projectId, job);
  return job;
}

async function doEmbed(
  projectId: string,
  model: string,
  embed: Embedder,
  options: { deadline?: number },
): Promise<EmbedProgress> {
  let embedded = 0;
  let error: string | null = null;
  try {
    for (;;) {
      const rows = listUnembeddedChildren(projectId, model, BATCH);
      if (rows.length === 0) break;
      const vectors = await embed(
        rows.map((r) => searchText(r.heading, r.text)),
        "document",
      );
      if (vectors.length !== rows.length || vectors.some((v) => v.length === 0)) {
        throw new Error("The embedding provider returned an incomplete response.");
      }
      saveEmbeddings(
        projectId,
        model,
        rows.map((row, i) => ({ id: row.id, vector: toBlob(normalize(vectors[i])) })),
      );
      embedded += rows.length;
      if (options.deadline && Date.now() > options.deadline) break;
    }
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
  }
  const stats = ragStats(projectId, model);
  return { embedded, remaining: stats.passages - stats.embedded, error };
}
