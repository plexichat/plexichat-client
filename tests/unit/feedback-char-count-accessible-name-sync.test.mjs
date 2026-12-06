// A11Y regression: the Settings -> Feedback character counter is a retained
// visual-only "N/2000" span. With no role or accessible name a screen reader
// hears a bare ratio, and because the node is reused, a name painted only into
// the initial markup would go stale on every keystroke. The counter now carries
// role=status (aria-live=off so per-keystroke updates do not spam the live
// region) plus an aria-label rewritten alongside the visible text on every
// update path. Scalar/attribute assertions only: no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/settings' });

function installGlobals() {
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.localStorage = win.localStorage;
    globalThis.Event = win.Event;
    win.showToast = () => {};
    globalThis.showToast = win.showToast;
    win.renderSpinner = () => '<span class="spinner"></span>';
    globalThis.renderSpinner = win.renderSpinner;
    globalThis.fetch = async () => new Response('{}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
    });
}

installGlobals();
const { setupFeedbackForm, feedbackCounterLabel } = await import(
    '../../src/js/settings/feedback/index.js?feedback-char-count-a11y'
);

// No #feedback-status on purpose: loadFeedbackStatus() returns early and makes
// no network calls, so submit stays deterministic.
function render() {
    document.body.innerHTML = `
        <form id="feedback-form">
            <textarea id="feedback-content"></textarea>
            <select id="feedback-category"><option value="general">General</option></select>
            <span class="char-count"><span id="feedback-char-count" role="status" aria-live="off" aria-label="0 of 2000 characters used">0</span>/2000</span>
            <div id="feedback-rating-stars"></div>
            <input type="hidden" id="feedback-rating" value="" />
            <div class="error-message" id="feedback-error"></div>
            <button type="submit" id="submit-feedback-btn">Submit Feedback</button>
        </form>`;
    setupFeedbackForm();
    return {
        form: document.getElementById('feedback-form'),
        content: document.getElementById('feedback-content'),
        counter: document.getElementById('feedback-char-count'),
    };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('feedback counter markup declares a named, non-spamming status role', () => {
    const src = readFileSync(
        new URL('../../src/settings.html', import.meta.url),
        'utf8',
    );
    assert.match(
        src,
        /id="feedback-char-count" role="status" aria-live="off" aria-label="0 of 2000 characters used"/,
        'initial counter markup must carry role, non-spamming live semantics and a name',
    );
});

test('feedback counter escapes the literal > in source while preserving rendered text', () => {
    const src = readFileSync(
        new URL('../../src/settings.html', import.meta.url),
        'utf8',
    );
    assert.match(
        src,
        /<span id="feedback-char-count"[^>]*>0<\/span>\s*&gt;\/2000<\/span/,
        'the visible > in the char-count text must be written as &gt; (htmlhint spec-char-escape)',
    );
    assert.doesNotMatch(
        src,
        /<\/span>\s*>\/2000<\/span/,
        'a bare > must not remain in the char-count markup',
    );

    // &gt; renders as a literal '>' and the live-region counter node is intact.
    const fragment = win.document.createElement('div');
    fragment.innerHTML =
        '<span class="char-count"><span id="feedback-char-count" role="status" aria-live="off" aria-label="0 of 2000 characters used">0</span>&gt;/2000</span>';
    assert.equal(
        fragment.querySelector('.char-count').textContent,
        '0>/2000',
        'escaped entity renders the same visible text',
    );
    assert.equal(
        fragment.querySelector('#feedback-char-count').getAttribute('role'),
        'status',
        'live-region counter node preserved',
    );
});

test('feedbackCounterLabel mirrors the visible counter length', () => {
    assert.equal(feedbackCounterLabel(''), '0 of 2000 characters used');
    assert.equal(feedbackCounterLabel('abc'), '3 of 2000 characters used');
    assert.equal(feedbackCounterLabel('x'.repeat(2001)), '2001 of 2000 characters used');
});

test('feedback counter accessible name stays in sync with visible text on every update path', async () => {
    installGlobals();
    const { form, content, counter } = render();
    assert.ok(counter, 'counter mounted');
    assert.equal(counter.getAttribute('role'), 'status');
    assert.equal(counter.getAttribute('aria-live'), 'off', 'no per-keystroke live spam');
    assert.equal(counter.textContent, '0');
    assert.equal(counter.getAttribute('aria-label'), '0 of 2000 characters used');

    const typed = 'This is great feedback.';
    content.value = typed;
    content.dispatchEvent(new win.Event('input', { bubbles: true }));
    assert.equal(counter.textContent, String(typed.length), 'visible text updated on input');
    assert.equal(counter.getAttribute('aria-label'), typed.length + ' of 2000 characters used', 'name synced on input');

    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    assert.equal(counter.textContent, '0', 'visible text reset after successful submit');
    assert.equal(counter.getAttribute('aria-label'), '0 of 2000 characters used', 'name reset in sync');
});
