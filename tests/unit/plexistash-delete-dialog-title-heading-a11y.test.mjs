// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiStash delete
// confirmation is a role="alertdialog" whose visible title is the <strong> in
// .plexistash-dialog-head. That <strong> carried no heading semantics, so a
// screen-reader user could not reach the title via the document's heading list.
// This assertion is scalar/boolean only: it reads role/tag/aria-level off the
// title element, with no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;

const { createDeleteDialog } = await import('../../src/js/suite/apps/plexistash/dialogs.js');

test('PlexiStash delete dialog title is exposed as a heading with an appropriate aria-level', () => {
    const handle = createDeleteDialog({ itemName: 'report.pdf' });
    const dialog = handle.element.querySelector('[role="alertdialog"]');
    assert.ok(dialog, 'delete dialog is an alertdialog');

    const title = dialog.querySelector('.plexistash-dialog-head strong');
    assert.ok(title, 'visible dialog title element exists');
    assert.match(title.textContent, /trash/i, 'title text preserved');

    const tag = title.tagName.toLowerCase();
    const role = title.getAttribute('role');
    const nativeHeading = /^h[2-6]$/.test(tag);
    const explicitHeading = role === 'heading';
    assert.equal(
        nativeHeading || explicitHeading,
        true,
        `dialog title is a heading (tag=${tag}, role=${role})`,
    );

    let level = Number(title.getAttribute('aria-level'));
    if (!level && nativeHeading) level = Number(tag[1]);
    assert.ok(
        level >= 2 && level <= 6,
        `dialog title has an appropriate aria-level (got ${title.getAttribute('aria-level')})`,
    );
});
