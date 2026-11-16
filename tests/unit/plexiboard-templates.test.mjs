/**
 * PlexiBoard templates: the five gallery entries, the adapter-based create flow,
 * and the gallery DOM (active state, callbacks, disabled state).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    BOARD_TEMPLATES,
    createBoardFromTemplate,
    getBoardTemplate,
    renderTemplateGallery,
    renderTemplateSection,
} = await import('../../src/js/suite/apps/plexiboard/templates.js');

test('the gallery offers workshop, kanban, planning, diagram and blank', () => {
    assert.deepEqual(BOARD_TEMPLATES.map((template) => template.id), [
        'workshop', 'kanban', 'planning', 'diagram', 'blank',
    ]);
    for (const template of BOARD_TEMPLATES) {
        assert.ok(template.label && template.description && template.icon, template.id);
        assert.ok(Array.isArray(template.starter?.objects), template.id);
    }
    assert.equal(getBoardTemplate('kanban').starter.columns.length, 4);
    assert.equal(getBoardTemplate('missing'), null);
});

test('createBoardFromTemplate delegates to the injected whiteboard adapter', () => {
    const calls = [];
    const ok = createBoardFromTemplate('workshop', 'server', {
        createWhiteboard: (scope, options) => calls.push([scope, options]),
    });
    assert.equal(ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 'server');
    assert.equal(calls[0][1].template, 'workshop');
    assert.ok(Array.isArray(calls[0][1].starter.objects));

    assert.equal(createBoardFromTemplate('missing', 'personal', { createWhiteboard: () => {} }), false);
    assert.equal(createBoardFromTemplate('blank', 'personal', {}), false, 'no adapter -> false');
});

test('renderTemplateGallery renders cards with active state and choose callbacks', () => {
    const chosen = [];
    const gallery = renderTemplateGallery({
        active: 'kanban',
        templates: BOARD_TEMPLATES.slice(0, 2),
        onChoose: (template) => chosen.push(template.id),
    });
    const cards = gallery.querySelectorAll('.plexiboard-template');
    assert.equal(cards.length, 2);
    assert.equal(cards[0].dataset.template, 'workshop');
    assert.equal(cards[0].getAttribute('aria-pressed'), 'false');
    assert.equal(cards[1].dataset.template, 'kanban');
    assert.equal(cards[1].getAttribute('aria-pressed'), 'true');
    assert.ok(cards[1].classList.contains('is-active'));
    cards[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.deepEqual(chosen, ['workshop']);
});

test('renderTemplateGallery disables cards when creation is unavailable', () => {
    const gallery = renderTemplateGallery({ disabled: true, onChoose: () => { throw new Error('should not fire'); } });
    const cards = gallery.querySelectorAll('.plexiboard-template');
    assert.equal(cards.length, 5);
    assert.ok([...cards].every((card) => card.disabled));
    cards[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
});

test('renderTemplateSection wraps the gallery with a heading', () => {
    const section = renderTemplateSection();
    assert.match(section.querySelector('h3').textContent, /template/i);
    assert.equal(section.querySelectorAll('.plexiboard-template').length, 5);
});
