import { LlmError } from "../providers/types.ts";

export interface AskFailure {
  status: number;
  message: string;
}

/**
 * Turns a failed model call into something the person asking can act on. Provider
 * messages are already written for that, so most pass through; the two that are
 * about the generator rather than about Ask are reworded. Null means it is not a
 * model failure and should stay a generic error.
 */
export function describeAskFailure(error: unknown): AskFailure | null {
  if (!(error instanceof LlmError)) return null;
  const message = error.message;
  const stage = /\(while [^)]+\)\s*$/.exec(message)?.[0] ?? "";
  const tail = stage ? ` ${stage}` : "";

  if (/^Cancelled\./.test(message)) return { status: 400, message: "Cancelled." };
  if (/token ceiling/i.test(message)) {
    return {
      status: 502,
      message: `The model ran out of room before it finished. Try a narrower question, or choose a model with a larger output limit in Settings.${tail}`,
    };
  }
  if (/rate limited/i.test(message)) {
    return {
      status: 429,
      message: `The model provider is rate limiting requests. Wait a moment and ask again.${tail}`,
    };
  }
  return { status: 502, message };
}
