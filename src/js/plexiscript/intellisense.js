/**
 * Lightweight, dependency-free completion engine for Plexiscript.
 *
 * Provides language keyword/snippet completions and a pure suggestion filter
 * so IntelliSense works even without the @codemirror/autocomplete package.
 * The editor layer triggers it on Ctrl+Space (or a partial word) and renders
 * the results in a small popup; this module only computes *what* to suggest.
 */

const KEYWORDS = {
    javascript: [
        "function", "const", "let", "var", "return", "if", "else", "for", "while",
        "do", "switch", "case", "break", "continue", "try", "catch", "finally",
        "throw", "new", "class", "extends", "super", "import", "export", "default",
        "async", "await", "typeof", "instanceof", "in", "of", "null", "undefined",
        "true", "false", "this",
    ],
    typescript: [
        "function", "const", "let", "var", "return", "if", "else", "for", "while",
        "interface", "type", "enum", "namespace", "declare", "readonly", "implements",
        "extends", "as", "satisfies", "keyof", "typeof", "infer", "never", "unknown",
        "any", "boolean", "string", "number", "void", "async", "await", "class",
    ],
    python: [
        "def", "return", "if", "elif", "else", "for", "while", "break", "continue",
        "try", "except", "finally", "raise", "with", "as", "import", "from", "class",
        "pass", "lambda", "yield", "global", "nonlocal", "assert", "del", "in",
        "is", "not", "and", "or", "None", "True", "False", "self",
    ],
    json: [],
    markdown: ["# ", "## ", "### ", "**", "*", "`", "- ", "1. ", "> ", "[", "![", "---"],
    html: [
        "<div>", "<span>", "<p>", "<a href=\"\">", "<img src=\"\" alt=\"\">", "<ul>",
        "<li>", "<h1>", "<h2>", "<h3>", "<table>", "<tr>", "<td>", "<form>",
        "<input>", "<button>", "<script>", "<style>", "<section>", "<header>",
    ],
    css: [
        "color", "background", "background-color", "border", "border-radius",
        "margin", "padding", "font-family", "font-size", "font-weight", "display",
        "flex", "grid", "position", "top", "left", "width", "height", "z-index",
    ],
    plaintext: [],
};

// Snippet completions: a label plus the full text to insert (with a `$` caret
// placeholder the editor can position on).
const SNIPPETS = {
    javascript: [
        { label: "function", insert: "function ${1:name}(${2}) {\n  ${3}\n}" },
        { label: "arrow", insert: "(${1}) => ${2}" },
        { label: "forof", insert: "for (const ${1} of ${2}) {\n  ${3}\n}" },
        { label: "trycatch", insert: "try {\n  ${1}\n} catch (${2:err}) {\n  ${3}\n}" },
    ],
    typescript: [
        { label: "interface", insert: "interface ${1:Name} {\n  ${2}\n}" },
        { label: "function", insert: "function ${1:name}(${2}): ${3:void} {\n  ${4}\n}" },
    ],
    python: [
        { label: "def", insert: "def ${1:name}(${2}):\n    ${3}" },
        { label: "ifmain", insert: "if __name__ == \"__main__\":\n    ${1}" },
        { label: "class", insert: "class ${1:Name}:\n    def __init__(self${2}):\n        ${3}" },
    ],
    html: [
        { label: "a", insert: "<a href=\"${1}\">${2}</a>" },
        { label: "img", insert: "<img src=\"${1}\" alt=\"${2}\">" },
    ],
};

/**
 * Return the completion keywords for a language (empty list if unknown).
 * @param {string} language
 * @returns {string[]}
 */
export function completionKeywords(language) {
    return (KEYWORDS[language] || []).slice();
}

/**
 * Return the snippet completions for a language (empty list if unknown).
 * @param {string} language
 * @returns {Array<{label:string, insert:string}>}
 */
export function completionSnippets(language) {
    return (SNIPPETS[language] || []).slice();
}

/**
 * Suggest completions for a word prefix in the given language.
 *
 * Keywords and snippets whose label starts with the (case-insensitive) prefix
 * are returned, snippets first, deduplicated by label. Never returns more than
 * `limit` entries.
 *
 * @param {string} language
 * @param {string} prefix
 * @param {number} [limit=50]
 * @returns {Array<{label:string, insert?:string}>}
 */
export function suggestCompletions(language, prefix, limit) {
    const max = Math.max(1, Math.min(Number(limit) || 50, 200));
    const p = String(prefix == null ? "" : prefix).toLowerCase();
    const seen = new Set();
    const out = [];
    const push = (label, insert) => {
        if (seen.has(label)) return;
        seen.add(label);
        if (insert != null) out.push({ label, insert });
        else out.push({ label });
    };
    // Snippets first (more useful when the user asks for completions).
    completionSnippets(language).forEach((s) => {
        if (s.label.toLowerCase().startsWith(p)) push(s.label, s.insert);
    });
    completionKeywords(language).forEach((k) => {
        if (k.toLowerCase().startsWith(p)) push(k);
    });
    return out.slice(0, max);
}

/**
 * Expand a TextMate-style snippet template into plain text plus its tab-stop
 * map. Placeholders like `${1:name}`, `${1}`, and `$1` become editable stops;
 * `$0`/`${0}` is the final caret position.
 * @returns {{text:string, stops:Array<{index:number,start:number,end:number,placeholder:string}>, final:number|null}}
 */
export function expandSnippet(template) {
    const source = String(template == null ? '' : template);
    let text = '';
    const occurrences = [];
    let final = null;
    const re = /\$\{(\d+)(?::([^}]*))?\}|\$(\d+)/g;
    let last = 0;
    let m;
    while ((m = re.exec(source)) !== null) {
        text += source.slice(last, m.index);
        const index = Number(m[1] != null ? m[1] : m[3]);
        const placeholder = m[2] != null ? m[2] : '';
        if (index === 0) {
            final = text.length;
        } else {
            const start = text.length;
            text += placeholder;
            occurrences.push({ index, start, end: text.length, placeholder });
        }
        last = re.lastIndex;
    }
    text += source.slice(last);

    // Link every occurrence of the same index into a single multi-range stop
    // (so `for ($1 = 0; $1 < $2; $1++)` yields two stops, not four).
    const byIndex = new Map();
    occurrences.forEach(function (o) {
        if (!byIndex.has(o.index)) byIndex.set(o.index, []);
        byIndex.get(o.index).push(o);
    });
    const stops = [];
    byIndex.forEach(function (list, index) {
        stops.push({
            index,
            ranges: list.map(function (o) { return { start: o.start, end: o.end }; }),
        });
    });
    stops.sort(function (a, b) { return a.index - b.index; });
    return { text, stops, final };
}

/**
 * Determine whether a completion should be triggered automatically after
 * typing `char` following `prev` (e.g. a word character after 2+ letters).
 * @param {string} prev
 * @param {string} char
 * @returns {boolean}
 */
export function shouldAutoComplete(prev, char) {
    if (!char) return false;
    return /^[A-Za-z0-9_]$/.test(char) && /[A-Za-z_]{2}$/.test(prev);
}
