// Audit round 1 (PR-S) content checks for the built marketing site.
// Pure functions only: they take HTML strings (or the parsed catalogue) and return a list of problems.
// check.mjs runs them on dist/ and also runs negative controls on deliberately broken copies.
import { readFile } from "node:fs/promises";

export const FORBIDDEN = [
  { name: 'the word "Ready"', re: /\bready\b/i },
  { name: '"NCERT-aligned"', re: /ncert[\s-]*aligned/i },
  { name: '"starting with NCERT"', re: /starting with ncert/i },
  { name: '"beginning with NCERT"', re: /beginning with ncert/i },
];

/** Turn HTML into readable text: drop scripts, styles and tags, decode the few entities we use. */
export function visibleText(html) {
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** Check 2a: none of the banned claim phrases appear in the page text (includes meta description). */
export function forbiddenPhrases(html) {
  const problems = [];
  // Meta descriptions live in attributes, so scan the raw HTML with tags neutralised too.
  const text = visibleText(html) + " " + [...html.matchAll(/content="([^"]*)"/g)].map((m) => m[1]).join(" ");
  for (const f of FORBIDDEN) {
    const m = text.match(f.re);
    if (m) problems.push(`found ${f.name}`);
  }
  return problems;
}

function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([a-zA-Z-:]+)(?:="([^"]*)")?/g)) out[m[1].toLowerCase()] = m[2] ?? "";
  return out;
}

/** Read data-* attributes of every element marked data-catalogue-row. */
export function catalogueRows(html) {
  const rows = [];
  for (const m of html.matchAll(/<(li|tr)\b([^>]*\bdata-catalogue-row\b[^>]*)>([\s\S]*?)<\/\1>/g)) {
    const a = attrs(m[2]);
    const tagText = [...m[3].matchAll(/<span class="tag[^"]*"[^>]*>([\s\S]*?)<\/span>/g)].map((x) => visibleText(x[1]));
    rows.push({
      kind: m[1],
      id: a["data-id"],
      grade: a["data-grade"],
      subject: a["data-subject"],
      books: a["data-books"] ?? "",
      publishers: a["data-publishers"] ?? "",
      status: a["data-status"],
      visibleStatus: tagText[0] ?? "",
    });
  }
  return rows;
}

/** Check 2b and 3: rows on the page must equal launch-catalogue.json, and every status must be an allowed word. */
export function catalogueDrift(html, catalogue) {
  const problems = [];
  const allowed = new Set(catalogue.statusWords);
  const rows = catalogueRows(html);
  if (!rows.length) return ["no data-catalogue-row elements found on the page"];
  const expected = new Map(catalogue.entries.map((e) => [e.id, e]));

  // Every status word rendered anywhere as a chip must be one of the four allowed words.
  for (const m of html.matchAll(/<span class="tag[^"]*"[^>]*>([\s\S]*?)<\/span>/g)) {
    const word = visibleText(m[1]);
    if (!allowed.has(word)) problems.push(`status chip "${word}" is not one of the four allowed words`);
  }

  // The redesigned home page shows each book once (grade tabs, <li> rows), so only check row kinds that are on the page.
  for (const kind of ["li", "tr"].filter((k) => rows.some((r) => r.kind === k))) {
    const seen = new Map();
    for (const r of rows.filter((x) => x.kind === kind)) {
      if (seen.has(r.id)) problems.push(`${kind} row "${r.id}" appears twice`);
      seen.set(r.id, r);
      const e = expected.get(r.id);
      if (!e) { problems.push(`${kind} row "${r.id}" is not in launch-catalogue.json`); continue; }
      const books = e.books.map((b) => b.title).join(" | ");
      const pubs = e.books.map((b) => b.publisher).join(" | ");
      if (String(e.grade) !== r.grade) problems.push(`${kind} "${r.id}": grade ${r.grade} != ${e.grade}`);
      if (e.subject !== r.subject) problems.push(`${kind} "${r.id}": subject "${r.subject}" != "${e.subject}"`);
      if (books !== r.books) problems.push(`${kind} "${r.id}": books "${r.books}" != "${books}"`);
      if (pubs !== r.publishers) problems.push(`${kind} "${r.id}": publishers "${r.publishers}" != "${pubs}"`);
      if (e.status !== r.status) problems.push(`${kind} "${r.id}": status "${r.status}" != "${e.status}"`);
      if (r.visibleStatus !== r.status) problems.push(`${kind} "${r.id}": visible chip "${r.visibleStatus}" != data-status "${r.status}"`);
    }
    for (const id of expected.keys()) if (!seen.has(id)) problems.push(`${kind}: catalogue entry "${id}" is missing from the page`);
  }
  return problems;
}
