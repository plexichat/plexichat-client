/**
 * Plexichat UI Utilities - Markdown rendering and message scrolling
 */

import { escapeAttribute, escapeCssSelector, escapeHtml, sanitizeUrl } from './sanitize.js';

/**
 * renderMarkdown() is the single markdown -> HTML parser behind message
 * content, search results, pins/bookmarks and reply quotes. The same body is
 * re-parsed with identical inputs many times (virtual-list scroll passes,
 * reconnect re-renders, re-opening a thread, duplicating a message into a
 * quote, ...). The parser is pure for a given input: every text node goes
 * through escapeHtml() and every link through sanitizeUrl() on the miss path,
 * so caching the finished HTML can never bypass an XSS / URL guard — the
 * guards still execute in full on every miss.
 *
 * This is a bounded LRU (same policy as ui/avatar.js#_memoDerive): a hit only
 * refreshes recency, and once the cap is reached the least-recently-used key
 * is evicted, so a hostile stream of unique messages cannot grow it without
 * limit. The key is the FULL source text (never a prefix/hash that could
 * collide) plus the options bag and the origin relative URLs resolve against,
 * so a stale cross-origin link can never be served on a different origin.
 */
export const MARKDOWN_CACHE_CAP = 256;
export const markdownCache = new Map();
export const markdownCacheStats = { hits: 0, misses: 0 };

export const MARKDOWN_KEY_MEMO_CAP = 256;
export const markdownKeyMemo = new Map();
export const markdownKeyMemoStats = { builds: 0, hits: 0 };
let _markdownKeyMemoOrigin = null;

function _markdownCacheKey(text, options) {
    let origin = '';
    try {
        origin = (typeof window !== 'undefined' && window.location && window.location.origin) || '';
    } catch { /* non-browser context: no origin to fold in */ }
    // A changed origin invalidates every memoized key, even though the origin
    // is part of each key -- this keeps stale-origin keys from lingering.
    if (_markdownKeyMemoOrigin !== origin) {
        markdownKeyMemo.clear();
        _markdownKeyMemoOrigin = origin;
    }
    const src = String(text);
    // The composite key is a pure function of (origin, fullText, options) and
    // the common render passes no options. Keying the memo by the SOURCE
    // string lets the engine reuse the hash it already cached on that string,
    // so a repeat render is O(1) instead of re-running JSON.stringify over
    // the whole message on every cache hit. A hit returns the exact key
    // string markdownCache was populated with, so its hash is cached too.
    // FIFO eviction: the hit path stays a single lookup, matching the
    // deliberate policy of the escape memo in ui/sanitize.js.
    if (options == null) {
        const memoized = markdownKeyMemo.get(src);
        if (memoized !== undefined) {
            markdownKeyMemoStats.hits += 1;
            return memoized;
        }
        markdownKeyMemoStats.builds += 1;
        const key = JSON.stringify([origin, src, null]);
        if (markdownKeyMemo.size >= MARKDOWN_KEY_MEMO_CAP) {
            const oldest = markdownKeyMemo.keys().next().value;
            if (oldest !== undefined) markdownKeyMemo.delete(oldest);
        }
        markdownKeyMemo.set(src, key);
        return key;
    }
    // Options-bearing renders are rare (renderer flags) and an options bag has
    // no cheap identity, so they keep the unambiguous JSON key as-is.
    return JSON.stringify([origin, src, options]);
}

function _memoMarkdown(cache, cap, key, compute) {
    const cached = cache.get(key);
    if (cached !== undefined) {
        markdownCacheStats.hits += 1;
        // Refresh LRU recency so hot messages survive eviction.
        cache.delete(key);
        cache.set(key, cached);
        return cached;
    }
    markdownCacheStats.misses += 1;
    const value = compute();
    if (cache.size >= cap) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, value);
    return value;
}

/** Drop every memoized render (e.g. after a capability/origin change). */
export function clearMarkdownCache() {
    markdownCache.clear();
}

/**
 * Placeholder-restoration regexes for renderMarkdownUncached(). Every
 * uncached render (each new message, every virtual-list scroll pass that
 * evicted the memo, reconnect, thread reopen, quote) compiled three fresh
 * global RegExp objects from the sentinel namespace. The namespace and the
 * three patterns are pure constants, so build them lazily exactly once and
 * share the single set. Only three fixed expressions are ever created, so
 * the set is bounded; no user value is ever stored as a key. The sentinel
 * is generated once per session (never emitted in finished HTML), so this
 * cannot weaken the escaping guards that run on every render.
 */
const MARKDOWN_NS = 'MDSENT' + Math.random().toString(36).slice(2) + '_';
let _markdownPlaceholderRegexes = null;
export const markdownPlaceholderRegexStats = { builds: 0 };

export function getMarkdownPlaceholderRegexes() {
    if (_markdownPlaceholderRegexes === null) {
        _markdownPlaceholderRegexes = Object.freeze({
            inline: new RegExp(`${MARKDOWN_NS}I(\\d+)${MARKDOWN_NS}`, 'g'),
            block: new RegExp(`${MARKDOWN_NS}B(\\d+)${MARKDOWN_NS}`, 'g'),
            link: new RegExp(`${MARKDOWN_NS}L(\\d+)${MARKDOWN_NS}`, 'g'),
        });
        markdownPlaceholderRegexStats.builds += 1;
    }
    // These are global regexes. String.prototype.replace resets lastIndex
    // itself, but reset here too so the shared objects never carry exec
    // state into any other consumer.
    for (const rx of Object.values(_markdownPlaceholderRegexes)) rx.lastIndex = 0;
    return _markdownPlaceholderRegexes;
}

/** Diagnostics/maintenance seam: drop the shared regexes and reset the counter. */
export function clearMarkdownPlaceholderRegexes() {
    _markdownPlaceholderRegexes = null;
    markdownPlaceholderRegexStats.builds = 0;
}

/** True when the user asked the OS to minimise non-essential motion. */
function prefersReducedMotion() {
    return typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Persistent polite status region used when a message jump cannot find its target. */
const MESSAGE_JUMP_STATUS_ID = 'message-jump-live-region';
const MESSAGE_NOT_FOUND_TEXT = 'Message not found.';

/**
 * Announce a failed message jump to assistive tech. A target that is not in
 * the loaded window cannot be focused, and callers such as search-result
 * activation hide their dialog after the jump -- without feedback that drops
 * focus to <body>. Mirror the failure into one visually-hidden polite region,
 * following the other *-live-status helpers. Defensive no-op when the
 * document stub does not expose the required DOM APIs.
 */
function announceMessageNotFound() {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return false;
    let region = document.getElementById(MESSAGE_JUMP_STATUS_ID);
    if (!region) {
        if (typeof document.createElement !== 'function') return false;
        region = document.createElement('div');
        region.id = MESSAGE_JUMP_STATUS_ID;
        region.className = 'pcx-sr-only';
        region.setAttribute('role', 'status');
        region.setAttribute('aria-live', 'polite');
        region.setAttribute('aria-atomic', 'true');
        region.textContent = '';
        const parent = document.body || document.documentElement;
        if (!parent || typeof parent.appendChild !== 'function') return false;
        parent.appendChild(region);
    }
    region.textContent = MESSAGE_NOT_FOUND_TEXT;
    return true;
}

/** Visible notice shown when a message jump cannot find its target. */
const MESSAGE_JUMP_NOTICE_ID = 'message-jump-notice';
const MESSAGE_NOT_FOUND_VISIBLE_TEXT = 'Message not found. It may not be loaded yet.';

/**
 * Show a VISIBLE explanation + retry affordance for a failed jump.
 *
 * announceMessageNotFound() above only writes to a visually-hidden live
 * region: screen-reader users hear the failure, but sighted users get
 * nothing at all. Every caller closes its origin UI around the jump
 * (bookmarks/pinned close their modal, search hides its dialog), so a
 * cross-channel or outside-the-loaded-window target used to fail in
 * complete silence -- modal gone, no message, no reason, and no way to
 * retry once the target finally renders without re-opening the origin
 * picker. Render the failure into the shared toast stack (the same
 * `.toast.warning` surface and `#toast-container` pattern ui/toast.js
 * uses, so it is fixed-position and readable) with a Retry button that
 * re-runs this same jump for the same id; a successful retry removes
 * the notice. The sr-only region remains the announcement channel, so
 * the notice itself carries no extra live-region semantics (that would
 * double-announce). Capability checks run BEFORE mutating any created
 * node, and the whole helper is a defensive no-op under document stubs
 * that do not expose the full DOM surface.
 */
function showMessageJumpRetryNotice(messageId) {
    try {
        if (typeof document === 'undefined'
            || typeof document.createElement !== 'function'
            || typeof document.getElementById !== 'function') return false;

        // A notice left over from an earlier failed jump may be bound to a
        // different message id; drop it so Retry always targets the latest.
        const stale = document.getElementById(MESSAGE_JUMP_NOTICE_ID);
        if (stale) {
            if (typeof stale.remove !== 'function') return true;
            stale.remove();
        }

        const notice = document.createElement('div');
        if (!notice || typeof notice.appendChild !== 'function'
            || typeof notice.addEventListener !== 'function'
            || typeof notice.remove !== 'function'
            || typeof notice.setAttribute !== 'function') return false;
        notice.id = MESSAGE_JUMP_NOTICE_ID;
        notice.className = 'toast warning';
        notice.setAttribute('data-message-jump-notice', '');

        const text = document.createElement('span');
        if (!text || typeof text.appendChild !== 'function') return false;
        text.className = 'pcx-toast-message';
        text.textContent = MESSAGE_NOT_FOUND_VISIBLE_TEXT;
        notice.appendChild(text);

        const retry = document.createElement('button');
        if (!retry || typeof retry.addEventListener !== 'function'
            || typeof retry.setAttribute !== 'function') return false;
        retry.type = 'button';
        retry.className = 'btn btn-small btn-secondary';
        retry.textContent = 'Retry';
        retry.setAttribute('aria-label', 'Retry jumping to the message');
        retry.addEventListener('click', () => {
            notice.remove();
            scrollToMessage(messageId);
        });
        notice.appendChild(retry);

        const dismiss = document.createElement('button');
        if (!dismiss || typeof dismiss.addEventListener !== 'function'
            || typeof dismiss.setAttribute !== 'function') return false;
        dismiss.type = 'button';
        dismiss.className = 'pcx-toast-close';
        dismiss.textContent = '';
        dismiss.setAttribute('aria-label', 'Dismiss');
        dismiss.addEventListener('click', () => notice.remove());
        notice.appendChild(dismiss);

        // Land in the shared toast stack when present; create it the same
        // way showToast() does so the notice is actually visible.
        let container = document.getElementById('toast-container');
        if (!container) {
            container = document.createElement('div');
            if (!container || typeof container.appendChild !== 'function') return false;
            container.id = 'toast-container';
            container.className = 'toast-container';
            const parent = document.body || document.documentElement;
            if (!parent || typeof parent.appendChild !== 'function') return false;
            parent.appendChild(container);
        }
        if (typeof container.appendChild !== 'function') return false;
        container.appendChild(notice);
        return true;
    } catch {
        return false;
    }
}

/** Remove any visible failed-jump notice (e.g. after a successful jump). */
function dismissMessageJumpRetryNotice() {
    try {
        if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
        const notice = document.getElementById(MESSAGE_JUMP_NOTICE_ID);
        if (notice && typeof notice.remove === 'function') notice.remove();
    } catch { /* a stale notice must never break a successful jump */ }
}

/* The .message.highlight cue lasts 2.5s (features/messages.css). Under
   prefers-reduced-motion the animation is replaced by a static accent
   background for that same window, so the class must be removed when the cue
   ends -- otherwise the fallback would linger forever. Keep one highlighted
   message at a time: a later jump moves the cue instead of stacking it. */
const MESSAGE_HIGHLIGHT_MS = 2500;
let _highlightedMessage = null;
let _messageHighlightTimer = 0;

/* A jump target can be older than the first loaded page: channels mount the
   newest page and page backwards only when the reader scrolls up. Without
   paging here, a valid message permalink (or bookmark/notification jump) to an
   old message always ended in the not-found notice. The page count is bounded
   so a missing id cannot drive an unbounded stream of requests, and the
   render-settle poll covers MessageUI's 500ms render throttle after each page. */
export const MAX_JUMP_LOAD_PAGES = 12;
const JUMP_RENDER_SETTLE_MS = 50;
const JUMP_RENDER_SETTLE_TRIES = 12;

/**
 * Resolve the plumbing a jump needs to page older history, or null when the
 * page does not expose it (unit stubs, non-chat surfaces).
 */
function jumpHistoryContext() {
    try {
        const state = globalThis.AppState || globalThis.window?.AppState;
        const channelId = state?.currentChannel?.id;
        if (channelId == null || !state?.messages
            || !Array.isArray(state.messages[channelId])) return null;
        const manager = globalThis.window?.MessageState;
        const loader = manager?.loadMoreMessages;
        if (typeof loader !== 'function') return null;
        const list = typeof document !== 'undefined' && typeof document.getElementById === 'function'
            ? document.getElementById('messages-list')
            : null;
        if (!list) return null;
        const container = (typeof list.closest === 'function' && list.closest('.messages-container'))
            || list.parentElement || list;
        return { state, channelId, manager, loader, container };
    } catch {
        return null;
    }
}

function hasLoadedMessage(messages, messageId) {
    return (messages || []).some((message) => String(message?.id) === String(messageId));
}

/**
 * Page older messages toward a jump target through the live message state.
 * Resolves true once the target is in the loaded channel array; the caller
 * still has to wait for the throttled render to mount the row.
 *
 * @param {string|number} messageId
 * @returns {Promise<boolean>}
 */
async function loadOlderPagesToward(messageId) {
    const context = jumpHistoryContext();
    if (!context) return false;
    for (let page = 0; page < MAX_JUMP_LOAD_PAGES; page += 1) {
        // The reader may have moved on while pages were in flight: never page
        // (or report on) a channel that is no longer the current one.
        if (String(context.state.currentChannel?.id) !== String(context.channelId)) return false;
        const messages = context.state.messages[context.channelId] || [];
        if (hasLoadedMessage(messages, messageId)) return true;
        const oldestId = messages[0]?.id;
        try {
            await context.loader.call(context.manager, context.channelId, context.container);
        } catch {
            return false;
        }
        const next = context.state.messages[context.channelId] || [];
        // No page was prepended: history is exhausted (or the request was
        // refused), so stop instead of re-requesting the same cursor.
        if (next.length === messages.length
            || (oldestId != null && String(next[0]?.id) === String(oldestId))) {
            return hasLoadedMessage(next, messageId);
        }
    }
    return hasLoadedMessage(context.state.messages[context.channelId] || [], messageId);
}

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
        let el = document.querySelector(`[data-message-id="${safeId}"]`);
        // Long channels mount only a window of rows, so an older target can be
        // absent from the DOM even though it is loaded. Ask the virtual list to
        // rebuild its window around the target once before treating the id as
        // missing; revealMessage is a no-op for ordinary lists and for ids that
        // are not in the loaded channel (the miss path below still applies).
        if (!el && typeof window !== 'undefined' && window.MessageVirtualList
            && typeof window.MessageVirtualList.revealMessage === 'function'
            && typeof document.getElementById === 'function') {
            const list = document.getElementById('messages-list');
            if (list) {
                window.MessageVirtualList.revealMessage(list, messageId);
                el = document.querySelector(`[data-message-id="${safeId}"]`);
            }
        }
        if (!el) return false;

        // CSS @media rules cannot override a JS scroll behavior option. Fall
        // back to an instant jump so a reduced-motion user never gets the
        // long animated scroll; normal-motion users keep the smooth one.
        const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
        el.scrollIntoView({ behavior, block: "center" });
        // Make the jump target programmatically focusable and move focus to it:
        // scrolling alone leaves focus on the jump link, so the next Tab starts
        // from the link rather than from the message the user just navigated to.
        el.setAttribute('tabindex', '-1');
        el.focus({ preventScroll: true });
        // Remove then re-add so the CSS animation restarts on repeated clicks.
        if (_highlightedMessage && _highlightedMessage !== el) {
            _highlightedMessage.classList.remove("highlight");
        }
        _highlightedMessage = el;
        el.classList.remove("highlight");
        void el.offsetWidth;
        el.classList.add("highlight");
        clearTimeout(_messageHighlightTimer);
        _messageHighlightTimer = setTimeout(() => {
            el.classList.remove("highlight");
            if (_highlightedMessage === el) _highlightedMessage = null;
        }, MESSAGE_HIGHLIGHT_MS);
        // Browser timer ids are plain numbers without unref; Node test stubs
        // return a Timeout, which must not hold the process open for 2.5s.
        if (_messageHighlightTimer && typeof _messageHighlightTimer.unref === 'function') {
            _messageHighlightTimer.unref();
        }
        // The jump landed: a notice from an earlier failed attempt for this
        // (or another) message is now stale and must not linger on screen.
        dismissMessageJumpRetryNotice();
        return true;
    };

    const giveUp = () => {
        // A concurrent jump may have landed meanwhile; never report a failure
        // over a target that is now on screen.
        if (attempt()) return;
        // Still absent after paging and the render-settle poll: the target is
        // not in this channel. Tell screen-reader users instead of silently
        // dropping focus (callers may hide a dialog on return), and show
        // sighted users the same explanation with a way to retry.
        announceMessageNotFound();
        showMessageJumpRetryNotice(messageId);
    };

    // The row can be in the channel array but not mounted yet: MessageUI
    // throttles same-channel re-renders (RENDER_THROTTLE_MS), so after a page
    // load the DOM can lag the state by up to half a second. Poll for a
    // bounded window instead of declaring the jump failed too early.
    const settle = (tries) => {
        if (attempt()) return;
        if (tries >= JUMP_RENDER_SETTLE_TRIES) {
            giveUp();
            return;
        }
        setTimeout(() => settle(tries + 1), JUMP_RENDER_SETTLE_MS);
    };

    if (attempt()) return;
    // Message may not be rendered yet (e.g. we just switched channel and
    // the async render hasn't flushed).  Give it a tick and retry.
    setTimeout(() => {
        if (attempt()) return;
        // Only page history when the plumbing is present; stubs without a
        // message list keep the synchronous not-found path.
        if (!jumpHistoryContext()) {
            giveUp();
            return;
        }
        loadOlderPagesToward(messageId)
            .then((found) => {
                if (found) settle(0);
                else giveUp();
            })
            .catch(giveUp);
    }, 200);
}

const FENCE = "```";
const FENCE_LANGUAGE_CHAR = /[a-zA-Z0-9_+-]/;

/**
 * Locate fenced code blocks in a single linear pass.
 *
 * This replaces /```(?:[a-zA-Z0-9_+-]+)?\n?([\s\S]*?)```/g, which was
 * quadratic on an unterminated fence followed by a long alphanumeric run: the
 * greedy language token consumed the run, the lazy body scanned the whole
 * remainder looking for a closing fence, and the engine retried that scan for
 * every length the token could backtrack to (128k chars took ~7.8s, freezing
 * message rendering). Here the language token and the closing fence are each
 * found with forward-only scans that resume after every match, so the whole
 * pass is linear. When no closing fence follows an opening one the scan stops:
 * a later opening's search start can only be equal or further right, so it
 * cannot find one either.
 *
 * Returns the matched spans in order -- `start` at the opening fence,
 * `contentStart`/`contentEnd` around group 1 (after the language token and
 * optional newline, up to the closing fence), `end` just past the closing
 * fence -- preserving the old pattern's exact matching semantics.
 */
export function findFencedCodeBlocks(src) {
    const blocks = [];
    let pos = 0;
    for (;;) {
        const open = src.indexOf(FENCE, pos);
        if (open === -1) return blocks;
        let i = open + 3;
        while (i < src.length && FENCE_LANGUAGE_CHAR.test(src[i])) i++;
        const contentStart = src[i] === "\n" ? i + 1 : i;
        const close = src.indexOf(FENCE, contentStart);
        if (close === -1) return blocks;
        blocks.push({ start: open, contentStart, contentEnd: close, end: close + 3 });
        pos = close + 3;
    }
}

export function renderMarkdown(text, options) {
    if (!text) return "";
    // `options` is reserved for future renderer flags but already participates
    // in the key, so adding one later can never return a stale render.
    const key = _markdownCacheKey(text, options);
    return _memoMarkdown(markdownCache, MARKDOWN_CACHE_CAP, key, () => renderMarkdownUncached(text));
}

/**
 * The unguarded-by-cache parser. Every call performs the full link extraction,
 * HTML escaping and markdown pass below; only the final HTML is memoized.
 */
function renderMarkdownUncached(text) {
    const NS = MARKDOWN_NS;
    const ph = getMarkdownPlaceholderRegexes();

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
    //
    // The URL token must also refuse to consume `[`. A message like
    // `"[a](".repeat(n)` has no closing `)` at all, so the old `[^)\s]+`
    // body greedily scanned from each candidate start across every later
    // `[a](` to the end of the string and then backtracked one character at
    // a time -- O(n^2) catastrophic backtracking (~80s for a 256k-char
    // message). Stopping the URL at the next `[` bounds each attempt to the
    // text before the following link start, keeping the whole pass linear.
    // A markdown link URL never needs a bare `[`; sanitizeUrl() remains the
    // authoritative scheme gate for the emitted href.
    const links = [];
    text = text.replace(/\[([^\[\]]+)\]\(([^)\s\[]+)\)/g, (m, label, url) => {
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
    const fenced = findFencedCodeBlocks(src);
    if (fenced.length) {
        let out = "";
        let pos = 0;
        for (const block of fenced) {
            const i = codeBlocks.push(src.slice(block.contentStart, block.contentEnd).replace(/\n$/, "")) - 1;
            out += src.slice(pos, block.start) + `${NS}B${i}${NS}`;
            pos = block.end;
        }
        src = out + src.slice(pos);
    }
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
    // Open list levels, outermost first. Each level remembers the indentation
    // of its marker so a deeper item nests inside the previous item and a
    // shallower one closes back out; flat lists stay a single level.
    const listRoots = [];
    const listStack = [];
    const renderList = (lvl) => `<${lvl.tag}>`
        + lvl.items.map((it) => `<li>${applyInline(it.text)}${it.children.map(renderList).join("")}</li>`).join("")
        + `</${lvl.tag}>`;
    const flushList = () => {
        if (!listRoots.length) return;
        out.push(listRoots.map(renderList).join(""));
        listRoots.length = 0;
        listStack.length = 0;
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

        // Lists: - / * / + or 1. Leading indentation nests an item inside the
        // previous one instead of flattening every item into a single list.
        const ul = line.match(/^(\s*)[-*+]\s+(.*)$/);
        const ol = line.match(/^(\s*)\d+\.\s+(.*)$/);
        if (ul || ol) {
            const type = ul ? "ul" : "ol";
            const indent = (ul ? ul[1] : ol[1]).replace(/\t/g, "    ").length;
            // Dedent: close every level this item no longer belongs to.
            while (listStack.length && indent < listStack[listStack.length - 1].indent) listStack.pop();
            // A same-depth marker of the other kind starts a sibling list.
            if (listStack.length && indent === listStack[listStack.length - 1].indent
                && listStack[listStack.length - 1].tag !== type) listStack.pop();
            if (!listStack.length || indent > listStack[listStack.length - 1].indent) {
                const node = { indent, tag: type, items: [] };
                const parent = listStack[listStack.length - 1];
                if (parent) parent.items[parent.items.length - 1].children.push(node);
                else listRoots.push(node);
                listStack.push(node);
            }
            listStack[listStack.length - 1].items.push({ text: ul ? ul[2] : ol[2], children: [] });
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
    html = html.replace(ph.inline, (m, i) => {
        return inlineCode[+i] != null ? `<code class="md-inline-code">${inlineCode[+i]}</code>` : '';
    });
    html = html.replace(ph.block, (m, i) => {
        return codeBlocks[+i] != null ? `<pre class="md-code-block" tabindex="0"><code>${codeBlocks[+i]}</code></pre>` : '';
    });
    html = html.replace(ph.link, (m, i) => {
        const link = links[+i];
        if (!link) return '';
        return `<a href="${escapeAttribute(link.url)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(link.label)} (opens in a new tab)">${escapeHtml(link.label)}</a>`;
    });
    return html;
}
