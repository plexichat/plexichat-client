import { test } from "node:test";
import assert from "node:assert/strict";
import {
    projectFromPayload,
    projectToPayload,
    validateFileName,
    upsertFile,
    removeFile,
} from "../../src/js/plexiscript/project.js";
import {
    diffLines,
    renderDiffText,
    createCommit,
    pushCommit,
    sanitizeCommits,
    diffFileBetween,
} from "../../src/js/plexiscript/vcs.js";
import { isContinuationLine, insertTraceCalls, supportsPausing, buildDebugWorkerSource } from "../../src/js/plexiscript/debugger.js";

// ---- project.js ----

test("projectFromPayload seeds a single legacy file", () => {
    const files = projectFromPayload({ content: "hello", filename: "app.js" });
    assert.equal(files.length, 1);
    assert.equal(files[0].name, "app.js");
    assert.equal(files[0].content, "hello");
});

test("projectFromPayload reads a files array", () => {
    const files = projectFromPayload({ files: [{ id: "a", name: "x.js", content: "1" }, { id: "b", name: "y.js", content: "2" }] });
    assert.equal(files.length, 2);
    assert.equal(files[1].name, "y.js");
});

test("projectToPayload mirrors active content for legacy consumers", () => {
    const files = [{ id: "a", name: "x.js", content: "1" }, { id: "b", name: "y.js", content: "2" }];
    const payload = projectToPayload(files, "b", "javascript");
    assert.equal(payload.content, "2");
    assert.equal(payload.filename, "y.js");
    assert.equal(payload.files.length, 2);
});

test("validateFileName rejects bad names", () => {
    assert.ok(validateFileName("").error);
    assert.ok(validateFileName("a/b").error);
    assert.equal(validateFileName(" app.js ").name, "app.js");
});

test("upsertFile adds then updates, and enforces size limit", () => {
    let files = [];
    const added = upsertFile(files, { name: "a.js", content: "x" });
    assert.equal(added.files.length, 1);
    const updated = upsertFile(added.files, { id: added.id, name: "a.js", content: "xy" });
    assert.equal(updated.files[0].content, "xy");
    const huge = upsertFile(updated.files, { name: "big.js", content: 'x'.repeat(512 * 1024 + 1) });
    assert.ok(huge.error);
});

test("removeFile returns fallback active id", () => {
    const { files, activeId } = removeFile([{ id: "a", name: "a.js", content: "" }, { id: "b", name: "b.js", content: "" }], "a");
    assert.equal(files.length, 1);
    assert.equal(activeId, "b");
});

// ---- vcs.js ----

test("diffLines detects add/delete/context", () => {
    const ops = diffLines("a\nb\nc", "a\nx\nc");
    assert.deepEqual(ops, [
        { type: "ctx", line: "a", num: 1 },
        { type: "del", line: "b", num: 2 },
        { type: "add", line: "x", num: 2 },
        { type: "ctx", line: "c", num: 3 },
    ]);
});

test("renderDiffText prefixes lines", () => {
    const text = renderDiffText(diffLines("a\nb", "a\nc"));
    assert.ok(text.includes("  a"));
    assert.ok(text.includes("- b"));
    assert.ok(text.includes("+ c"));
});

test("pushCommit bounds history newest-first", () => {
    let commits = [];
    for (let i = 0; i < 60; i++) commits = pushCommit(commits, createCommit("c" + i, []));
    assert.equal(commits.length, 50);
    assert.equal(commits[0].message, "c59");
    assert.equal(commits[49].message, "c10");
});

test("sanitizeCommits strips oversized/invalid entries", () => {
    const commits = sanitizeCommits([
        { id: "ok", message: "m", timestamp: 1, files: [{ name: "a.js", content: "x" }] },
        { id: 123, message: "bad" },
        null,
    ]);
    assert.equal(commits.length, 1);
    assert.equal(commits[0].id, "ok");
});

test("diffFileBetween diffs a file across commit snapshots", () => {
    const old = [{ name: "a.js", content: "1\n2" }];
    const next = [{ name: "a.js", content: "1\n3" }];
    const ops = diffFileBetween(old, next, "a.js");
    assert.equal(ops.some((o) => o.type === 'del' && o.line === '2'), true);
    assert.equal(ops.some((o) => o.type === 'add' && o.line === '3'), true);
});

// ---- debugger.js ----

test("isContinuationLine detects trailing operators and closers", () => {
    assert.equal(isContinuationLine("const a = 1 +", "2;"), true);
    assert.equal(isContinuationLine("foo(", ");"), true); // closes the open call
    assert.equal(isContinuationLine("}", ");"), true);
    assert.equal(isContinuationLine("if (x) {", "y();"), false); // block opener
    assert.equal(isContinuationLine("const o = {", "a: 1,"), true); // object literal
    assert.equal(isContinuationLine("const a = 'x\\", "y';"), true);
});

test("insertTraceCalls adds __line markers to statement lines", () => {
    const src = "let a = 1;\nlet b = a +\n  2;\nconsole.log(b);\n";
    const out = insertTraceCalls(src);
    assert.ok(out.includes("__line(1);let a = 1;"));
    assert.ok(out.includes("__line(2);let b = a +"));
    assert.ok(!/__line\(3\)/.test(out)); // continuation line is not instrumented
    assert.ok(out.includes("__line(4);console.log(b);"));
});

test("insertTraceCalls skips blank lines", () => {
    const out = insertTraceCalls("let a = 1;\n\nlet b = 2;");
    assert.ok(out.includes("__line(1)"));
    assert.ok(out.includes("__line(3)"));
    assert.ok(!out.includes("__line(2)"));
});

test("supportsPausing reflects SharedArrayBuffer availability", () => {
    assert.equal(typeof supportsPausing(), "boolean");
});

test("buildDebugWorkerSource keeps trace helpers in global scope", () => {
    const src = buildDebugWorkerSource();
    // `new Function` only sees worker-global scope, so __line/__state/__bps
    // must be declared at the top level, BEFORE the onmessage callback.
    const lineIdx = src.indexOf("var __line");
    const onmessageIdx = src.indexOf("self.onmessage");
    assert.ok(lineIdx !== -1, "declares __line");
    assert.ok(onmessageIdx !== -1, "declares onmessage");
    assert.ok(lineIdx < onmessageIdx, "__line is global, not scoped inside onmessage");
    assert.ok(src.includes("data.instrumented"), "reads instrumented source from message");
    assert.ok(src.includes("data.breakpoints"), "reads breakpoints from message");
    assert.ok(src.includes("data.sab"), "reads the shared control buffer from message");
    assert.ok(src.includes("Atomics.wait"), "pauses via Atomics.wait");
});
