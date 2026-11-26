import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';

import { isTypingTarget, SUITE_SHORTCUTS } from '../../src/js/suite/shared/shortcuts.js';

const shellSource = readFileSync(
    fileURLToPath(new URL('../../src/js/suite/shell.js', import.meta.url)),
    'utf8',
);

/** Normalize a key label into lowercase tokens, dropping separators. */
function keyTokens(value) {
    return String(value)
        .toLowerCase()
        .split(/[\s/+]+/)
        .filter(Boolean);
}

/** Slice the body of `function <name>() { ... }` by matching braces. */
function functionBody(source, name) {
    const start = source.indexOf(`function ${name}(`);
    assert.notEqual(start, -1, `missing function ${name}`);
    const open = source.indexOf('{', start);
    assert.notEqual(open, -1, `missing body for ${name}`);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}' && --depth === 0) return source.slice(open + 1, i);
    }
    assert.fail(`unbalanced braces in ${name}`);
}

test('every registerSuiteCommands hint is backed by a SUITE_SHORTCUTS key', () => {
    const body = functionBody(shellSource, 'registerSuiteCommands');
    const hints = [...body.matchAll(/hint:\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);

    const backed = new Set(SUITE_SHORTCUTS.flatMap((shortcut) => keyTokens(shortcut.keys)));
    assert.ok(backed.size > 0, 'SUITE_SHORTCUTS must expose key tokens');

    assert.ok(hints.length > 0, 'expected at least one palette hint to check');
    for (const hint of hints) {
        const tokens = keyTokens(hint);
        assert.ok(tokens.length > 0, `hint ${JSON.stringify(hint)} has no key tokens`);
        for (const token of tokens) {
            assert.ok(
                backed.has(token),
                `hint ${JSON.stringify(hint)} (token ${token}) is not backed by SUITE_SHORTCUTS`,
            );
        }
    }

    // The only real hint is the help-overlay shortcut.
    assert.deepEqual(hints, ['?']);
});

test('isTypingTarget recognizes every editable contenteditable value', () => {
    const window = new Window();
    const editable = (value) => {
        const el = window.document.createElement('div');
        el.setAttribute('contenteditable', value);
        window.document.body.appendChild(el);
        return el;
    };

    assert.equal(isTypingTarget(editable('true')), true);
    assert.equal(isTypingTarget(editable('')), true);
    assert.equal(isTypingTarget(editable('plaintext-only')), true);
    assert.equal(isTypingTarget(editable('false')), false);
    assert.equal(isTypingTarget(window.document.createElement('button')), false);
    assert.equal(isTypingTarget(null), false);
});
