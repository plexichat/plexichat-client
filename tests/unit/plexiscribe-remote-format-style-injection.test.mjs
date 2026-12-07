/**
 * Regression: a remote `format_text` collaborator op used to be assigned
 * straight to `node.style[op.property]`:
 *
 *     node.style[op.property] = op.value;
 *
 * The full-content sync path already routes block styles through
 * `sanitizeStyles()` (allowlisted keys + scriptable-CSS scrubbing), but the
 * incremental format op did not. A collaborator (or a forged gateway frame)
 * could therefore set `cssText`, inject
 * `backgroundImage: url(https://attacker.example/track.png)` into another
 * user's document — an outbound tracking beacon / CSS injection sink — or use
 * a key such as `__proto__` against the style object.
 *
 * The op now goes through `sanitizeStyleAssignment()`, which applies the same
 * allowlist and value scrubbing as imported block styles and refuses anything
 * else. These tests exercise the real `handleRemoteOp` entry point with no
 * bridge globals installed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { handleRemoteOp } = await import('../../src/js/plexiscribe/collaboration.js');

/** Mount a one-paragraph editor and return the paragraph to format. */
function editorWithParagraph() {
    document.body.innerHTML = '';
    const editor = document.createElement('div');
    editor.className = 'plexiscribe-editor';
    const paragraph = document.createElement('p');
    paragraph.textContent = 'collaborative text';
    editor.appendChild(paragraph);
    document.body.appendChild(editor);
    return paragraph;
}

function formatOp(property, value) {
    return {
        op_type: 'format_text',
        blockIndex: 0,
        property,
        value,
    };
}

test('remote format op cannot inject a CSS url() tracking beacon', () => {
    const paragraph = editorWithParagraph();
    const accepted = handleRemoteOp(formatOp('backgroundImage', 'url(https://attacker.example/track.png)'));
    assert.equal(accepted, false, 'unsafe property is refused');
    assert.equal(paragraph.getAttribute('style'), null, 'no style written');
    assert.equal(paragraph.style.backgroundImage, '', 'no background image set');
});

test('remote format op cannot set cssText or inherited keys', () => {
    const paragraph = editorWithParagraph();

    for (const [property, value] of [
        ['cssText', 'background-image:url(https://attacker.example/x.png)'],
        ['__proto__', 'polluted'],
        ['constructor', 'polluted'],
        ['prototype', 'polluted'],
    ]) {
        assert.equal(handleRemoteOp(formatOp(property, value)), false,
            `refused property: ${property}`);
        assert.equal(paragraph.getAttribute('style'), null,
            `no style written for ${property}`);
    }
    assert.equal({}.polluted, undefined, 'Object.prototype not polluted');
});

test('remote format op with scriptable CSS value is refused', () => {
    const paragraph = editorWithParagraph();

    const payloads = [
        'url(https://attacker.example/x.png)',
        'red; background-image: url(https://attacker.example/x.png)',
        'expression(alert(1))',
        'javascript:alert(1)',
    ];
    for (const value of payloads) {
        assert.equal(handleRemoteOp(formatOp('color', value)), false,
            `refused value: ${value}`);
        assert.equal(paragraph.style.color, '',
            `no color set for ${value}`);
    }
});

test('safe remote format ops still apply', () => {
    const paragraph = editorWithParagraph();

    assert.equal(handleRemoteOp(formatOp('color', 'red')), true);
    assert.equal(paragraph.style.color, 'red');

    assert.equal(handleRemoteOp(formatOp('fontWeight', 'bold')), true);
    assert.equal(paragraph.style.fontWeight, 'bold');

    // The allowlisted "normal" value is still accepted.
    assert.equal(handleRemoteOp(formatOp('fontWeight', 'normal')), true);
});
