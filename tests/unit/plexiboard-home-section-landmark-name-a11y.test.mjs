/**
 * Accessibility regression (WCAG 1.3.1 / 2.4.6): PlexiBoard's home groups
 * boards and templates into <section> elements. An unnamed <section> is a
 * generic container, not a named region landmark, so screen-reader landmark
 * navigation cannot jump between "Recent boards", "Pinned boards",
 * "Shared with me" and the template gallery. Sibling suite surfaces already
 * name their sections. Scalar / source assertions only -- no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
const BOARDS = read('src/js/suite/apps/plexiboard/boards.js');
const TEMPLATES = read('src/js/suite/apps/plexiboard/templates.js');

function fnBody(src, name) {
    const start = src.indexOf(`export function ${name}(`);
    assert.notEqual(start, -1, `${name} must exist`);
    const next = src.indexOf('\nexport function ', start + 1);
    return next === -1 ? src.slice(start) : src.slice(start, next);
}

test('renderBoardSection emits a named region landmark for every board group', () => {
    const body = fnBody(BOARDS, 'renderBoardSection');
    assert.match(body, /el\('section', 'plexiboard-section'\)/,
        'board group must be a <section>');
    const m = body.match(/section\.setAttribute\('aria-label',\s*([^\n;]+?)\);/);
    assert.ok(m, 'board <section> must carry an aria-label');
    assert.ok(m[1].trim().length > 0, 'aria-label expression must be non-empty');
    assert.match(m[1], /\blabel\b/,
        'board section name must derive from its visible heading label');
});

test('renderTemplateSection emits a named region landmark for the template group', () => {
    const body = fnBody(TEMPLATES, 'renderTemplateSection');
    assert.match(body, /el\('section', 'plexiboard-template-section'\)/,
        'template group must be a <section>');
    const m = body.match(/section\.setAttribute\('aria-label',\s*'([^']+)'\);/);
    assert.ok(m, 'template <section> must carry an aria-label');
    assert.ok(m[1].trim().length > 0, 'aria-label must be non-empty');
});
