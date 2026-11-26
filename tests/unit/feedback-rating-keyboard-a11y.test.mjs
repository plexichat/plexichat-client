// Regression: the Settings -> Feedback rating control was a row of bare,
// pointer-only <span class="star"> elements. setupFeedbackForm() attached a
// click handler to each star but gave them no role, no tabindex and no
// keyboard activation, so keyboard / screen-reader users could neither reach
// nor activate them.
//
// Scalar/boolean assertions only -- happy-dom deep-diff of whole DOM trees
// OOMs in this workspace, so we read single attributes and values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const { setupFeedbackForm } = await import('../../src/js/settings/feedback/index.js');

function renderStars() {
    // No #feedback-status on purpose: loadFeedbackStatus() then returns early
    // and makes no network calls.
    document.body.innerHTML = `
        <form id="feedback-form">
            <textarea id="feedback-content"></textarea>
            <span id="feedback-char-count">0</span>
            <div class="rating-stars" id="feedback-rating-stars">
                <span class="star" data-rating="1" title="1 star">&#9733;</span>
                <span class="star" data-rating="2" title="2 stars">&#9733;</span>
                <span class="star" data-rating="3" title="3 stars">&#9733;</span>
                <span class="star" data-rating="4" title="4 stars">&#9733;</span>
                <span class="star" data-rating="5" title="5 stars">&#9733;</span>
            </div>
            <input type="hidden" id="feedback-rating" value="" />
        </form>`;
    setupFeedbackForm();
    return {
        stars: Array.from(document.querySelectorAll('#feedback-rating-stars .star')),
        rating: document.getElementById('feedback-rating'),
    };
}

const key = (k) => new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });

test('rating stars are exposed as named, focusable buttons', () => {
    const { stars } = renderStars();
    assert.equal(stars.length === 5, true, 'all five stars rendered');
    assert.equal(stars[0].getAttribute('role') === 'button', true,
        'star exposes role=button to assistive tech');
    assert.equal(stars[0].getAttribute('tabindex') === '0', true,
        'star is in the tab order (tabindex=0)');
    assert.equal(stars[0].tabIndex === 0, true, 'reflected tabIndex property is 0');
    assert.equal(stars[2].getAttribute('aria-label') === 'Rate 3 out of 5', true,
        'star carries an accessible name for its rating');
});

test('Enter and Space activate the focused rating star', () => {
    const { stars, rating } = renderStars();

    stars[2].dispatchEvent(key('Enter'));
    assert.equal(rating.value === '3', true, 'Enter set the rating to 3');
    assert.equal(stars[2].classList.contains('active'), true, 'third star marked active');

    stars[4].dispatchEvent(key(' '));
    assert.equal(rating.value === '5', true, 'Space set the rating to 5');
    assert.equal(stars[4].classList.contains('active'), true, 'fifth star marked active');

    stars[0].dispatchEvent(key('ArrowRight'));
    assert.equal(rating.value === '5', true, 'a non-activation key leaves the rating unchanged');
});
