import { test } from "node:test";
import assert from "node:assert/strict";
import {
    NOTE_TYPES,
    NOTE_REF_CLASS,
    generateNoteId,
    sanitizeNoteValue,
    isNoteMark,
    makeNoteMark,
    buildNoteReferenceHtml,
    collectNotes,
    nextNoteNumber,
    renumberNotes,
    buildNotesSectionHtml,
} from "../../src/js/plexiscribe/notes.js";

test("note metadata is complete", () => {
    assert.deepEqual(NOTE_TYPES, ["footnote", "endnote"]);
    assert.equal(NOTE_REF_CLASS, "plexiscribe-note-ref");
});

test("generateNoteId is selector-safe", () => {
    const id = generateNoteId();
    assert.match(id, /^note-/);
    assert.match(id, /^[a-z0-9-]+$/);
});

test("sanitizeNoteValue validates, normalizes, and clamps", () => {
    assert.deepEqual(
        sanitizeNoteValue({ type: "endnote", id: "n1", text: "t", number: 5 }),
        { type: "endnote", id: "n1", text: "t", number: 5 }
    );
    assert.equal(sanitizeNoteValue({ type: "bogus", id: "n2", number: 0 }).type, "footnote");
    assert.equal(sanitizeNoteValue({ type: "bogus", id: "n2", number: 0 }).number, 1);
    assert.equal(sanitizeNoteValue({ type: "footnote", text: "x" }), null); // no id
    assert.equal(sanitizeNoteValue(null), null);
    assert.equal(sanitizeNoteValue("string"), null);
    assert.equal(sanitizeNoteValue({ type: "footnote", id: "n", number: -3 }).number, 1);
});

test("makeNoteMark and isNoteMark", () => {
    const mark = makeNoteMark("footnote", "id1", "text", 2, 3, 4);
    assert.equal(mark.key, "note");
    assert.equal(mark.start, 2);
    assert.equal(mark.end, 3);
    assert.deepEqual(mark.value, { type: "footnote", id: "id1", text: "text", number: 4 });
    assert.equal(isNoteMark(mark), true);
    assert.equal(isNoteMark({ key: "bold", value: true }), false);
    assert.equal(isNoteMark({ key: "note", value: null }), false);
});

test("buildNoteReferenceHtml escapes attributes and renders the number", () => {
    const html = buildNoteReferenceHtml("footnote", "note-abc", 1, 'line1\nline2 "quoted"');
    assert.match(html, /class="plexiscribe-note-ref"/);
    assert.match(html, /contenteditable="false"/);
    assert.match(html, /data-note-type="footnote"/);
    assert.match(html, /data-note-id="note-abc"/);
    assert.match(html, /data-note-number="1"/);
    assert.match(html, /data-note-text="line1&#10;line2 &quot;quoted&quot;"/);
    assert.match(html, />1<\/sup>$/);
});

test("collectNotes returns notes in document order", () => {
    const blocks = [
        { id: "a", type: "paragraph", content: "x", marks: [{ start: 0, end: 1, key: "note", value: { type: "footnote", id: "f1", text: "hi", number: 1 } }] },
        {
            id: "b",
            type: "paragraph",
            content: "x",
            marks: [
                { start: 0, end: 1, key: "bold", value: true },
                { start: 0, end: 1, key: "note", value: { type: "endnote", id: "e1", text: "yo", number: 1 } },
            ],
        },
    ];
    const notes = collectNotes(blocks);
    assert.equal(notes.length, 2);
    assert.equal(notes[0].id, "f1");
    assert.equal(notes[0].type, "footnote");
    assert.equal(notes[1].id, "e1");
    assert.equal(notes[1].type, "endnote");
    assert.equal(notes[1].text, "yo");
});

test("nextNoteNumber counts only the requested type", () => {
    const blocks = [
        { id: "a", type: "paragraph", content: "x", marks: [{ start: 0, end: 1, key: "note", value: { type: "footnote", id: "f1", text: "", number: 4 } }] },
        { id: "b", type: "paragraph", content: "x", marks: [{ start: 0, end: 1, key: "note", value: { type: "endnote", id: "e1", text: "", number: 2 } }] },
    ];
    assert.equal(nextNoteNumber(blocks, "footnote"), 5);
    assert.equal(nextNoteNumber(blocks, "endnote"), 3);
    assert.equal(nextNoteNumber([], "footnote"), 1);
});

test("renumberNotes numbers footnotes and endnotes independently", () => {
    const blocks = [
        { id: "a", type: "paragraph", content: "1", marks: [{ start: 0, end: 1, key: "note", value: { type: "footnote", id: "f1", text: "", number: 7 } }] },
        { id: "b", type: "paragraph", content: "1", marks: [{ start: 0, end: 1, key: "note", value: { type: "endnote", id: "e1", text: "", number: 9 } }] },
        { id: "c", type: "paragraph", content: "1", marks: [{ start: 0, end: 1, key: "note", value: { type: "footnote", id: "f2", text: "", number: 7 } }] },
    ];
    const out = renumberNotes(blocks);
    assert.equal(out[0].marks[0].value.number, 1);
    assert.equal(out[0].content, "1");
    assert.equal(out[1].marks[0].value.number, 1);
    assert.equal(out[2].marks[0].value.number, 2);
});

test("renumberNotes handles the 9 -> 10 digit growth and shifts other marks", () => {
    const blocks = [];
    for (let i = 0; i < 9; i++) {
        blocks.push({
            id: "b" + i,
            type: "paragraph",
            content: "x",
            marks: [{ start: 0, end: 1, key: "note", value: { type: "footnote", id: "f" + i, text: "", number: 100 } }],
        });
    }
    blocks.push({
        id: "b9",
        type: "paragraph",
        content: "yz",
        marks: [
            { start: 0, end: 1, key: "note", value: { type: "footnote", id: "f9", text: "", number: 100 } },
            { start: 1, end: 2, key: "bold", value: true },
        ],
    });

    const out = renumberNotes(blocks);
    assert.equal(out.length, 10);
    // First 9 remain single-digit references.
    for (let i = 0; i < 9; i++) {
        assert.equal(out[i].marks[0].value.number, i + 1);
        assert.equal(out[i].content, String(i + 1));
    }
    // The 10th note grows the block text from "yz" to "10z".
    const last = out[9];
    assert.equal(last.content, "10z");
    const noteMark = last.marks.find((m) => m.key === "note");
    assert.equal(noteMark.start, 0);
    assert.equal(noteMark.end, 2);
    assert.equal(noteMark.value.number, 10);
    const boldMark = last.marks.find((m) => m.key === "bold");
    assert.equal(boldMark.start, 2);
    assert.equal(boldMark.end, 3);
});

test("renumberNotes drops a note whose reference is deleted and renumbers the rest", () => {
    const blocks = [
        { id: "a", type: "paragraph", content: "1", marks: [{ start: 0, end: 1, key: "note", value: { type: "footnote", id: "f1", text: "", number: 1 } }] },
        // The middle note's mark is missing (the user deleted its reference).
        { id: "b", type: "paragraph", content: "gone" },
        { id: "c", type: "paragraph", content: "2", marks: [{ start: 0, end: 1, key: "note", value: { type: "footnote", id: "f3", text: "", number: 3 } }] },
    ];
    const out = renumberNotes(blocks);
    assert.equal(out[0].marks[0].value.number, 1);
    assert.equal(out[2].marks[0].value.number, 2);
    assert.equal(out[2].content, "2");
});

test("renumberNotes does not mutate the input blocks", () => {
    const blocks = [
        { id: "a", type: "paragraph", content: "9", marks: [{ start: 0, end: 1, key: "note", value: { type: "footnote", id: "f1", text: "", number: 9 } }] },
    ];
    renumberNotes(blocks);
    assert.equal(blocks[0].content, "9");
    assert.equal(blocks[0].marks[0].value.number, 9);
});

test("buildNotesSectionHtml groups and escapes correctly", () => {
    const html = buildNotesSectionHtml([
        { type: "footnote", id: "f1", number: 1, text: "F <one>" },
        { type: "endnote", id: "e1", number: 1, text: "E\nx" },
    ]);
    assert.match(html, /Footnotes/);
    assert.match(html, /Endnotes/);
    assert.match(html, /data-note-id="f1"/);
    assert.match(html, /data-note-id="e1"/);
    assert.match(html, /F &lt;one&gt;/);
    assert.match(html, /E<br>x/);
    assert.match(html, /plexiscribe-note-jump/);
    assert.match(html, /plexiscribe-note-delete/);
});

test("buildNotesSectionHtml omits empty groups", () => {
    const html = buildNotesSectionHtml([{ type: "footnote", id: "f1", number: 1, text: "only" }]);
    assert.match(html, /Footnotes/);
    assert.doesNotMatch(html, /Endnotes/);
    assert.equal(buildNotesSectionHtml([]), "");
});
