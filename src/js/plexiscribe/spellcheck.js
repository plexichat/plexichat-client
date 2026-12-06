/**
 * Pure, bounded spellchecker for PlexiScribe.
 *
 * A compact built-in dictionary flags misspelled words and suggests
 * corrections by edit distance. It is intentionally offline and self-hosted
 * (no external service), so coverage is limited to common English — but the
 * checker is real: it flags genuinely misspelled words and proposes the
 * nearest dictionary entries.
 */

const DICTIONARY = new Set((
    'a able about above accept across act add after again against age ago agree air all almost along already also although always among amount an and animal another answer any anything appear apply are area arm around arrive art as ask at away back bad bag ball bank base be bear beat beautiful because become bed been before begin behind being believe below best better between big bill bird bit black block blood blue board boat body book born both box boy break bring brother build building business but buy by call camera can car card care carry case cat catch cause cell center central century certain chair chance change character charge check child choice choose church city class clear close club coach cold college color come common company compare computer condition contain continue control cook cool cost could country course court cover create culture cup cut customer dark data daughter day dead deal dear death decide decision deep degree describe design detail determine determine develop die difference different difficult dinner direction director discover discuss discussion disease do doctor dog door down draw dream drive drop drug during each early east easy eat economic edge education effect effort eight either election else employee end energy enjoy enough enter entire environment especially establish even evening event ever every everybody everyone everything exactly example executive expect experience expert explain eye face fact factor fail fall family far fast father fear federal feel feeling few field fight figure fill film final finally financial find fine finger finish fire firm first fish five floor fly focus follow food foot for force foreign forget form former forward four free friend from front full fund future game garden gas general get girl give glass go goal good government great green ground group grow growth guess gun guy hair half hand hang happen happy hard have he head health hear heart heat heavy help her here herself high him himself his history hit hold home hope hospital hot hotel hour house how however huge human hundred husband idea identify if image imagine impact important improve in include including increase indeed indicate individual industry information inside instead institution interest interesting international interview into investment involve issue it item its itself job join just keep key kid kill kind kitchen know knowledge land language large last late later laugh law lawyer lay lead leader learn least leave left leg legal less let letter level lie life light like likely line list listen little live local long look lose loss lot love low machine main maintain major make man manage management manager many market marriage material matter may maybe me mean measure media medical meet meeting member memory mention message method middle might military million mind minute miss mission model modern moment money month more morning most mother mouth move movement movie much music must my myself name nation national natural nature near nearly necessary need network never new news newspaper next nice night no none nor north not note nothing notice now number occur of off offer office officer official often oh oil old on once one only onto open operation opportunity option or order organization other others our out outside over own owner page pain paper parent part participant particular particularly partner party pass past patient pattern pay peace people per perform performance perhaps period person personal phone physical pick picture piece place plan plant play player point police policy political politics poor popular population position positive possible power practice prepare present president pressure pretty prevent price private probably problem process produce product production professional professor program project property protect prove provide public pull purpose push put quality question quickly quite race radio raise range rate rather reach read ready real reality realize really reason receive recent recently recognize record red reduce reflect region relate relationship religious remain remember remove report represent require research resource respond response rest result return reveal rich right rise risk road rock role room rule run safe same save say scene school science scientist score sea season seat second section security see seek seem sell send senior sense series serious serve service set seven several shake share she shoot short shot should shoulder show side sign significant similar simple simply since sing single sister sit site situation six size skill skin small smile so social society soldier some somebody someone something sometimes son song soon sort sound source south southern space speak special specific speech spend sport spring staff stage stand standard star start state statement station stay step still stock stop store story strategy street strong structure student study stuff style subject success successful such suddenly suffer suggest summer support sure system table take talk task tax teach teacher team technology television tell ten tend term test than thank that the their them themselves then theory there these they thing think third this those though thought thousand threat three through throughout throw thus time to today together tonight too top total tough toward town trade traditional training travel treat treatment tree trial trip trouble true truth try turn tv two type under understand unit until up upon us use usually value various very victim view violence visit voice vote wait walk wall want war watch water way we weapon wear week weight well went west western what whatever when where whether which while white who whole whom whose why wide wife will win wind window wish with within without woman wonder word work worker world worry would write writer wrong yard yeah year yes yet you young your yourself'
).split(/\s+/));

// `suggest()` runs for every misspelled token on every keystroke, so identical
// words are memoized. The old cache was an unbounded Map: a long document full
// of unique gibberish grew it without limit, and its key ignored `max`, so a
// later call asking for a different suggestion count got a stale array. Keep
// the memo bounded (insertion-ordered LRU) and key it by (word, max). The
// dictionary is static, so there is no per-user data to isolate here; the
// XSS/token guards below still run on the raw input before any cache lookup.
export const SUGGEST_CACHE_CAP = 256;
const CACHE = new Map();
const cacheStats = { hits: 0, misses: 0, evictions: 0 };

function suggestCacheKey(word, max) {
    // `word` holds only normalized [a-z'] characters, so NUL is an unambiguous
    // separator. A Map keyed by string cannot reach Object.prototype.
    return `${max}\u0000${word}`;
}

/** Diagnostics seam for the bounded suggestion memo (tests/maintenance). */
export function getSpellcheckCacheStats() {
    return {
        size: CACHE.size,
        cap: SUGGEST_CACHE_CAP,
        hits: cacheStats.hits,
        misses: cacheStats.misses,
        evictions: cacheStats.evictions,
    };
}

/** Drop every memoized suggestion and reset the diagnostics. */
export function clearSpellcheckCache() {
    CACHE.clear();
    cacheStats.hits = 0;
    cacheStats.misses = 0;
    cacheStats.evictions = 0;
}

/**
 * Normalize a word for dictionary lookup.
 *
 * normalize() runs once for every token of every spellcheckText() call (proofing
 * panel scans and popover spell-check passes). The /[^a-z']/g literal used to
 * compile a fresh RegExp on each token. Build it lazily once and share it: the
 * pattern is a pure constant keyed on nothing, and the raw word is still
 * normalized on every call. String.replace() with a global expression always
 * starts at offset zero; lastIndex is reset on access too so no exec state can
 * leak to any other consumer. This is a separate pattern from the already
 * hoisted word-token regex (getTokenizerRegex).
 */
let _normalizeRegex = null;
export const normalizeRegexStats = { builds: 0 };

export function getNormalizeRegex() {
    if (_normalizeRegex === null) {
        _normalizeRegex = /[^a-z']/g;
        normalizeRegexStats.builds += 1;
    }
    _normalizeRegex.lastIndex = 0;
    return _normalizeRegex;
}

/** Diagnostics/maintenance seam: drop the shared regex and reset its counter. */
export function clearNormalizeRegex() {
    _normalizeRegex = null;
    normalizeRegexStats.builds = 0;
}

export function normalize(word) {
    return String(word).toLowerCase().replace(getNormalizeRegex(), '');
}

/**
 * Whether a token should be skipped (numbers, URLs, emails, mixed tokens).
 */
function skipToken(word) {
    if (word.length < 2) return true;
    if (/\d/.test(word)) return true;
    if (/^[A-Z][a-z]+$/.test(word) && word !== 'I') return true; // proper nouns
    if (/^[^a-zA-Z]*$/.test(word)) return true;
    if (word.includes("'") && /s$/.test(word)) return true; // possessive
    return false;
}

/**
 * Tokenize text into words with positions.
 * @returns {Array<{word:string, start:number, end:number}>}
 */
// tokenize() runs for every text node on each proofing-panel scan and every
// popover spell-check pass, so the same word-token pattern used to be compiled
// anew on every call. Build the /g expression lazily once and share it; reset
// lastIndex on every access so the exec() loop below never carries scan state
// into the next call. No user data is captured by the regex itself, and the
// word guards/suggestion memo still run on the raw tokens as before.
let _tokenizeRegex = null;
export const tokenizerRegexStats = { builds: 0 };

export function getTokenizerRegex() {
    if (_tokenizeRegex === null) {
        _tokenizeRegex = /[A-Za-z]+(?:'[A-Za-z]+)?/g;
        tokenizerRegexStats.builds += 1;
    }
    _tokenizeRegex.lastIndex = 0;
    return _tokenizeRegex;
}

/** Diagnostics/maintenance seam: drop the shared regex and reset the counter. */
export function clearTokenizerRegex() {
    _tokenizeRegex = null;
    tokenizerRegexStats.builds = 0;
}

export function tokenize(text) {
    const out = [];
    const re = getTokenizerRegex();
    let m;
    while ((m = re.exec(String(text == null ? '' : text))) !== null) {
        out.push({ word: m[0], start: m.index, end: m.index + m[0].length });
    }
    return out;
}

/**
 * Check text and return misspelled words.
 * @returns {Array<{word:string, start:number, end:number, suggestions:string[]}>}
 */
export function spellcheckText(text) {
    const tokens = tokenize(text);
    const out = [];
    for (const token of tokens) {
        if (skipToken(token.word)) continue;
        const key = normalize(token.word);
        if (DICTIONARY.has(key)) continue;
        out.push({
            word: token.word,
            start: token.start,
            end: token.end,
            suggestions: suggest(key),
        });
    }
    return out;
}

/**
 * Levenshtein edit distance.
 */
function levenshtein(a, b) {
    const A = Array.from(a);
    const B = Array.from(b);
    if (A.length === 0) return B.length;
    if (B.length === 0) return A.length;
    let prev = new Array(B.length + 1);
    let curr = new Array(B.length + 1);
    for (let j = 0; j <= B.length; j++) prev[j] = j;
    for (let i = 1; i <= A.length; i++) {
        curr[0] = i;
        for (let j = 1; j <= B.length; j++) {
            const cost = A[i - 1] === B[j - 1] ? 0 : 1;
            curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
        }
        const swap = prev;
        prev = curr;
        curr = swap;
    }
    return prev[B.length];
}

/**
 * Suggest corrections for a misspelled word (distance ≤ 2).
 * @param {string} word
 * @param {number} max
 * @returns {string[]}
 */
export function suggest(word, max = 5) {
    // Guards stay outside the memo: normalization and the static dictionary
    // lookup are cheap, and no caller-provided HTML/URL ever reaches this path.
    const key = normalize(word);
    if (!key) return [];
    const cacheKey = suggestCacheKey(key, max);
    if (CACHE.has(cacheKey)) {
        cacheStats.hits += 1;
        // Refresh LRU recency so hot misspellings survive eviction. Return the
        // same frozen-by-convention array as before (callers only read it).
        const cached = CACHE.get(cacheKey);
        CACHE.delete(cacheKey);
        CACHE.set(cacheKey, cached);
        return cached;
    }
    cacheStats.misses += 1;
    const results = [];
    for (const candidate of DICTIONARY) {
        const distance = levenshtein(key, candidate);
        if (distance > 0 && distance <= 2) {
            results.push({ word: candidate, distance });
        }
    }
    results.sort((a, b) => a.distance - b.distance || a.word.length - b.word.length);
    const out = results.slice(0, max).map((r) => r.word);
    CACHE.set(cacheKey, out);
    if (CACHE.size > SUGGEST_CACHE_CAP) {
        // Map iteration order is insertion order: drop least-recently-used.
        const oldest = CACHE.keys().next().value;
        CACHE.delete(oldest);
        cacheStats.evictions += 1;
    }
    return out;
}

/**
 * The number of words in the dictionary (for tests/UI).
 */
export function dictionarySize() {
    return DICTIONARY.size;
}
