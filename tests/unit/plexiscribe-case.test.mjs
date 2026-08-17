import { test } from "node:test";
import assert from "node:assert/strict";
import {
    changeCase,
    sentenceCase,
    titleCase,
    toggleCase,
    CASE_MODES,
    CASE_LABELS,
} from "../../src/js/plexiscribe/case.js";

test("changeCase upper/lower", () => {
    assert.equal(changeCase("Hello World", "upper"), "HELLO WORLD");
    assert.equal(changeCase("Hello World", "lower"), "hello world");
});

test("changeCase title capitalizes each word", () => {
    assert.equal(changeCase("hello WORLD", "title"), "Hello World");
    assert.equal(titleCase("the quick brown fox"), "The Quick Brown Fox");
});

test("sentenceCase capitalizes after sentence terminators", () => {
    assert.equal(sentenceCase("HELLO WORLD. how are YOU?"), "Hello world. How are you?");
    assert.equal(sentenceCase("first. second! third? fourth"), "First. Second! Third? Fourth");
});

test("toggleCase inverts every letter", () => {
    assert.equal(toggleCase("AbC dEf"), "aBc DeF");
    assert.equal(changeCase("HeLLo", "toggle"), "hEllO");
});

test("changeCase falls through for unknown modes", () => {
    assert.equal(changeCase("Hi", "bogus"), "Hi");
    assert.equal(changeCase(null, "upper"), "");
});

test("case metadata is complete", () => {
    assert.deepEqual(CASE_MODES, ["sentence", "lower", "upper", "title", "toggle"]);
    for (const mode of CASE_MODES) {
        assert.equal(typeof CASE_LABELS[mode], "string");
    }
});
