// Parser for to-read lists kept in Obsidian/markdown. Tolerant by design:
// it extracts a best-guess title/author per line and the review UI lets the
// user correct anything — no parse result is ever trusted blindly.

export interface ParsedLine {
  rawLine: string;
  title: string;
  author?: string;
}

const LIST_PREFIX = /^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s*(?:\[[ xX]\]\s*)?/;
const SKIP_LINE = /^\s*(?:#{1,6}\s|---\s*$|===\s*$)/;

export function parseObsidianList(markdown: string): ParsedLine[] {
  const out: ParsedLine[] = [];
  let inCodeFence = false;

  for (const rawLine of markdown.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(rawLine)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence || !rawLine.trim() || SKIP_LINE.test(rawLine)) continue;

    let text = rawLine.replace(LIST_PREFIX, '').trim();
    text = stripMarkdown(text);
    if (text.length < 2) continue;

    out.push({ rawLine: rawLine.trim(), ...splitTitleAuthor(text) });
  }
  return out;
}

function stripMarkdown(text: string): string {
  return text
    .replace(/%%.*?%%/g, '') // obsidian comments
    .replace(/\[\[([^\]|]*)\|?([^\]]*)\]\]/g, (_m, target, alias) => alias || target) // [[wikilinks]]
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // [md](links)
    .replace(/(\*\*|__|\*|_|==|~~|`)/g, '') // emphasis/highlight/code markers
    .replace(/(^|\s)#[\w/-]+/g, ' ') // #tags
    .replace(/\s+/g, ' ')
    .trim();
}

/** Heuristics: "Title by Author", "Title - Author" (hyphen/en/em dash),
 * otherwise the whole line is the title. */
function splitTitleAuthor(text: string): { title: string; author?: string } {
  const byMatch = text.match(/^(.{2,}?)\s+by\s+(.{2,})$/i);
  if (byMatch) return { title: clean(byMatch[1]), author: clean(byMatch[2]) };

  const dashMatch = text.match(/^(.{2,}?)\s+[-–—]\s+(.{2,})$/);
  if (dashMatch) return { title: clean(dashMatch[1]), author: clean(dashMatch[2]) };

  return { title: clean(text) };
}

function clean(s: string): string {
  return s.trim().replace(/^["'“”]+|["'“”]+$/g, '').replace(/[,;.]+$/, '').trim();
}
