"use client";

import { useMemo } from "react";
import { parseMarkdown, type Block, type Inline } from "@/lib/rag/markdown";

function Inlines({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((part, i) =>
        part.t === "bold" ? (
          <strong key={i} className="font-semibold text-ink">
            {part.v}
          </strong>
        ) : part.t === "code" ? (
          <code key={i} className="rounded bg-surface px-1 py-0.5 font-mono text-[12px] ring-1 ring-line">
            {part.v}
          </code>
        ) : (
          <span key={i}>{part.v}</span>
        ),
      )}
    </>
  );
}

function Blocks({ blocks, nested }: { blocks: Block[]; nested?: boolean }) {
  return (
    <>
      {blocks.map((block, i) => {
        if (block.type === "p") {
          return (
            <p key={i}>
              <Inlines parts={block.inline} />
            </p>
          );
        }
        if (block.type === "h") {
          return (
            <p key={i} className="pt-1 text-[13px] font-semibold text-ink">
              <Inlines parts={block.inline} />
            </p>
          );
        }
        if (block.type === "list") {
          const Tag = block.ordered ? "ol" : "ul";
          return (
            <Tag
              key={i}
              start={block.ordered ? block.start : undefined}
              className={`${block.ordered ? "list-decimal" : "list-disc"} space-y-1.5 pl-5 ${nested ? "mt-1.5" : ""}`}
            >
              {block.items.map((item, j) => (
                <li key={j} className="pl-0.5">
                  <Inlines parts={item.inline} />
                  <Blocks blocks={item.children} nested />
                </li>
              ))}
            </Tag>
          );
        }
        return (
          <div key={i} className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr>
                  {block.header.map((cell, j) => (
                    <th key={j} className="border border-line bg-surface px-2 py-1 text-left font-semibold">
                      <Inlines parts={cell} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, j) => (
                  <tr key={j}>
                    {row.map((cell, k) => (
                      <td key={k} className="border border-line px-2 py-1 align-top">
                        <Inlines parts={cell} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </>
  );
}

/** An answer written in the small Markdown subset the formatter is allowed. Text only, never HTML. */
export function Prose({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <div className="space-y-2.5 text-sm leading-relaxed">
      <Blocks blocks={blocks} />
    </div>
  );
}
