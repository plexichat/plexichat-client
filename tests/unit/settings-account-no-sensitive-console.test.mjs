// Regression / invariant: the settings account loader must not dump the raw
// /me API response or the current-user object to the browser console. Those
// values carry account PII and potentially sensitive fields (email, MFA state,
// tokens); console output is readable by extensions and any script running in
// the page, so mirroring the whole object there is an information-disclosure
// sink (CWE-532). Progress/error messages with no data argument are fine.

import assert from 'node:assert/strict';
import { parse } from 'acorn';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, '..', '..');
const TARGET = join(CLIENT, 'src/js/settings/account/index.js');

const PARSE_OPTIONS = {
    ecmaVersion: 'latest',
    sourceType: 'module',
    allowHashBang: true,
    locations: true,
};

function allNodes(ast) {
    const out = [];
    const stack = [ast];
    while (stack.length) {
        const node = stack.pop();
        if (!node || typeof node !== 'object') continue;
        out.push(node);
        for (const key of Object.keys(node)) {
            const value = node[key];
            if (Array.isArray(value)) stack.push(...value);
            else if (value && typeof value === 'object') stack.push(value);
        }
    }
    return out;
}

function rootName(node) {
    while (node && node.type === 'MemberExpression') node = node.object;
    return node && node.type === 'Identifier' ? node.name : '';
}

/** Return every console.log call that passes a sensitive data object. */
export function findSensitiveConsoleLogs(source) {
    const ast = parse(source, PARSE_OPTIONS);
    const offenders = [];
    for (const node of allNodes(ast)) {
        if (node.type !== 'CallExpression') continue;
        const callee = node.callee;
        if (!callee || callee.type !== 'MemberExpression' || callee.computed) continue;
        const object = callee.object;
        const method = callee.property;
        if (!object || object.type !== 'Identifier' || object.name !== 'console') continue;
        if (!method || method.type !== 'Identifier' || method.name !== 'log') continue;
        // The message/format string (first arg) is harmless; any *data*
        // argument that is the full API result or user object is not.
        for (const arg of node.arguments.slice(1)) {
            if (['result', 'currentUser', 'user'].includes(rootName(arg))) {
                offenders.push({ line: node.loc.start.line, arg: source.slice(arg.start, arg.end) });
            }
        }
    }
    return offenders.sort((a, b) => a.line - b.line);
}

test('the account loader never logs the raw user payload', () => {
    const offenders = findSensitiveConsoleLogs(readFileSync(TARGET, 'utf8'));
    assert.deepEqual(offenders, [],
        `sensitive data logged to console:\n${offenders.map((o) => `  L${o.line}: ${o.arg}`).join('\n')}`);
});

test('synthetic violation: logging the /me result or current user is detected', () => {
    const source = [
        "console.log('User API response:', result);",
        "console.log('Current user set to:', currentUser);",
        "console.log('user:', user);",
        "console.log('Loading user data...');",
        '',
    ].join('\n');
    assert.deepEqual(findSensitiveConsoleLogs(source).map((o) => o.line), [1, 2, 3]);
});

test('static progress messages are accepted', () => {
    const source = "console.log('Settings init() starting...');\n";
    assert.deepEqual(findSensitiveConsoleLogs(source), []);
});
