# Feedback settings

Submit user feedback and view submission status.

## Overview

The feedback module provides a form that lets you submit categorized feedback with an optional star rating. It also displays whether feedback submission is currently enabled and how many submissions you have remaining today. The module calls the feedback API and updates the UI without a page reload.

Related code: `plexichat-client/src/js/settings/feedback/index.js:15` and `plexichat-client/src/js/settings/feedback/index.js:103`.

## Before you begin

You must be authenticated (`PlexiAPI.token` is set) and the client must have completed `window.PLEXICHAT_API_READY`. The DOM must contain the elements `feedback-form`, `feedback-content`, `feedback-char-count`, `feedback-rating-stars`, `feedback-rating`, `feedback-category`, `submit-feedback-btn`, `feedback-error`, and `feedback-status`.

## Files

| File | Description |
|------|-------------|
| `index.js` | Feedback form setup and status loading. |

## API endpoints

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/feedback` | Submit feedback. Body: `content`, `category`, `rating`. See `index.js:68`. |
| `GET` | `/feedback/status` | Get status. Returns `enabled`, `can_submit`, `submissions_today`, `max_per_day`. See `index.js:118`. |

The module uses `PlexiAPI.request()` for both calls. There is no bulk-delete, media proxy, or webhook endpoint in this module.

## Exports

### `setupFeedbackForm()`

Initializes the feedback form. You call this once when the settings page loads.

What it does:

1. Binds `input` on `feedback-content` to update the character count.
2. Binds `click`, `mouseenter`, and `mouseleave` on each star to update `feedback-rating` and the `active`/`hover` classes.
3. Binds `submit` on `feedback-form` to validate, submit, and reset. See `index.js:15`.
4. Calls `loadFeedbackStatus()` to populate the initial status.

Validation:

* Trims `feedbackContent` and requires at least 10 characters. If validation fails, it sets `feedback-error` text and does not send a request.

Submission flow:

1. Disables `submit-feedback-btn` and shows a spinner.
2. Calls `POST /feedback` with `content`, `category`, and `rating` (or `null` if not set).
3. On error, displays `result.error.message` in `feedback-error`.
4. On success, shows a toast, resets the form, clears the character count and star state, and refreshes the status.
5. Re-enables the submit button in all cases.

### `loadFeedbackStatus()`

Loads and renders the current feedback status. See `index.js:103`.

Behavior:

* Returns early if `feedback-status` is not in the DOM, `PLEXICHAT_API_READY` rejects, or `PlexiAPI.token` is not set.
* Calls `GET /feedback/status`.
* If `enabled` is `false`, renders a disabled message and disables `submit-feedback-btn`.
* If `can_submit` is `false`, renders a rate-limit message and disables the button.
* Otherwise renders `Submissions today: ${submissions_today}/${max_per_day}`.
* Logs a warning on network failure and leaves the previous status visible.

## UI elements

| Element ID | Type | Description |
|------------|------|-------------|
| `feedback-content` | `textarea` | Feedback text. Minimum 10 characters after trimming. |
| `feedback-char-count` | `span` | Live character count. |
| `feedback-rating-stars` | `div` | Container for `.star` elements. Each star has `data-rating="1"` through `"5"`. |
| `feedback-rating` | `input` | Hidden numeric value for the selected rating. |
| `feedback-category` | `select` | Feedback category. |
| `submit-feedback-btn` | `button` | Submits the form. Disabled while submitting or when submission is not allowed. |
| `feedback-status` | `div` | Status text. One of disabled, limited, or count display. |
| `feedback-error` | `div` | Inline error text. |

## Example

```js
import { setupFeedbackForm } from './plexichat-client/src/js/settings/feedback/index.js';

setupFeedbackForm();
```
