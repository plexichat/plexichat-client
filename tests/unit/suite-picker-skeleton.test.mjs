import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import {
    renderPickerSkeleton,
    setPickerLoading,
    setStageLoading,
} from '../../src/js/suite/shared/picker-skeleton.js';

test('renderPickerSkeleton emits the requested number of accessible placeholders', () => {
    const html = renderPickerSkeleton(3);
    assert.equal((html.match(/suite-skeleton-tile/g) || []).length, 3);
    assert.match(html, /class="skeleton suite-skeleton-icon"/);
    assert.doesNotMatch(html, /<script|<img|<a\s/i, 'skeleton markup must not inject active content');
    assert.equal((renderPickerSkeleton(0).match(/suite-skeleton-tile/g) || []).length, 6, 'zero falls back to the default');
});

test('setPickerLoading toggles busy state and cleans up its overlay', () => {
    const window = new Window();
    const picker = window.document.createElement('div');
    const grid = window.document.createElement('div');
    grid.className = 'suite-app-picker-grid';
    grid.textContent = 'real content';
    picker.appendChild(grid);
    window.document.body.appendChild(picker);

    assert.equal(setPickerLoading(picker, true, { doc: window.document, count: 2 }), true);
    assert.equal(picker.getAttribute('aria-busy'), 'true');
    assert.equal(picker.classList.contains('is-loading'), true);
    assert.equal(picker.querySelectorAll('.suite-skeleton-tile').length, 2);
    assert.equal(grid.textContent, 'real content');

    setPickerLoading(picker, false, { doc: window.document });
    assert.equal(picker.getAttribute('aria-busy'), 'false');
    assert.equal(picker.querySelector('.suite-picker-loading'), null);
});

test('setStageLoading exposes a status scrim and removes it on completion', () => {
    const window = new Window();
    const stage = window.document.createElement('div');
    window.document.body.appendChild(stage);

    setStageLoading(stage, true, { doc: window.document, label: 'Opening Scribe' });
    const overlay = stage.querySelector('.suite-stage-loading');
    assert.ok(overlay);
    assert.equal(overlay.getAttribute('role'), 'status');
    assert.match(overlay.textContent, /Opening Scribe/);
    assert.equal(stage.getAttribute('aria-busy'), 'true');

    setStageLoading(stage, false, { doc: window.document });
    assert.equal(stage.querySelector('.suite-stage-loading'), null);
    assert.equal(stage.getAttribute('aria-busy'), 'false');
});
