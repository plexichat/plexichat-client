// Accessibility regression (WCAG 1.3.1 / 2.4.6): the shared Artifact panel is a
// role="dialog" whose visible title is the <span class="artifact-panel-title"
// id="...-title"> element referenced by the dialog's aria-labelledby. That span
// carried no heading semantics, so a screen-reader user could not reach the
// panel title via the document's heading list. This assertion is scalar/boolean
// only: it reads role/tag/aria-level off the title element, with no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;

const { ArtifactPanel } = await import('../../src/js/artifact-panel.js');

test('artifact panel title is exposed as a heading with an appropriate aria-level', () => {
    ArtifactPanel.createPanel({
        modalId: 'heading-a11y-probe',
        title: 'Shared Artifact Panel',
        icon: 'ph-cube',
        contentHtml: '<p>hi</p>',
    });

    const title = document.getElementById('heading-a11y-probe-title');
    assert.ok(title, 'panel title element exists');

    const tag = title.tagName.toLowerCase();
    const role = title.getAttribute('role');
    const nativeHeading = /^h[2-6]$/.test(tag);
    const explicitHeading = role === 'heading';
    assert.equal(
        nativeHeading || explicitHeading,
        true,
        `panel title is a heading (tag=${tag}, role=${role})`,
    );

    let level = Number(title.getAttribute('aria-level'));
    if (!level && nativeHeading) level = Number(tag[1]);
    assert.ok(
        level >= 2 && level <= 6,
        `panel title has an appropriate aria-level (got ${title.getAttribute('aria-level')})`,
    );
});
