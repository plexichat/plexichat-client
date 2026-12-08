/**
 * Settings Module - Feedback
 * @module settings/feedback
 */

import { PlexiAPI } from '../../api.js';
import { applyRatingRovingTabindex } from './rating-roving-tabindex.js';

/**
 * Field-level validation feedback for the feedback form.
 *
 * A failed client-side submit used to write only the form-level #feedback-error
 * node: the offending textarea was not flagged, had no link to the message,
 * kept focus on the submit button and stayed marked invalid after the user
 * corrected it. Flag the control, announce the specific message, move focus
 * there, and clear the state as soon as the value is corrected. Server-side
 * errors keep writing to the same inline node and are deliberately untouched.
 */
const FEEDBACK_FIELD_ERROR_HANDLER = Symbol('pcxFeedbackFieldErrorHandler');

/** Accessible name for the feedback character counter; mirrors the visible count. */
export function feedbackCounterLabel(raw) {
    const length = String(raw == null ? '' : raw).length;
    return length + ' of 2000 characters used';
}

/**
 * The category picker's "Improvement Suggestion" option carries
 * value="improvement", but the feedback API validates the category against a
 * closed set that accepts "suggestion" (not "improvement"): choosing it made
 * the server reject an otherwise valid submission with 400 "Invalid feedback
 * category". Map the picker value to the accepted one; every other option
 * passes through unchanged.
 */
const FEEDBACK_CATEGORY_ALIASES = Object.freeze({ improvement: 'suggestion' });

export function normalizeFeedbackCategory(raw) {
    const category = String(raw == null ? '' : raw).trim();
    return FEEDBACK_CATEGORY_ALIASES[category] || category;
}

function clearFeedbackFieldError(field, error) {
    if (field?.[FEEDBACK_FIELD_ERROR_HANDLER]) {
        field.removeEventListener('input', field[FEEDBACK_FIELD_ERROR_HANDLER]);
        delete field[FEEDBACK_FIELD_ERROR_HANDLER];
    }
    if (field) {
        field.removeAttribute('aria-invalid');
        const kept = (field.getAttribute('aria-describedby') || '')
            .split(/\s+/)
            .filter((token) => token && token !== 'feedback-error');
        if (kept.length) field.setAttribute('aria-describedby', kept.join(' '));
        else field.removeAttribute('aria-describedby');
    }
    if (error) error.textContent = '';
}

function flagFeedbackFieldError(field, error, message) {
    if (!field || !error) return;
    clearFeedbackFieldError(field, error);
    error.textContent = message;
    error.setAttribute('role', 'alert');
    error.setAttribute('aria-live', 'assertive');
    field.setAttribute('aria-invalid', 'true');
    const describedBy = (field.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter((token) => token && token !== 'feedback-error');
    describedBy.push('feedback-error');
    field.setAttribute('aria-describedby', describedBy.join(' '));
    field.focus();
    const onCorrection = () => clearFeedbackFieldError(field, error);
    field[FEEDBACK_FIELD_ERROR_HANDLER] = onCorrection;
    field.addEventListener('input', onCorrection);
}

/**
 * Sets up the feedback form
 * @function
 * @export
 * @name setupFeedbackForm
 */
export function setupFeedbackForm() {
    const form = document.getElementById('feedback-form');
    const content = document.getElementById('feedback-content');
    const charCount = document.getElementById('feedback-char-count');
    const stars = document.querySelectorAll('#feedback-rating-stars .star');
    const ratingInput = document.getElementById('feedback-rating');
    const error = document.getElementById('feedback-error');

    // Server/network failures stay form-level: #feedback-error is already an
    // assertive live region in the markup, so writing there announces them.
    // Client-side validation goes through flagFeedbackFieldError instead, which
    // also links, announces and focuses the offending control.
    function showFeedbackError(message) {
        if (error) {
            error.textContent = message || '';
            if (message) error.setAttribute('role', 'alert');
        }
    }

    if (content && error) {
        if (!error.id) error.id = 'feedback-error';
        // Reset paths (form.reset() after a successful submit, or a caller
        // reopening the form) must not leave a stale invalid state behind.
        form?.addEventListener('reset', () => {
            clearFeedbackFieldError(content, error);
            applyRating(0);
        });
    }

    content?.addEventListener('input', () => {
        if (charCount) {
            charCount.textContent = content.value.length;
            // The counter node is retained: rewrite its accessible name
            // alongside the visible text so a markup-only name never goes stale.
            charCount.setAttribute('aria-label', feedbackCounterLabel(content.value));
        }
    });

    // Keep the visual `.active` state and the announced pressed state in sync
    // so a screen reader hears which rating was chosen instead of five
    // identical "Rate N out of 5" buttons. The colour-only cue is addressed in
    // settings.css with a non-colour check glyph (WCAG 1.4.1).
    function applyRating(rating) {
        if (ratingInput) ratingInput.value = rating ? String(rating) : '';
        stars.forEach(s => {
            const selected = rating ? parseInt(s.dataset.rating, 10) <= rating : false;
            s.classList.toggle('active', selected);
            s.setAttribute('aria-pressed', selected ? 'true' : 'false');
        });
        // Selection path: the chosen star becomes the sole Tab stop. Without
        // this the five stars stayed at tabindex 0 after every rating change.
        applyRatingRovingTabindex(stars, rating);
    }

    stars.forEach(star => {
        const starRating = parseInt(star.dataset.rating, 10);
        // The stars are pointer-only <span>s: expose them as named, focusable
        // buttons so keyboard and screen-reader users can set a rating too.
        star.setAttribute('role', 'button');
        star.setAttribute('aria-label', `Rate ${starRating} out of 5`);
        star.setAttribute('aria-pressed', 'false');

        star.addEventListener('click', () => {
            applyRating(parseInt(star.dataset.rating, 10));
        });

        star.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
                event.preventDefault();
                star.click();
            }
        });

        star.addEventListener('mouseenter', () => {
            const rating = parseInt(star.dataset.rating);
            stars.forEach(s => {
                s.classList.toggle('hover', parseInt(s.dataset.rating) <= rating);
            });
        });

        star.addEventListener('mouseleave', () => {
            stars.forEach(s => s.classList.remove('hover'));
        });
    });

    // Render path: derive the single Tab stop from the rating already present
    // in the markup instead of making every star a document Tab stop.
    applyRatingRovingTabindex(stars, parseInt(ratingInput?.value, 10) || 0);

    form?.addEventListener('submit', async (e) => {
        e.preventDefault();

        const submitBtn = document.getElementById('submit-feedback-btn');

        const feedbackContent = content.value.trim();
        const category = normalizeFeedbackCategory(
            document.getElementById('feedback-category').value
        );
        const rating = ratingInput.value ? parseInt(ratingInput.value) : null;

        if (feedbackContent.length < 10) {
            flagFeedbackFieldError(content, error, 'Feedback must be at least 10 characters');
            return;
        }

        submitBtn.disabled = true;
        submitBtn.dataset.originalText = 'Submit Feedback';
        submitBtn.innerHTML = window.renderSpinner('sm') + ' Submitting...';
        form?.setAttribute?.('aria-busy', 'true');
        clearFeedbackFieldError(content, error);

        try {
            const result = await PlexiAPI.request('POST', '/feedback', {
                content: feedbackContent,
                category: category,
                rating: rating
            });

            if (result.error) {
                showFeedbackError(result.error.message || 'Failed to submit feedback');
            } else {
                clearFeedbackFieldError(content, error);
                window.showToast('Thank you for your feedback!', 'success');
                form.reset();
                if (charCount) {
                    charCount.textContent = '0';
                    charCount.setAttribute('aria-label', feedbackCounterLabel(''));
                }
                applyRating(0);

                loadFeedbackStatus();
            }
        } catch {
            showFeedbackError('Failed to submit feedback. Please try again.');
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Submit Feedback';
            form?.removeAttribute?.('aria-busy');
        }
    });

    loadFeedbackStatus();
}

/**
 * Loads the feedback status
 * @async
 * @function
 * @export
 * @name loadFeedbackStatus
 */
export async function loadFeedbackStatus() {
    const status = document.getElementById('feedback-status');
    if (!status) return;

    if (window.PLEXICHAT_API_READY) {
        try {
            await window.PLEXICHAT_API_READY;
        } catch {
            return;
        }
    }

    if (!PlexiAPI.token) return;

    try {
        const result = await PlexiAPI.request('GET', '/feedback/status');
        if (!result.error) {
            if (!result.enabled) {
                status.innerHTML = '<span class="status-disabled">Feedback submission is currently disabled.</span>';
                document.getElementById('submit-feedback-btn').disabled = true;
            } else if (!result.can_submit) {
                status.innerHTML = `<span class="status-limited">You've reached the feedback limit. Try again later.</span>`;
                document.getElementById('submit-feedback-btn').disabled = true;
            } else {
                status.innerHTML = `<span class="status-ok">Submissions today: ${Number(result.submissions_today) || 0}/${Number(result.max_per_day) || 0}</span>`;
            }
        }
    } catch (err) {
        console.warn('Failed to load feedback status:', err);
    }
}