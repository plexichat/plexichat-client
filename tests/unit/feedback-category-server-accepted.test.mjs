// UX regression: the Settings -> Feedback category picker offers
// "Improvement Suggestion" with value="improvement", but the feedback API
// validates the category against a closed set that accepts "suggestion" and
// rejects "improvement" with 400 "Invalid feedback category". Choosing that
// option made every otherwise valid submission fail with a server error the
// user could not act on. The module normalises the picker value before the
// POST; every other option passes through unchanged.
//
// Scalar/attribute assertions only -- no happy-dom DOM deep diffs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });

function installGlobals() {
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.localStorage = win.localStorage;
    globalThis.Event = win.Event;
    win.showToast = () => {};
    globalThis.showToast = win.showToast;
    win.renderSpinner = () => '<span class="spinner"></span>';
    globalThis.renderSpinner = win.renderSpinner;
    // The module imports the real API facade; keep its request path
    // deterministic instead of letting it attempt a network fetch.
    globalThis.fetch = async () => new Response('{}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
    });
}

installGlobals();
const { PlexiAPI } = await import('../../src/js/api.js');
const { setupFeedbackForm, normalizeFeedbackCategory } = await import(
    '../../src/js/settings/feedback/index.js?feedback-category-server-accepted'
);

// No #feedback-status on purpose: loadFeedbackStatus() then returns early and
// makes no network calls, so submit stays deterministic.
function render(selectedCategory) {
    document.body.innerHTML = `
        <form id="feedback-form">
            <select id="feedback-category">
                <option value="general">General Feedback</option>
                <option value="bug">Bug Report</option>
                <option value="feature">Feature Request</option>
                <option value="improvement">Improvement Suggestion</option>
                <option value="other">Other</option>
            </select>
            <textarea id="feedback-content"></textarea>
            <span id="feedback-char-count">0</span>
            <div id="feedback-rating-stars"></div>
            <input type="hidden" id="feedback-rating" value="" />
            <div class="error-message" id="feedback-error"></div>
            <button type="submit" id="submit-feedback-btn">Submit Feedback</button>
        </form>`;
    document.getElementById('feedback-category').value = selectedCategory;
    setupFeedbackForm();
    return document.getElementById('feedback-form');
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

async function submit(form) {
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    await flush();
}

/** Capture the POST payload while the API facade is stubbed. */
async function submitAndCapture(selectedCategory) {
    const calls = [];
    const original = PlexiAPI.request;
    PlexiAPI.request = async (method, path, body) => {
        calls.push({ method, path, body });
        return {};
    };
    try {
        const form = render(selectedCategory);
        document.getElementById('feedback-content').value =
            'This is detailed, useful feedback.';
        await submit(form);
    } finally {
        PlexiAPI.request = original;
    }
    return calls;
}

test('the improvement picker value is normalised to a server-accepted category', () => {
    assert.equal(normalizeFeedbackCategory('improvement'), 'suggestion',
        'the picker value the API rejects must map to the accepted one');
});

test('already accepted categories pass through unchanged', () => {
    for (const category of ['general', 'bug', 'feature', 'suggestion', 'other']) {
        assert.equal(normalizeFeedbackCategory(category), category,
            `${category} is already accepted and must not be rewritten`);
    }
});

test('an empty or missing picker value stays empty', () => {
    assert.equal(normalizeFeedbackCategory(''), '');
    assert.equal(normalizeFeedbackCategory(null), '');
    assert.equal(normalizeFeedbackCategory(undefined), '');
});

test('choosing Improvement Suggestion POSTs the server-accepted category', async () => {
    const calls = await submitAndCapture('improvement');
    assert.equal(calls.length, 1, 'exactly one feedback POST is issued');
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].path, '/feedback');
    assert.equal(calls[0].body.category, 'suggestion',
        'the API must receive a category from its closed set, not "improvement"');
});

test('choosing a category the API already accepts sends it verbatim', async () => {
    const calls = await submitAndCapture('bug');
    assert.equal(calls.length, 1, 'exactly one feedback POST is issued');
    assert.equal(calls[0].body.category, 'bug');
});
