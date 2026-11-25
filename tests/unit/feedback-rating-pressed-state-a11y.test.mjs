// Regression: the Settings -> Feedback star rating exposed only a visual
// `.active` colour to show which rating was chosen. Screen-reader users heard
// five identical "Rate N out of 5" buttons with no selected state, so the
// chosen rating was never announced and the state was colour-only.
//
// Scalar/attribute assertions only -- happy-dom deep-diff of whole DOM trees
// OOMs in this workspace, so we read single attributes and values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { readFileSync } from 'node:fs';

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const { setupFeedbackForm } = await import('../../src/js/settings/feedback/index.js');

function renderStars() {
    // No #feedback-status on purpose: loadFeedbackStatus() returns early and
    // makes no network calls.
    document.body.innerHTML = `
        <form id="feedback-form">
            <textarea id="feedback-content"></textarea>
            <span id="feedback-char-count">0</span>
            <span id="feedback-error"></span>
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
        form: document.getElementById('feedback-form'),
        stars: Array.from(document.querySelectorAll('#feedback-rating-stars .star')),
        rating: document.getElementById('feedback-rating'),
    };
}

const click = (el) => el.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));

test('rating stars start with an unpressed accessible state', () => {
    const { stars } = renderStars();
    assert.equal(stars.length === 5, true, 'all five stars rendered');
    assert.equal(stars.every(s => s.getAttribute('aria-pressed') === 'false'), true,
        'every star exposes aria-pressed=false before a rating is chosen');
});

test('selecting a star announces the pressed state on every star up to it', () => {
    const { stars, rating } = renderStars();
    click(stars[2]);
    assert.equal(rating.value === '3', true, 'the hidden rating value is 3');
    assert.equal(stars.map(s => s.getAttribute('aria-pressed')).join(',') === 'true,true,true,false,false', true,
        'stars 1-3 are pressed, 4-5 are not');
    assert.equal(stars.map(s => s.classList.contains('active')).join(',') === 'true,true,true,false,false', true,
        'the visual active state tracks the pressed state');
});

test('changing the rating clears the previously pressed stars', () => {
    const { stars, rating } = renderStars();
    click(stars[4]);
    assert.equal(rating.value === '5', true);
    click(stars[1]);
    assert.equal(rating.value === '2', true, 'the rating was lowered to 2');
    assert.equal(stars.map(s => s.getAttribute('aria-pressed')).join(',') === 'true,true,false,false,false', true,
        'higher stars are no longer pressed');
});

test('reset clears both the visual and announced rating state', () => {
    const { form, stars, rating } = renderStars();
    click(stars[3]);
    assert.equal(rating.value === '4', true);
    form.dispatchEvent(new win.Event('reset'));
    assert.equal(rating.value === '', true, 'the hidden rating value is cleared');
    assert.equal(stars.every(s => s.getAttribute('aria-pressed') === 'false'), true,
        'no star remains announced as pressed');
    assert.equal(stars.every(s => !s.classList.contains('active')), true,
        'no star remains visually active');
});

test('selected stars carry a non-colour cue in the stylesheet', () => {
    const css = readFileSync(new URL('../../src/css/features/settings.css', import.meta.url), 'utf8');
    const marker = '.rating-stars .star.active::after {';
    assert.equal(css.includes(marker), true, 'a ::after rule targets only selected stars');
    const start = css.indexOf(marker);
    const rule = css.slice(start, css.indexOf('}', start));
    assert.equal(rule.includes('content: "\\f33e";'), true,
        'the cue renders the Phosphor check glyph');
    assert.equal(rule.includes('font-family: Phosphor, sans-serif;'), true,
        'the cue uses the Phosphor icon font');
    assert.equal(css.includes('.rating-stars .star::after'), false,
        'an unselected star must not carry the check cue');
});
