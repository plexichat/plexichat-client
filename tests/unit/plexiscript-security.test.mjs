import { test } from "node:test";
import assert from "node:assert/strict";
import {
    BLOCKED_EXTENSIONS,
    MAX_FILE_SIZE,
    MAX_FILENAME_LENGTH,
    validateFile,
    validateExtension,
    detectBinary,
    sanitizePath,
    isPathTraversal,
} from "../../src/js/plexiscript/security.js";

test("sanitizePath strips traversal and directory components", () => {
    assert.equal(sanitizePath("../../etc/passwd"), "passwd");
    assert.equal(sanitizePath("a/b/c.js"), "c.js");
    assert.equal(sanitizePath("a\\b\\c.js"), "c.js");
    assert.equal(sanitizePath("~/.ssh/id_rsa"), "id_rsa");
    assert.equal(sanitizePath("app<bad>.js"), "app_bad_.js");
    assert.equal(sanitizePath(""), "");
    assert.equal(sanitizePath(".."), "untitled.txt");
});

test("sanitizePath enforces the filename length ceiling", () => {
    const long = "x".repeat(MAX_FILENAME_LENGTH + 50) + ".js";
    assert.ok(sanitizePath(long).length <= MAX_FILENAME_LENGTH);
});

test("isPathTraversal detects traversal and leading separators", () => {
    assert.equal(isPathTraversal("a/../b"), true);
    assert.equal(isPathTraversal("/etc/passwd"), true);
    assert.equal(isPathTraversal("\\windows\\x"), true);
    assert.equal(isPathTraversal("~/.ssh"), true);
    assert.equal(isPathTraversal("app.js"), false);
    assert.equal(isPathTraversal(""), true);
});

test("isPathTraversal reads a backslash as a path separator too", () => {
    // `sanitizePath` in this module takes the segment after the last `\`, and
    // project.js's `validateFileName` rejects `[\\/]`, so a Windows-style name
    // is checked the same way a POSIX one is: `..\..\x` is traversal, and a
    // backslash path without `..` is not.
    assert.equal(isPathTraversal("..\\..\\windows\\system32"), true);
    assert.equal(isPathTraversal("a\\..\\b"), true);
    assert.equal(isPathTraversal("a\\b.js"), isPathTraversal("a/b.js"));
    assert.equal(isPathTraversal("a\\b.js"), false);
});

test("detectBinary flags NUL bytes and dense control characters", () => {
    assert.equal(detectBinary("plain text"), false);
    assert.equal(detectBinary("a\u0000b"), true);
    assert.equal(detectBinary("\u0001\u0002\u0003\u0004"), true);
    assert.equal(detectBinary("line1\nline2\tindent"), false);
});

test("validateExtension blocks the dangerous executable set", () => {
    assert.equal(validateExtension("script.js").valid, false);
    assert.equal(validateExtension("notes.md").valid, true);
    assert.equal(validateExtension("photo.jpg").valid, true);
    assert.ok(BLOCKED_EXTENSIONS.has(".exe"));
});

test("validateFile enforces length and extension rules", () => {
    assert.equal(validateFile("").valid, false);
    assert.equal(validateFile("a".repeat(MAX_FILENAME_LENGTH + 1)).valid, false);
    assert.equal(validateFile("readme.md").valid, true);
});

test("MAX_FILE_SIZE is a sane bounded ceiling", () => {
    assert.equal(typeof MAX_FILE_SIZE, "number");
    assert.ok(MAX_FILE_SIZE > 0 && MAX_FILE_SIZE <= 100 * 1024 * 1024);
});
