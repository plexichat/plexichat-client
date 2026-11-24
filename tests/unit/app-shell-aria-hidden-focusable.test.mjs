/**
 * WCAG 4.1.2 — a container marked aria-hidden="true" must not own controls the
 * user can reach with Tab. The PlexiSuite shell in app.html is mounted up front
 * (it only carries the `.hidden` utility class) and declares aria-hidden on the
 * section itself. Its subtree contains a breadcrumb link, the switcher button,
 * the search input and the New button. If a reveal path drops `.hidden` without
 * clearing aria-hidden, those controls become focusable but invisible to a
 * screen reader. Keep the hiding on the decorative pieces, not on a container
 * that holds real controls.
 *
 * Scalar/boolean assertions only — no happy-dom object deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const FOCUSABLE = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(', ');

function shellDocument() {
    const html = fs.readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
    const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    assert.ok(body, 'app.html must have a body');
    const win = new Window({ url: 'http://localhost/' });
    win.document.body.innerHTML = body[1];
    return win.document;
}

test('no aria-hidden container in app.html holds a tabbable control', () => {
    const doc = shellDocument();
    let violations = 0;
    for (const hidden of doc.querySelectorAll('[aria-hidden="true"]')) {
        for (const control of hidden.querySelectorAll(FOCUSABLE)) {
            if (control.getAttribute('aria-hidden') === 'true') continue;
            if (control.hasAttribute('disabled')) continue;
            violations += 1;
        }
    }
    assert.equal(violations, 0, 'aria-hidden containers must not contain focusable controls');
});

test('the suite shell is hidden visually but not hidden from assistive tech', () => {
    const doc = shellDocument();
    const shell = doc.getElementById('plexisuite-shell');
    assert.ok(shell, 'the PlexiSuite shell is present');
    assert.equal(shell.classList.contains('hidden'), true, 'the shell is visually hidden');
    assert.equal(shell.getAttribute('aria-hidden'), null,
        'a container with focusable controls must not declare aria-hidden');
});
