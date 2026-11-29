"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge, Button, Card, CardHead, Spinner } from "@/components/ui";
import { Prose } from "@/components/Prose";
import { clsx } from "@/lib/clsx";
import type { AskResult, Source, TraceStep } from "@/lib/rag/agent";
import type { CaseRef } from "@/lib/rag/cases";

interface Status {
  stats: { documents: number; indexedDocuments: number; passages: number; embedded: number };
  suite: { runId: string; total: number; approved: number; editable: boolean } | null;
  skipped: { name: string; reason: string }[];
  cap: number;
  semantic: { available: boolean; provider?: string; source?: "workspace" | "platform" };
}

interface Message {
  role: "user" | "assistant";
  content: string;
  result?: AskResult;
}

const EXAMPLES = [
  "Give me a summary of what these documents cover",
  "Which rules have limits, thresholds or deadlines?",
  "Where do the documents contradict each other?",
];

const SUITE_EXAMPLES = [
  "What test cases cover each feature area?",
  "Which requirements have no test cases yet?",
  "Which cases are still pending review?",
];

const FIELD =
  "w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink outline-none placeholder:text-ink-faint focus:border-accent";

function describe(step: TraceStep): string {
  switch (step.kind) {
    case "plan":
      return `Planned ${step.queries.length === 1 ? "one search" : `${step.queries.length} searches`}`;
    case "search": {
      const how = step.mode === "hybrid" ? "keyword + semantic" : "keyword";
      const note = step.degraded ? ` (semantic search failed: ${step.degraded})` : "";
      return `Searched “${step.query}” — ${step.found} section${step.found === 1 ? "" : "s"}, ${how}${note}`;
    }
    case "grade":
      return step.sufficient
        ? "Checked the results: enough to answer"
        : `Checked the results: ${step.missing || "something was missing"} — searched again`;
    case "extract":
      return `Pulled ${step.facts} fact${step.facts === 1 ? "" : "s"} from ${step.passages} section${step.passages === 1 ? "" : "s"}${
        step.retried ? " (the first pass ran long, so it was repeated more briefly)" : ""
      }`;
    case "format":
      return step.ok ? "Put it into words" : "Could not reword it, so the facts are listed as found";
  }
}

function SourceChip({ source }: { source: Source }) {
  return (
    <span
      title={source.excerpt}
      className={
        source.cited
          ? "inline-flex max-w-full items-center gap-1 rounded-md bg-accent-soft px-2 py-1 text-[11px] text-accent"
          : "inline-flex max-w-full items-center gap-1 rounded-md bg-canvas px-2 py-1 text-[11px] text-ink-faint ring-1 ring-line"
      }
    >
      <span className="font-medium">{source.n}</span>
      <span className="truncate">
        {source.documentName}
        {source.heading ? ` › ${source.heading}` : ""}
      </span>
    </span>
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function Reply({
  message,
  editable,
  removed,
  onToggle,
}: {
  message: Message;
  editable: boolean;
  removed: Record<string, boolean>;
  onToggle: (testCase: CaseRef, remove: boolean) => void;
}) {
  const result = message.result;
  // Cited sources first; the rest are what was read but not relied on.
  const shown = [...(result?.sources ?? [])].sort((a, b) => Number(b.cited) - Number(a.cited) || a.n - b.n);
  // Cases the answer actually names, out of everything it was shown.
  const known = new Map<string, CaseRef>();
  for (const source of result?.sources ?? []) {
    for (const c of source.cases) if (!known.has(c.id)) known.set(c.id, c);
  }
  const mentioned = [...known.values()].filter((c) =>
    new RegExp(`(^|[^\\w-])${escapeRegExp(c.id)}($|[^\\w-])`).test(message.content),
  );
  return (
    <div className="max-w-[92%] space-y-2 rounded-xl bg-canvas px-3.5 py-2.5 text-sm text-ink">
      {result?.outcome === "clarify" ? (
        <p className="text-[11px] font-medium text-ink-faint">Needs a bit more detail</p>
      ) : null}
      <Prose text={message.content} />
      {result?.sourcesLine ? <p className="text-[11px] text-ink-faint">{result.sourcesLine}</p> : null}
      {mentioned.length > 0 ? (
        <div className="space-y-1">
          <p className="text-[11px] font-medium text-ink-faint">Cases mentioned</p>
          <ul className="space-y-1">
            {mentioned.map((c) => {
              const gone = Boolean(removed[c.id]);
              return (
                <li
                  key={c.id}
                  className="flex items-center gap-2 rounded-md bg-surface px-2 py-1 text-xs ring-1 ring-line"
                >
                  <span className="shrink-0 font-mono text-[11px] text-ink-faint">{c.id}</span>
                  <span
                    className={clsx(
                      "min-w-0 flex-1 truncate",
                      gone ? "text-ink-faint line-through" : "text-ink-soft",
                    )}
                  >
                    {c.title}
                  </span>
                  {editable ? (
                    <button
                      onClick={() => onToggle(c, !gone)}
                      className="shrink-0 text-[11px] text-accent hover:underline"
                    >
                      {gone ? "Undo" : "Remove"}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {result && result.trace.length > 0 ? (
        <details className="text-xs text-ink-faint">
          <summary className="cursor-pointer select-none hover:text-ink-soft">How this was found</summary>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            {result.trace.map((step, i) => (
              <li key={i}>{describe(step)}</li>
            ))}
          </ul>
          {shown.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {shown.map((s) => (
                <SourceChip key={s.n} source={s} />
              ))}
            </div>
          ) : null}
        </details>
      ) : null}
    </div>
  );
}

function AddCase({
  runId,
  onAdded,
}: {
  runId: string;
  onAdded: (id: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [requirements, setRequirements] = useState("");
  const [steps, setSteps] = useState("");
  const [expected, setExpected] = useState("");
  const [preconditions, setPreconditions] = useState("");
  const [priority, setPriority] = useState("P2");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const response = await fetch(`/api/runs/${runId}/cases`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        steps: steps.split("\n"),
        expected,
        preconditions,
        priority,
        requirementIds: requirements.split(/[\s,]+/).filter(Boolean),
      }),
    }).catch(() => null);
    const data = await response?.json().catch(() => null);
    setBusy(false);
    if (!response?.ok || !data) {
      setError(data?.error ?? "Could not add the case.");
      return;
    }
    onAdded(data.case.id);
  }

  return (
    <form onSubmit={submit} className="space-y-2 rounded-xl border border-line bg-canvas p-3">
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Title, e.g. Declined card keeps the cart intact"
        maxLength={200}
        className={FIELD}
      />
      <textarea
        value={steps}
        onChange={(e) => setSteps(e.target.value)}
        placeholder={"Steps, one per line\nAdd an item to the cart\nPay with a card that will be declined"}
        rows={3}
        className={clsx(FIELD, "resize-none")}
      />
      <input
        value={expected}
        onChange={(e) => setExpected(e.target.value)}
        placeholder="Expected result"
        maxLength={1000}
        className={FIELD}
      />
      <div className="flex flex-wrap gap-2">
        <input
          value={preconditions}
          onChange={(e) => setPreconditions(e.target.value)}
          placeholder="Preconditions (optional)"
          maxLength={500}
          className={clsx(FIELD, "min-w-40 flex-1")}
        />
        <input
          value={requirements}
          onChange={(e) => setRequirements(e.target.value)}
          placeholder="Requirement ids, e.g. REQ-003, REQ-004"
          className={clsx(FIELD, "min-w-40 flex-1")}
        />
        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value)}
          aria-label="Priority"
          className={clsx(FIELD, "w-auto")}
        >
          {["P0", "P1", "P2", "P3"].map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </div>
      {error ? <p className="text-xs text-red-700 dark:text-red-400">{error}</p> : null}
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-ink-faint">Added as approved, and searchable straight away.</p>
        <Button
          variant="primary"
          size="sm"
          type="submit"
          disabled={busy || !title.trim() || !steps.trim() || !expected.trim()}
        >
          {busy ? "Adding…" : "Add case"}
        </Button>
      </div>
    </form>
  );
}

export function Ask({
  projectId,
  docCount,
  canAsk,
  suiteKey,
  onSuiteChange,
}: {
  projectId: string;
  docCount: number;
  canAsk: boolean;
  /** Changes whenever the suite's cases or approvals do elsewhere on the page. */
  suiteKey?: string;
  /** Called after a case is added or removed, so the rest of the page can refresh. */
  onSuiteChange: () => void;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const [indexError, setIndexError] = useState<string | null>(null);
  const [removed, setRemoved] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const buildingRef = useRef(false);
  const autoStarted = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const response = await fetch(`/api/projects/${projectId}/rag`).catch(() => null);
    if (response?.ok) setStatus((await response.json()) as Status);
  }, [projectId]);

  // New or removed documents change what there is to search.
  useEffect(() => {
    autoStarted.current = false;
    void load();
  }, [load, docCount]);

  // Approvals made on the Test cases tab change the counts shown here.
  useEffect(() => {
    void load();
  }, [load, suiteKey]);

  const buildIndex = useCallback(async () => {
    if (buildingRef.current) return;
    buildingRef.current = true;
    setBuilding(true);
    setIndexError(null);
    try {
      // One request stops short of the server's time limit; keep going until done.
      for (let round = 0; round < 20; round += 1) {
        const response = await fetch(`/api/projects/${projectId}/rag/index`, { method: "POST" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setIndexError(data.error ?? "The semantic index could not be built.");
          break;
        }
        setStatus((s) => (s ? { ...s, stats: data.stats } : s));
        if (data.progress.error) {
          setIndexError(data.progress.error);
          break;
        }
        if (data.progress.remaining === 0) break;
      }
    } finally {
      buildingRef.current = false;
      setBuilding(false);
    }
  }, [projectId]);

  // Embedding is cheap next to a model call, and search is better for it: start it
  // by itself, once per change in the documents. A failure leaves a retry button.
  useEffect(() => {
    if (!status || autoStarted.current) return;
    const { passages, embedded } = status.stats;
    if (status.semantic.available && passages > embedded) {
      autoStarted.current = true;
      void buildIndex();
    }
  }, [status, buildIndex]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages, busy]);

  async function toggleCase(testCase: CaseRef, remove: boolean) {
    if (!status?.suite) return;
    setRemoved((r) => ({ ...r, [testCase.id]: remove }));
    setError(null);
    // Removing is a rejection, so it is reversible; undoing puts back what it was.
    const verdict = remove ? "rejected" : testCase.status === "approved" ? "approved" : null;
    const response = await fetch(`/api/runs/${status.suite.runId}/verdict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ caseId: testCase.id, verdict }),
    }).catch(() => null);
    if (!response?.ok) {
      setRemoved((r) => ({ ...r, [testCase.id]: !remove }));
      setError("Could not change that case.");
      return;
    }
    onSuiteChange();
    autoStarted.current = false;
    void load();
  }

  async function send(text: string) {
    const question = text.trim();
    if (!question || busy || !canAsk) return;
    const history = messages.map((m) => ({ role: m.role, content: m.content }));
    const at = messages.length;
    setMessages((m) => [...m, { role: "user", content: question }]);
    setInput("");
    setError(null);
    setBusy(true);
    const response = await fetch(`/api/projects/${projectId}/rag/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, history }),
    }).catch(() => null);
    const data = await response?.json().catch(() => null);
    setBusy(false);
    if (!response?.ok || !data) {
      setError(data?.error ?? "Could not reach the server.");
      // Take the unanswered question out of the conversation and back into the box:
      // retrying is one tap, and a failed turn is never sent along as history.
      setMessages((m) => m.filter((_, i) => i !== at));
      setInput((current) => current || question);
      return;
    }
    setMessages((m) => [...m, { role: "assistant", content: (data as AskResult).answer, result: data }]);
  }

  const passages = status?.stats.passages ?? 0;
  const embedded = status?.stats.embedded ?? 0;
  const semanticReady = Boolean(status?.semantic.available && passages > 0 && embedded >= passages);
  const noDocs = docCount === 0 || (status !== null && passages === 0);
  const suite = status?.suite ?? null;
  const examples = suite && suite.total > 0 ? SUITE_EXAMPLES : EXAMPLES;
  const sources = status?.stats.indexedDocuments ?? 0;

  return (
    <Card>
      <CardHead
        title="Ask your documents"
        hint={
          status && passages > 0
            ? `${passages.toLocaleString()} sections from ${sources} source${sources === 1 ? "" : "s"}`
            : "Answers come only from what you uploaded, with the sections they rely on."
        }
        action={
          building ? (
            <Badge tone="accent">
              <Spinner className="mr-1.5" />
              Indexing {embedded.toLocaleString()} / {passages.toLocaleString()}
            </Badge>
          ) : semanticReady ? (
            <Badge tone="good">Semantic + keyword</Badge>
          ) : status?.semantic.available && passages > embedded ? (
            <Button size="sm" onClick={() => void buildIndex()}>
              Build semantic index
            </Button>
          ) : passages > 0 ? (
            <Badge tone="neutral">Keyword search</Badge>
          ) : undefined
        }
      />

      {suite ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2 text-xs text-ink-faint">
          <span>
            Test suite: {suite.total} case{suite.total === 1 ? "" : "s"} ({suite.approved} approved)
            {suite.total === 0 ? " — generate cases to ask about them" : ""}
          </span>
          {suite.editable ? (
            <Button size="sm" onClick={() => setAdding((open) => !open)}>
              {adding ? "Close" : "Add a case"}
            </Button>
          ) : (
            <span>A run is in progress</span>
          )}
        </div>
      ) : null}

      <div className="space-y-3 px-4 py-3">
        {adding && suite ? (
          <AddCase
            runId={suite.runId}
            onAdded={(id) => {
              setAdding(false);
              setNotice(`Added ${id}. It is in the suite and searchable now.`);
              onSuiteChange();
              autoStarted.current = false;
              void load();
            }}
          />
        ) : null}
        {notice ? (
          <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-400">
            {notice}
          </p>
        ) : null}
        {indexError ? (
          <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
            Semantic indexing stopped: {indexError} Keyword search still works.
          </p>
        ) : null}
        {status && !status.semantic.available && passages > 0 ? (
          <p className="text-xs text-ink-faint">
            Searching by keywords. Add an OpenRouter or Gemini key in Settings to also match by meaning.
          </p>
        ) : null}
        {status?.skipped.length ? (
          <p className="text-xs text-ink-faint">
            Not searchable: {status.skipped.map((s) => s.name).join(", ")} — {status.skipped[0].reason}
          </p>
        ) : null}

        {noDocs ? (
          <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-ink-faint">
            Upload documents with readable text to start asking questions.
          </div>
        ) : (
          <>
            <div className="max-h-[28rem] min-h-24 space-y-3 overflow-y-auto pr-1">
              {messages.length === 0 && !busy ? (
                <div className="space-y-2 py-2">
                  <p className="text-xs text-ink-faint">Try one of these, or ask your own:</p>
                  <div className="flex flex-wrap gap-2">
                    {examples.map((example) => (
                      <button
                        key={example}
                        disabled={!canAsk}
                        onClick={() => void send(example)}
                        className="rounded-lg border border-line px-2.5 py-1.5 text-left text-xs text-ink-soft transition hover:bg-canvas disabled:opacity-45"
                      >
                        {example}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {messages.map((message, i) =>
                message.role === "user" ? (
                  <div key={i} className="flex justify-end">
                    <p className="max-w-[85%] whitespace-pre-wrap rounded-xl bg-accent px-3.5 py-2 text-sm text-white dark:text-[#16150f]">
                      {message.content}
                    </p>
                  </div>
                ) : (
                  <Reply
                    key={i}
                    message={message}
                    editable={Boolean(suite?.editable)}
                    removed={removed}
                    onToggle={(c, remove) => void toggleCase(c, remove)}
                  />
                ),
              )}
              {busy ? (
                <div className="flex items-center gap-2 text-xs text-ink-faint">
                  <Spinner /> Searching the documents…
                </div>
              ) : null}
              <div ref={endRef} />
            </div>

            {error ? (
              <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-400">{error}</p>
            ) : null}

            <form
              className="flex items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void send(input);
              }}
            >
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void send(input);
                  }
                }}
                rows={2}
                maxLength={2000}
                disabled={!canAsk}
                placeholder={canAsk ? "Ask about your documents…" : "Add an API key in Settings to ask questions."}
                className="min-h-[2.75rem] flex-1 resize-none rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink outline-none placeholder:text-ink-faint focus:border-accent disabled:opacity-60"
              />
              <Button variant="primary" type="submit" disabled={busy || !canAsk || !input.trim()}>
                Ask
              </Button>
            </form>
          </>
        )}
      </div>
    </Card>
  );
}
