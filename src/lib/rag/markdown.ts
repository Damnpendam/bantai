/**
 * Just enough Markdown for what the answer formatter is told it may write:
 * paragraphs, numbered and bullet lists (steps may be nested), short headings,
 * tables, **bold** and `code`. Nothing else is interpreted, and nothing is ever
 * turned into HTML: the result is plain data for the UI to render as text.
 */

export interface Inline {
  t: "text" | "bold" | "code";
  v: string;
}

export interface ListItem {
  inline: Inline[];
  children: Block[];
}

export type Block =
  | { type: "p"; inline: Inline[] }
  | { type: "h"; level: 1 | 2 | 3; inline: Inline[] }
  | { type: "list"; ordered: boolean; start: number; items: ListItem[] }
  | { type: "table"; header: Inline[][]; rows: Inline[][][] };

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  for (const part of text.split(/(\*\*[^*\n]+?\*\*|`[^`\n]+`)/)) {
    if (!part) continue;
    if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) {
      out.push({ t: "bold", v: part.slice(2, -2) });
    } else if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) {
      out.push({ t: "code", v: part.slice(1, -1) });
    } else {
      out.push({ t: "text", v: part });
    }
  }
  return out;
}

const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const LIST_ITEM = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/;
const TABLE_ROW = /^\s*\|.*\|?\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

const indentOf = (line: string) => line.length - line.trimStart().length;
const isBlank = (line: string) => line.trim() === "";
const isOrdered = (marker: string) => /\d/.test(marker);

function cells(line: string): Inline[][] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => parseInline(c.trim()));
}

/** The next line that is not blank, so a gap inside a list does not end it. */
function nextContent(lines: string[], from: number): number {
  let i = from;
  while (i < lines.length && isBlank(lines[i])) i += 1;
  return i;
}

function parseList(lines: string[], from: number): { block: Block; next: number } {
  const first = LIST_ITEM.exec(lines[from])!;
  const base = first[1].length;
  const ordered = isOrdered(first[2]);
  const items: ListItem[] = [];
  let i = from;

  while (i < lines.length) {
    const at = nextContent(lines, i);
    const m = at < lines.length ? LIST_ITEM.exec(lines[at]) : null;
    // A new item of this same list, at this indent and of this kind; otherwise the list is over.
    if (!m || m[1].length !== base || isOrdered(m[2]) !== ordered) break;
    i = at + 1;

    let text = m[3];
    const children: Block[] = [];
    for (;;) {
      const peek = nextContent(lines, i);
      if (peek >= lines.length) break;
      const line = lines[peek];
      const deeper = LIST_ITEM.exec(line);
      if (deeper && deeper[1].length > base) {
        const nested = parseList(lines, peek);
        children.push(nested.block);
        i = nested.next;
      } else if (!deeper && indentOf(line) > base && peek === i) {
        // A wrapped line of the same item.
        text += ` ${line.trim()}`;
        i = peek + 1;
      } else {
        break;
      }
    }
    items.push({ inline: parseInline(text), children });
  }

  const start = ordered ? Math.max(1, parseInt(first[2], 10) || 1) : 1;
  return { block: { type: "list", ordered, start, items }, next: i };
}

function startsBlock(lines: string[], i: number): boolean {
  const line = lines[i];
  if (HEADING.test(line) || LIST_ITEM.test(line)) return true;
  return TABLE_ROW.test(line) && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1]);
}

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) {
      i += 1;
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const level = Math.min(heading[1].length, 3) as 1 | 2 | 3;
      blocks.push({ type: "h", level, inline: parseInline(heading[2]) });
      i += 1;
      continue;
    }

    if (TABLE_ROW.test(line) && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1])) {
      const header = cells(line);
      const rows: Inline[][][] = [];
      i += 2;
      while (i < lines.length && !isBlank(lines[i]) && lines[i].includes("|")) {
        rows.push(cells(lines[i]));
        i += 1;
      }
      blocks.push({ type: "table", header, rows });
      continue;
    }

    if (LIST_ITEM.test(line)) {
      const list = parseList(lines, i);
      blocks.push(list.block);
      i = list.next;
      continue;
    }

    const paragraph = [line.trim()];
    i += 1;
    while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines, i)) {
      paragraph.push(lines[i].trim());
      i += 1;
    }
    blocks.push({ type: "p", inline: parseInline(paragraph.join(" ")) });
  }
  return blocks;
}
