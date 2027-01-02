type Kind = "code" | "literal" | "block-comment" | "line-comment";

interface Char {
  ch: string;
  line: number;
  col: number;
}

const ENCODED_RAW_STRING = /(?:u8|u|U|L)?R"([^()\s\\"]{0,16})\(/y;
const WORD = /[\p{L}_][\p{L}\p{N}_]*/uy;
/** A preprocessing number: the `'` in `1'000` separates digits, it does not open a literal. */
const NUMBER = /[0-9](?:[eEpP][+-]|'[A-Za-z0-9_]|[A-Za-z0-9_.])*/y;

function matchAt(re: RegExp, text: string, at: number): RegExpExecArray | null {
  re.lastIndex = at;
  return re.exec(text);
}

/**
 * The one scanner that decides what is a comment or a literal in submitted C++, shared by the
 * model prompt and the hard rules so the two cannot disagree. Like a compiler it joins lines
 * ending in a backslash first, then reads the joined text. Line numbers never change.
 *
 * Comments are always removed. `literals: "blank"` also blanks the inside of string and
 * character literals (hard rules); `"keep"` leaves them as written (model prompt).
 */
export function stripCpp(sourceCode: string, literals: "keep" | "blank"): string[] {
  const lines = sourceCode.split(/\r?\n/);
  const kinds: Kind[][] = lines.map((l) => Array.from({ length: l.length }, () => "code"));

  const chars: Char[] = [];
  lines.forEach((text, line) => {
    const splice = line < lines.length - 1 ? /\\[ \t]*$/.exec(text) : null;
    const end = splice ? splice.index : text.length;
    for (let col = 0; col < end; col++) chars.push({ ch: text[col] ?? "", line, col });
    if (!splice && line < lines.length - 1) chars.push({ ch: "\n", line, col: text.length });
  });
  const joined = chars.map((c) => c.ch).join("");

  // Marks [from, to) in the joined text, and any backslash-newline that falls inside it.
  const mark = (from: number, to: number, kind: Kind): void => {
    for (let k = from; k < to; k++) {
      const c = chars[k];
      if (!c) continue;
      const row = kinds[c.line];
      if (row && c.col < row.length) row[c.col] = kind;
      const next = chars[k + 1];
      if (row && c.ch !== "\n" && next && next.line !== c.line && k + 1 < to) {
        row.fill(kind, c.col + 1);
        for (let l = c.line + 1; l < next.line; l++) kinds[l]?.fill(kind);
      }
    }
  };

  let i = 0;
  while (i < joined.length) {
    if (joined.startsWith("//", i)) {
      const eol = joined.indexOf("\n", i);
      const end = eol === -1 ? joined.length : eol;
      mark(i, end, "line-comment");
      i = end;
      continue;
    }
    if (joined.startsWith("/*", i)) {
      const close = joined.indexOf("*/", i + 2);
      const end = close === -1 ? joined.length : close + 2;
      mark(i, end, "block-comment");
      i = end;
      continue;
    }
    const raw = matchAt(ENCODED_RAW_STRING, joined, i);
    if (raw) {
      const open = i + raw[0].length;
      const closing = `)${raw[1] ?? ""}"`;
      const close = joined.indexOf(closing, open);
      const end = close === -1 ? joined.length : close;
      mark(open, end, "literal");
      i = close === -1 ? end : close + closing.length;
      continue;
    }
    const token = matchAt(WORD, joined, i) ?? matchAt(NUMBER, joined, i);
    if (token) {
      i += token[0].length;
      continue;
    }
    const quote = joined[i];
    if (quote === '"' || quote === "'") {
      let end = i + 1;
      while (end < joined.length && joined[end] !== quote && joined[end] !== "\n") {
        end += joined[end] === "\\" && joined[end + 1] !== "\n" ? 2 : 1;
      }
      end = Math.min(end, joined.length);
      mark(i + 1, end, "literal");
      i = joined[end] === quote ? end + 1 : end;
      continue;
    }
    i++;
  }

  return lines.map((text, line) => {
    let out = "";
    for (let col = 0; col < text.length; col++) {
      const kind = kinds[line]?.[col] ?? "code";
      if (kind === "line-comment" && literals === "keep") continue;
      const hidden = kind !== "code" && !(kind === "literal" && literals === "keep");
      out += hidden ? " " : (text[col] ?? "");
    }
    return out;
  });
}
