// The part of markdown that chat models write: headings, lists, tables, bold,
// italic and code. It only ever builds React elements, so nothing in a reply
// can run as HTML. Anything else stays as the text that was written.
import { Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from "@heroui/react";

const HEADING = /^\s*#{1,6}\s+(.*)$/;
const ITEM = /^(\s*)(?:([-*+])|(\d+)[.)])\s+(.*)$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
// The dashes under a table's first row.
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

// A star next to a space is a multiplication sign, not emphasis.
const INLINE = /(`[^`]+`|\*\*(?!\s).+?(?<!\s)\*\*|\*(?![\s*])[^*]*[^*\s]\*)/;

function inline(text) {
  return text.split(INLINE).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith("`")) return <code key={i} className="rounded bg-default-100 px-1">{part.slice(1, -1)}</code>;
    if (part.startsWith("**")) return <strong key={i} className="font-semibold">{inline(part.slice(2, -2))}</strong>;
    return <em key={i}>{inline(part.slice(1, -1))}</em>;
  });
}

const cells = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/)
  .map((cell) => cell.trim().replaceAll("\\|", "|"));

const startsTable = (lines, i) =>
  lines[i].includes("|") && (lines[i + 1] ?? "").includes("|") && DIVIDER.test(lines[i + 1]);

const startsBlock = (lines, i) =>
  !lines[i].trim() || HEADING.test(lines[i]) || ITEM.test(lines[i]) || RULE.test(lines[i]) || startsTable(lines, i);

// Items indented further than the first belong to the item above them.
function toList(items) {
  const [first] = items;
  const entries = [];
  for (const item of items) {
    if (item.indent > first.indent && entries.length) entries.at(-1).under.push(item);
    else entries.push({ ...item, under: [] });
  }
  return { type: "list", ordered: first.ordered, start: first.number, entries };
}

function toBlocks(text) {
  const lines = text.split(/\r?\n/);
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const heading = line.match(HEADING);
    if (!line.trim()) {
      i += 1;
    } else if (heading) {
      blocks.push({ type: "heading", text: heading[1] });
      i += 1;
    } else if (RULE.test(line)) {
      blocks.push({ type: "rule" });
      i += 1;
    } else if (startsTable(lines, i)) {
      const head = cells(line);
      const ends = cells(lines[i + 1]).map((cell) => cell.endsWith(":") && !cell.startsWith(":"));
      const rows = [];
      for (i += 2; i < lines.length && lines[i].includes("|"); i += 1) {
        const row = cells(lines[i]);
        // A table needs every row the same width, including a half-written one.
        rows.push(head.map((_, n) => row[n] ?? ""));
      }
      blocks.push({ type: "table", head, ends, rows });
    } else if (ITEM.test(line)) {
      const items = [];
      for (; i < lines.length; i += 1) {
        const item = lines[i].match(ITEM);
        if (item) {
          items.push({ indent: item[1].length, ordered: Boolean(item[3]), number: Number(item[3] ?? 1), text: item[4] });
        } else if (/^\s+\S/.test(lines[i])) {
          items.at(-1).text += ` ${lines[i].trim()}`;
        } else if (!(lines[i].trim() === "" && ITEM.test(lines[i + 1] ?? ""))) {
          break;
        }
      }
      blocks.push(toList(items));
    } else {
      const words = [line];
      for (i += 1; i < lines.length && !startsBlock(lines, i); i += 1) words.push(lines[i]);
      blocks.push({ type: "text", text: words.join("\n") });
    }
  }
  return blocks;
}

function List({ list }) {
  const Tag = list.ordered ? "ol" : "ul";
  return (
    <Tag start={list.ordered ? list.start : undefined}
      className={`flex flex-col gap-1 pl-5 ${list.ordered ? "list-decimal" : "list-disc"}`}>
      {list.entries.map((entry, i) => (
        <li key={i}>
          {inline(entry.text)}
          {entry.under.length > 0 && <div className="mt-1"><List list={toList(entry.under)} /></div>}
        </li>
      ))}
    </Tag>
  );
}

function ReplyTable({ head, ends, rows }) {
  const align = (n) => (ends[n] ? "end" : "start");
  return (
    <div className="table-scroll">
      <Table aria-label="Table in Zuri's reply" removeWrapper isStriped isCompact>
        <TableHeader>
          {head.map((cell, n) => <TableColumn key={n} align={align(n)}>{inline(cell)}</TableColumn>)}
        </TableHeader>
        <TableBody>
          {rows.map((row, r) => (
            <TableRow key={r}>
              {row.map((cell, n) => <TableCell key={n} className="tabular-nums">{inline(cell)}</TableCell>)}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function Markdown({ text }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {toBlocks(text).map((block, i) => {
        if (block.type === "heading") return <h3 key={i} className="font-semibold">{inline(block.text)}</h3>;
        if (block.type === "rule") return <hr key={i} className="border-divider" />;
        if (block.type === "table") return <ReplyTable key={i} {...block} />;
        if (block.type === "list") return <List key={i} list={block} />;
        return <p key={i} className="whitespace-pre-line">{inline(block.text)}</p>;
      })}
    </div>
  );
}
