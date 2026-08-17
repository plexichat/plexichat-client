/**
 * Pure table-of-contents logic for PlexiScribe.
 *
 * Scans a document's HTML for headings (h1..h6, or blocks carrying a heading
 * style class) and builds a nested TOC with stable anchor ids. Dependency-free
 * so it can be unit-tested in isolation.
 */

const HEADING_RE = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi;

function stripTags(html) {
  return String(html == null ? "" : html)
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .trim();
}

function escapeHtml(text) {
  return String(text == null ? "" : text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Extract headings from document HTML.
 * @param {string} html
 * @returns {Array<{level:number, text:string, id:string}>}
 */
export function extractHeadings(html) {
  const out = [];
  const re = new RegExp(HEADING_RE.source, "gi");
  let m;
  const seen = {};
  while ((m = re.exec(String(html == null ? "" : html))) !== null) {
    const text = stripTags(m[2]);
    if (!text) continue;
    const base = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "section";
    let id = base;
    let n = 2;
    while (seen[id]) id = base + "-" + n++;
    seen[id] = true;
    out.push({ level: Number(m[1]), text, id });
  }
  return out;
}

/**
 * Build the TOC HTML (flat list with indentation by level).
 * @param {Array<{level:number,text:string,id:string}>} headings
 * @param {string} title - optional TOC title.
 * @returns {string}
 */
export function buildTocHtml(headings, title) {
  const parts = [];
  if (title) parts.push('<h3 class="plexiscribe-toc-title">' + escapeHtml(title) + "</h3>");
  parts.push('<div class="plexiscribe-toc">');
  for (const h of headings || []) {
    const indent = Math.max(0, Math.min(6, h.level - 1)) * 16;
    parts.push(
      '<div class="plexiscribe-toc-row" style="padding-left:' + indent + 'px">' +
        '<a href="#' + escapeHtml(h.id) + '" data-toc-target="' + escapeHtml(h.id) + '">' +
        escapeHtml(h.text) + "</a></div>"
    );
  }
  parts.push("</div>");
  return parts.join("");
}
