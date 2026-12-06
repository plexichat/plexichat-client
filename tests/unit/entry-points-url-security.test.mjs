// Every page entry point is part of the URL-attack surface: a parameter that
// reaches a location/window.open sink is an open redirect, and a parameter that
// reaches innerHTML/document.write is XSS. This test locks the whole set down,
// not just the one entry that currently reads URL parameters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ENTRIES = [
    'entry-login.js',
    'entry-main.js',
    'entry-oauth-callback.js',
    'entry-register.js',
    'entry-settings.js',
    'entry-suite.js',
];

const sourceOf = (name) => readFileSync(new URL(`../../src/js/${name}`, import.meta.url), 'utf8');

/** True for a quoted string literal (optionally wrapped in parentheses). */
function isLiteral(expr) {
    const value = String(expr).trim().replace(/^\(+|\)+$/g, '');
    return /^'[^']*'$/.test(value) || /^"[^"]*"$/.test(value) || /^`[^`]*`$/.test(value);
}

function firstArgument(line, openIndex) {
    const start = line.indexOf('(', openIndex) + 1;
    let depth = 0;
    let quote = null;
    for (let i = start; i < line.length; i += 1) {
        const ch = line[i];
        if (quote) {
            if (ch === '\\') { i += 1; continue; }
            if (ch === quote) quote = null;
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
        if ('([{'.includes(ch)) depth += 1;
        if (ch === ',' && depth === 0) return line.slice(start, i).trim();
        if (ch === ')' && depth === 0) return line.slice(start, i).trim();
        if (')]}'.includes(ch)) depth -= 1;
    }
    return null;
}

test('all known entry points are covered', () => {
    assert.deepEqual(ENTRIES.slice().sort(), ENTRIES);
    for (const name of ENTRIES) assert.ok(sourceOf(name).length > 0, name);
});

test('no entry point passes a non-literal target to a navigation/open sink', () => {
    for (const name of ENTRIES) {
        const lines = sourceOf(name).split('\n');
        lines.forEach((line, index) => {
            const trimmed = line.trim();
            if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
            for (const match of line.matchAll(/\bwindow\.open\s*\(/g)) {
                const expr = firstArgument(line, match.index + match[0].length - 1);
                assert.equal(isLiteral(expr), true, `${name}:${index + 1} window.open(${expr})`);
            }
            for (const match of line.matchAll(/\blocation\.(?:assign|replace|href\s*=)\s*\(?/g)) {
                const expr = firstArgument(line, match.index + match[0].length - 1);
                if (expr === null) continue; // `location.href =` handled below
                assert.equal(isLiteral(expr), true, `${name}:${index + 1} location navigation(${expr})`);
            }
            for (const match of line.matchAll(/\blocation\.href\s*=\s*([^;]+)/g)) {
                assert.equal(isLiteral(match[1]), true, `${name}:${index + 1} location.href = ${match[1]}`);
            }
        });
    }
});

test('no entry point writes URL-derived data into markup sinks', () => {
    for (const name of ENTRIES) {
        const source = sourceOf(name);
        assert.doesNotMatch(source, /\.innerHTML\s*=/, `${name} must not use innerHTML`);
        assert.doesNotMatch(source, /document\.write\s*\(/, `${name} must not use document.write`);
        assert.doesNotMatch(source, /outerHTML\s*=|insertAdjacentHTML\s*\(/, `${name} must not inject markup`);
    }
});

test('only the OAuth entry reads URL parameters, and it routes them through the URL gate', () => {
    for (const name of ENTRIES) {
        const source = sourceOf(name);
        if (name === 'entry-oauth-callback.js') continue;
        assert.doesNotMatch(source, /URLSearchParams|location\.search|location\.hash/,
            `${name} must not consume raw URL parameters`);
    }
    const oauth = sourceOf('entry-oauth-callback.js');
    assert.match(oauth, /resolveSafeNavigationTarget\(rawRedirectUri\)/);
    assert.match(oauth, /prepareFetch\(/);
    assert.match(oauth, /redirect_uri: redirectUri,/);
    assert.doesNotMatch(oauth, /redirect_uri:\s*params\.get/,
        'the raw parameter must never reach the request body');
    assert.doesNotMatch(oauth, /window\.open\s*\(/, 'no pop-up navigation in the callback');
});

test('every entry point loads the centralized API/session layer', () => {
    for (const name of ENTRIES) {
        assert.match(sourceOf(name), /from ['"]\.\/api['"]|import ['"]\.\/api['"]/, name);
    }
});
