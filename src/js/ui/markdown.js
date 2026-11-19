/**
 * Plexichat UI Utilities - Markdown rendering and message scrolling
 */

import { escapeAttribute, escapeCssSelector, escapeHtml, sanitizeUrl } from './sanitize.js';

/**
 * Scroll to a rendered message by id and flash-highlight it.
 * Reused by the pinned-messages "Jump to Message", search results,
 * reply jumps, and the Bookmarks modal.  Highlight re-uses the
 * existing `.message.highlight` CSS animation in messages.css.
 * @param {string|number} messageId
 */
export function scrollToMessage(messageId) {
    if (!messageId) return;

    const attempt = () => {
        // Use the statically imported escaper, not the mutable window bridge:
        // a clobbered bridge would make this selector attacker-controlled.
        const safeId = escapeCssSelector(messageId);
        const el = document.querySelector(`[data-message-id="${safeId}"]`);
        if (!el) return false;

        el.scrollIntoView({ behavior: "smooth", block: "center" });
        // Remove then re-add so the CSS animation restarts on repeated clicks.
        el.classList.remove("highlight");
        void el.offsetWidth;
        el.classList.add("highlight");
        return true;
    };

    if (attempt()) return;
    // Message may not be rendered yet (e.g. we just switched channel and
    // the async render hasn't flushed).  Give it a tick and retry.
    setTimeout(attempt, 200);
}

export function renderMarkdown(text) {
    if (!text) return "";

    const NS = 'MDSENT' + Math.random().toString(36).slice(2) + '_';

    // Extract links before HTML escaping to avoid double-escaping URLs
    // and to prevent bold/italic/strikethrough from corrupting URLs.
    // The label class used to be `[^\]]+`, which also matched `[`. On a
    // message of many `[` characters with no `]`/`](`, each candidate start
    // made `[^\]]+` scan to the end of the string and backtrack one character
    // at a time -- O(n^2) catastrophic backtracking (a 50k-char message took
    // ~4s of main-thread CPU). A markdown label never needs a nested `[`, so
    // excluding it makes each attempt bounded by the text before the next
    // `[` and keeps the whole pass linear. This only narrows what is parsed
    // as a link; sanitizeUrl() still gates every href below.
    const links = [];
    text = text.replace(/\[([^\[\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
        if (/^Attachment:\s/.test(label)) return m;
        // Use the statically imported implementation.  The previous guard
        // tested this import (`typeof sanitizeUrl === "function"`) but then
        // called the unrelated `window.sanitizeUrl` bridge, so rendering a
        // link threw wherever that bridge was absent instead of sanitizing.
        const safe = sanitizeUrl(url);
        if (!safe) return m;
        const i = links.push({ label, url: safe }) - 1;
        return `${NS}L${i}${NS}`;
    });

    // Always escape raw text first — this keeps any user-supplied HTML
    // inert and is the single source of truth for XSS safety.  Everything
    // below operates on the already-escaped string. Use the statically
    // imported escaper: `window.escapeHtml` is a mutable bridge that another
    // script (or DOM clobbering) can replace with an identity function, which
    // turned every markdown message into a stored-XSS sink.
    let src = escapeHtml(text);

    // Pull fenced code blocks out FIRST so their contents are never
    // interpreted as markdown (including inline code).  Then extract
    // inline code from the remaining text.
    const inlineCode = [];
    const codeBlocks = [];
    src = src.replace(/```(?:[a-zA-Z0-9_+-]+)?\n?([\s\S]*?)```/g, (m, code) => {
        const i = codeBlocks.push(code.replace(/\n$/, "")) - 1;
        return `${NS}B${i}${NS}`;
    });
    src = src.replace(/`([^`\n]+)`/g, (m, code) => {
        const i = inlineCode.push(code) - 1;
        return `${NS}I${i}${NS}`;
    });

    const applyInline = (s) => {
        if (!s) return "";
        // Bold: **text** or __text__
        s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
        s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
        // Italic: *text*
        s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
        // Italic: _text_ (not inside words like file_name)
        s = s.replace(/(^|[^a-zA-Z0-9_])_([^_]+)_(?=[^a-zA-Z0-9_]|$)/g, "$1<em>$2</em>");
        // Strikethrough: ~~text~~
        s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
        return s;
    };

    const lines = src.split("\n");
    const out = [];
    let listType = null;
    let listItems = [];
    const flushList = () => {
        if (!listItems.length) return;
        const tag = listType === "ol" ? "ol" : "ul";
        out.push(`<${tag}>` + listItems.map((it) => `<li>${applyInline(it)}</li>`).join("") + `</${tag}>`);
        listItems = [];
        listType = null;
    };

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        // Horizontal rule: --- / *** / ___
        if (/^(\s*[-*_]){3,}\s*$/.test(line)) { flushList(); out.push("<hr>"); continue; }

        // Headings: # .. ######
        const heading = line.match(/^(#{1,6})\s+(.*)$/);
        if (heading) {
            flushList();
            const lvl = heading[1].length;
            out.push(`<h${lvl}>${applyInline(heading[2])}</h${lvl}>`);
            continue;
        }

        // Blockquote: one or more consecutive &gt; lines (">" is escaped to &gt;)
        if (/^\s*&gt;\s?/.test(line)) {
            flushList();
            const quote = [];
            while (i < lines.length && /^\s*&gt;\s?/.test(lines[i])) {
                quote.push(lines[i].replace(/^\s*&gt;\s?/, ""));
                i++;
            }
            i--;
            out.push(`<blockquote>${applyInline(quote.join("<br>"))}</blockquote>`);
            continue;
        }

        // Lists: - / * / + or 1.
        const ul = line.match(/^\s*[-*+]\s+(.*)$/);
        const ol = line.match(/^\s*\d+\.\s+(.*)$/);
        if (ul || ol) {
            const type = ul ? "ul" : "ol";
            if (listType && listType !== type) flushList();
            listType = type;
            listItems.push(ul ? ul[1] : ol[1]);
            continue;
        }

        flushList();
        if (line.trim() === "") continue;

        // Paragraph: gather consecutive plain lines.
        const para = [line];
        i++;
        while (
            i < lines.length &&
            lines[i].trim() !== "" &&
            !/^(#{1,6})\s/.test(lines[i]) &&
            !/^\s*&gt;\s?/.test(lines[i]) &&
            !/^\s*[-*+]\s+/.test(lines[i]) &&
            !/^\s*\d+\.\s+/.test(lines[i]) &&
            !/^(\s*[-*_]){3,}\s*$/.test(lines[i])
        ) {
            para.push(lines[i]);
            i++;
        }
        i--;
        out.push(`<p>${applyInline(para.join("<br>"))}</p>`);
    }
    flushList();

    let html = out.join("");
    html = html.replace(new RegExp(`${NS}I(\\d+)${NS}`, 'g'), (m, i) => {
        return inlineCode[+i] != null ? `<code class="md-inline-code">${inlineCode[+i]}</code>` : '';
    });
    html = html.replace(new RegExp(`${NS}B(\\d+)${NS}`, 'g'), (m, i) => {
        return codeBlocks[+i] != null ? `<pre class="md-code-block"><code>${codeBlocks[+i]}</code></pre>` : '';
    });
    html = html.replace(new RegExp(`${NS}L(\\d+)${NS}`, 'g'), (m, i) => {
        const link = links[+i];
        if (!link) return '';
        return `<a href="${escapeAttribute(link.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label)}</a>`;
    });
    return html;
}
