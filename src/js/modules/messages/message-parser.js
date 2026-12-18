/**
 * Message Parser Module
 * Markdown, embed formatting, emoji resolution, and secure media loading.
 * Extracted from message-ui.js
 */

import { escapeHtml, sanitizeCssColor, setSafeInnerHtml, stripDangerousMarkup, sanitizeMessageHtml } from './message-sanitize.js';
import { JOIN_BUTTON_LABELS, runJoinRequest, applyDeadInviteParking, getSharedInviteProbe, isDeadInviteParked, parkDeadInvite } from '../servers/join-button-feedback.js';
import { describeInviteError, isDefinitiveInviteRefusal } from '../servers/invite-error.js';
import { bindOpenServerButtons } from './server-invite-actions.js';
import { pollOptionTabStop } from './poll-roving-tabindex.js';

// renderMessageContent() is a hot path: it runs for every message on each
// virtual-list scroll, reconnect re-render, thread open and quote. These four
// constant, state-free patterns were inline literals, so every render allocated
// four fresh RegExp objects -- including the two heavy tempered-token /
// lookbehind link matchers. Build them lazily once and share them; the getter
// resets lastIndex so a global regex never carries exec state between calls.
let _messageParserRegexes = null;
export const messageParserRegexStats = { builds: 0 };

export function getMessageParserRegexes() {
    if (_messageParserRegexes === null) {
        _messageParserRegexes = {
            customEmoji: /&lt;(a)?:([a-zA-Z0-9_]+):(\d+)&gt;/g,
            attachment: /\[Attachment: ([^[\]]+)\]\(([^)\s[]+)\)/g,
            inlineImage: /(?<!href=["']|src=["']|data-[^=]*=["']|">|=['"])(https?:\/\/(?:(?!https?:\/\/)[^\s<"'])+\.(jpg|jpeg|png|gif|webp))/gi,
            url: /(?<!href=["']|src=["']|data-[^=]*=["']|">|=['"])(https?:\/\/[^\s<"']+)/gi,
        };
        messageParserRegexStats.builds += 1;
    }
    // String.prototype.replace resets lastIndex for global regexes itself;
    // reset here too so the shared objects never leak exec state to any other
    // consumer (e.g. a future exec()-based caller).
    for (const rx of Object.values(_messageParserRegexes)) rx.lastIndex = 0;
    return _messageParserRegexes;
}

/** Diagnostics/maintenance seam: drop the shared regexes and reset the counter. */
export function clearMessageParserRegexes() {
    _messageParserRegexes = null;
    messageParserRegexStats.builds = 0;
}

const MessageParser = {
    _emojiLookupMap: null,
    _emojiLookupServerId: null,
    /**
     * Outstanding loadSecureMedia poll timers, keyed by element id, so a
     * resolved element can cancel just its own chain while a teardown can
     * still drop them all.
     */
    _mediaRetryTimers: new Map(),

    /**
     * One-shot IntersectionObservers waiting to start a secure-media load,
     * keyed by element id. `<img loading="lazy">` only defers the browser's
     * own fetch of `src`; loadSecureMedia fetches the media blob in JS and
     * assigns an object URL afterwards, so without this every image in the
     * virtual list's off-screen buffer was downloaded eagerly.
     */
    _mediaVisibilityObservers: new Map(),
    /** How far outside the viewport an attachment starts loading. */
    MEDIA_LAZY_ROOT_MARGIN: '300px',

    _getEmojiLookupMap() {
        const currentServerId = AppState.currentServer?.id;
        const emojiCount = window.EmojiPicker?.serverEmojis?.length || 0;
        if (this._emojiLookupServerId !== currentServerId || !this._emojiLookupMap || this._emojiLookupMap.size !== emojiCount) {
            this._emojiLookupMap = new Map();
            if (window.EmojiPicker?.serverEmojis) {
                for (const emoji of EmojiPicker.serverEmojis) {
                    this._emojiLookupMap.set(String(emoji.id), emoji);
                }
            }
            this._emojiLookupServerId = currentServerId;
        }
        return this._emojiLookupMap;
    },

    renderEmoji(emojiStr, url = null) {
        const customMatch = emojiStr.match(/^<(a)?:([a-zA-Z0-9_]+):(\d+)>$/);
        if (customMatch) {
            const animated = customMatch[1] === "a";
            const name = customMatch[2];
            const id = customMatch[3];

            let resolvedUrl = url;
            if (!resolvedUrl) {
                const serverEmoji = this._getEmojiLookupMap().get(id);
                if (serverEmoji && serverEmoji.url) resolvedUrl = serverEmoji.url;
            }

            if (resolvedUrl) {
                resolvedUrl = this._normalizeMediaUrl(resolvedUrl);
                // Guard against javascript: URIs slipping through the
                // emoji lookup map (would allow arbitrary script
                // execution in chat rendering).
                if (!this._isSafeUrl(resolvedUrl)) return `:${name}:`;
                const safeSrc = escapeHtml(resolvedUrl);
                return stripDangerousMarkup(`<img class="custom-emoji${animated ? " animated" : ""}" src="${safeSrc}" alt=":${escapeHtml(name)}:" title=":${escapeHtml(name)}:">`);
            }
            return `:${name}:`;
        }
        // Unicode emoji passes through verbatim for display, but must be
        // escaped so a loosened server-side validation can never turn this
        // into an HTML injection sink.
        return escapeHtml(emojiStr);
    },

    /**
     * Whitelist of URL schemes considered safe to assign to ``src`` /
     * ``href`` attributes.  Anything else (e.g. ``javascript:``,
     * ``data:``, ``vbscript:``) is rejected and an empty string is
     * returned so the caller can fall through to a safe stub.
     */
    _ALLOWED_URL_SCHEMES: ["http:", "https:", "mailto:", "/"],

    _isSafeUrl(url) {
        if (!url) return false;
        // Permitted scheme list (case-insensitive).  Protocol-relative
        // URLs (``//host/path``) are NOT accepted here on purpose —
        // they inherit the document's scheme and would let an
        // attacker pivot into an open-redirect when rendered as
        // ``href=``.  ``_normalizeMediaUrl`` is the safe entry
        // point: it lifts ``//x`` to ``https://x`` first and then
        // routes back through this gate.
        const trimmed = String(url).trim();
        if (!trimmed) return false;
        // The WHATWG URL parser strips ASCII tab/newline (and other C0
        // control characters) *anywhere* in a URL before resolving the
        // scheme and authority.  Our separator guard below only inspects the
        // first two code units, so "/\t/evil.com" or "/\n\\evil.com" slip
        // past it and the browser resolves them as the off-site authority
        // "//evil.com" — an open redirect / off-site resource load even
        // though the gate reported the URL as safe.  Legitimate media URLs
        // never contain raw control characters, so reject them outright.
        // This also neutralises attempts to smuggle a different scheme past
        // the allow list with embedded control characters ("java\tscript:").
        // Check code units directly rather than with a control-character
        // regex literal (which linters reject and is easy to mis-escape).
        for (let i = 0; i < trimmed.length; i += 1) {
            const code = trimmed.charCodeAt(i);
            if (code <= 0x1F || code === 0x7F) return false;
        }
        const lower = trimmed.toLowerCase();
        // Reject protocol-relative URLs explicitly. The allow list below
        // contains "/" and "//host/path".startsWith("/") is true, so
        // without this guard "//evil.com/x" was accepted — contradicting
        // the contract documented above and letting an attacker-controlled
        // emoji URL load an off-site resource.
        //
        // A browser's URL parser treats a backslash as a forward slash for
        // http(s), so "/\host", "\/host" and "\\host" are the same
        // off-site authority form as "//host" — reject a leading pair drawn
        // from both separators. (Same rule as
        // plexiscribe/collaboration.js::isSafeUrl.)
        if (/^[/\\][/\\]/.test(trimmed)) return false;
        return this._ALLOWED_URL_SCHEMES.some(
            (scheme) => lower.startsWith(scheme) || lower.startsWith(scheme.toLowerCase())
        );
    },

    _normalizeMediaUrl(url) {
        if (!url) return url;
        const trimmed = String(url).trim();
        // Protocol-relative rewrite: lift ``//host/path`` to a
        // concrete scheme BEFORE any other rewriting.  We honour the
        // page scheme (``http:``) when the application is serving
        // over plain HTTP so we don't accidentally upgrade to a
        // scheme the server rejects; otherwise we pin to ``https:``
        // because Plexichat's CDNs are HTTPS-only.  This closes the
        // open-redirect vector that the dropped ``_isSafeUrl``
        // short-circuit previously exposed.
        if (trimmed.startsWith("//")) {
            const pageScheme = (typeof window !== "undefined"
                && window.location
                && window.location.protocol === "http:")
                ? "http:"
                : "https:";
            const lifted = `${pageScheme}${trimmed}`;
            return this._isSafeUrl(lifted) ? lifted : "";
        }
        // Reject unsafe schemes up-front — defence in depth against
        // javascript:/data:/vbscript: payloads slipped into embed
        // metadata (sticker URL, server invite icon, attachment URL,
        // etc.).  An empty string tells the caller "do not render".
        if (!this._isSafeUrl(trimmed)) return "";
        // Lift relative ``/api/...`` paths against the configured API
        // base so split-origin deployments (static on one host, API
        // on another) still resolve icons / attachments correctly.
        // Tailscale-specific rewrite was removed separately — see git
        // log; this block ONLY handles the generic /api/<->apiBase
        // mapping that lives next door.
        const apiBase = (window.PLEXICHAT_API_URL || "")
            .replace(/\/api\/v1\/?$/, "");
        if (apiBase && trimmed.startsWith("/api/")) {
            const lifted = `${apiBase}${trimmed}`;
            return this._isSafeUrl(lifted) ? lifted : trimmed;
        }
        return trimmed;
    },

    /**
     * Render an embed accent color to a safe CSS color value.
     *
     * ``color`` historically arrives as a decimal integer
     * (``0x5865f2``); the server now sanitizes it to a ``#RRGGBB``
     * string.  Either form is accepted.  Anything that cannot be
     * expressed as a bare CSS color (quotes, braces, ``url(...)``,
     * injected ``style`` payloads, ...) falls back to the default so
     * a malicious embed cannot break out of ``style="border-left-color:..."``.
     */
    _embedColorHex(colorValue) {
        if (colorValue == null) return '#5865f2';
        if (typeof colorValue === 'number' && Number.isFinite(colorValue)) {
            const n = Math.max(0, Math.min(0xFFFFFF, Math.floor(colorValue)));
            return `#${n.toString(16).padStart(6, '0')}`;
        }
        const c = String(colorValue).trim();
        const hex = c.startsWith('#') ? c : `#${c}`;
        return sanitizeCssColor(hex, '#5865f2');
    },

    renderMessageContent(content) {
        if (!content) return "";
        let html = typeof renderMarkdown === 'function' ? renderMarkdown(content) : escapeHtml(content);
        // Hoisted shared global regexes (built once; lastIndex reset on access).
        const rx = getMessageParserRegexes();

        // Custom emoji replacement
        html = html.replace(rx.customEmoji, (match, animated, name, id) => {
            const serverEmoji = this._getEmojiLookupMap().get(id);
            if (serverEmoji && serverEmoji.url) {
                const safeUrl = this._isSafeUrl(serverEmoji.url)
                    ? this._normalizeMediaUrl(serverEmoji.url)
                    : "";
                if (!safeUrl) return `:${name}:`;
                const safeEmojiSrc = escapeHtml(safeUrl);
                return `<img class="custom-emoji inline${animated ? " animated" : ""}" src="${safeEmojiSrc}" alt=":${escapeHtml(name)}:" title=":${escapeHtml(name)}:">`;
            }
            return `:${name}:`;
        });

        // Attachment replacements. Both capture groups used to be greedy
        // tokens (`[^\]]+` / `[^)]+`) that could swallow later `[Attachment: …`
        // markers. A message of `"[Attachment: ".repeat(n)` (or
        // `"[Attachment: x](".repeat(n)`) made each candidate scan to the end
        // of the string and backtrack one character at a time — O(n²) CPU on
        // the main thread (~7s for 16k repeats). Mirror the markdown-link fix:
        // a filename never contains `[`, and a generated media URL never
        // contains `[` or whitespace, so refusing to consume those stops the
        // body at the next marker and keeps the whole pass linear. The URL
        // scheme gate below remains the authoritative safety check.
        html = html.replace(rx.attachment, (match, filename, url) => {
            let resolvedUrl = url;
            const apiBase = (window.PLEXICHAT_API_URL || "").replace(/\/api\/v1\/?$/, "");
            if (url.includes('supabase.co') && url.includes('/s3/')) {
                resolvedUrl = `${apiBase}/api/v1/media/attachments/${url.split('/').pop().split('?')[0]}`;
            }
            resolvedUrl = this._normalizeMediaUrl(resolvedUrl);
            if (typeof MessageRenderer !== 'undefined' && MessageRenderer.renderAttachment) {
                return MessageRenderer.renderAttachment(filename, resolvedUrl);
            }
            const safeAttachmentHref = escapeHtml(resolvedUrl);
            return `<a href="${safeAttachmentHref}">${escapeHtml(filename)}</a>`;
        });

        // Inline image URLs. The URL body is a tempered token: it refuses to
        // consume the start of another `http(s)://` sequence. The old body
        // `[^\s<"']+` greedily swallowed every `http://` in a token and then
        // backtracked to find `\.(jpg|...)`, so a message like
        // `http://a`.repeat(20000) spent ~6s of main-thread CPU (quadratic in
        // the number of candidate URLs). Stopping the body at the next scheme
        // makes each candidate scan only up to the following `http://`, which
        // is linear overall. Normal image URLs (including those with a query
        // string containing another URL after the extension) still match, and
        // _normalizeMediaUrl() below remains the authoritative scheme gate.
        html = html.replace(rx.inlineImage, (match, url) => {
            const resolvedUrl = this._normalizeMediaUrl(url);
            const uniqueId = "inline-" + Math.random().toString(36).substr(2, 9);
            setTimeout(() => this.loadSecureMedia(uniqueId, resolvedUrl, 'img'), 0);
            return `<div class="attachment attachment-image inline-image"><a href="${escapeHtml(resolvedUrl)}" target="_blank" rel="noopener noreferrer"><img id="${escapeHtml(uniqueId)}" src="" alt="Open attached image in new tab" loading="lazy" class="attachment-preview loading"></a></div>`;
        });

        // General URLs
        html = html.replace(rx.url, (match, url) => {
            // Invisible format chars (bidi marks/controls, soft hyphen,
            // ZWSP inserted by a soft line break inside the "/invite/"
            // segment or the code itself) never occur in a token_urlsafe
            // code; strip the Cf category before the gate/extraction or
            // the probe looks up a code that never existed. Mirrors the
            // \p{Cf} strip in normalizeInviteCode.
            const urlWithoutFormat = url.replace(/\p{Cf}/gu, '');
            if (urlWithoutFormat.includes('/invite/')) {
                // The URL token is a greedy [^\s<"']+ match, so sentence
                // punctuation and wrappers ride along: ".../invite/CODE1.",
                // "(.../invite/CODE1)", ".../invite/CODE1/" and markdown
                // "[join](.../invite/CODE1)". Invite codes are alphanumeric
                // (the QR scanners capture exactly that charset), so strip
                // the trailing punctuation/slash/closers or the probe looks
                // up a code that never existed and the preview stays blank.
                // One combined pass per edge keeps the slash in the same
                // class, so interleaved "CODE1./" cannot strand the period,
                // and backtick/star/tilde/underscore/angle wrappers (code
                // spans, emphasis, <autolinks>) strip with the sentence
                // punctuation. The leading pass mirrors the trailing one
                // (".CODE1.", "_CODE1_"), or the embed's invite_code stays
                // punctuated even though the probe normalizes it away.
                // Typographic quotes / zero-width wrappers copied with
                // the link (\u201c.../invite/CODE1\u201d) ride the same
                // class, for the same reason.
                // Mirrors normalizeInviteCode in join-button-feedback.js.
                const inviteCode = urlWithoutFormat.split('/invite/').pop().split(/[?#]/)[0]
                    .replace(/^[\s/.,!?;:'")\]}>*`~_<([{\u2018\u2019\u201c\u201d\u00ab\u00bb\u200b-\u200d\u2060]+/, '')
                    .replace(/[\s/.,!?;:'")\]}>*`~_<([{\u2018\u2019\u201c\u201d\u00ab\u00bb\u200b-\u200d\u2060]+$/, '');
                if (inviteCode && inviteCode.length >= 4) {
                    const placeholderId = `invite-embed-${Math.random().toString(36).substr(2, 9)}`;
                    setTimeout(() => this.autoRenderInviteEmbed(placeholderId, inviteCode), 0);
                    const safeId = escapeHtml(placeholderId);
                    const safeUrl = escapeHtml(url);
                    return `<div id="${safeId}" class="invite-embed-placeholder"><a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="message-link" aria-label="${safeUrl} (opens in a new tab)">${safeUrl}</a></div>`;
                }
            }
            const resolvedUrl = this._normalizeMediaUrl(url);
            if (!resolvedUrl) return escapeHtml(url);
            const safeResolvedUrl = escapeHtml(resolvedUrl);
            return `<a href="${safeResolvedUrl}" target="_blank" rel="noopener noreferrer" class="message-link" aria-label="${safeResolvedUrl} (opens in a new tab)">${safeResolvedUrl}</a>`;
        });

        if (typeof renderMentions === "function") html = renderMentions(html);
        return stripDangerousMarkup(html);
    },

    async autoRenderInviteEmbed(elementId, inviteCode) {
        const container = document.getElementById(elementId);
        if (!container || !window.PlexiAPI) return;

        // An invite already parked as dead this session (join modal, deep
        // link, QR scan, or an earlier embed probe) must not be re-probed
        // on every re-render: leave the placeholder link, whose deep-link
        // handler explains the parked reason.
        if (isDeadInviteParked(inviteCode)) return;

        // Share one in-flight probe per code across concurrent renders
        // and across surfaces (a deep-link handling racing this render
        // probes the same code); the shared entry drops itself when
        // the probe settles. See getSharedInviteProbe.
        const probe = getSharedInviteProbe(inviteCode, (inviteCode) => window.PlexiAPI.getInvite(inviteCode));

        try {
            const invite = await probe;
            if (invite?.error && isDefinitiveInviteRefusal(invite.error)) {
                parkDeadInvite(inviteCode, describeInviteError(invite.error));
            }
            if (invite && !invite.error) {
                const embed = {
                    type: 'server_invite',
                    server_name: invite.server_name,
                    server_id: invite.server_id,
                    invite_code: inviteCode,
                    description: invite.server_description || '',
                    thumbnail: invite.server_icon_url ? { url: invite.server_icon_url } : null,
                    fields: [{ name: 'Members', value: String(invite.member_count || '?') }]
                };

                // Render through this parser's own parked-aware embed
                // renderer. MessageRenderer has no renderServerInviteEmbed
                // delegate, so routing through it blanked every bare-link
                // preview; renderServerInviteEmbed re-checks the dead-invite
                // registry at render time, so an invite parked while the
                // probe above was in flight renders unavailable, not Join.
                const html = this.renderServerInviteEmbed(embed);
                setSafeInnerHtml(container, stripDangerousMarkup(html));

                const btn = container.querySelector('.join-server-btn');
                if (btn) {
                    applyDeadInviteParking(btn, inviteCode);
                    btn.addEventListener('click', async (e) => {
                        e.stopPropagation();
                        if (typeof window.joinServer === 'function') {
                            const outcome = await runJoinRequest(
                                btn,
                                () => window.joinServer(inviteCode),
                                (message) => window.showToast(message, 'error'),
                                inviteCode,
                            );
                            if (outcome === 'joined') btn.classList.add('success');
                        }
                    });
                }

                // A member who follows a bare invite link gets the same embed
                // with an "Already Joined" button; it must open the server.
                bindOpenServerButtons(container, (serverId) => window.selectServer(serverId));
            }
        } catch (err) {
            console.warn('Failed to auto-render invite embed:', err);
        }
    },

    async loadSecureMedia(id, url, type, retryCount = 0) {
        const el = document.getElementById(id);
        if (!el) {
            // The element is not in the DOM yet, so poll for it. These timers
            // were never tracked or cancelled: switching channels left them all
            // running to exhaustion (10 x 100ms each, one per pending
            // attachment) against element ids that no longer existed. Tracking
            // them by id lets a single poll drop its own chain (below) while
            // _cancelMediaRetryTimers() still drops the lot on teardown.
            if (retryCount < 10) {
                // One live timer per element id: a fresh round replaces the
                // previous chain instead of stacking a second one.
                this._cancelMediaRetryTimer(id);
                const timer = setTimeout(() => {
                    // Only clear our own entry; a newer chain may have replaced
                    // it while this callback was queued.
                    if (this._mediaRetryTimers.get(id) === timer) {
                        this._mediaRetryTimers.delete(id);
                    }
                    this.loadSecureMedia(id, url, type, retryCount + 1);
                }, 100);
                this._mediaRetryTimers.set(id, timer);
            }
            return;
        }
        // The element exists, so this poll round is done. Cancel only this
        // element's chain; every other pending attachment keeps polling.
        this._cancelMediaRetryTimer(id);
        if (!window.PlexiAPI) return;

        // Defer the authenticated fetch until the attachment is near the
        // viewport. Resolving nothing here means the observer owns the load.
        const load = () => { void this._startSecureMediaLoad(el, url, type); };
        if (this._observeMediaVisibility(id, el, load)) return;
        await this._startSecureMediaLoad(el, url, type);
    },

    /**
     * Watch `el` until it is near the viewport, then run `load` once.
     *
     * @returns {boolean} true when the load was deferred (an observer is now
     *   pending), false when the caller must load immediately (no
     *   IntersectionObserver, or an observer for this id is already pending).
     */
    _observeMediaVisibility(id, el, load) {
        if (this._mediaVisibilityObservers.has(id)) return true;
        const Observer = typeof IntersectionObserver !== 'undefined' ? IntersectionObserver : null;
        if (!Observer || !el || typeof el.nodeType !== 'number') return false;
        const observer = new Observer((entries) => {
            // A teardown disconnects and forgets this observer; a callback that
            // was already queued must not start the load afterwards.
            if (this._mediaVisibilityObservers.get(id) !== observer) return;
            if (!entries.some((entry) => entry.isIntersecting)) return;
            this._cancelMediaVisibilityObserver(id);
            load();
        }, { rootMargin: this.MEDIA_LAZY_ROOT_MARGIN });
        this._mediaVisibilityObservers.set(id, observer);
        observer.observe(el);
        return true;
    },

    _cancelMediaVisibilityObserver(id) {
        if (!this._mediaVisibilityObservers) return;
        const observer = this._mediaVisibilityObservers.get(id);
        if (!observer) return;
        this._mediaVisibilityObservers.delete(id);
        try { observer.disconnect(); } catch { /* already disconnected */ }
    },

    /**
     * Fetch and apply one attachment's media. Split from loadSecureMedia so
     * the visibility observer can start exactly the same work later.
     */
    async _startSecureMediaLoad(el, url, type) {
        if (!el || !window.PlexiAPI) return;
        try {
            const result = await window.PlexiAPI.fetchMediaSecure(url);
            if (result.error) {
                this._showMediaLoadError(el, type);
                return;
            }
            if (type === 'img') { el.src = result.url; el.classList.remove('loading'); }
            else if (type === 'audio' || type === 'video') { el.src = result.url; if (typeof el.load === 'function') el.load(); el.classList.remove('loading'); }
            else if (type === 'text') {
                const text = await result.blob.text();
                const lines = text.split("\n");
                let preview = lines.slice(0, 50).join("\n");
                if (preview.length > 5000) preview = preview.substring(0, 5000) + "\n...";
                else if (lines.length > 50) preview += "\n... (" + (lines.length - 50) + " more lines)";
                setSafeInnerHtml(el, "<code>" + escapeHtml(preview) + "</code>");
            }
        } catch (err) {
            console.error(`Error loading secure media for ${el.id}:`, err);
            this._showMediaLoadError(el, type);
        }
    },

    /**
     * Surface a failed secure-media load to the user.
     *
     * The old path only replaced the image's parent with "Failed to load
     * image"; video/audio/text failures (both a returned ``error`` and a
     * thrown exception) were silent apart from a console log. Keep one
     * mechanism for every type: an accessible ``role="alert"`` status next
     * to the failed element, using the same ``attachment-error`` class the
     * image path already used.
     *
     * The label comes only from element metadata written by the renderer
     * (filename / alt text) — never from ``url``, which may carry signed
     * query tokens or account-scoped paths. Assigning via ``textContent``
     * (rather than an innerHTML sink) makes injection impossible.
     */
    _showMediaLoadError(el, type) {
        if (!el) return;
        const label = { img: 'image', video: 'video', audio: 'audio', text: 'text' }[type] || 'media';
        const container = typeof el.closest === 'function' ? el.closest('.attachment') : null;
        const filename = el.getAttribute('data-attachment-filename')
            || (container && typeof container.querySelector === 'function'
                ? container.querySelector('.attachment-name')?.textContent
                : null)
            || el.getAttribute('alt');
        const message = `Could not load ${label}${filename ? ` — ${filename}` : ''}`;
        const errorEl = document.createElement('div');
        errorEl.className = 'attachment-error';
        errorEl.setAttribute('role', 'alert');
        errorEl.textContent = message;
        el.classList.remove('loading');
        const target = container || el.parentElement;
        if (target && typeof target.appendChild === 'function') target.appendChild(errorEl);
    },

    /**
     * Drop the outstanding loadSecureMedia poll timer for one element id.
     * @param {string} id - Element id whose poll chain should stop
     */
    _cancelMediaRetryTimer(id) {
        if (!this._mediaRetryTimers) return;
        const timer = this._mediaRetryTimers.get(id);
        if (timer) {
            clearTimeout(timer);
            this._mediaRetryTimers.delete(id);
        }
    },

    /**
     * Drop every outstanding loadSecureMedia poll timer and visibility
     * observer. A repaint invalidates the markup both belong to.
     */
    _cancelMediaRetryTimers() {
        if (this._mediaRetryTimers) {
            for (const timer of this._mediaRetryTimers.values()) clearTimeout(timer);
            this._mediaRetryTimers.clear();
        }
        if (this._mediaVisibilityObservers) {
            for (const observer of this._mediaVisibilityObservers.values()) {
                try { observer.disconnect(); } catch { /* already disconnected */ }
            }
            this._mediaVisibilityObservers.clear();
        }
    },

    renderPoll(message) {
        const poll = message.poll;
        if (!poll) return '';
        const pollId = poll.id || poll.poll_id;
        const results = message.poll_results;
        const resultsOptions = Array.isArray(results?.options) ? results.options : [];
        const resultsMap = new Map(resultsOptions.map(opt => [String(opt.id), opt]));
        const userVotes = new Set((results?.user_votes || []).map(v => String(v)));
        const userVoted = results?.user_voted || userVotes.size > 0;
        const showResults = resultsOptions.length > 0 && resultsOptions.every(opt => opt.vote_count !== null) && !message._forceVoteMode;
        // Poll tallies are server-provided numbers. Coerce them to finite
        // non-negative integers so a hostile string cannot reach the innerHTML
        // below as live markup (stored XSS via a malicious/compromised server).
        const toVoteCount = (value) => {
            const n = Number(value);
            return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
        };
        const totalVotes = toVoteCount(results?.total_votes ?? poll.total_votes ?? 0);
        const canVote = !poll.is_ended && (!userVoted || message._forceVoteMode);
        // Single-choice options form a radiogroup; multi-choice stays a
        // labelled group of native checkboxes.
        const optionsRole = poll.allow_multiple_choice ? "group" : "radiogroup";
        const typeText = poll.allow_multiple_choice ? "Multiple choice" : "Single choice";
        const statusText = poll.is_ended ? "Closed" : (poll.ends_at ? `Ends ${formatTimestamp(poll.ends_at, false, true)}` : "No end");
        const votesText = `${totalVotes} vote${totalVotes === 1 ? "" : "s"}`;
        const metaText = `${typeText} · ${statusText} · ${votesText}`;
        // Single-choice options are a radiogroup: derive the sole tab stop
        // from the voted option (or the first when nothing is voted).
        const selectedIndex = poll.options.findIndex((opt) => userVotes.has(String(opt.id)));
        const optionTabStop = pollOptionTabStop(poll.options.length, selectedIndex);
        const optionsHtml = poll.options.map((opt, index) => {
            const optId = String(opt.id);
            const optText = escapeHtml(opt.text || "");
            const isSelected = userVotes.has(optId);
            const badgeHtml = isSelected ? '<span class="poll-voted-badge"><i class="ph ph-check"></i> You voted</span>' : '';
            // The interactive option needs an explicit accessible name: which
            // option it is AND whether this viewer voted for it. A name from
            // content alone names the option but leaves unselected options
            // without any vote state. optText is already escapeHtml()'d, so it
            // is safe to reuse inside an aria-label attribute value.
            const optionAriaLabel = `${optText}, ${isSelected ? 'voted' : 'not voted'}`;

            if (showResults) {
                const count = toVoteCount(resultsMap.get(optId)?.vote_count ?? 0);
                const percent = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                const selectedClass = isSelected ? " poll-option-selected" : "";
                // The result tally renders as a bare numeral with no
                // accessible name: a screen reader announces "Alpha 5"
                // without learning the number is a vote count. role="status"
                // plus an aria-label derived from this same coerced count
                // expose it as "N votes" (mirrors the plexiscript find-count
                // counter). escapeHtml is defence in depth; count is already
                // a finite non-negative integer from toVoteCount above.
                const countLabel = escapeHtml(`${count} vote${count === 1 ? '' : 's'}`);

                return `
                    <div class="poll-option-results${selectedClass}">
                        <div class="poll-option-header">
                            <span class="poll-option-text">${optText}${badgeHtml}</span>
                            <span class="poll-option-count" role="status" aria-label="${countLabel}">${escapeHtml(String(count))}</span>
                        </div>
                        <div class="poll-bar"><div class="poll-bar-fill" style="width: ${percent}%"></div></div>
                    </div>
                `;
            }

            if (poll.allow_multiple_choice) {
                const checked = isSelected ? "checked" : "";
                const disabled = canVote ? "" : "disabled";
                const disabledClass = canVote ? "" : " disabled";
                const selectedClass = isSelected ? " selected" : "";

                return `
                    <label class="poll-option-choice${disabledClass}${selectedClass}">
                        <input type="checkbox" class="poll-option-checkbox" aria-label="${optionAriaLabel}" data-option-id="${escapeHtml(optId)}" ${checked} ${disabled}>
                        <span class="poll-option-text">${optText}${badgeHtml}</span>
                    </label>
                `;
            }

            const disabled = canVote ? "" : "disabled";
            const selectedClass = isSelected ? " selected" : "";
            // Single-choice options are a radiogroup: report the selected
            // option with aria-checked instead of relying only on the
            // "You voted" badge text. Keep one option in the tab order
            // (roving tabindex) so arrow keys can move between options.
            const checkedAttr = isSelected ? "true" : "false";
            const tabIndex = index === optionTabStop ? "0" : "-1";
            return `<button class="poll-option-button${selectedClass}" role="radio" aria-checked="${checkedAttr}" aria-label="${optionAriaLabel}" tabindex="${tabIndex}" data-option-id="${escapeHtml(optId)}" ${disabled}>${optText}${badgeHtml}</button>`;
        }).join('');

        const showResultsButton = !showResults && !message._forceVoteMode && (poll.results_visibility === "always" || poll.is_ended || userVoted);
        const changeVoteButton = !message._forceVoteMode && !poll.is_ended && userVoted;
        const voteButton = (poll.allow_multiple_choice || message._forceVoteMode) && canVote;

        const footerButtons = [
            showResultsButton ? `<button class="btn btn-secondary btn-sm poll-results-btn" data-poll-id="${escapeHtml(String(pollId))}">View results</button>` : '',
            changeVoteButton ? `<button class="btn btn-secondary btn-sm poll-change-vote-btn" data-poll-id="${escapeHtml(String(pollId))}">Change vote</button>` : '',
            voteButton ? `<button class="btn btn-primary btn-sm poll-vote-submit" data-poll-id="${escapeHtml(String(pollId))}" data-message-id="${escapeHtml(String(message.id))}">Vote</button>` : ''
        ].filter(Boolean).join('');
        const hiddenNote = !showResults && !showResultsButton ? `<div class="poll-results-hidden">Results hidden</div>` : '';
        // The question is already visible; give it a stable id so the options
        // set can reference it as its accessible name (a11y group label).
        const questionId = `poll-question-${String(pollId).replace(/[^A-Za-z0-9_-]/g, '_')}`;
        return sanitizeMessageHtml(`<div class="message-poll" data-poll-id="${escapeHtml(String(pollId))}"><div class="poll-question" id="${questionId}">${escapeHtml(poll.question || "")}</div><div class="poll-meta">${escapeHtml(metaText)}</div><div class="poll-options" role="${optionsRole}" aria-labelledby="${questionId}">${optionsHtml}</div><div class="poll-footer">${hiddenNote}${footerButtons}</div></div>`);
    },

    renderEmbeds(embeds, isOwn = false) {
        if (!embeds || !Array.isArray(embeds) || embeds.length === 0) return '';
        return embeds.map(embed => {
            if (embed.type === 'server_invite' && embed.invite_code) return this.renderServerInviteEmbed(embed, isOwn);
            if (embed.type === 'sticker' && embed.url) return this.renderStickerEmbed(embed);
            return this.renderGenericEmbed(embed);
        }).join('');
    },

    renderStickerEmbed(embed) {
        // ``_normalizeMediaUrl`` enforces the URL scheme allow-list
        // and lifts protocol-relative URLs to a concrete scheme
        // before returning, so the result is safe to render as an
        // ``<img src>``.  We additionally ``escapeHtml`` the value
        // so a misconfigured ``PLEXICHAT_API_URL`` containing quote
        // or angle characters cannot break out of the attribute.
        const stickerUrl = escapeHtml(this._normalizeMediaUrl(embed.url || ''));
        const stickerName = escapeHtml(embed.title || 'sticker');
        return sanitizeMessageHtml(`<div class="message-sticker" style="max-width:160px;max-height:160px;margin-top:8px;"><img src="${stickerUrl}" alt="${stickerName}" loading="lazy" style="max-width:100%;max-height:100%;object-fit:contain;"></div>`);
    },

    renderServerInviteEmbed(embed, isOwn = false) {
        const serverName = escapeHtml(embed.server_name || embed.title || 'Server');
        const description = escapeHtml(embed.description || '');
        const memberCount = escapeHtml(embed.fields?.find(f => f.name === 'Members')?.value || '?');
        const thumbnailUrl = this._normalizeMediaUrl(embed.thumbnail?.url || '');
        const serverId = embed.server_id || '';
        const color = this._embedColorHex(embed.color);
        const serverInitials = serverName.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase();
        const fallbackColor = getAvatarColor(serverId);
        const isJoined = serverId && window.AppState?.servers?.some(s => String(s.id) === String(serverId));
        const safeServerId = escapeHtml(String(serverId));
        const safeInviteCode = escapeHtml(embed.invite_code);
        const thumbnailHtml = thumbnailUrl
            ? `<div class="embed-thumbnail"><img src="${escapeHtml(thumbnailUrl)}" alt="Server icon" class="server-invite-icon"></div>`
            : `<div class="embed-thumbnail embed-thumbnail-fallback" style="background:${fallbackColor}"><span>${serverInitials}</span></div>`;
        let actionButton;
        if (isOwn) actionButton = `<button class="btn btn-secondary btn-sm" disabled>You sent this</button>`;
        else if (isJoined) actionButton = `<button class="btn btn-success btn-sm open-server-btn" type="button" data-server-id="${safeServerId}">Already Joined</button>`;
        // A parked dead invite must not reappear as an enabled Join button
        // on this stored-embed path: binders patch the main message list,
        // but other surfaces render this HTML without that binder. Parked
        // wins over Join only -- own/joined above keep their actions.
        else if (isDeadInviteParked(embed.invite_code)) actionButton = `<button class="btn btn-primary btn-sm join-server-btn" type="button" data-invite-code="${safeInviteCode}" disabled>${escapeHtml(JOIN_BUTTON_LABELS.unavailable)}</button>`;
        else actionButton = `<button class="btn btn-primary btn-sm join-server-btn" type="button" data-invite-code="${safeInviteCode}">Join Server</button>`;
        return sanitizeMessageHtml(`<div class="message-embed server-invite-embed${isOwn ? ' greyed-out' : ''}" style="border-left-color:${color}"><div class="embed-content">${thumbnailHtml}<div class="embed-body"><div class="embed-header"><span class="embed-title">${serverName}</span></div>${description ? `<div class="embed-description">${description}</div>` : ''}<div class="embed-fields"><div class="embed-field inline"><span class="field-name">Members</span><span class="field-value">${memberCount}</span></div></div><div class="embed-actions">${actionButton}</div></div></div></div>`);
    },

    renderGenericEmbed(embed) {
        const title = embed.title ? escapeHtml(embed.title) : '';
        const description = embed.description ? escapeHtml(embed.description) : '';
        const color = this._embedColorHex(embed.color);
        const thumbnailUrl = this._normalizeMediaUrl(embed.thumbnail?.url || '');
        const imageUrl = this._normalizeMediaUrl(embed.image?.url || '');
        const footerText = embed.footer?.text ? escapeHtml(embed.footer.text) : '';

        // Video/gifv OG previews: render a simple static media card
        // (poster image + link out). NO autoplay, NO <video> element —
        // the source is remote third-party content and must only be
        // attached via sanitized, scheme-checked URLs.
        const embedType = String(embed.type || '').toLowerCase();
        if (embedType === 'video' || embedType === 'gifv') {
            const poster = this._normalizeMediaUrl(embed.thumbnail?.url || embed.image?.url || '');
            const linkUrl = this._normalizeMediaUrl(embed.url || '');
            const safeLink = escapeHtml(linkUrl);
            const safePoster = escapeHtml(poster);
            const mediaBody = poster
                ? `<div class="embed-video-poster">${safeLink ? `<a href="${safeLink}" target="_blank" rel="noopener noreferrer" aria-label="Open video preview in a new tab">` : ''}<img src="${safePoster}" alt="${title || 'Video preview'}" loading="lazy">${safeLink ? '</a>' : ''}<span class="embed-video-badge"><i class="ph ph-play"></i></span></div>`
                : '';
            const titleHtml = title
                ? `<div class="embed-header"><span class="embed-title">${safeLink ? `<a href="${safeLink}" target="_blank" rel="noopener noreferrer" class="message-link" aria-label="${title} (opens in a new tab)">${title}</a>` : title}</span></div>`
                : '';
            return sanitizeMessageHtml(`<div class="message-embed embed-video-card" style="border-left-color:${color}"><div class="embed-content">${mediaBody}<div class="embed-body">${titleHtml}${description ? `<div class="embed-description">${description}</div>` : ''}${footerText ? `<div class="embed-footer">${footerText}</div>` : ''}</div></div></div>`);
        }

        let fieldsHtml = '';
        if (embed.fields && Array.isArray(embed.fields)) {
            fieldsHtml = `<div class="embed-fields">${embed.fields.map(field => `<div class="embed-field ${field.inline ? 'inline' : ''}"><span class="field-name">${escapeHtml(field.name || '')}</span><span class="field-value">${escapeHtml(field.value || '')}</span></div>`).join('')}</div>`;
        }
        // Defence-in-depth: ``_normalizeMediaUrl`` already enforces the
        // scheme allow-list and lifts protocol-relative URLs to a
        // concrete scheme, but the apiBase concatenation in the
        // helper could leak quote characters through a misconfigured
        // ``PLEXICHAT_API_URL``.  ``escapeHtml`` here mirrors the
        // safety granted to ``renderStickerEmbed`` and is only
        // computed inside the truthy branch so empty URLs don't pay
        // the escape cost.
        return sanitizeMessageHtml(`<div class="message-embed" style="border-left-color:${color}"><div class="embed-content">${thumbnailUrl ? `<div class="embed-thumbnail"><img src="${escapeHtml(thumbnailUrl)}" alt="${title ? title + ' thumbnail' : 'Embedded image thumbnail'}"></div>` : ''}<div class="embed-body">${title ? `<div class="embed-header"><span class="embed-title">${title}</span></div>` : ''}${description ? `<div class="embed-description">${description}</div>` : ''}${fieldsHtml}${imageUrl ? `<div class="embed-image"><img src="${escapeHtml(imageUrl)}" alt="${title || 'Embedded image'}"></div>` : ''}${footerText ? `<div class="embed-footer">${footerText}</div>` : ''}</div></div></div>`);
    }
};

// Attach to window
window.MessageParser = MessageParser;

export { MessageParser };
