/**
 * Accessibility regression (WCAG 1.3.1 / 2.4.6): the app shell's welcome
 * screen (src/app.html) is a <section> with no accessible name. An unnamed
 * <section> is a generic container rather than a named region landmark, so
 * screen-reader landmark navigation cannot jump to the welcome panel even
 * though analogous PlexiSuite feed sections and settings sections are all
 * named regions. Scalar / attribute source assertions only -- no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HTML = readFileSync(path.join(ROOT, 'src/app.html'), 'utf8');

function targetSectionTag() {
    const m = HTML.match(/<section\b[^>]*\bid="welcome-screen"[^>]*>/i);
    assert.ok(m, 'welcome-screen section must be present in app.html');
    return m[0];
}

test('welcome screen keeps its welcome-screen class and id', () => {
    const tag = targetSectionTag();
    assert.match(tag, /class="[^"]*welcome-screen[^"]*"/);
    assert.match(tag, /id="welcome-screen"/);
});

test('welcome screen section exposes a non-empty accessible name', () => {
    const tag = targetSectionTag();
    const label = tag.match(/\baria-label="([^"]+)"/);
    assert.ok(label, 'welcome-screen section has an aria-label');
    assert.ok(label[1].trim().length > 0, 'aria-label is non-empty');
    assert.match(label[1], /welcome/i, 'accessible name identifies the welcome panel');
});

test('welcome-screen name is self-contained, not a dangling aria-labelledby', () => {
    assert.equal(/\baria-labelledby=/.test(targetSectionTag()), false,
        'accessible name is provided by aria-label directly');
});

test('app shell keeps exactly one main landmark and one skip link', () => {
    assert.equal((HTML.match(/<main\b/gi) || []).length, 1,
        'app.html must keep exactly one main landmark');
    assert.equal((HTML.match(/class="skip-link"/g) || []).length, 1,
        'app.html must keep exactly one skip link');
});
