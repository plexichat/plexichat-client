// A11y regression: the two "Add a server" choice tiles were bare <div>s whose
// only interaction was a click handler in listeners-composer.js. Keyboard and
// screen-reader users could not activate "Create My Own" / "Join a Server".
// They are now labelled button tab stops; Enter/Space call the same
// activateServerOption path as a pointer click, and the opened dialog records
// the tile as its opener so closeModal() restores focus. Scalar assertions
// only - no DOM deep diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const HTML = new URL('../../src/app.html', import.meta.url);
const COMPOSER = new URL('../../src/js/app/listeners-composer.js', import.meta.url);
const MODAL = new URL('../../src/js/ui/modal.js', import.meta.url);

test('add-server choice tiles expose labelled button tab stops', async () => {
    const html = await readFile(HTML, 'utf8');
    for (const [id, label] of [
        ['create-server-option', 'Create my own server'],
        ['join-server-option', 'Join a server'],
    ]) {
        const line = html.split('\n').find(l => l.includes(`id="${id}"`));
        assert.ok(line, `${id} tile is rendered`);
        assert.ok(line.includes('role="button"'), `${id} exposes button semantics`);
        assert.ok(line.includes('tabindex="0"'), `${id} is in the Tab order`);
        assert.ok(line.includes(`aria-label="${label}"`), `${id} has an accessible name`);
    }
});

test('Enter/Space and click share one add-server activation path', async () => {
    const source = await readFile(COMPOSER, 'utf8');
    const start = source.indexOf('const activateServerOption = ');
    assert.ok(start >= 0, 'shared activation helper is present');
    const end = source.indexOf('addEventListener("submit", async (e) => {', start);
    assert.ok(end > start, 'wiring block is bounded');
    const block = source.slice(start, end);
    assert.ok(block.includes('window.closeModal("add-server-modal")'), 'closes the choice dialog');
    assert.ok(block.includes('window.openModal(modalId)'), 'opens the selected dialog');
    assert.ok(block.includes('opened._previouslyFocused = tile'), 'opened dialog records the tile as opener');
    assert.ok(block.includes('["create-server-option", "create-server-modal"]'), 'create pair wired');
    assert.ok(block.includes('["join-server-option", "join-server-modal"]'), 'join pair wired');
    assert.ok(block.includes('tile.addEventListener("click", () => activateServerOption(tile, modalId))'), 'pointer uses shared path');
    assert.ok(block.includes('tile.addEventListener("keydown", (event) => {'), 'keydown handled');
    assert.ok(block.includes('event.key !== "Enter" && event.key !== " "'), 'Enter and Space accepted');
    assert.ok(block.includes('event.preventDefault()'), 'Space scroll suppressed');
    assert.ok(block.includes('activateServerOption(tile, modalId);'), 'key path uses shared path');
});

test('shared modal stack restores focus to the tile on dismiss', async () => {
    const modal = await readFile(MODAL, 'utf8');
    assert.ok(modal.includes('modal._previouslyFocused = document.activeElement'), 'opener recorded on open');
    assert.ok(modal.includes('previous.focus()'), 'focus restored on close');
});
