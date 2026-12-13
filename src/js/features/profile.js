

import { openModal, closeModal } from '../ui/modal.js';
import {
  DEFAULT_PROFILE_ACCENT,
  normalizeProfileAccent,
} from '../profile-accent.js';
import {
  PROFILE_DRAFT_FIELD_IDS,
  profileDraftSnapshot,
  isProfileDraftDirty,
  mayDiscardProfileDraft,
} from './profile-draft.js';
import { timezoneOptions } from '../profile-local-time.js';

/**
 * Rebuild the timezone <select> from the engine's zone list (or the bundled
 * fallback). `selected` is guaranteed to be present when it is a valid zone,
 * so a stored alias the engine omits from its canonical list is not lost;
 * an invalid legacy value falls back to "Not set" (saving then clears it).
 */
function fillTimezoneOptions(select, selected = '') {
    if (!select) return;
    const zones = timezoneOptions(selected);
    select.innerHTML = '<option value="">Not set</option>';
    zones.forEach((zone) => {
        const option = document.createElement('option');
        option.value = zone;
        option.textContent = zone;
        select.appendChild(option);
    });
    select.value = zones.includes(selected) ? selected : '';
}

/** Read the current draft values out of the cached dialog. */
function readProfileDraft(modal) {
    const values = {};
    PROFILE_DRAFT_FIELD_IDS.forEach((id) => {
        values[id] = modal.querySelector(`#${id}`)?.value ?? '';
    });
    return values;
}

export async function showEditProfileModal() {
    let modal = document.getElementById('edit-profile-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'edit-profile-modal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-large" role="dialog" aria-modal="true" aria-labelledby="profile-modal-title">
                <div class="modal-header modal-header-has-close">
                    <h2 id="profile-modal-title"><i class="ph ph-user"></i> Edit Profile</h2>
                    <button class="icon-btn" data-close aria-label="Close">&times;</button>
                </div>
                <form id="edit-profile-form">
                    <div class="form-group">
                        <label for="profile-bio">Bio</label>
                        <textarea id="profile-bio" class="form-input" rows="3" maxlength="1000" placeholder="Tell the world about yourself..."></textarea>
                    </div>
                    <div class="form-row">
                        <div class="form-group col">
                            <label for="profile-status">Custom Status</label>
                            <input type="text" id="profile-status" class="form-input" maxlength="128" placeholder="What are you up to?">
                        </div>
                        <div class="form-group col">
                            <label for="profile-status-emoji">Status Emoji</label>
                            <input type="text" id="profile-status-emoji" class="form-input" maxlength="32" placeholder="💻">
                        </div>
                    </div>
                    <div class="form-row">
                        <div class="form-group col">
                            <label for="profile-pronouns">Pronouns</label>
                            <input type="text" id="profile-pronouns" class="form-input" maxlength="40" placeholder="they/them">
                        </div>
                        <div class="form-group col">
                            <label for="profile-location">Location</label>
                            <input type="text" id="profile-location" class="form-input" maxlength="100" placeholder="San Francisco, CA">
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="profile-timezone">Timezone</label>
                        <select id="profile-timezone" class="form-input">
                            <option value="">Not set</option>
                        </select>
                        <p class="form-hint">Shown as your local time on your profile.</p>
                    </div>
                    <div class="form-group">
                        <label for="profile-banner">Banner Image URL</label>
                        <input type="url" id="profile-banner" class="form-input" placeholder="https://example.com/banner.png">
                    </div>
                    <div class="form-group">
                        <label for="profile-accent">Profile Accent</label>
                        <div class="profile-accent-row">
                            <input type="color" id="profile-accent" class="profile-accent-input" value="#5865f2">
                            <button type="button" id="profile-accent-reset" class="btn btn-secondary btn-sm">Use default</button>
                        </div>
                        <input type="hidden" id="profile-accent-value" value="">
                        <p class="form-hint">Shown as a ring around your avatar on your profile.</p>
                    </div>
                    <div class="settings-card">
                        <h3>Social Links</h3>
                        <div class="form-group">
                            <label for="profile-github">GitHub</label>
                            <input type="url" id="profile-github" class="form-input" placeholder="https://github.com/username">
                        </div>
                        <div class="form-group">
                            <label for="profile-twitter">Twitter</label>
                            <input type="url" id="profile-twitter" class="form-input" placeholder="https://twitter.com/username">
                        </div>
                        <div class="form-group">
                            <label for="profile-website">Website</label>
                            <input type="url" id="profile-website" class="form-input" placeholder="https://yoursite.com">
                        </div>
                    </div>
                    <div id="edit-profile-error" class="error-message" role="alert" aria-live="assertive"></div>
                    <div class="modal-actions">
                        <button type="button" class="btn btn-secondary" data-close aria-label="Close">Cancel</button>
                        <button type="submit" class="btn btn-primary">Save Profile</button>
                    </div>
                </form>
            </div>
        `;
        document.body.appendChild(modal);

        // The dialog is routed through the shared openModal/closeModal stack,
        // which captures/restores the opener and owns Escape and the Tab trap.
        // Keep a single close alias on the cached element so the overlay, the
        // buttons and a successful save all use the same close path.
        const close = () => closeModal('edit-profile-modal');
        modal._close = close;

        // All dismissal paths funnel through closeModal(): the local X/Cancel
        // and overlay handlers, the shared central Escape handler, and any
        // programmatic close. The veto lives there so none of them can silently
        // drop a typed bio or custom status. The snapshot is refreshed on every
        // open below; a successful save clears it before closing so the user is
        // never asked to "discard" values that were just persisted.
        modal._mayClose = () => {
            const dirty = isProfileDraftDirty(readProfileDraft(modal), modal._cleanDraft);
            return mayDiscardProfileDraft(dirty, (message) => window.confirm?.(message));
        };

        // Escape is the standard dismissal key for a role="dialog". Once
        // setupModalCloseHandlers() has run (the normal app path), the central
        // listener owns Escape for the topmost stacked dialog, so defer to it.
        // This local listener remains active only for hosts/tests that open the
        // dialog without the central handlers, keeping Escape dismissal there.
        document.addEventListener('keydown', (e) => {
            if (document.documentElement.dataset.modalCloseHandlersBound === 'true') return;
            if (e.key !== 'Escape') return;
            if (modal.classList.contains('hidden')) return;
            e.preventDefault();
            close();
        });

        modal.querySelector('.modal-overlay').addEventListener('click', close);
        modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));

        // Populate the timezone picker once up front; every open rebuilds it
        // around the stored value (see the prefill below).
        fillTimezoneOptions(modal.querySelector('#profile-timezone'));

        // Accent colour: the native colour input is the control, the hidden
        // input is the saved state. "Use default" clears the hidden value so
        // the existing empty-string convention removes the stored accent;
        // picking a colour re-arms it. Both live in the draft snapshot.
        const accentInput = modal.querySelector('#profile-accent');
        const accentValue = modal.querySelector('#profile-accent-value');
        accentInput.addEventListener('input', () => {
            accentValue.value = normalizeProfileAccent(accentInput.value);
        });
        modal.querySelector('#profile-accent-reset').addEventListener('click', () => {
            accentValue.value = '';
            accentInput.value = DEFAULT_PROFILE_ACCENT;
            accentInput.focus();
        });

        // The submit listener is bound ONCE at modal creation, so it must not
        // close over per-open locals. Prefill state lives on the modal
        // element and is refreshed on every open below.
        modal._prefilled = false;
        modal._existingSocialLinks = [];

        modal.querySelector('#edit-profile-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            // A double click (or Enter plus click) must not start a second
            // update while the first is in flight: the two requests can
            // interleave on the server and the slower response overwrites the
            // newer profile. Ignore re-entrant submits until one settles.
            if (modal._saving) return;
            modal._saving = true;
            const errorEl = modal.querySelector('#edit-profile-error');
            try {
                errorEl.textContent = '';

                const prefilled = modal._prefilled;
                const existingSocialLinks = modal._existingSocialLinks;

                const socialLinks = [];
                // Preserve any existing links for platforms the modal does not edit
                // (e.g. linkedin, youtube) so saving never silently drops them.
                // The three editable platforms below are authoritative: a cleared
                // input must clear the stored link, so they are NOT carried over
                // from the existing set.
                const editedPlatforms = ['github', 'twitter', 'website'];
                const byPlatform = {};
                if (Array.isArray(existingSocialLinks)) {
                    existingSocialLinks.forEach(link => {
                        if (
                            link &&
                            link.platform &&
                            !editedPlatforms.includes(link.platform)
                        ) {
                            byPlatform[link.platform] = link.url;
                        }
                    });
                }
                const github = modal.querySelector('#profile-github').value.trim();
                const twitter = modal.querySelector('#profile-twitter').value.trim();
                const website = modal.querySelector('#profile-website').value.trim();
                if (github) byPlatform.github = github;
                if (twitter) byPlatform.twitter = twitter;
                if (website) byPlatform.website = website;
                Object.entries(byPlatform).forEach(([platform, url]) => {
                    if (url) socialLinks.push({ platform, url });
                });

                const bio = modal.querySelector('#profile-bio').value.trim();
                const pronouns = modal.querySelector('#profile-pronouns').value.trim();
                const location = modal.querySelector('#profile-location').value.trim();
                const timezone = modal.querySelector('#profile-timezone').value.trim();
                const banner = modal.querySelector('#profile-banner').value.trim();
                const accent = normalizeProfileAccent(
                    modal.querySelector('#profile-accent-value').value
                );

                // Clearing semantics: the server treats an omitted/null field as
                // "leave unchanged" and an empty string as "clear this field"
                // ([] for social_links). Inputs are prefilled with the current
                // values, so a field the user emptied is sent as "" and actually
                // cleared. If prefill FAILED we never send empty values, because
                // an empty input would then reflect missing data, not intent.
                // Arrays (social_links) only count as "present" when non-empty —
                // [] is truthy but would wipe stored links on a prefill failure.
                const field = (name, value) => {
                    if (
                        prefilled ||
                        (value && (!Array.isArray(value) || value.length))
                    ) {
                        data[name] = value;
                    }
                };
                const data = {};
                field('bio', bio);
                field('pronouns', pronouns);
                field('location', location);
                field('timezone', timezone);
                field('banner_url', banner);
                field('accent_color', accent);
                field('social_links', socialLinks);

                const status = modal.querySelector('#profile-status').value.trim();
                const statusEmoji = modal.querySelector('#profile-status-emoji').value.trim();
                field('status', status);
                field('status_emoji', statusEmoji);

                const result = await PlexiAPI.updateMyProfile(data);
                if (result.error) {
                    errorEl.textContent = result.error.message;
                } else {
                    window.showToast('Profile updated!', 'success');
                    // Values are persisted: there is no draft left to discard,
                    // so the close must not raise the unsaved-changes warning.
                    modal._cleanDraft = null;
                    close();
                }
            } catch (err) {
                // A fetch failure rejects instead of resolving to {error}.
                // Without this catch the save silently fails: no inline error,
                // no toast, and the saving guard just resets in finally.
                const message = 'Failed to save profile: ' + (err?.message || 'network error');
                errorEl.textContent = message;
                window.showToast(message, 'error');
            } finally {
                modal._saving = false;
            }
        });
    }

    // The modal element is reused across opens, so two quick opens leave two
    // `getUserProfile()` requests in flight against the same form. Tag this
    // open with a generation and let only the newest response write prefill:
    // an older reply resolving last must not overwrite the newer profile (or
    // clobber values the user typed while it was in flight).
    const generation = (modal._prefillGeneration = (modal._prefillGeneration || 0) + 1);

    try {
        const resp = await PlexiAPI.getUserProfile(AppState.currentUser?.id);
        if (generation !== modal._prefillGeneration) return;
        // The API wraps the profile under ``profile``; fall back to a flat
        // object so prefill works regardless of envelope shape.
        const profile = (resp && resp.profile) ? resp.profile : (resp || {});
        if (!resp || resp.error) {
            modal._existingSocialLinks = [];
            modal._prefilled = false;
            modal.querySelector('#profile-accent-value').value = '';
            modal.querySelector('#profile-accent').value = DEFAULT_PROFILE_ACCENT;
            fillTimezoneOptions(modal.querySelector('#profile-timezone'));
        } else {
            modal._prefilled = true;
            modal.querySelector('#profile-bio').value = profile.bio || '';
            modal.querySelector('#profile-status').value =
                profile.custom_status_text || profile.status || '';
            modal.querySelector('#profile-status-emoji').value =
                profile.custom_status_emoji || profile.status_emoji || '';
            modal.querySelector('#profile-pronouns').value = profile.pronouns || '';
            modal.querySelector('#profile-location').value = profile.location || '';
            fillTimezoneOptions(
                modal.querySelector('#profile-timezone'),
                profile.timezone || ''
            );
            modal.querySelector('#profile-banner').value = profile.banner_url || '';
            const accent = normalizeProfileAccent(profile.accent_color);
            modal.querySelector('#profile-accent-value').value = accent;
            modal.querySelector('#profile-accent').value =
                accent || DEFAULT_PROFILE_ACCENT;
            // Only treat social_links as loaded when it is actually a
            // non-empty array; [] must not count as a successful prefill.
            if (Array.isArray(profile.social_links) && profile.social_links.length) {
                modal._existingSocialLinks = profile.social_links;
                profile.social_links.forEach(link => {
                    const field = modal.querySelector(`#profile-${window.escapeCssSelector(String(link.platform ?? ''))}`);
                    if (field) field.value = link.url;
                });
            } else {
                modal._existingSocialLinks = [];
            }
        }
    } catch {
        if (generation !== modal._prefillGeneration) return;
        modal._prefilled = false;
        modal._existingSocialLinks = [];
        modal.querySelector('#profile-accent-value').value = '';
        modal.querySelector('#profile-accent').value = DEFAULT_PROFILE_ACCENT;
        fillTimezoneOptions(modal.querySelector('#profile-timezone'));
    }

    // Snapshot what this open showed the user -- including the failed-prefill
    // case (all fields empty), where typing is still an unsaved edit.
    modal._cleanDraft = profileDraftSnapshot(readProfileDraft(modal));
    openModal('edit-profile-modal');
    // openModal lands focus on the first focusable control (the X button).
    // The bio field is this dialog's primary control, so focus it explicitly.
    modal.querySelector('#profile-bio').focus();
}