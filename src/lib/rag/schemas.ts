// Strict structured-output providers need every property listed as required, so
// "optional" fields are modelled as empty values instead.

export const ragPlanSchema = {
  type: "object",
  additionalProperties: false,
  required: ["action", "queries", "clarification"],
  properties: {
    action: { type: "string", enum: ["search", "clarify"] },
    queries: {
      type: "array",
      items: { type: "string" },
      description: "One to three standalone search queries. Empty when clarifying.",
    },
    clarification: {
      type: "string",
      description: "A single short question for the user. Empty when searching.",
    },
  },
} as const;

export const ragGradeSchema = {
  type: "object",
  additionalProperties: false,
  required: ["sufficient", "missing", "followupQueries"],
  properties: {
    sufficient: {
      type: "boolean",
      description: "True when the passages contain what is needed to answer.",
    },
    missing: { type: "string", description: "What is still missing. Empty when sufficient." },
    followupQueries: {
      type: "array",
      items: { type: "string" },
      description: "Up to two new queries, in different words, likely to find what is missing.",
    },
  },
} as const;

export const ragExtractSchema = {
  type: "object",
  additionalProperties: false,
  required: ["answerable", "facts", "conflicts", "missing"],
  properties: {
    answerable: {
      type: "boolean",
      description: "True when the passages contain at least part of the answer.",
    },
    facts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["text", "sources"],
        properties: {
          text: {
            type: "string",
            description:
              "One self-contained statement that names its subject, with numbers, ids, field names, error codes and expected values exactly as written.",
          },
          sources: {
            type: "array",
            items: { type: "integer" },
            description: "The numbers of the passages that state it.",
          },
        },
      },
    },
    conflicts: {
      type: "array",
      items: { type: "string" },
      description:
        "One sentence per disagreement, naming the documents and what each says. Empty when there are none.",
    },
    missing: {
      type: "string",
      description:
        "One sentence on what the passages do not cover. Empty when nothing is missing.",
    },
  },
} as const;

export const ragFormatSchema = {
  type: "object",
  additionalProperties: false,
  required: ["answer"],
  properties: {
    answer: { type: "string", description: "The finished answer, in Markdown." },
  },
} as const;
