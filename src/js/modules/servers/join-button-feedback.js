/**
 * Shared recovery for the in-message "Join Server" buttons.
 *
 * A redeem can fail in two ways: PlexiAPI resolves with `{error}`
 * (invalid / expired / revoked / maxed invite), which joinServer() already
 * turns into an announced, actionable toast, or the request itself fails
 * (offline / timeout / CORS), which used to leave the button pinned on
 * "Joining..." with no explanation at all. This helper owns the busy/idle
 * transitions for both paths and returns a scalar outcome, so the behaviour
 * is testable with plain stubs instead of a happy-dom DOM deep-diff.
 */

import {
  INVITE_ERROR_MESSAGES,
  describeInviteError,
  isDefinitiveInviteRefusal,
  takeJoinError,
} from './invite-error.js';

export const JOIN_BUTTON_LABELS = Object.freeze({
  idle: 'Join Server',
  busy: 'Joining...',
  joined: 'Joined!',
  unavailable: 'Invite unavailable',
});

// One source of truth for the connectivity copy: the invite classifier
// reports the same reason for a request that never got a response.
export const JOIN_NETWORK_ERROR_MESSAGE = INVITE_ERROR_MESSAGES.network;

// Named entities that ride on an escaped invite value. escapeHtml()
// emits only these five (plus their numeric twins), so decoding them can
// never touch a token_urlsafe code -- the alphabet is [A-Za-z0-9_-] and
// an entity always starts with '&'.
const INVITE_HTML_ENTITIES = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
});

// A decoded '&' can start another entity, so entity decoding is iterated to
// a fixed point. The bound keeps a hostile "&amp;amp;..." run linear: each
// pass is O(n) and only a chain of '&' entities can feed the next one, so
// four passes cover every realistic source (a message token already carries
// one escape layer from renderMarkdown() on top of a doubly-encoded paste)
// without letting one long chain cost quadratic time.
const INVITE_ENTITY_DECODE_PASSES = 4;

/**
 * Decode the HTML entities an invite value picks up on its way to the
 * normalizer: named (&amp; &lt; &gt; &quot; &apos;) and numeric decimal /
 * hex (&#x2F; &#47; &#x3E; &#96; &#x27; ...), case-insensitively. Iterated
 * to a fixed point (bounded, see INVITE_ENTITY_DECODE_PASSES): renderMarkdown()
 * escapes raw text, so an entity typed in a message arrives nested one level
 * deeper than the same paste, and a source that was already double-encoded
 * nests again. Unknown entities and code points outside the Unicode range
 * are left verbatim.
 *
 * @param {string} value
 * @returns {string}
 */
function decodeInviteHtmlEntities(value) {
  let decoded = value;
  for (let pass = 0; pass < INVITE_ENTITY_DECODE_PASSES; pass += 1) {
    const next = decoded.replace(
      /&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos));/gi,
      (match, decimal, hex, name) => {
        if (name) return INVITE_HTML_ENTITIES[name.toLowerCase()];
        const codePoint = decimal ? parseInt(decimal, 10) : parseInt(hex, 16);
        return codePoint > 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match;
      },
    );
    if (next === decoded) break;
    decoded = next;
  }
  return decoded;
}

/**
 * Drop markdown backslash escapes from an invite value: a link copied out
 * of markdown source arrives as "https:\/\/host\/invite\/CODE" (and a code
 * with an escaped '_' or '-' as "CODE\_1234"), and the in-message URL
 * token may carry the same escapes because a sender escaped punctuation by
 * hand. No token_urlsafe code contains a backslash, so removing the escape
 * for ASCII punctuation only ever restores the intended code or URL.
 *
 * @param {string} value
 * @returns {string}
 */
function unescapeInviteMarkdown(value) {
  return value.replace(/\\([!-/:-@[-`{-~])/g, '$1');
}

/**
 * The fully decoded view of an invite value: format characters stripped,
 * markdown backslash escapes dropped, HTML entities decoded -- then the two
 * strips applied again, because decoding can spell what they remove
 * ("&#8203;" is a zero-width space, "&#92;/" is an escaped slash). No
 * token_urlsafe code contains a format character or a backslash, so this
 * only ever restores the intended code or URL.
 *
 * normalizeInviteCode() matches against this view, and the message parser
 * gates on it too. The parser used to test the still-escaped URL token for a
 * literal "/invite/" before delegating, so a token whose slashes were
 * entity-encoded ("https://host/invite&#x2F;CODE") never reached the
 * normalizer even though every other surface read the same link as CODE.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function decodeInviteText(value) {
  let text = String(value ?? '').replace(/\p{Cf}/gu, '');
  text = unescapeInviteMarkdown(text);
  text = decodeInviteHtmlEntities(text);
  text = text.replace(/\p{Cf}/gu, '');
  return unescapeInviteMarkdown(text);
}

// The invite path marker and the characters that end a path run: a
// query/fragment/parameter separator, or whitespace (which ends the URL
// token altogether). Shared with cutInviteQueryAndFragment below.
const INVITE_PATH_MARKER = '/invite/';
const INVITE_PATH_STOP = /[?#&\s]/g;

/**
 * Cut an invite value at the first query/fragment/parameter separator that
 * follows an /invite/ path run, keeping everything before it (the same
 * semantics the single backtracking regex
 * /(\/invite\/[^\s?#&]*)[?#&][\s\S]*$/ had).
 *
 * Linear by construction: indexOf jumps to the next /invite/ occurrence and
 * the stop regex scans each whitespace-delimited segment at most once. A
 * whitespace hit skips the whole segment -- every /invite/ inside it has its
 * run end at that same whitespace, so none can reach a separator. The old
 * regex retried the non-separator run from every /invite/ start, which was
 * quadratic: a paste of 40k "/invite/" runs (~320 KB, no separator) took
 * ~39 s; this scan is ~1 ms.
 *
 * @param {string} text
 * @returns {string}
 */
function cutInviteQueryAndFragment(text) {
  let from = 0;
  for (;;) {
    const markerAt = text.indexOf(INVITE_PATH_MARKER, from);
    if (markerAt === -1) return text;
    INVITE_PATH_STOP.lastIndex = markerAt + INVITE_PATH_MARKER.length;
    const stop = INVITE_PATH_STOP.exec(text);
    if (!stop) return text;
    const char = stop[0];
    if (char === '?' || char === '#' || char === '&') {
      return text.slice(0, stop.index);
    }
    // Whitespace: this segment cannot carry a separator after any of its
    // /invite/ runs, so resume after it instead of rescanning the segment.
    from = stop.index + 1;
  }
}

// Characters that can ride an invite code's edges: sentence punctuation,
// slash, markdown emphasis / code-span / autolink wrappers, typographic
// quotes and the invisible format family (normalizeInviteCode explains why
// each rides along). One source for both edge strips.
const INVITE_EDGE_CHARS = /[\s/.,!?;:'")\]}>*`~_<([{\u2018\u2019\u201c\u201d\u00ab\u00bb\u200b-\u200d\u2060\\]/;
// The same set as a leading run, derived from the source above so the two
// can never drift apart.
const INVITE_EDGE_LEADING = new RegExp(`^${INVITE_EDGE_CHARS.source}+`);

/**
 * Strip the trailing edge run (INVITE_EDGE_CHARS) with one backward scan.
 *
 * The anchored /[edge]+$/ regex was quadratic: at every position inside a
 * long run it consumed the rest of the run, failed the end anchor and
 * backtracked one character at a time. A value of 'a' + '!' * 16k + 'b'
 * took ~0.6 s (min of 5 runs after a forced GC) and the cost quadrupled
 * per doubling; this scan is O(n) and strips exactly the same set.
 *
 * @param {string} text
 * @returns {string}
 */
function stripTrailingInviteEdge(text) {
  let end = text.length;
  while (end > 0 && INVITE_EDGE_CHARS.test(text[end - 1])) end -= 1;
  return end === text.length ? text : text.slice(0, end);
}

/**
 * The code joinServer() actually sends for a field value: it strips any
 * .../invite/ prefix and trims (see joinServer in server-membership.js /
 * server-actions.js). The join modal accepts either form -- the hint in
 * app.html offers a bare code or a full /invite/ link -- so a parked dead
 * invite must be compared in this normalized form. Comparing the raw
 * field strings treated the link form of the refused code as a fresh
 * code: editing bare `dead1` to `https://.../invite/dead1` (or back)
 * revived the button and let Enter/click spend another redeem attempt
 * on the same dead invite.
 *
 * @param {unknown} value - a bare code or an invite link
 * @returns {string} the invite code joinServer() would send
 */
export function normalizeInviteCode(value) {
  // Also drop a query/fragment and trailing punctuation/slash: a code
  // pasted or linkified out of a sentence (".../invite/CODE1.") or with a
  // trailing slash must key to the same park as the bare code, or the
  // dead-invite registry is bypassed by punctuation alone. Each edge is
  // one combined pass (slash included) so interleaved forms like
  // "CODE1./" or "CODE1)/" cannot leave punctuation behind after a
  // slash-only second pass; backtick/star/tilde/underscore/angle wrappers
  // from markdown emphasis, code spans and <autolinks> ride along too.
  // Both edges share one class -- sentence punctuation and slash
  // included -- with whitespace in the run, so a leading ".CODE1."
  // (copying "join:.CODE1, today"), a trailing "CODE1<", or a
  // space-inside-wrapper form ('" CODE1 "', "( CODE1 )") keys to the
  // bare code instead of stranding punctuation/space ahead of the code:
  // none of those characters can occur in a token_urlsafe code, so
  // stripping an edge run of them never eats a genuine code (an
  // internal '-'/'_' is untouched, and a leading '-' stays, since
  // urlsafe codes may legitimately start with one). Typographic
  // quotes and zero-width characters ride the same run: a code copied
  // out of a word processor or web page arrives as \u201cCODE1\u201d or
  // wrapped in \u200b, and neither the \s run nor the ASCII quote
  // chars caught those, so they keyed to a quoted nonexistent code.
  // The enumerated run still missed the rest of the invisible format
  // family -- bidi marks/controls (\u200e\u200f\u202a-\u202e
  // \u2066-\u206f), invisible operators, the soft hyphen -- and any
  // format char inserted *inside* the code or the "/invite/" segment
  // by a soft line break on the source page. No token_urlsafe code
  // contains a Cf character anywhere, so strip the whole category
  // (not just the edges) before matching the prefix.
  // A query/fragment/parameter list is prose, never part of the invite
  // path: cut it at the first [?#&] that follows an /invite/ run *before*
  // the prefix match below, so ".../invite/CODE1?next=/invite/CODE2" is
  // decided by the path's CODE1 -- not by a code that only exists in the
  // query -- and the QR capture, which takes the first /invite/, scans
  // the same code. '&' joins the cut because it is the parameter
  // separator an HTML-escaped URL carries as &amp; (decoded above) and
  // no token_urlsafe code contains it; without it the escaped form of
  // ".../invite/CODE1&ref=x" probed "CODE1&ref=x". A value whose only
  // /invite/ sits inside the query (no [?#&] after it) is left alone, so
  // a query-carried /invite/ target still reads.
  const segment = cutInviteQueryAndFragment(decodeInviteText(value))
    .trim()
    // Take the FIRST /invite/ run that carries a code, not the last one on
    // the line. A paste may hold several links (".../invite/CODE1
    // .../invite/CODE2"), and every other surface treats the first link as
    // its own invite -- the QR capture's /\/invite\/([^\s/?#]+)/ and the
    // message parser's per-URL-token embed -- so the join modal and the
    // deep link must agree on CODE1 instead of probing/redeeming the last
    // link's code. Anchoring the lazy run at ^ and letting it cross
    // newlines also keeps earlier prose out of the result: the old
    // unanchored greedy /.*\/invite\// only ever matched inside the line
    // holding the link, so "Join here:\nhttps://.../invite/CODE1"
    // normalized to "Join" -- the first word of the prose, probed and
    // redeemed as if it were a code -- while a QR scan of the same payload
    // got CODE1. The lookahead skips an empty run (".../invite/
    // .../invite/CODE1") exactly as the capture's + quantifier does, so
    // the first run WITH a code wins, and a link ending at the run's slash
    // still strips to nothing instead of leaving a URL-shaped value.
    .replace(/^[\s\S]*?\/invite\/(?=[^\s?#]|$)/, '')
    .split(/[?#]/)[0]
    .replace(INVITE_EDGE_LEADING, '')
    // A code ends at whitespace: no token_urlsafe code contains any \s
    // character, and both other extractors already stop there -- the QR
    // twins' [^\s/?#]+ capture and the message parser's URL token
    // ([^\s<"']+). Keeping the rest made the join modal, a deep link or a
    // paste redeem 'CODE1 and join us' (or a soft-wrapped 'COD\nE1')
    // verbatim while the QR scan and the in-message preview of the same
    // payload used 'CODE1'/'COD'. Whitespace is not joined out: a break
    // inside a code and prose after one are indistinguishable, and cutting
    // is the only choice that never turns a valid code into an invalid one.
    .split(/\s+/)[0];
  // ...and the trailing edge is stripped *after* that cut. Sentence
  // punctuation glued to the code before the prose
  // (".../invite/CODE1, and join us") is only at the segment's end once
  // the sentence is gone: stripping before the cut left 'CODE1,' and the
  // probe/redeem used it, while the QR capture and the in-message URL
  // token -- both of which end at whitespace by construction -- used
  // 'CODE1'. This is the same trailing-edge policy the bare form already
  // applied at end-of-string (underscore included, as markdown emphasis),
  // now applied uniformly to the segment that is actually redeemed.
  // The strip itself is a backward scan, not an anchored /[edge]+$/
  // regex: the regex retried at every position of a long run and was
  // quadratic (see stripTrailingInviteEdge).
  return stripTrailingInviteEdge(segment);
}

/**
 * True when two field values name the same invite, in bare-code or
 * /invite/ link form. Empty values never match.
 *
 * @param {unknown} left
 * @param {unknown} right
 * @returns {boolean}
 */
export function isSameInviteCode(left, right) {
  const normalized = normalizeInviteCode(left);
  return normalized !== '' && normalized === normalizeInviteCode(right);
}

// Session-scoped parking for invites a redeem definitively refused
// (expired / revoked / use-capped). Parking used to live only on the one
// button node runJoinRequest had disabled: re-rendering the message list
// (scroll, channel revisit, reconnect) minted a fresh enabled "Join
// Server" button for the same dead invite, and the QR scanner form called
// joinServer() directly with no parking at all, so every re-render and
// every rescan re-spent a redeem attempt on a code that can never succeed.
// Keyed by normalized code so the bare and /invite/ link forms of one
// invite share a park; unknown and network refusals never park.
const deadInviteParking = new Map();

/**
 * Park an invite for this session after a definitive refusal.
 * @param {unknown} code - bare code or /invite/ link form
 * @param {string} [message] - user-facing reason shown by later forms
 * @returns {boolean} true when a code was parked
 */
export function parkDeadInvite(code, message) {
  const normalized = normalizeInviteCode(code);
  if (!normalized) return false;
  deadInviteParking.set(normalized, message ? String(message) : null);
  return true;
}

/**
 * True when this session already definitively refused this invite, in
 * bare-code or /invite/ link form. Empty values never match.
 * @param {unknown} code
 * @returns {boolean}
 */
export function isDeadInviteParked(code) {
  const normalized = normalizeInviteCode(code);
  return normalized !== '' && deadInviteParking.has(normalized);
}

/**
 * The reason recorded when an invite was parked, or null when it was not
 * parked (or parked without a reason).
 * @param {unknown} code
 * @returns {string|null}
 */
export function deadInviteParkingMessage(code) {
  const normalized = normalizeInviteCode(code);
  return normalized ? deadInviteParking.get(normalized) ?? null : null;
}

/** Drop every park (tests, account switches); parking is session-scoped. */
export function resetDeadInviteParking() {
  deadInviteParking.clear();
}

// In-flight invite probes shared by every surface that looks an invite up
// before showing it: the bare-link embed preview probes in
// autoRenderInviteEmbed, the deep-link twin handlers probe before asking
// to confirm. Each path deduplicated only itself, so an embed render and
// a deep-link handling for the same code in flight at once (or the two
// deep-link twins' callers) each spent their own getInvite probe, and a
// deep-link probe started just after an embed probe still asked the
// server again. Concurrent lookups of one normalized code now share a
// single probe promise -- each caller still acts on the shared result
// (renders its embed, confirms, redeems) -- and the entry is released
// when the probe settles, so a later lookup probes again exactly as
// before. A factory that throws synchronously becomes the shared
// rejected probe instead of escaping before any caller awaited it.
const inviteProbeInFlight = new Map();

/**
 * Run (or join) the one in-flight invite probe for a code.
 *
 * @param {unknown} code - bare code or /invite/ link form
 * @param {(inviteCode: string) => Promise<*>} probeInvite - the caller's
 *   own getInvite-shaped lookup, invoked only when no probe for the
 *   normalized code is already in flight
 * @returns {Promise<*>} the shared probe result
 */
export function getSharedInviteProbe(code, probeInvite) {
  const normalized = normalizeInviteCode(code);
  const key = normalized || String(code ?? '');
  let probe = inviteProbeInFlight.get(key);
  if (!probe) {
    try {
      probe = Promise.resolve(probeInvite(key));
    } catch (err) {
      probe = Promise.reject(err);
    }
    inviteProbeInFlight.set(key, probe);
    const releaseProbe = () => {
      if (inviteProbeInFlight.get(key) === probe) {
        inviteProbeInFlight.delete(key);
      }
    };
    probe.then(releaseProbe, releaseProbe);
  }
  return probe;
}

/** Drop every in-flight shared probe (tests); entries also release on settle. */
export function resetSharedInviteProbes() {
  inviteProbeInFlight.clear();
}

// In-flight deep-link handlings shared by the two handleInviteCode twins.
// Each twin kept a private per-code set, so a duplicate dispatched
// through the sibling twin (in any form of the same code) slipped past
// the guard: the twins shared the probe above, then both confirmed
// and both redeemed. The claim is keyed by the normalized
// code (like the probe and the dead-invite registry) and held for the
// whole probe/confirm/redeem sequence, so only the first caller across
// both twins owns it; a different code still proceeds concurrently and
// the claim releases when the handling settles.
const inviteHandlingInFlight = new Set();

function inviteHandlingKey(code) {
  return normalizeInviteCode(code) || String(code ?? '');
}

/**
 * Claim handling of one normalized invite code, if nobody holds it.
 * @param {unknown} code - bare code or /invite/ link form
 * @returns {boolean} true when the caller now owns the handling
 */
export function claimInviteHandling(code) {
  const key = inviteHandlingKey(code);
  if (inviteHandlingInFlight.has(key)) return false;
  inviteHandlingInFlight.add(key);
  return true;
}

/** Release a claim taken with {@link claimInviteHandling}. */
export function releaseInviteHandling(code) {
  inviteHandlingInFlight.delete(inviteHandlingKey(code));
}

/** Drop every in-flight invite handling (tests); claims release on settle. */
export function resetInviteHandling() {
  inviteHandlingInFlight.clear();
}

// In-flight invite redeems shared by the two joinServer twins
// (server-actions.js and parts/server-membership.js). Each twin kept a
// private per-code set, so a concurrent redeem of one normalized code
// through one twin and a duplicate through the sibling (a QR scan or
// deep-link confirm reaching one barrel's joinServer while an embed
// click or join-modal submit holds the other's) spent two redeem
// attempts on the same invite. The claim is keyed by the normalized
// code like the probe, the handling claim and the dead-invite
// registry, and is held only for the redeem itself: only the first
// caller across both twins redeems, a different code still proceeds
// concurrently, and the claim releases on settle so a later retry --
// including after a transport rejection, which still propagates to
// the caller -- may redeem again.
const inviteRedeemInFlight = new Set();

/**
 * Claim redeeming one normalized invite code, if nobody holds it.
 * @param {unknown} code - bare code or /invite/ link form
 * @returns {boolean} true when the caller now owns the redeem
 */
export function claimInviteRedeem(code) {
  const key = inviteHandlingKey(code);
  if (inviteRedeemInFlight.has(key)) return false;
  inviteRedeemInFlight.add(key);
  return true;
}

/** Release a redeem claim taken with {@link claimInviteRedeem}. */
export function releaseInviteRedeem(code) {
  inviteRedeemInFlight.delete(inviteHandlingKey(code));
}

/**
 * True while either joinServer twin is redeeming this normalized code.
 * The deep-link handlings consult it after their probe, before asking
 * the user to confirm: a direct redeem (embed button, QR scan, join
 * modal) does not take the handling claim, so without the peek the
 * handling confirmed a join that was already underway.
 * @param {unknown} code - bare code or /invite/ link form
 * @returns {boolean} true when a redeem of this code is in flight
 */
export function isInviteRedeemInFlight(code) {
  return inviteRedeemInFlight.has(inviteHandlingKey(code));
}

// The last redeem refusal per normalized code, recorded by both
// joinServer twins alongside the one-shot global join error. The
// deep-link handles park a definitively refused code after their
// redeem settles, and different codes may redeem concurrently: the
// sibling redeem settles (clearing or overwriting the global) before
// the refused code's handle resumes, so taking the global lost the
// park -- or parked the code with the sibling's reason. The per-code
// record is immune to that interleaving; a success clears its code.
const inviteRedeemErrors = new Map();

/**
 * Record (or, with a null error, clear) one code's redeem refusal.
 * @param {unknown} code - bare code or /invite/ link form
 * @param {unknown} error - the refusal object, or null on success
 */
export function recordInviteRedeemError(code, error) {
  const key = inviteHandlingKey(code);
  if (error) {
    inviteRedeemErrors.set(key, error);
  } else {
    inviteRedeemErrors.delete(key);
  }
}

/**
 * Take (and clear) one code's recorded redeem refusal, or null.
 * @param {unknown} code - bare code or /invite/ link form
 * @returns {unknown} the recorded refusal for this code
 */
export function takeInviteRedeemError(code) {
  const key = inviteHandlingKey(code);
  const error = inviteRedeemErrors.get(key) ?? null;
  inviteRedeemErrors.delete(key);
  return error;
}

/** Drop every in-flight invite redeem (tests); claims release on settle. */
export function resetInviteRedeem() {
  inviteRedeemInFlight.clear();
  inviteRedeemErrors.clear();
}

/**
 * Park a freshly bound join button whose invite this session already
 * refused, so a re-rendered embed never resurrects an enabled button for
 * a dead invite. A different code leaves the button untouched.
 *
 * @param {{textContent: string, disabled: boolean}|null} button
 * @param {unknown} code - the button's invite, bare or /invite/ link form
 * @returns {boolean} true when the button was parked
 */
export function applyDeadInviteParking(button, code) {
  if (!button || !isDeadInviteParked(code)) return false;
  button.disabled = true;
  button.textContent = JOIN_BUTTON_LABELS.unavailable;
  return true;
}

/**
 * Revive a submit button parked as "Invite unavailable" (see the
 * join-server modal in listeners-composer.js) once the user edits the
 * code away from the definitively refused one. The in-message buttons
 * from runJoinRequest carry an immutable code, so they stay terminal;
 * the modal's code field is editable, so a *different* code must make
 * the button retryable again while the same invite -- bare code or
 * /invite/ link form of it -- must not.
 *
 * @param {{textContent: string, disabled: boolean}|null} button
 * @param {string|null} unavailableCode - the code that was refused
 * @param {string} currentCode - the field's current value
 * @returns {boolean} true when the button was restored to idle
 */
export function reviveJoinSubmitButton(button, unavailableCode, currentCode) {
  if (!button || !unavailableCode) return false;
  if (isSameInviteCode(currentCode, unavailableCode)) {
    return false;
  }
  button.disabled = false;
  button.textContent = JOIN_BUTTON_LABELS.idle;
  return true;
}

/**
 * Run one redeem attempt against an injected button and join function.
 *
 * @param {{textContent: string, disabled: boolean}} button
 * @param {() => Promise<*>} join - the redeem request (window.joinServer)
 * @param {(message: string) => void} [reportError] - announced error sink
 * @param {unknown} [inviteCode] - the invite being redeemed, bare or
 *   /invite/ link form; when this session already parked it as dead the
 *   button is parked again without calling join(), and a definitive
 *   refusal from join() parks it for every later form in the session
 * @returns {Promise<'joined'|'failed'|'network-error'>}
 */
export async function runJoinRequest(button, join, reportError, inviteCode) {
  // A re-rendered (or click-revived) button for an invite already parked
  // as dead must not spend another redeem attempt.
  if (applyDeadInviteParking(button, inviteCode)) {
    return 'failed';
  }
  // Immediate, visible busy state: a second click cannot start a duplicate
  // redeem while the first one is in flight.
  button.disabled = true;
  button.textContent = JOIN_BUTTON_LABELS.busy;
  // A disabled control with a busy label is silent to assistive tech.
  // Mirror the sibling in-message action handlers: expose the pending
  // redeem as busy on the live button until every path settles.
  button.setAttribute?.('aria-busy', 'true');

  try {
    const result = await join();
    if (result) {
      button.textContent = JOIN_BUTTON_LABELS.joined;
      return 'joined';
    }
    // A definitive refusal (expired / revoked / exhausted invite) can
    // never succeed on retry: leave the button disabled with a terminal
    // label instead of restoring an inviting "Join Server" that only
    // re-spends a redeem attempt (and its guess-budget charge) per click.
    // joinServer() already toasted the specific reason; takeJoinError()
    // is the one-shot record of it. Unknown refusals restore the idle
    // button so a transient failure stays retryable.
    const refusal = takeJoinError();
    if (isDefinitiveInviteRefusal(refusal)) {
      // Park the code for the session, not just this button node, so a
      // re-rendered embed (or a QR scan of the same invite) cannot revive
      // it. Without a code the park is a no-op and only this button ends
      // terminal, as before.
      parkDeadInvite(inviteCode, describeInviteError(refusal));
      button.textContent = JOIN_BUTTON_LABELS.unavailable;
      return 'failed';
    }
    button.textContent = JOIN_BUTTON_LABELS.idle;
    button.disabled = false;
    return 'failed';
  } catch {
    // A rejected fetch never reaches joinServer()'s own error branch, so no
    // toast is produced there. Restore the control and hand the caller an
    // actionable message to announce.
    button.textContent = JOIN_BUTTON_LABELS.idle;
    button.disabled = false;
    if (typeof reportError === 'function') {
      reportError(JOIN_NETWORK_ERROR_MESSAGE);
    }
    return 'network-error';
  } finally {
    // Joined, refused and rejected requests all settle here: drop the
    // busy flag even when the joined state keeps the button disabled.
    button.removeAttribute?.('aria-busy');
  }
}
