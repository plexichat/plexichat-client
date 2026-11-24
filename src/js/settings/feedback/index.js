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

    content?.addEventListener('input', () => {
        if (charCount) charCount.textContent = content.value.length;
    });

    stars.forEach(star => {
        const starRating = parseInt(star.dataset.rating, 10);
        // The stars are pointer-only <span>s: expose them as named, focusable
        // buttons so keyboard and screen-reader users can set a rating too.
        star.setAttribute('role', 'button');
        star.setAttribute('tabindex', '0');
        star.setAttribute('aria-label', `Rate ${starRating} out of 5`);

        star.addEventListener('click', () => {
            const rating = parseInt(star.dataset.rating);
            ratingInput.value = rating;
            stars.forEach(s => {
                s.classList.toggle('active', parseInt(s.dataset.rating) <= rating);
            });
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
        const error = document.getElementById('feedback-error');

        const feedbackContent = content.value.trim();
        const category = document.getElementById('feedback-category').value;
        const rating = ratingInput.value ? parseInt(ratingInput.value) : null;

        if (feedbackContent.length < 10) {
            error.textContent = 'Feedback must be at least 10 characters';
            return;
        }

        submitBtn.disabled = true;
        submitBtn.dataset.originalText = 'Submit Feedback';
        submitBtn.innerHTML = window.renderSpinner('sm') + ' Submitting...';
        error.textContent = '';

        try {
            const result = await PlexiAPI.request('POST', '/feedback', {
                content: feedbackContent,
                category: category,
                rating: rating
            });

            if (result.error) {
                error.textContent = result.error.message || 'Failed to submit feedback';
            } else {
                window.showToast('Thank you for your feedback!', 'success');
                form.reset();
                if (charCount) charCount.textContent = '0';
                stars.forEach(s => s.classList.remove('active'));
                ratingInput.value = '';

                loadFeedbackStatus();
            }
        } catch {
            error.textContent = 'Failed to submit feedback. Please try again.';
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Submit Feedback';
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