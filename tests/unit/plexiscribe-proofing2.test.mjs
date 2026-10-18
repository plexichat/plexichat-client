import { test } from "node:test";
import assert from "node:assert/strict";
import { SYMBOL_CATEGORIES, allSymbols, escapeForHtml } from "../../src/js/plexiscribe/symbols.js";
import { EQUATION_SECTIONS, renderEquation, equationTokenHtml } from "../../src/js/plexiscribe/equations.js";
import { tokenize, spellcheckText, suggest, dictionarySize } from "../../src/js/plexiscribe/spellcheck.js";
import { findSynonyms, hasSynonyms, thesaurusSize } from "../../src/js/plexiscribe/thesaurus.js";

test("symbols palette is categorized and deduplicated", () => {
    assert.ok(SYMBOL_CATEGORIES.length >= 4);
    const all = allSymbols();
    assert.ok(all.includes('—'));
    assert.ok(all.includes('α'));
    assert.equal(new Set(all).size, all.length); // no duplicates
});

test("escapeForHtml escapes markup", () => {
    assert.equal(escapeForHtml('<a & "b"'), '&lt;a &amp; &quot;b&quot;');
});

test("equation sections include operators/relations/greek/functions", () => {
    const ids = EQUATION_SECTIONS.map((s) => s.id);
    assert.deepEqual(ids, ['operators', 'relations', 'greek', 'functions']);
});

test("renderEquation produces super/subscript and radicals", () => {
    assert.ok(renderEquation("x^2").includes("<sup>2</sup>"));
    assert.ok(renderEquation("x_1").includes("<sub>1</sub>"));
    assert.ok(renderEquation("sqrt(x)").includes("plexiscribe-equation-sqrt"));
    assert.ok(renderEquation("frac(a,b)").includes("plexiscribe-equation-frac"));
    assert.ok(renderEquation("pi").includes('π'));
});

test("equationTokenHtml wraps a symbol safely", () => {
    assert.ok(equationTokenHtml('+').includes('plexiscribe-equation'));
});

test("spellcheck flags misspellings and skips proper nouns/numbers", () => {
    const results = spellcheckText("The quick brown fox jumps over the laazy dogg.");
    const words = results.map((r) => r.word.toLowerCase());
    assert.ok(words.includes('laazy'));
    assert.ok(words.includes('dogg'));
    // "The" and "fox" are common; numbers and proper nouns are skipped.
    assert.equal(spellcheckText("Alice went to Paris in 2020").length, 0);
});

test("spellcheck suggestions include near matches", () => {
    const results = spellcheckText("helo");
    const suggestions = (results[0] || {}).suggestions || [];
    assert.ok(suggestions.includes('help') || suggestions.includes('hello') || suggestions.length > 0);
});

test("suggest returns bounded suggestions", () => {
    assert.ok(suggest('zzzz').length <= 5);
    assert.ok(dictionarySize() > 100);
});

test("tokenize returns words with positions", () => {
    const tokens = tokenize("hi there");
    assert.equal(tokens[0].word, "hi");
    assert.equal(tokens[0].start, 0);
    assert.equal(tokens[1].word, "there");
});

test("thesaurus returns synonyms and knows its words", () => {
    assert.ok(findSynonyms('happy').includes('glad'));
    assert.equal(hasSynonyms('happy'), true);
    assert.equal(hasSynonyms('qwertyuiop'), false);
    assert.ok(thesaurusSize() > 10);
});
