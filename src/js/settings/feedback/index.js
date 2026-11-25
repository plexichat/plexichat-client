/**
 * Settings Module - Feedback
 * @module settings/feedback
 */

import { PlexiAPI } from '../../api.js';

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

    // The visible validation error lives in #feedback-error, outside the
    // textarea's form group. Wire it to the field so assistive tech announces
    // both that the control is invalid and what went wrong. Keep an existing
    // aria-describedby list intact (e.g. a hint from the markup).
    function showFeedbackError(message) {
        if (error) error.textContent = message || '';
        if (!content) return;
        if (message) content.setAttribute('aria-invalid', 'true');
        else content.removeAttribute('aria-invalid');
    }

    if (content && error) {
        if (!error.id) error.id = 'feedback-error';
        const describedBy = (content.getAttribute('aria-describedby') || '')
            .split(/\s+/)
            .filter(Boolean);
        if (!describedBy.includes(error.id)) {
            describedBy.push(error.id);
            content.setAttribute('aria-describedby', describedBy.join(' '));
        }
        // Reset paths (form.reset() after a successful submit, or a caller
        // reopening the form) must not leave a stale invalid state behind.
        form?.addEventListener('reset', () => {
            showFeedbackError('');
            applyRating(0);
        });
    }

    content?.addEventListener('input', () => {
        if (charCount) charCount.textContent = content.value.length;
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
    }

    stars.forEach(star => {
        const starRating = parseInt(star.dataset.rating, 10);
        // The stars are pointer-only <span>s: expose them as named, focusable
        // buttons so keyboard and screen-reader users can set a rating too.
        star.setAttribute('role', 'button');
        star.setAttribute('tabindex', '0');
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

    form?.addEventListener('submit', async (e) => {
        e.preventDefault();

        const submitBtn = document.getElementById('submit-feedback-btn');

        const feedbackContent = content.value.trim();
        const category = document.getElementById('feedback-category').value;
        const rating = ratingInput.value ? parseInt(ratingInput.value) : null;

        if (feedbackContent.length < 10) {
            showFeedbackError('Feedback must be at least 10 characters');
            return;
        }

        submitBtn.disabled = true;
        submitBtn.dataset.originalText = 'Submit Feedback';
        submitBtn.innerHTML = window.renderSpinner('sm') + ' Submitting...';
        form?.setAttribute?.('aria-busy', 'true');
        showFeedbackError('');

        try {
            const result = await PlexiAPI.request('POST', '/feedback', {
                content: feedbackContent,
                category: category,
                rating: rating
            });

            if (result.error) {
                showFeedbackError(result.error.message || 'Failed to submit feedback');
            } else {
                showFeedbackError('');
                window.showToast('Thank you for your feedback!', 'success');
                form.reset();
                if (charCount) charCount.textContent = '0';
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