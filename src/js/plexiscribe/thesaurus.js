/**
 * Pure, bounded thesaurus for PlexiScribe.
 *
 * A compact synonym map for common words. Offline and self-hosted by design
 * (no external API), so coverage is limited but the lookup is real.
 */

const SYNONYMS = {
    happy: ['glad', 'joyful', 'cheerful', 'delighted', 'pleased'],
    sad: ['unhappy', 'sorrowful', 'downcast', 'dejected', 'melancholy'],
    good: ['excellent', 'great', 'fine', 'superb', 'positive'],
    bad: ['poor', 'awful', 'terrible', 'dreadful', 'inferior'],
    big: ['large', 'huge', 'enormous', 'massive', 'gigantic'],
    small: ['tiny', 'little', 'miniature', 'compact', 'slight'],
    fast: ['quick', 'rapid', 'swift', 'speedy', 'brisk'],
    slow: ['sluggish', 'leisurely', 'gradual', 'unhurried', 'lingering'],
    important: ['significant', 'crucial', 'essential', 'vital', 'key'],
    easy: ['simple', 'effortless', 'straightforward', 'uncomplicated', 'painless'],
    hard: ['difficult', 'challenging', 'tough', 'arduous', 'demanding'],
    beautiful: ['lovely', 'attractive', 'gorgeous', 'stunning', 'elegant'],
    smart: ['intelligent', 'clever', 'bright', 'sharp', 'brilliant'],
    strong: ['powerful', 'sturdy', 'robust', 'forceful', 'mighty'],
    weak: ['feeble', 'frail', 'fragile', 'flimsy', 'faint'],
    start: ['begin', 'commence', 'initiate', 'launch', 'embark'],
    stop: ['halt', 'cease', 'end', 'terminate', 'conclude'],
    help: ['assist', 'aid', 'support', 'facilitate', 'enable'],
    show: ['display', 'reveal', 'demonstrate', 'present', 'exhibit'],
    make: ['create', 'build', 'produce', 'construct', 'form'],
    get: ['obtain', 'acquire', 'receive', 'gain', 'secure'],
    use: ['utilize', 'employ', 'apply', 'operate', 'exercise'],
    think: ['believe', 'consider', 'suppose', 'reason', 'reflect'],
    say: ['state', 'declare', 'mention', 'remark', 'assert'],
    want: ['desire', 'wish', 'crave', 'long for', 'covet'],
    need: ['require', 'necessitate', 'demand', 'call for', 'entail'],
    change: ['alter', 'modify', 'transform', 'adjust', 'revise'],
    find: ['discover', 'locate', 'uncover', 'detect', 'identify'],
    create: ['generate', 'produce', 'fashion', 'compose', 'devise'],
    understand: ['comprehend', 'grasp', 'perceive', 'discern', 'appreciate'],
    big_extra: [],
};

/**
 * Look up synonyms for a word (case-insensitive).
 * @returns {string[]}
 */
export function findSynonyms(word) {
    const key = String(word == null ? '' : word).toLowerCase().replace(/[^a-z]/g, '');
    return (SYNONYMS[key] || []).slice();
}

/**
 * Whether the thesaurus knows this word.
 */
export function hasSynonyms(word) {
    return findSynonyms(word).length > 0;
}

/**
 * Number of entries (for tests/UI).
 */
export function thesaurusSize() {
    return Object.keys(SYNONYMS).length;
}
